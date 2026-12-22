import { Router } from "express";
import { z } from "zod";
import { HttpError } from "../../middleware/errorHandler";
import {
  ALLOWED_RESERVATION_TRANSITIONS,
  reservationStore,
} from "./reservations.service";

export const reservationsRouter = Router();

const reserveSchema = z.object({
  skuId: z.string().trim().min(1),
  quantity: z.coerce.number().int().min(1).max(100),
  ttlSeconds: z.coerce.number().int().min(1).max(86400).default(900),
  orderId: z.string().trim().max(80).optional(),
  idempotencyKey: z.string().trim().min(3).max(128).optional(),
});

const commitOrReleaseSchema = z.object({
  idempotencyKey: z.string().trim().min(3).max(128).optional(),
  orderId: z.string().trim().max(80).optional(),
  reason: z.string().trim().max(240).optional(),
});

const restockSchema = z.object({
  skuId: z.string().trim().min(1),
  quantity: z.coerce.number().int().min(1).max(10000),
  idempotencyKey: z.string().trim().min(3).max(128).optional(),
  note: z.string().trim().max(240).optional(),
});

const sweepSchema = z.object({
  nowIso: z.string().datetime().optional(),
});

function resolveIdempotencyKey(
  headerVal: string | undefined,
  bodyVal: string | undefined,
): string {
  const key = (headerVal?.trim() || bodyVal?.trim() || "");
  if (key.length < 3) {
    throw new HttpError(
      400,
      "IDEMPOTENCY_KEY_REQUIRED",
      "Provide an idempotencyKey in the body or Idempotency-Key header.",
    );
  }
  return key;
}

reservationsRouter.get("/", (req, res) => {
  const status =
    typeof req.query.status === "string" ? req.query.status.toUpperCase() : undefined;
  const skuId = typeof req.query.skuId === "string" ? req.query.skuId : undefined;

  const items = reservationStore.reservations.filter((r) => {
    if (status && r.status !== status) return false;
    if (skuId && r.skuId !== skuId) return false;
    return true;
  });

  res.status(200).json({
    items,
    total: items.length,
    requestId: req.requestId,
  });
});

reservationsRouter.get("/ledger", (req, res) => {
  const skuId = typeof req.query.skuId === "string" ? req.query.skuId : undefined;
  const items = skuId
    ? reservationStore.ledger.filter((e) => e.skuId === skuId)
    : reservationStore.ledger;
  res.status(200).json({
    items,
    total: items.length,
    requestId: req.requestId,
  });
});

reservationsRouter.post("/sweep", (req, res, next) => {
  try {
    const input = sweepSchema.parse(req.body ?? {});
    const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
    const result = reservationStore.sweepExpired(nowMs);
    res.status(200).json({
      ...result,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

reservationsRouter.post("/restock", (req, res, next) => {
  try {
    const input = restockSchema.parse(req.body);
    const idempotencyKey = resolveIdempotencyKey(
      req.header("idempotency-key"),
      input.idempotencyKey,
    );
    const result = reservationStore.restock({
      skuId: input.skuId,
      quantity: input.quantity,
      idempotencyKey,
      note: input.note,
    });
    res.status(result.replayed ? 200 : 201).json({
      ...result,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

reservationsRouter.get("/:id", (req, res, next) => {
  try {
    const reservation = reservationStore.reservations.find(
      (r) => r.id === req.params.id,
    );
    if (!reservation) {
      throw new HttpError(404, "NOT_FOUND", "Reservation not found.");
    }
    res.status(200).json({
      item: reservation,
      allowedNextStatuses: ALLOWED_RESERVATION_TRANSITIONS[reservation.status],
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

reservationsRouter.post("/", (req, res, next) => {
  try {
    const input = reserveSchema.parse(req.body);
    const idempotencyKey = resolveIdempotencyKey(
      req.header("idempotency-key"),
      input.idempotencyKey,
    );
    const { reservation, replayed } = reservationStore.reserve({
      skuId: input.skuId,
      quantity: input.quantity,
      ttlSeconds: input.ttlSeconds,
      orderId: input.orderId,
      idempotencyKey,
    });
    res.status(replayed ? 200 : 201).json({
      item: reservation,
      idempotentReplay: replayed,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

reservationsRouter.post("/:id/commit", (req, res, next) => {
  try {
    const input = commitOrReleaseSchema.parse(req.body ?? {});
    const idempotencyKey = resolveIdempotencyKey(
      req.header("idempotency-key"),
      input.idempotencyKey,
    );
    const { reservation, replayed } = reservationStore.commit({
      reservationId: req.params.id,
      idempotencyKey,
      orderId: input.orderId,
    });
    res.status(200).json({
      item: reservation,
      idempotentReplay: replayed,
      allowedNextStatuses: ALLOWED_RESERVATION_TRANSITIONS[reservation.status],
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

reservationsRouter.post("/:id/release", (req, res, next) => {
  try {
    const input = commitOrReleaseSchema.parse(req.body ?? {});
    const idempotencyKey = resolveIdempotencyKey(
      req.header("idempotency-key"),
      input.idempotencyKey,
    );
    const { reservation, replayed } = reservationStore.release({
      reservationId: req.params.id,
      idempotencyKey,
      reason: input.reason,
    });
    res.status(200).json({
      item: reservation,
      idempotentReplay: replayed,
      allowedNextStatuses: ALLOWED_RESERVATION_TRANSITIONS[reservation.status],
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});
