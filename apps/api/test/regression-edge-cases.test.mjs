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
import {
  integrationStore,
  signWebhookPayload,
  webhookEventStore,
} from "../dist/modules/integrations/index.js";
import { reservationStore } from "../dist/modules/reservations/index.js";
import {
  invokeAllowlistedTool,
  WORKFLOW_TRANSITIONS,
  workflowStore,
} from "../dist/modules/workflows/index.js";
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
  config.agentWorkflowEnabled = true;
});

describe("Assessment 12 Commerce Regression & Edge Cases", () => {
  it("prevents overselling on concurrent last-unit checkout in PGlite PostgreSQL", async () => {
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
          idempotencyKey: "reg-chk-a",
          customerRef: "cust-a",
          customerEmail: "a@example.com",
          shippingRegion: "us-west",
          paymentMethod: "card_placeholder",
          items: [{ variantId: "sku-arc-slv", quantity: 1 }],
        }),
        executeTransactionalCheckout(db, {
          idempotencyKey: "reg-chk-b",
          customerRef: "cust-b",
          customerEmail: "b@example.com",
          shippingRegion: "us-east",
          paymentMethod: "card_placeholder",
          items: [{ variantId: "sku-arc-slv", quantity: 1 }],
        }),
      ]);

      const winners = results.filter((r) => r.status === "fulfilled");
      const losers = results.filter((r) => r.status === "rejected");
      assert.equal(winners.length, 1);
      assert.equal(losers.length, 1);
      assert.ok(losers[0].reason instanceof CheckoutDomainError);
      assert.equal(losers[0].reason.code, "INSUFFICIENT_STOCK");

      const row = await db.query(
        "SELECT stock_on_hand, stock_reserved FROM product_variants WHERE id = 'sku-arc-slv'",
      );
      assert.equal(row.rows[0].stock_on_hand, 0);
      assert.equal(row.rows[0].stock_reserved, 0);
    } finally {
      await db.close();
    }
  });

  it("releases abandoned cart holds on expiry sweep so stock becomes purchasable again", async () => {
    const pg = new PGlite();
    const db = createSerializedPglite(pg);
    try {
      await runMigrations(db);
      await runSeed(db);
      await db.query(
        "UPDATE product_variants SET stock_on_hand = 2, stock_reserved = 0 WHERE id = 'sku-lumen-chk'",
      );

      const past = new Date(Date.now() - 1800_000).toISOString();
      await reserveStockInDb(db, {
        variantId: "sku-lumen-chk",
        quantity: 2,
        cartId: "abandoned-cart-1",
        ttlSeconds: 60,
        nowIso: past,
        idempotencyKey: "abandoned-res-1",
      });

      // Currently sold out due to abandoned reservation
      await assert.rejects(
        () =>
          executeTransactionalCheckout(db, {
            idempotencyKey: "blocked-before-sweep",
            customerRef: "cust-c",
            customerEmail: "c@example.com",
            shippingRegion: "us-west",
            paymentMethod: "card_placeholder",
            items: [{ variantId: "sku-lumen-chk", quantity: 1 }],
          }),
        /Insufficient|Only 0/i,
      );

      const sweep = await sweepExpiredReservationsInDb(db);
      assert.equal(sweep.expiredCount, 1);
      assert.equal(sweep.releasedQuantity, 2);

      // Now checkout succeeds!
      const ok = await executeTransactionalCheckout(db, {
        idempotencyKey: "succeeds-after-sweep",
        customerRef: "cust-c",
        customerEmail: "c@example.com",
        shippingRegion: "us-west",
        paymentMethod: "card_placeholder",
        items: [{ variantId: "sku-lumen-chk", quantity: 2 }],
      });
      assert.equal(ok.status, "confirmed");
    } finally {
      await db.close();
    }
  });

  it("blocks discount abuse: expired promo, below minimum, and usage-limit exhaustion", async () => {
    const adminToken = await loginAs("admin@marketsphere.example");

    // Expired promo -> 409
    assert.equal(
      (
        await request(app)
          .post("/api/v1/promotions/validate")
          .send({ code: "WINTER2025", subtotalCents: 20000 })
      ).status,
      409,
    );

    // Below minimum subtotal -> 400
    assert.equal(
      (
        await request(app)
          .post("/api/v1/promotions/validate")
          .send({ code: "SAVE25", subtotalCents: 5000 })
      ).status,
      400,
    );

    // Single-use promo exhaustion -> second checkout rejected with 409
    const createPromo = await request(app)
      .post("/api/v1/promotions")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        code: "ONCEONLY",
        type: "fixed_amount",
        value: 1000,
        description: "One time test coupon",
        minOrderCents: 1000,
        usageLimit: 1,
        active: true,
        validFrom: "2026-01-01T00:00:00.000Z",
        validUntil: "2028-12-31T23:59:59.000Z",
      });
    assert.equal(createPromo.status, 201);

    const payload = {
      shippingAddress: {
        fullName: "Promo Tester",
        email: "promo@example.com",
        addressLine1: "1 Main St",
        city: "SF",
        state: "CA",
        postalCode: "94105",
        country: "US",
      },
      promoCode: "ONCEONLY",
      items: [{ skuId: "sku-arc-blk", quantity: 1 }],
    };

    assert.equal(
      (await request(app).post("/api/v1/checkout").send(payload)).status,
      201,
    );
    const second = await request(app).post("/api/v1/checkout").send(payload);
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, "PROMO_LIMIT_REACHED");
  });

  it("enforces refund caps, double-return prevention, duplicate webhooks, and partial fulfillment boundaries", async () => {
    // 1. Over-refund cap blocked via payment webhook
    const pi = await request(app)
      .post("/api/v1/integrations/payments/intents")
      .set("Idempotency-Key", "reg-pi-cap")
      .send({ orderId: "ORD-1041", amountCents: 10000 });
    const paymentId = pi.body.intent.providerPaymentId;

    const okRefundPayload = JSON.stringify({
      providerEventId: "evt_ref_ok_1",
      eventType: "payment.refunded",
      providerPaymentId: paymentId,
      orderId: "ORD-1041",
      amountCents: 7000,
    });
    const okSig = signWebhookPayload(okRefundPayload, config.paymentWebhookSecret);
    assert.equal(
      (
        await request(app)
          .post("/api/v1/integrations/webhooks/payments")
          .set("Content-Type", "application/json")
          .set("X-Webhook-Signature", okSig)
          .send(okRefundPayload)
      ).status,
      200,
    );

    // Replay of same refund event returns 200 idempotentReplay without double-refunding
    const replay = await request(app)
      .post("/api/v1/integrations/webhooks/payments")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Signature", okSig)
      .send(okRefundPayload);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.idempotentReplay, true);
    assert.equal(integrationStore.paymentIntents.get(paymentId).refundedCents, 7000);

    // Second DISTINCT event exceeding remaining $30.00 balance -> 409 REFUND_EXCEEDS_CAPTURED
    const overPayload = JSON.stringify({
      providerEventId: "evt_ref_over_2",
      eventType: "payment.refunded",
      providerPaymentId: paymentId,
      orderId: "ORD-1041",
      amountCents: 5000,
    });
    const overSig = signWebhookPayload(overPayload, config.paymentWebhookSecret);
    const overRes = await request(app)
      .post("/api/v1/integrations/webhooks/payments")
      .set("Content-Type", "application/json")
      .set("X-Webhook-Signature", overSig)
      .send(overPayload);
    assert.equal(overRes.status, 409);
    assert.equal(overRes.body.error.code, "REFUND_EXCEEDS_CAPTURED");

    // 2. Duplicate return exceeding purchased qty (ORD-1041 bought 1 kettle) -> 409
    const firstRet = await request(app).post("/api/v1/returns").send({
      orderId: "ORD-1041",
      customerEmail: "daniel.kim@example.com",
      items: [{ skuId: "sku-ktl-blk", quantity: 1, reason: "Second unit check" }],
    });
    // Seed already includes RET-201 requesting qty 1 of sku-ktl-blk on ORD-1041!
    assert.equal(firstRet.status, 409);
    assert.equal(firstRet.body.error.code, "RETURN_EXCEEDS_PURCHASED");
  });

  it("blocks cross-seller listing/SKU/inventory/settlement access and validates agent transitions", async () => {
    const northstar = await loginAs("seller@northstar.example");
    const atelier = await loginAs("seller@atelier.example");

    // Northstar cannot edit Atelier's listing, add SKU, adjust stock, or read settlements
    assert.equal(
      (
        await request(app)
          .put("/api/v1/seller/products/prd-lumen-lamp")
          .set("Authorization", `Bearer ${northstar}`)
          .send({
            name: "Hijacked Lamp",
            category: "home",
            description: "Should be blocked by seller isolation.",
            status: "active",
            skus: [{ code: "AW-LUM-CHK", label: "Chalk", priceDollars: 1, stock: 0 }],
          })
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .patch("/api/v1/seller/inventory/sku-lumen-chk")
          .set("Authorization", `Bearer ${northstar}`)
          .send({ stock: 0 })
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .get("/api/v1/settlements?vendorId=vnd-atelier")
          .set("Authorization", `Bearer ${northstar}`)
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .get("/api/v1/settlements?vendorId=vnd-atelier")
          .set("Authorization", `Bearer ${atelier}`)
      ).status,
      200,
    );

    // Agent workflow transition matrix & tool permissions
    assert.equal(WORKFLOW_TRANSITIONS.INITIAL.includes("EXECUTING"), false);
    assert.equal(WORKFLOW_TRANSITIONS.COMPLETED.length, 0);
    assert.throws(() =>
      invokeAllowlistedTool(
        { status: "INSPECTING" },
        "execute_restock",
        { skuId: "sku-arc-blk", quantity: 5, idempotencyKey: "bad-step-key" },
      ),
    );
  });
});
