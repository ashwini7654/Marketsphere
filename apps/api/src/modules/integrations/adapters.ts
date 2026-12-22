import { randomUUID } from "node:crypto";
import path from "node:path";
import { config } from "../../config/env";
import { HttpError } from "../../middleware/errorHandler";
import { redactSensitiveData } from "../../security/aiSecurity";
import { sanitizeFilename } from "../uploads";
import { withRetryAndTimeout } from "./resilience";

// ── Payment Provider Sandbox ──────────────────────────────────────────────────
export interface PaymentIntentRecord {
  providerPaymentId: string;
  orderId: string;
  amountCents: number;
  currency: string;
  status: "requires_confirmation" | "succeeded" | "refunded" | "failed";
  idempotencyKey: string;
  refundedCents: number;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentProviderAdapter {
  createPaymentIntent(input: {
    orderId: string;
    amountCents: number;
    currency?: string;
    idempotencyKey: string;
  }): Promise<PaymentIntentRecord>;
}

// ── Shipping Provider Sandbox ─────────────────────────────────────────────────
export interface ShipmentRecord {
  shipmentId: string;
  orderId: string;
  carrier: string;
  serviceLevel: string;
  trackingNumber: string;
  labelRef: string;
  status: "label_created" | "in_transit" | "delivered" | "exception";
  idempotencyKey: string;
  events: Array<{ status: string; location: string; at: string }>;
  createdAt: string;
  updatedAt: string;
}

// ── Email Notification Adapter ────────────────────────────────────────────────
export interface EmailDeliveryLog {
  id: string;
  template: "order_confirmed" | "order_shipped" | "refund_processed";
  recipientRedacted: string;
  orderId: string;
  summaryRedacted: string;
  attempts: number;
  sentAt: string;
}

export interface EmailProviderAdapter {
  send(input: {
    to: string;
    template: EmailDeliveryLog["template"];
    orderId: string;
    summary: string;
  }): Promise<EmailDeliveryLog>;
}

// ── Object Storage Adapter ────────────────────────────────────────────────────
export interface StoredObjectMeta {
  storageKey: string;
  ownerScope: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
}

const ALLOWED_STORAGE_MIMES = new Map<string, string[]>([
  [".png", ["image/png"]],
  [".jpg", ["image/jpeg"]],
  [".jpeg", ["image/jpeg"]],
  [".webp", ["image/webp"]],
  [".pdf", ["application/pdf"]],
]);

class IntegrationSandboxStore {
  paymentIntents = new Map<string, PaymentIntentRecord>(); // by providerPaymentId
  paymentByIdemKey = new Map<string, string>();
  shipments = new Map<string, ShipmentRecord>(); // by trackingNumber
  shipmentByIdemKey = new Map<string, string>();
  emailLogs: EmailDeliveryLog[] = [];
  objects = new Map<string, StoredObjectMeta>();

  emailSenderOverride:
    | ((input: {
        to: string;
        template: EmailDeliveryLog["template"];
        orderId: string;
        summary: string;
      }) => Promise<void>)
    | null = null;

  reset(): void {
    this.paymentIntents.clear();
    this.paymentByIdemKey.clear();
    this.shipments.clear();
    this.shipmentByIdemKey.clear();
    this.emailLogs = [];
    this.objects.clear();
    this.emailSenderOverride = null;
  }

