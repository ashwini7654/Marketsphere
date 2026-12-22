import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import request from "supertest";
import { createApp } from "../dist/app.js";
import { config } from "../dist/config/env.js";
import { store } from "../dist/data/store.js";
import {
  CheckoutDomainError,
  executeTransactionalCheckout,
  reserveStockInDb,
  runMigrations,
  runSeed,
  sweepExpiredReservationsInDb,
} from "../dist/db/index.js";
import { ProviderError, setAIProviderOverride } from "../dist/modules/ai/index.js";
import {
  integrationStore,
  signWebhookPayload,
  webhookEventStore,
} from "../dist/modules/integrations/index.js";
import { mcpStore, resetMcpStore } from "../dist/modules/mcp/index.js";
import { reservationStore } from "../dist/modules/reservations/index.js";
import { workflowStore } from "../dist/modules/workflows/index.js";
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

function createSerializedPglite(pg) {
  let txChain = Promise.resolve();
  return {
    async query(text, params) {
      const res = await pg.query(text, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async exec(sql) {
      return pg.exec(sql);
    },
    withTransaction(fn) {
      const run = async () => {
        await pg.exec("BEGIN");
        try {
          const result = await fn({
            async query(text, params) {
              const res = await pg.query(text, params);
              return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
            },
            async exec(sql) {
              return pg.exec(sql);
            },
          });
          await pg.exec("COMMIT");
          return result;
        } catch (err) {
          await pg.exec("ROLLBACK");
          throw err;
        }
      };
      const next = txChain.then(run, run);
      txChain = next.catch(() => undefined);
      return next;
    },
    async close() {
      await pg.close();
    },
  };
}

beforeEach(() => {
  store.reset();
  tokenStore.reset();
  integrationStore.reset();
  webhookEventStore.reset();
  reservationStore.reset();
  workflowStore.reset();
  resetMcpStore();
  setAIProviderOverride(null);
  config.aiEnabled = true;
  config.aiAssistantEnabled = true;
  config.agentWorkflowEnabled = true;
  config.aiFallbackToMock = true;
  config.aiMaxRetries = 1;
});

describe("Assessment 15 Marketplace Incident Simulation Drills", () => {
  it("INC-01: prevents last-unit overselling under concurrent checkout", async () => {
    const pg = new PGlite();
    const db = createSerializedPglite(pg);
    try {
      await runMigrations(db);
      await runSeed(db);
      await db.query(
        "UPDATE product_variants SET stock_on_hand = 1, stock_reserved = 0 WHERE id = 'sku-arc-slv'",
      );

      const results = await Promise.allSettled([
        executeTransactionalCheckout(db, {
          idempotencyKey: "inc01-buyer-a",
          customerRef: "cust-inc-a",
          customerEmail: "inc-a@example.com",
          shippingRegion: "us-west",
          paymentMethod: "card_placeholder",
          items: [{ variantId: "sku-arc-slv", quantity: 1 }],
        }),
        executeTransactionalCheckout(db, {
          idempotencyKey: "inc01-buyer-b",
          customerRef: "cust-inc-b",
          customerEmail: "inc-b@example.com",
          shippingRegion: "us-east",
          paymentMethod: "card_placeholder",
          items: [{ variantId: "sku-arc-slv", quantity: 1 }],
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
      assert.ok(rejected[0].reason instanceof CheckoutDomainError);
      assert.equal(rejected[0].reason.code, "INSUFFICIENT_STOCK");
    } finally {
      await db.close();
    }
  });

  it("INC-02: restores stale stock cleanly when expired reservations are swept", async () => {
    const pg = new PGlite();
    const db = createSerializedPglite(pg);
    try {
      await runMigrations(db);
      await runSeed(db);
      await db.query(
        "UPDATE product_variants SET stock_on_hand = 2, stock_reserved = 0 WHERE id = 'sku-arc-blk'",
      );

      await reserveStockInDb(db, {
        variantId: "sku-arc-blk",
        quantity: 2,
        ttlSeconds: 60,
        idempotencyKey: "inc02-stale-res",
      });

      // Backdate expiry to simulate an abandoned cart hold.
      await db.query(
        "UPDATE stock_reservations SET expires_at = NOW() - INTERVAL '5 minutes' WHERE idempotency_key = 'inc02-stale-res'",
      );

      const swept = await sweepExpiredReservationsInDb(db);
      assert.equal(swept.expiredCount, 1);

      const check = await db.query(
        "SELECT stock_on_hand, stock_reserved FROM product_variants WHERE id = 'sku-arc-blk'",
      );
      assert.equal(Number(check.rows[0].stock_on_hand), 2);
      assert.equal(Number(check.rows[0].stock_reserved), 0);
    } finally {
      await db.close();
    }
  });

  it("INC-03 & INC-06: prevents payment/order mismatch and blocks duplicate or over-refunds", async () => {
    const intentRes = await request(app)
      .post("/api/v1/integrations/payments/intents")
      .set("Idempotency-Key", "inc03-pi-1042")
      .send({ orderId: "ORD-1042", amountCents: 10000 });
    assert.equal(intentRes.status, 201);
    const providerPaymentId = intentRes.body.intent.providerPaymentId;

    // Duplicate payment webhook never mutates order totals or creates duplicate state.
    const capPayload = JSON.stringify({
      providerEventId: "evt_inc03_cap_1",
      eventType: "payment.succeeded",
      providerPaymentId,
      orderId: "ORD-1042",
      amountCents: 10000,
    });
    const capSig = signWebhookPayload(capPayload, config.paymentWebhookSecret);
    const cap1 = await request(app)
      .post("/api/v1/integrations/webhooks/payments")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Signature", capSig)
      .send(capPayload);
    assert.equal(cap1.status, 200);
    assert.equal(cap1.body.idempotentReplay, false);

    const capReplay = await request(app)
      .post("/api/v1/integrations/webhooks/payments")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Signature", capSig)
      .send(capPayload);
    assert.equal(capReplay.status, 200);
    assert.equal(capReplay.body.idempotentReplay, true);

    // INC-06a: Refund 6000 cents once; replay is idempotent (no double-refund).
    const refPayload1 = JSON.stringify({
      providerEventId: "evt_inc06_ref_1",
      eventType: "payment.refunded",
      providerPaymentId,
      orderId: "ORD-1042",
      amountCents: 6000,
    });
    const refSig1 = signWebhookPayload(refPayload1, config.paymentWebhookSecret);
    const r1 = await request(app)
      .post("/api/v1/integrations/webhooks/payments")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Signature", refSig1)
      .send(refPayload1);
    assert.equal(r1.status, 200);
    assert.equal(r1.body.idempotentReplay, false);

    const r1Replay = await request(app)
      .post("/api/v1/integrations/webhooks/payments")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Signature", refSig1)
      .send(refPayload1);
    assert.equal(r1Replay.status, 200);
    assert.equal(r1Replay.body.idempotentReplay, true);
    assert.equal(
      integrationStore.paymentIntents.get(providerPaymentId).refundedCents,
      6000,
    );

    // INC-06b: Distinct refund exceeding remaining 4000 cents is blocked with 409 REFUND_EXCEEDS_CAPTURED.
    const overRefPayload = JSON.stringify({
      providerEventId: "evt_inc06_ref_over",
      eventType: "payment.refunded",
      providerPaymentId,
      orderId: "ORD-1042",
      amountCents: 5000,
    });
    const overSig = signWebhookPayload(overRefPayload, config.paymentWebhookSecret);
    const overRes = await request(app)
      .post("/api/v1/integrations/webhooks/payments")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Signature", overSig)
      .send(overRefPayload);
    assert.equal(overRes.status, 409);
    assert.equal(overRes.body.error.code, "REFUND_EXCEEDS_CAPTURED");
    assert.equal(
      integrationStore.paymentIntents.get(providerPaymentId).refundedCents,
      6000,
    );
  });

  it("INC-04: enforces bounded catalog pagination and verifies catalog filter indexes in PostgreSQL", async () => {
    const unbounded = await request(app).get("/api/v1/catalog/products?page=1&limit=500");
    assert.equal(unbounded.status, 400);

    const bounded = await request(app).get("/api/v1/catalog/products?page=1&limit=20&q=arc");
    assert.equal(bounded.status, 200);
    assert.equal(bounded.body.pagination.limit, 20);

    const pg = new PGlite();
    const db = createSerializedPglite(pg);
    try {
      await runMigrations(db);
      const indexes = await db.query(
        "SELECT indexname FROM pg_indexes WHERE tablename IN ('products', 'product_variants', 'stock_reservations')",
      );
      const names = new Set(indexes.rows.map((r) => r.indexname));
      assert.ok(names.has("idx_products_catalog_filter"));
      assert.ok(names.has("idx_variants_product_price"));
      assert.ok(names.has("idx_stock_reservations_active_expiry"));
    } finally {
      await db.close();
    }
  });

  it("INC-05: rejects tampered shipping callbacks and deduplicates valid retries", async () => {
    const shipRes = await request(app)
      .post("/api/v1/integrations/shipping/shipments")
      .set("Idempotency-Key", "inc05-shp-1042")
      .send({ orderId: "ORD-1042", carrier: "MarketShip", serviceLevel: "express" });
    assert.equal(shipRes.status, 201);
    const trackingNumber = shipRes.body.shipment.trackingNumber;

    const payload = JSON.stringify({
      providerEventId: "evt_inc05_ship_retry",
      eventType: "shipment.delivered",
      trackingNumber,
      orderId: "ORD-1042",
      location: "Austin, TX",
    });

    const tampered = await request(app)
      .post("/api/v1/integrations/webhooks/shipping")
      .set("Content-Type", "application/json")
      .set("X-Shipping-Signature", "f".repeat(64))
      .send(payload);
    assert.equal(tampered.status, 401);
    assert.equal(tampered.body.error.code, "INVALID_WEBHOOK_SIGNATURE");

    const validSig = signWebhookPayload(payload, config.shippingWebhookSecret);
    const first = await request(app)
      .post("/api/v1/integrations/webhooks/shipping")
      .set("Content-Type", "application/json")
      .set("X-Shipping-Signature", validSig)
      .send(payload);
    assert.equal(first.status, 200);
    assert.equal(first.body.idempotentReplay, false);

    const replay = await request(app)
      .post("/api/v1/integrations/webhooks/shipping")
      .set("Content-Type", "application/json")
      .set("X-Shipping-Signature", validSig)
      .send(payload);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.idempotentReplay, true);
  });

  it("INC-07: falls back cleanly on AI provider outage and preserves core commerce during kill-switch containment", async () => {
    setAIProviderOverride({
      name: "openai_compatible",
      async generate() {
        throw new ProviderError("PROVIDER_TIMEOUT", "Simulated upstream outage", {
          retryable: true,
          statusCode: 504,
        });
      },
    });

    const fallbackRes = await request(app)
      .post("/api/v1/ai/generate")
      .send({
        templateId: "catalog-summary",
        input: {
          productName: "Arc Wireless Headphones",
          category: "electronics",
          description: "Adaptive noise cancelling headphones with 30h battery.",
          priceCents: 24900,
        },
      });
    assert.equal(fallbackRes.status, 200);
    assert.equal(fallbackRes.body.meta.fallbackUsed, true);
    assert.equal(fallbackRes.body.meta.provider, "mock");

    const metricsAfterFallback = await request(app).get("/metrics");
    assert.equal(metricsAfterFallback.status, 200);
    assert.match(metricsAfterFallback.text, /marketsphere_ai_fallback_total [1-9]\d*/);

    // Containment: flip master AI kill switch off; core commerce stays healthy.
    config.aiEnabled = false;
    const disabledRes = await request(app)
      .post("/api/v1/ai/generate")
      .send({
        templateId: "catalog-summary",
        input: {
          productName: "Arc Wireless Headphones",
          category: "electronics",
          description: "Adaptive noise cancelling headphones with 30h battery.",
          priceCents: 24900,
        },
      });
    assert.equal(disabledRes.status, 503);
    assert.equal(disabledRes.body.error.code, "AI_DISABLED");

    const catalogRes = await request(app).get("/api/v1/catalog/products?page=1&limit=5");
    assert.equal(catalogRes.status, 200);
  });

  it("INC-08: blocks unsafe and unapproved MCP tool calls with correlation IDs and audit trails", async () => {
    const adminToken = await loginAs("admin@marketsphere.example");
    const customerToken = await loginAs("riya.patel@example.com");

    // 1. Write tool without explicitApproval is blocked and audited.
    const unapproved = await request(app)
      .post("/api/v1/mcp/invoke")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        toolName: "trigger_refund_draft",
        args: { orderId: "ORD-1041", amountCents: 2500, reason: "Automated test refund" },
        explicitApproval: false,
        idempotencyKey: "inc08-unapproved",
      });
    assert.equal(unapproved.status, 400);
    assert.equal(unapproved.body.error.code, "APPROVAL_REQUIRED");
    assert.ok(unapproved.body.requestId);

    // 2. Customer role attempting admin/support write tool is blocked with 403 and audited.
    const unauthorized = await request(app)
      .post("/api/v1/mcp/invoke")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        toolName: "trigger_refund_draft",
        args: { orderId: "ORD-1041", amountCents: 2500, reason: "Unauthorized attempt" },
        explicitApproval: true,
        idempotencyKey: "inc08-unauth",
      });
    assert.equal(unauthorized.status, 403);
    assert.ok(unauthorized.body.requestId);

    // 3. Verify audit events persisted with correlation IDs.
    const auditRes = await request(app)
      .get("/api/v1/mcp/audit")
      .set("Authorization", `Bearer ${adminToken}`);
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.body.items.length >= 2);
    assert.ok(
      auditRes.body.items.every((e) => e.outcome === "denied" && Boolean(e.correlationId)),
    );

    // 4. Runaway workflow iteration count escalates cleanly instead of looping.
    const wfRes = await request(app)
      .post("/api/v1/workflows/resolutions")
      .send({
        issueType: "low_stock_restock",
        skuId: "sku-arc-blk",
        requestedQuantity: 5,
        reason: "Force escalation via tight step bound",
        maxSteps: 1,
      });
    assert.equal(wfRes.status, 201);
    assert.equal(wfRes.body.workflow.status, "ESCALATED");
  });
});
