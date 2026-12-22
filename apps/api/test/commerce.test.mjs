import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import request from "supertest";
import { createApp } from "../dist/app.js";
import { config } from "../dist/config/env.js";
import { store } from "../dist/data/store.js";
import { ProviderError, setAIProviderOverride } from "../dist/modules/ai/index.js";

const app = createApp();

beforeEach(() => {
  store.reset();
  setAIProviderOverride(null);
  config.aiAssistantEnabled = true;
  config.aiProvider = "mock";
  config.aiFallbackToMock = true;
  config.aiMaxRetries = 2;
  config.aiTimeoutMs = 5000;
});

describe("Assessment 02 Commerce APIs (Supertest)", () => {
  it("supports seller onboarding with auth guards and explicit status transitions", async () => {
    const onboardRes = await request(app)
      .post("/api/v1/sellers/onboard")
      .send({
        name: "Cedar Workshop",
        contactEmail: "hello@cedar.example.com",
        businessType: "company",
        taxIdLast4: "4821",
      });
    assert.equal(onboardRes.status, 201);
    const sellerId = onboardRes.body.item.id;
    assert.equal(onboardRes.body.item.status, "pending_review");

    // Unauthenticated status update -> 401
    const unauth = await request(app)
      .patch(`/api/v1/sellers/${sellerId}/status`)
      .send({ status: "under_review" });
    assert.equal(unauth.status, 401);

    // Seller cannot approve themselves -> 403
    const forbidden = await request(app)
      .patch(`/api/v1/sellers/${sellerId}/status`)
      .set("x-actor-role", "seller")
      .set("x-vendor-id", sellerId)
      .send({ status: "verified" });
    assert.equal(forbidden.status, 403);

    // Invalid transition pending_review -> verified -> 409
    const invalid = await request(app)
      .patch(`/api/v1/sellers/${sellerId}/status`)
      .set("x-actor-role", "admin")
      .send({ status: "verified" });
    assert.equal(invalid.status, 409);
    assert.equal(invalid.body.error.code, "INVALID_STATE_TRANSITION");

    // Valid: pending_review -> under_review -> verified
    const review = await request(app)
      .patch(`/api/v1/sellers/${sellerId}/status`)
      .set("x-actor-role", "admin")
      .send({ status: "under_review" });
    assert.equal(review.status, 200);

    const verified = await request(app)
      .patch(`/api/v1/sellers/${sellerId}/status`)
      .set("x-actor-role", "admin")
      .send({ status: "verified" });
    assert.equal(verified.status, 200);
    assert.equal(verified.body.item.status, "verified");
  });

  it("paginates catalog and enforces seller vendor boundary on SKU mutations", async () => {
    const page1 = await request(app).get(
      "/api/v1/catalog/products?page=1&limit=2&sort=price_asc",
    );
    assert.equal(page1.status, 200);
    assert.equal(page1.body.items.length, 2);
    assert.equal(page1.body.pagination.page, 1);
    assert.equal(page1.body.pagination.hasNext, true);

    // Cross-vendor SKU creation -> 403
    const wrongVendor = await request(app)
      .post("/api/v1/catalog/products/prd-arc-headphones/skus")
      .set("x-actor-role", "seller")
      .set("x-vendor-id", "vnd-atelier")
      .send({
        code: "AT-BAD-01",
        label: "Wrong vendor",
        priceCents: 19900,
        stock: 5,
      });
    assert.equal(wrongVendor.status, 403);

    // Owning vendor succeeds -> 201
    const ok = await request(app)
      .post("/api/v1/catalog/products/prd-arc-headphones/skus")
      .set("x-actor-role", "seller")
      .set("x-vendor-id", "vnd-northstar")
      .send({
        code: "NS-ARC-BLU",
        label: "Midnight Blue",
        priceCents: 19500,
        stock: 10,
      });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.item.code, "NS-ARC-BLU");

    // Duplicate SKU -> 409
    const dup = await request(app)
      .post("/api/v1/catalog/products/prd-arc-headphones/skus")
      .set("x-actor-role", "seller")
      .set("x-vendor-id", "vnd-northstar")
      .send({
        code: "ns-arc-blu",
        label: "Duplicate",
        priceCents: 19500,
        stock: 1,
      });
    assert.equal(dup.status, 409);
  });

  it("handles cart -> promo -> checkout preview -> checkout and order state machine", async () => {
    const cartId = "test-cart-1";

    const addRes = await request(app)
      .post("/api/v1/cart/items")
      .set("x-cart-id", cartId)
      .send({ skuId: "sku-arc-blk", quantity: 1 });
    assert.equal(addRes.status, 200);
    assert.equal(addRes.body.cart.subtotalCents, 18900);

    const promoRes = await request(app)
      .post("/api/v1/cart/promo")
      .set("x-cart-id", cartId)
      .send({ code: "WELCOME10" });
    assert.equal(promoRes.status, 200);
    assert.equal(promoRes.body.cart.discountCents, 1890);

    const previewRes = await request(app)
      .post("/api/v1/checkout/preview")
      .set("x-cart-id", cartId)
      .send({});
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.body.promoCode, "WELCOME10");

    const checkoutRes = await request(app)
      .post("/api/v1/checkout")
      .set("x-cart-id", cartId)
      .send({
        shippingAddress: {
          fullName: "Alex Rivera",
          email: "alex@example.com",
          addressLine1: "250 Berry St",
          city: "San Francisco",
          state: "CA",
          postalCode: "94158",
          country: "US",
        },
        paymentMethod: "card_placeholder",
      });
    assert.equal(checkoutRes.status, 201);
    const orderId = checkoutRes.body.item.id;
    assert.equal(checkoutRes.body.item.discountCents, 1890);

    // Cart should now be cleared
    const cartAfter = await request(app)
      .get("/api/v1/cart")
      .set("x-cart-id", cartId);
    assert.equal(cartAfter.body.cart.items.length, 0);

    // Order state transition guards
    const invalidJump = await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set("x-actor-role", "admin")
      .send({ status: "delivered" });
    assert.equal(invalidJump.status, 409);

    const cancelOk = await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set("x-actor-role", "admin")
      .send({ status: "cancelled" });
    assert.equal(cancelOk.status, 200);
    assert.equal(cancelOk.body.item.status, "cancelled");

    // Terminal state cannot transition further
    const afterCancel = await request(app)
      .patch(`/api/v1/orders/${orderId}/status`)
      .set("x-actor-role", "admin")
      .send({ status: "packed" });
    assert.equal(afterCancel.status, 409);
  });

  it("validates promotions, returns/refunds, reviews, and seller settlements", async () => {
    // Promotion validation: expired promo -> 409
    const expired = await request(app)
      .post("/api/v1/promotions/validate")
      .send({ code: "WINTER2025", subtotalCents: 10000 });
    assert.equal(expired.status, 409);

    // Return ineligible on non-delivered order -> 409
    const badReturn = await request(app).post("/api/v1/returns").send({
      orderId: "ORD-1042",
      customerEmail: "riya.patel@example.com",
      items: [{ skuId: "sku-arc-blk", quantity: 1, reason: "Changed mind" }],
    });
    assert.equal(badReturn.status, 409);

    // Valid return on delivered order ORD-1041 + admin refund with restock
    const kettleBefore = await request(app).get(
      "/api/v1/catalog/products/prd-pour-kettle",
    );
    const stockBefore = kettleBefore.body.item.skus[0].stock;

    // Duplicate return on ORD-1041 (already has seeded RET-201 for qty 1) -> 409
    const dupRet = await request(app).post("/api/v1/returns").send({
      orderId: "ORD-1041",
      customerEmail: "daniel.kim@example.com",
      restockOnRefund: true,
      items: [{ skuId: "sku-ktl-blk", quantity: 1, reason: "Duplicate return attempt" }],
    });
    assert.equal(dupRet.status, 409);

    // Advance the seeded return RET-201 through approved -> refunded with restock
    const retId = "RET-201";

    // Invalid jump requested -> refunded
    const skipApprove = await request(app)
      .patch(`/api/v1/returns/${retId}/status`)
      .set("x-actor-role", "admin")
      .send({ status: "refunded" });
    assert.equal(skipApprove.status, 409);

    await request(app)
      .patch(`/api/v1/returns/${retId}/status`)
      .set("x-actor-role", "admin")
      .send({ status: "approved", restockOnRefund: true });

    const refunded = await request(app)
      .patch(`/api/v1/returns/${retId}/status`)
      .set("x-actor-role", "admin")
      .send({ status: "refunded", restockOnRefund: true });
    assert.equal(refunded.status, 200);
    assert.ok(refunded.body.item.refundedAt);

    const kettleAfter = await request(app).get(
      "/api/v1/catalog/products/prd-pour-kettle",
    );
    assert.equal(kettleAfter.body.item.skus[0].stock, stockBefore + 1);

    // Verified purchase review + delete boundary
    const reviewRes = await request(app)
      .post("/api/v1/reviews")
      .set("x-user-id", "usr-danny")
      .send({
        productId: "prd-pour-kettle",
        authorName: "Danny K.",
        orderId: "ORD-1041",
        rating: 5,
        title: "Clean design and fast boil",
        comment: "Very accurate temperature control for morning pour-overs.",
      });
    assert.equal(reviewRes.status, 201);
    assert.equal(reviewRes.body.item.verifiedPurchase, true);
    const reviewId = reviewRes.body.item.id;

    const delOther = await request(app)
      .delete(`/api/v1/reviews/${reviewId}`)
      .set("x-user-id", "usr-other");
    assert.equal(delOther.status, 403);

    const delOwner = await request(app)
      .delete(`/api/v1/reviews/${reviewId}`)
      .set("x-user-id", "usr-danny");
    assert.equal(delOwner.status, 200);

    // Settlements: cross-vendor read blocked -> 403
    const crossVendor = await request(app)
      .get("/api/v1/settlements?vendorId=vnd-atelier")
      .set("x-actor-role", "seller")
      .set("x-vendor-id", "vnd-northstar");
    assert.equal(crossVendor.status, 403);

    const genSet = await request(app)
      .post("/api/v1/settlements/generate")
      .set("x-actor-role", "admin")
      .send({
        vendorId: "vnd-atelier",
        periodStart: "2026-12-01T00:00:00.000Z",
        periodEnd: "2026-12-31T23:59:59.000Z",
        commissionRateBps: 1000,
      });
    assert.equal(genSet.status, 201);
    const settlementId = genSet.body.item.id;
    assert.ok(genSet.body.item.refundAdjustmentCents > 0);

    const approveSet = await request(app)
      .patch(`/api/v1/settlements/${settlementId}/status`)
      .set("x-actor-role", "admin")
      .send({ status: "approved" });
    assert.equal(approveSet.status, 200);

    const paidSet = await request(app)
      .patch(`/api/v1/settlements/${settlementId}/status`)
      .set("x-actor-role", "admin")
      .send({ status: "paid" });
    assert.equal(paidSet.status, 200);

    const revertSet = await request(app)
      .patch(`/api/v1/settlements/${settlementId}/status`)
      .set("x-actor-role", "admin")
      .send({ status: "pending" });
    assert.equal(revertSet.status, 409);
  });

  it("orchestrates AI templates with retry/fallback, metadata logs, and feature flag disable", async () => {
    const corrId = "corr-ai-check-01";
    const okRes = await request(app)
      .post("/api/v1/ai/generate")
      .set("X-Request-Id", corrId)
      .send({
        templateId: "catalog-summary",
        input: {
          productName: "Arc Wireless Headphones",
          category: "electronics",
          description: "Closed-back Bluetooth headphones with adaptive ANC.",
          priceCents: 18900,
        },
      });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.meta.correlationId, corrId);
    assert.equal(okRes.body.meta.fallbackUsed, false);
    assert.ok(Array.isArray(okRes.body.data.highlights));

    // Invalid structured input -> 400
    const badInput = await request(app)
      .post("/api/v1/ai/generate")
      .send({
        templateId: "catalog-summary",
        input: { productName: "A", category: "invalid", description: "short", priceCents: -5 },
      });
    assert.equal(badInput.status, 400);
    assert.equal(badInput.body.error.code, "VALIDATION_ERROR");

    // Transient failure triggers bounded retry then deterministic fallback
    let callCount = 0;
    setAIProviderOverride({
      name: "failing_test_provider",
      async generate() {
        callCount += 1;
        throw new ProviderError("PROVIDER_HTTP_503", "Down", { retryable: true });
      },
    });
    config.aiMaxRetries = 1;

    const fbRes = await request(app)
      .post("/api/v1/ai/generate")
      .send({
        templateId: "return-triage",
        input: {
          reason: "Item arrived with a scratch on the lid",
          itemCategory: "home",
          daysSinceDelivery: 4,
        },
      });
    assert.equal(fbRes.status, 200);
    assert.equal(callCount, 2);
    assert.equal(fbRes.body.meta.fallbackUsed, true);
    assert.equal(fbRes.body.data.category, "damage");

    // Hard failure when fallback disabled -> safe 502 without stack trace
    config.aiFallbackToMock = false;
    const hardFail = await request(app)
      .post("/api/v1/ai/generate")
      .send({
        templateId: "return-triage",
        input: {
          reason: "Item arrived with a dent on arrival",
          itemCategory: "home",
          daysSinceDelivery: 4,
        },
      });
    assert.equal(hardFail.status, 502);
    assert.equal(hardFail.body.stack, undefined);

    // Request metadata audit log (admin only) does not persist raw user text
    const logsDenied = await request(app).get("/api/v1/ai/requests");
    assert.equal(logsDenied.status, 401);

    const logsRes = await request(app)
      .get("/api/v1/ai/requests")
      .set("x-actor-role", "admin");
    assert.equal(logsRes.status, 200);
    assert.equal(logsRes.body.items.length, 3);
    assert.equal(JSON.stringify(logsRes.body.items).includes("scratch on the lid"), false);

    // Disabling AI feature flag returns 503 while core API stays healthy
    config.aiAssistantEnabled = false;
    const disabledAi = await request(app)
      .post("/api/v1/ai/generate")
      .send({
        templateId: "return-triage",
        input: {
          reason: "Wrong size delivered",
          itemCategory: "apparel",
          daysSinceDelivery: 2,
        },
      });
    assert.equal(disabledAi.status, 503);
    assert.equal(disabledAi.body.error.code, "AI_DISABLED");

    const catalogStillOk = await request(app).get("/api/v1/catalog/products");
    assert.equal(catalogStillOk.status, 200);
  });
});
