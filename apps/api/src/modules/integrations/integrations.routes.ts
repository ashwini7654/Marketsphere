import { Router } from "express";
import { z } from "zod";
import { config } from "../../config/env";
import { store } from "../../data/store";
import { HttpError } from "../../middleware/errorHandler";
import { integrationStore } from "./adapters";
import { verifyWebhookSignature, webhookEventStore } from "./resilience";

export const integrationsRouter = Router();

const createIntentSchema = z.object({
  orderId: z.string().trim().min(3).max(60),
  amountCents: z.coerce.number().int().positive().max(10_000_000),
  currency: z.string().trim().length(3).default("USD"),
  idempotencyKey: z.string().trim().min(3).max(128).optional(),
});

const paymentWebhookSchema = z.object({
  providerEventId: z.string().trim().min(3).max(128),
  eventType: z.enum(["payment.succeeded", "payment.failed", "payment.refunded"]),
  providerPaymentId: z.string().trim().min(3).max(120),
  orderId: z.string().trim().min(3).max(60),
  amountCents: z.coerce.number().int().min(0),
});

const createShipmentSchema = z.object({
  orderId: z.string().trim().min(3).max(60),
  carrier: z.string().trim().min(2).max(40).default("MarketShip"),
  serviceLevel: z.enum(["ground", "express", "overnight"]).default("ground"),
  idempotencyKey: z.string().trim().min(3).max(128).optional(),
});

const shippingWebhookSchema = z.object({
  providerEventId: z.string().trim().min(3).max(128),
  eventType: z.enum(["shipment.in_transit", "shipment.delivered", "shipment.exception"]),
  trackingNumber: z.string().trim().min(3).max(80),
  orderId: z.string().trim().min(3).max(60),
  location: z.string().trim().min(2).max(120),
});

const sendEmailSchema = z.object({
  to: z.string().trim().email(),
  template: z.enum(["order_confirmed", "order_shipped", "refund_processed"]),
  orderId: z.string().trim().min(3).max(60),
  summary: z.string().trim().min(3).max(400),
});

const putObjectSchema = z.object({
  ownerScope: z.string().trim().min(1).max(64).default("shared"),
  filename: z.string().trim().min(1).max(160),
  mimeType: z.string().trim().min(3).max(80),
  contentBase64: z.string().trim().min(1),
});

function getRawBody(req: { rawBody?: string; body?: unknown }): string {
  return req.rawBody ?? JSON.stringify(req.body ?? {});
}

