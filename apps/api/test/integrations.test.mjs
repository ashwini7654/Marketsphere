import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import request from "supertest";
import { createApp } from "../dist/app.js";
import { config } from "../dist/config/env.js";
import { store } from "../dist/data/store.js";
import {
  integrationStore,
  signWebhookPayload,
  TransientIntegrationError,
  webhookEventStore,
  withRetryAndTimeout,
} from "../dist/modules/integrations/index.js";
import { mcpStore, resetMcpStore } from "../dist/modules/mcp/index.js";
import { tokenStore } from "../dist/security/tokens.js";

const app = createApp();
const DEMO_PASSWORD = process.env.DEMO_USER_PASSWORD || "MarketSphere!Dev2026";

async function loginAs(email) {
  const res = await request(app)
    .post("/api/v1/auth/login")
    .send({ email, password: DEMO_PASSWORD });
  assert.equal(res.status, 200);
  return res.body.accessToken;
}

beforeEach(() => {
  store.reset();
  tokenStore.reset();
  integrationStore.reset();
  webhookEventStore.reset();
  resetMcpStore();
});

describe("Assessment 08 Third-Party Integrations & MCP (Supertest)", () => {
  it("verifies HMAC webhook signatures and deduplicates replayed payment & shipping events", async () => {
    // 1. Create idempotent payment intent
    const pi1 = await request(app)
      .post("/api/v1/integrations/payments/intents")
      .set("Idempotency-Key", "pi-key-1042")
      .send({ orderId: "ORD-1042", amountCents: 30564 });
    assert.equal(pi1.status, 201);
    const providerPaymentId = pi1.body.intent.providerPaymentId;

    const piReplay = await request(app)
      .post("/api/v1/integrations/payments/intents")
      .set("Idempotency-Key", "pi-key-1042")
      .send({ orderId: "ORD-1042", amountCents: 30564 });
    assert.equal(piReplay.status, 200);
    assert.equal(piReplay.body.idempotentReplay, true);
    assert.equal(piReplay.body.intent.providerPaymentId, providerPaymentId);

    // 2. Payment webhook: tampered signature rejected with 401
    const payPayload = JSON.stringify({
      providerEventId: "evt_pay_001",
      eventType: "payment.refunded",
      providerPaymentId,
      orderId: "ORD-1042",
      amountCents: 5000,
    });
    const badSig = await request(app)
      .post("/api/v1/integrations/webhooks/payments")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Signature", "0".repeat(64))
      .send(payPayload);
    assert.equal(badSig.status, 401);
    assert.equal(badSig.body.error.code, "INVALID_WEBHOOK_SIGNATURE");

    // Valid signature accepted and applied once
    const validPaySig = signWebhookPayload(
      payPayload,
      config.paymentWebhookSecret,
    );
    const okPay = await request(app)
      .post("/api/v1/integrations/webhooks/payments")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Signature", `sha256=${validPaySig}`)
      .send(payPayload);
    assert.equal(okPay.status, 200);
    assert.equal(okPay.body.idempotentReplay, false);
    assert.equal(
      integrationStore.paymentIntents.get(providerPaymentId).refundedCents,
      5000,
    );

    // Replay MUST return 200 idempotentReplay: true and NOT double-refund!
    const replayPay = await request(app)
      .post("/api/v1/integrations/webhooks/payments")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Signature", validPaySig)
      .send(payPayload);
    assert.equal(replayPay.status, 200);
    assert.equal(replayPay.body.idempotentReplay, true);
    assert.equal(
      integrationStore.paymentIntents.get(providerPaymentId).refundedCents,
      5000,
    );

    // 3. Shipping shipment + signed webhook + replay protection
    const shipRes = await request(app)
      .post("/api/v1/integrations/shipping/shipments")
      .set("Idempotency-Key", "shp-key-1042")
      .send({ orderId: "ORD-1042", carrier: "MarketShip", serviceLevel: "express" });
    assert.equal(shipRes.status, 201);
    const trackingNumber = shipRes.body.shipment.trackingNumber;

    const shipPayload = JSON.stringify({
      providerEventId: "evt_ship_001",
      eventType: "shipment.delivered",
      trackingNumber,
      orderId: "ORD-1042",
      location: "San Francisco, CA",
    });
    const shipSig = signWebhookPayload(shipPayload, config.shippingWebhookSecret);

    const shipHook1 = await request(app)
      .post("/api/v1/integrations/webhooks/shipping")
      .set("Content-Type", "application/json")
      .set("X-Shipping-Signature", shipSig)
      .send(shipPayload);
    assert.equal(shipHook1.status, 200);
    assert.equal(shipHook1.body.idempotentReplay, false);
    assert.equal(integrationStore.shipments.get(trackingNumber).status, "delivered");

    const shipHook2 = await request(app)
      .post("/api/v1/integrations/webhooks/shipping")
      .set("Content-Type", "application/json")
      .set("X-Shipping-Signature", shipSig)
      .send(shipPayload);
    assert.equal(shipHook2.status, 200);
    assert.equal(shipHook2.body.idempotentReplay, true);
    assert.equal(integrationStore.shipments.get(trackingNumber).events.length, 2);
  });

  it("retries transient adapter failures, enforces timeouts, redacts email PII, and validates storage keys", async () => {
    // Email adapter retry on transient failure + PII redaction
    let emailAttempts = 0;
    integrationStore.emailSenderOverride = async () => {
      emailAttempts += 1;
      if (emailAttempts === 1) {
        throw new TransientIntegrationError("email", "SMTP 429 throttled");
      }
    };

    const emailRes = await request(app)
      .post("/api/v1/integrations/email/send")
      .send({
        to: "buyer@example.com",
        template: "order_confirmed",
        orderId: "ORD-1042",
        summary: "Confirmed for buyer@example.com phone 555-234-5678",
      });
    assert.equal(emailRes.status, 202);
    assert.equal(emailRes.body.delivery.attempts, 2);
    assert.equal(emailRes.body.delivery.recipientRedacted, "[REDACTED_EMAIL]");
    assert.ok(!emailRes.body.delivery.summaryRedacted.includes("555-234-5678"));

    // Timeout enforcement test on resilience helper
    await assert.rejects(
      () =>
        withRetryAndTimeout(
          () => new Promise((resolve) => setTimeout(resolve, 250)),
          { timeoutMs: 30, maxRetries: 0, baseBackoffMs: 5 },
        ),
      /timed out/i,
    );

    // Object storage path traversal rejection & valid PDF storage
    const putOk = await request(app)
      .post("/api/v1/integrations/storage/objects")
      .send({
        ownerScope: "vnd-northstar",
        filename: "invoice-1042.pdf",
        mimeType: "application/pdf",
        contentBase64: Buffer.from("%PDF-1.4 sandbox").toString("base64"),
      });
    assert.equal(putOk.status, 201);
    const key = putOk.body.object.storageKey;

    const getOk = await request(app).get(
      `/api/v1/integrations/storage/objects?key=${encodeURIComponent(key)}`,
    );
    assert.equal(getOk.status, 200);

    const traversal = await request(app).get(
      "/api/v1/integrations/storage/objects?key=objects/../secret.env",
    );
    assert.equal(traversal.status, 400);
    assert.equal(traversal.body.error.code, "INVALID_STORAGE_KEY");
  });

  it("enforces MCP read/write separation, arg safety, approval gating, idempotency, compensation, and audit logging", async () => {
    const riyaToken = await loginAs("riya.patel@example.com");
    const supportToken = await loginAs("support@marketsphere.example");
    const adminToken = await loginAs("admin@marketsphere.example");

    // Read-only tool succeeds for owning customer, denied for another customer's order
    const ownOrder = await request(app)
      .post("/api/v1/mcp/invoke")
      .set("Authorization", `Bearer ${riyaToken}`)
      .send({ toolName: "get_order_status", args: { orderId: "ORD-1042" } });
    assert.equal(ownOrder.status, 200);
    assert.equal(ownOrder.body.output.orderId, "ORD-1042");

    const otherOrder = await request(app)
      .post("/api/v1/mcp/invoke")
      .set("Authorization", `Bearer ${riyaToken}`)
      .send({ toolName: "get_order_status", args: { orderId: "ORD-1041" } });
    assert.equal(otherOrder.status, 403);

    // Unsafe SQL / URL / shell args blocked
    const sqlAttempt = await request(app)
      .post("/api/v1/mcp/invoke")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        toolName: "get_order_status",
        args: { orderId: "ORD-1042; DROP TABLE orders;--" },
      });
    assert.equal(sqlAttempt.status, 400);
    assert.equal(sqlAttempt.body.error.code, "UNSAFE_TOOL_ARGUMENT");

    const urlAttempt = await request(app)
      .post("/api/v1/mcp/invoke")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        toolName: "trigger_refund_draft",
        explicitApproval: true,
        idempotencyKey: "url-bad-1",
        args: {
          orderId: "ORD-1041",
          amountCents: 1000,
          reason: "Fetch https://evil.example/payload",
        },
      });
    assert.equal(urlAttempt.status, 400);
    assert.equal(urlAttempt.body.error.code, "UNSAFE_TOOL_ARGUMENT");

    // Role separation: customer cannot invoke trigger_refund_draft
    const custWrite = await request(app)
      .post("/api/v1/mcp/invoke")
      .set("Authorization", `Bearer ${riyaToken}`)
      .send({
        toolName: "trigger_refund_draft",
        explicitApproval: true,
        idempotencyKey: "cust-bad-1",
        args: { orderId: "ORD-1042", amountCents: 500, reason: "Unauthorized attempt" },
      });
    assert.equal(custWrite.status, 403);

    // Write tool without explicitApproval -> 400 APPROVAL_REQUIRED
    const noApproval = await request(app)
      .post("/api/v1/mcp/invoke")
      .set("Authorization", `Bearer ${supportToken}`)
      .send({
        toolName: "trigger_refund_draft",
        idempotencyKey: "rf-draft-1",
        args: { orderId: "ORD-1041", amountCents: 2500, reason: "Damaged box lid" },
      });
    assert.equal(noApproval.status, 400);
    assert.equal(noApproval.body.error.code, "APPROVAL_REQUIRED");

    // Approved write tool succeeds and replays idempotently
    const draft1 = await request(app)
      .post("/api/v1/mcp/invoke")
      .set("Authorization", `Bearer ${supportToken}`)
      .send({
        toolName: "trigger_refund_draft",
        explicitApproval: true,
        idempotencyKey: "rf-draft-1",
        args: { orderId: "ORD-1041", amountCents: 2500, reason: "Damaged box lid" },
      });
    assert.equal(draft1.status, 200);
    assert.equal(draft1.body.idempotentReplay, false);

    const draft2 = await request(app)
      .post("/api/v1/mcp/invoke")
      .set("Authorization", `Bearer ${supportToken}`)
      .send({
        toolName: "trigger_refund_draft",
        explicitApproval: true,
        idempotencyKey: "rf-draft-1",
        args: { orderId: "ORD-1041", amountCents: 2500, reason: "Damaged box lid" },
      });
    assert.equal(draft2.status, 200);
    assert.equal(draft2.body.idempotentReplay, true);
    assert.equal(draft2.body.output.draftId, draft1.body.output.draftId);

    // Compensating rollback when post-write step fails
    const retCountBefore = store.returns.length;
    const compensated = await request(app)
      .post("/api/v1/mcp/invoke")
      .set("Authorization", `Bearer ${supportToken}`)
      .send({
        toolName: "create_return_request",
        explicitApproval: true,
        idempotencyKey: "ret-comp-1",
        args: {
          orderId: "ORD-1041",
          skuId: "sku-ktl-blk",
          quantity: 1,
          reason: "Simulated post-write failure test",
          simulatePostWriteFailure: true,
        },
      });
    assert.equal(compensated.status, 500);
    assert.equal(compensated.body.error.code, "TOOL_COMPENSATED");
    assert.equal(store.returns.length, retCountBefore);

    // Audit log (admin only) captures succeeded, replayed, denied, and compensated events
    assert.equal(
      (
        await request(app)
          .get("/api/v1/mcp/audit")
          .set("Authorization", `Bearer ${supportToken}`)
      ).status,
      403,
    );
    const audit = await request(app)
      .get("/api/v1/mcp/audit")
      .set("Authorization", `Bearer ${adminToken}`);
    assert.equal(audit.status, 200);
    const outcomes = new Set(audit.body.items.map((e) => e.outcome));
    assert.ok(outcomes.has("succeeded"));
    assert.ok(outcomes.has("replayed"));
    assert.ok(outcomes.has("denied"));
    assert.ok(outcomes.has("compensated"));
    assert.ok(mcpStore.auditLogs.length >= 6);
  });
});