  async createPaymentIntent(input: {
    orderId: string;
    amountCents: number;
    currency?: string;
    idempotencyKey: string;
  }): Promise<{ intent: PaymentIntentRecord; replayed: boolean }> {
    const existingId = this.paymentByIdemKey.get(input.idempotencyKey);
    if (existingId) {
      const existing = this.paymentIntents.get(existingId);
      if (existing) return { intent: existing, replayed: true };
    }

    const now = new Date().toISOString();
    const providerPaymentId = `pi_${randomUUID().slice(0, 12)}`;
    const intent: PaymentIntentRecord = {
      providerPaymentId,
      orderId: input.orderId,
      amountCents: input.amountCents,
      currency: (input.currency ?? "USD").toUpperCase(),
      status: "requires_confirmation",
      idempotencyKey: input.idempotencyKey,
      refundedCents: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.paymentIntents.set(providerPaymentId, intent);
    this.paymentByIdemKey.set(input.idempotencyKey, providerPaymentId);
    return { intent, replayed: false };
  }

  async createShipment(input: {
    orderId: string;
    carrier: string;
    serviceLevel: string;
    idempotencyKey: string;
  }): Promise<{ shipment: ShipmentRecord; replayed: boolean }> {
    const existingTracking = this.shipmentByIdemKey.get(input.idempotencyKey);
    if (existingTracking) {
      const existing = this.shipments.get(existingTracking);
      if (existing) return { shipment: existing, replayed: true };
    }

    const now = new Date().toISOString();
    const shipmentId = `shp_${randomUUID().slice(0, 10)}`;
    const trackingNumber = `MS-${randomUUID().slice(0, 8).toUpperCase()}`;
    const shipment: ShipmentRecord = {
      shipmentId,
      orderId: input.orderId,
      carrier: input.carrier,
      serviceLevel: input.serviceLevel,
      trackingNumber,
      labelRef: `labels/${shipmentId}.pdf`,
      status: "label_created",
      idempotencyKey: input.idempotencyKey,
      events: [{ status: "label_created", location: "Origin Hub", at: now }],
      createdAt: now,
      updatedAt: now,
    };
    this.shipments.set(trackingNumber, shipment);
    this.shipmentByIdemKey.set(input.idempotencyKey, trackingNumber);
    return { shipment, replayed: false };
  }

  async sendEmail(input: {
    to: string;
    template: EmailDeliveryLog["template"];
    orderId: string;
    summary: string;
  }): Promise<EmailDeliveryLog> {
    const sender = this.emailSenderOverride;
    const { attempts } = await withRetryAndTimeout(
      async () => {
        if (sender) {
          await sender(input);
        }
      },
      {
        timeoutMs: config.integrationTimeoutMs,
        maxRetries: config.integrationMaxRetries,
        baseBackoffMs: config.integrationBaseBackoffMs,
      },
    );

    const log: EmailDeliveryLog = {
      id: `eml-${randomUUID().slice(0, 8)}`,
      template: input.template,
      // Always redact PII in persisted notification logs.
      recipientRedacted: redactSensitiveData(input.to).redacted,
      orderId: input.orderId,
      summaryRedacted: redactSensitiveData(input.summary).redacted,
      attempts,
      sentAt: new Date().toISOString(),
    };
    this.emailLogs.unshift(log);
    return log;
  }

  putObject(input: {
    ownerScope: string;
    filename: string;
    mimeType: string;
    contentBase64: string;
  }): StoredObjectMeta {
    const safeName = sanitizeFilename(input.filename);
    const ext = path.extname(safeName).toLowerCase();
    const allowedMimes = ALLOWED_STORAGE_MIMES.get(ext);
    if (!allowedMimes || !allowedMimes.includes(input.mimeType.toLowerCase())) {
      throw new HttpError(
        400,
        "UNSUPPORTED_OBJECT_TYPE",
        "Allowed object types: PNG, JPEG, WEBP, PDF with matching MIME type.",
      );
    }

    const buf = Buffer.from(input.contentBase64, "base64");
    if (buf.length === 0) {
      throw new HttpError(400, "EMPTY_FILE", "File content cannot be empty.");
    }
    if (buf.length > config.maxUploadBytes) {
      throw new HttpError(
        413,
        "FILE_TOO_LARGE",
        `Object exceeds maximum size of ${config.maxUploadBytes} bytes.`,
      );
    }

    const safeScope = input.ownerScope.replace(/[^a-z0-9_-]/gi, "") || "shared";
    const storageKey = `objects/${safeScope}/${randomUUID().slice(0, 8)}-${safeName}`;
    const meta: StoredObjectMeta = {
      storageKey,
      ownerScope: safeScope,
      filename: safeName,
      mimeType: input.mimeType.toLowerCase(),
      sizeBytes: buf.length,
      uploadedAt: new Date().toISOString(),
    };
    this.objects.set(storageKey, meta);
    return meta;
  }

  getObjectMetadata(storageKey: string): StoredObjectMeta {
    if (
      storageKey.includes("..") ||
      storageKey.includes("\\") ||
      storageKey.startsWith("/") ||
      !storageKey.startsWith("objects/")
    ) {
      throw new HttpError(400, "INVALID_STORAGE_KEY", "Invalid storage key.");
    }
    const found = this.objects.get(storageKey);
    if (!found) {
      throw new HttpError(404, "NOT_FOUND", "Stored object not found.");
    }
    return found;
  }
}

export const integrationStore = new IntegrationSandboxStore();