// ── Payments ──────────────────────────────────────────────────────────────────
integrationsRouter.post("/payments/intents", async (req, res, next) => {
  try {
    const input = createIntentSchema.parse(req.body);
    const key =
      req.header("idempotency-key")?.trim() || input.idempotencyKey || "";
    if (key.length < 3) {
      throw new HttpError(
        400,
        "IDEMPOTENCY_KEY_REQUIRED",
        "Provide Idempotency-Key header or idempotencyKey field.",
      );
    }
    const { intent, replayed } = await integrationStore.createPaymentIntent({
      orderId: input.orderId,
      amountCents: input.amountCents,
      currency: input.currency,
      idempotencyKey: key,
    });
    res.status(replayed ? 200 : 201).json({
      intent,
      idempotentReplay: replayed,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

integrationsRouter.post("/webhooks/payments", (req, res, next) => {
  try {
    const rawBody = getRawBody(req as { rawBody?: string; body?: unknown });
    const signature = req.header("x-webhook-signature");
    if (!verifyWebhookSignature(rawBody, signature, config.paymentWebhookSecret)) {
      throw new HttpError(
        401,
        "INVALID_WEBHOOK_SIGNATURE",
        "Webhook signature verification failed.",
      );
    }

    const event = paymentWebhookSchema.parse(req.body);
    const prior = webhookEventStore.get("payment", event.providerEventId);
    if (prior) {
      res.status(200).json({
        received: true,
        idempotentReplay: true,
        event: prior,
        requestId: req.requestId,
      });
      return;
    }

    const intent = integrationStore.paymentIntents.get(event.providerPaymentId);
    if (intent) {
      if (event.eventType === "payment.succeeded") {
        intent.status = "succeeded";
      } else if (event.eventType === "payment.failed") {
        intent.status = "failed";
      } else if (event.eventType === "payment.refunded") {
        if (intent.refundedCents + event.amountCents > intent.amountCents) {
          throw new HttpError(
            409,
            "REFUND_EXCEEDS_CAPTURED",
            `Refund of ${event.amountCents} cents exceeds remaining refundable balance of ${intent.amountCents - intent.refundedCents} cents.`,
          );
        }
        intent.refundedCents += event.amountCents;
        intent.status = "refunded";
      }
      intent.updatedAt = new Date().toISOString();
    }

    const record = {
      provider: "payment" as const,
      providerEventId: event.providerEventId,
      eventType: event.eventType,
      summary: `${event.eventType} for ${event.providerPaymentId} (${event.orderId})`,
      processedAt: new Date().toISOString(),
    };
    webhookEventStore.save(record);

    res.status(200).json({
      received: true,
      idempotentReplay: false,
      event: record,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

// ── Shipping ──────────────────────────────────────────────────────────────────
integrationsRouter.post("/shipping/shipments", async (req, res, next) => {
  try {
    const input = createShipmentSchema.parse(req.body);
    const key =
      req.header("idempotency-key")?.trim() || input.idempotencyKey || "";
    if (key.length < 3) {
      throw new HttpError(
        400,
        "IDEMPOTENCY_KEY_REQUIRED",
        "Provide Idempotency-Key header or idempotencyKey field.",
      );
    }
    const { shipment, replayed } = await integrationStore.createShipment({
      orderId: input.orderId,
      carrier: input.carrier,
      serviceLevel: input.serviceLevel,
      idempotencyKey: key,
    });
    res.status(replayed ? 200 : 201).json({
      shipment,
      idempotentReplay: replayed,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

integrationsRouter.get("/shipping/track/:trackingNumber", (req, res, next) => {
  try {
    const shipment = integrationStore.shipments.get(req.params.trackingNumber);
    if (!shipment) {
      throw new HttpError(404, "NOT_FOUND", "Shipment tracking number not found.");
    }
    res.status(200).json({ shipment, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

integrationsRouter.post("/webhooks/shipping", (req, res, next) => {
  try {
    const rawBody = getRawBody(req as { rawBody?: string; body?: unknown });
    const signature = req.header("x-shipping-signature");
    if (!verifyWebhookSignature(rawBody, signature, config.shippingWebhookSecret)) {
      throw new HttpError(
        401,
        "INVALID_WEBHOOK_SIGNATURE",
        "Shipping webhook signature verification failed.",
      );
    }

    const event = shippingWebhookSchema.parse(req.body);
    const prior = webhookEventStore.get("shipping", event.providerEventId);
    if (prior) {
      res.status(200).json({
        received: true,
        idempotentReplay: true,
        event: prior,
        requestId: req.requestId,
      });
      return;
    }

    const now = new Date().toISOString();
    const shipment = integrationStore.shipments.get(event.trackingNumber);
    if (shipment) {
      const nextStatus =
        event.eventType === "shipment.delivered"
          ? "delivered"
          : event.eventType === "shipment.in_transit"
            ? "in_transit"
            : "exception";
      if (shipment.status !== "delivered") {
        shipment.status = nextStatus;
        shipment.updatedAt = now;
      }
      shipment.events.push({
        status: nextStatus,
        location: event.location,
        at: now,
      });
    }

    const order = store.orders.find(
      (o) => o.id.toLowerCase() === event.orderId.toLowerCase(),
    );
    if (order && order.status !== "cancelled" && order.status !== "delivered") {
      if (event.eventType === "shipment.delivered") {
        order.status = "delivered";
        order.timeline.push({
          status: "delivered",
          label: "Delivered by carrier",
          location: event.location,
          timestamp: now,
        });
      } else if (event.eventType === "shipment.in_transit") {
        order.status = "shipped";
        order.timeline.push({
          status: "shipped",
          label: "Carrier transit update",
          location: event.location,
          timestamp: now,
        });
      }
    }

    const record = {
      provider: "shipping" as const,
      providerEventId: event.providerEventId,
      eventType: event.eventType,
      summary: `${event.eventType} for ${event.trackingNumber}`,
      processedAt: now,
    };
    webhookEventStore.save(record);

    res.status(200).json({
      received: true,
      idempotentReplay: false,
      event: record,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

// ── Email ─────────────────────────────────────────────────────────────────────
integrationsRouter.post("/email/send", async (req, res, next) => {
  try {
    const input = sendEmailSchema.parse(req.body);
    const log = await integrationStore.sendEmail(input);
    res.status(202).json({
      delivery: log,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

// ── Object Storage ────────────────────────────────────────────────────────────
integrationsRouter.post("/storage/objects", (req, res, next) => {
  try {
    const input = putObjectSchema.parse(req.body);
    const meta = integrationStore.putObject(input);
    res.status(201).json({
      object: meta,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

integrationsRouter.get("/storage/objects", (req, res, next) => {
  try {
    const storageKey =
      typeof req.query.key === "string" ? req.query.key.trim() : "";
    const meta = integrationStore.getObjectMetadata(storageKey);
    res.status(200).json({ object: meta, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});
