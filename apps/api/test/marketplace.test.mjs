import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createApp } from "../dist/app.js";
import { config } from "../dist/config/env.js";
import { store } from "../dist/data/store.js";

let server;
let baseUrl;

before(async () => {
  const app = createApp();
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

beforeEach(() => {
  store.reset();
  config.aiAssistantEnabled = true;
});

after(async () => {
  await new Promise((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())),
  );
});

describe("apps/api Assessment 01 marketplace routes", () => {
  it("filters catalog products by category and maxPrice", async () => {
    const res = await fetch(
      `${baseUrl}/api/v1/catalog/products?category=home&maxPrice=100`,
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.total, 1);
    assert.equal(body.items[0].id, "prd-lumen-lamp");
  });

  it("rejects invalid price range with safe VALIDATION_ERROR envelope", async () => {
    const res = await fetch(
      `${baseUrl}/api/v1/catalog/products?minPrice=200&maxPrice=50`,
    );
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, "VALIDATION_ERROR");
    assert.equal(body.stack, undefined);
    assert.ok(body.error.fieldErrors.minPrice);
  });

  it("creates an order, computes server totals, and decrements stock", async () => {
    const beforeProduct = await fetch(
      `${baseUrl}/api/v1/catalog/products/prd-arc-headphones`,
    ).then((r) => r.json());
    const initialStock = beforeProduct.item.skus[0].stock;

    const createRes = await fetch(`${baseUrl}/api/v1/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        shippingAddress: {
          fullName: "Jordan Ellis",
          email: "jordan@example.com",
          addressLine1: "500 Howard St",
          city: "San Francisco",
          state: "CA",
          postalCode: "94105",
          country: "US",
        },
        paymentMethod: "card_placeholder",
        items: [{ skuId: "sku-arc-blk", quantity: 2 }],
      }),
    });

    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.item.subtotalCents, 18900 * 2);
    assert.equal(created.item.shippingCents, 0);

    const afterProduct = await fetch(
      `${baseUrl}/api/v1/catalog/products/prd-arc-headphones`,
    ).then((r) => r.json());
    assert.equal(afterProduct.item.skus[0].stock, initialStock - 2);
  });

  it("rejects invalid checkout payload with fieldErrors", async () => {
    const res = await fetch(`${baseUrl}/api/v1/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        shippingAddress: {
          fullName: "A",
          email: "not-an-email",
          addressLine1: "1",
          city: "",
          state: "",
          postalCode: "",
          country: "",
        },
        items: [],
      }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, "VALIDATION_ERROR");
    assert.ok(body.error.fieldErrors["shippingAddress.email"]);
    assert.ok(body.error.fieldErrors.items);
  });

  it("creates and updates seller listings and rejects duplicate SKUs", async () => {
    const dupRes = await fetch(`${baseUrl}/api/v1/seller/products`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Test Lamp",
        category: "home",
        description: "A clean desk lamp for testing duplicate SKUs.",
        status: "active",
        skus: [
          { code: "DUP-1", label: "A", priceDollars: 50, stock: 5 },
          { code: "dup-1", label: "B", priceDollars: 60, stock: 5 },
        ],
      }),
    });
    assert.equal(dupRes.status, 400);

    const okRes = await fetch(`${baseUrl}/api/v1/seller/products`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Ceramic Pour Dripper",
        category: "home",
        description: "Hand-glazed ceramic coffee dripper with ribbed walls.",
        status: "active",
        skus: [{ code: "AW-DRP-01", label: "Cream", priceDollars: 38, stock: 12 }],
      }),
    });
    assert.equal(okRes.status, 201);
    const created = await okRes.json();
    assert.equal(created.item.skus[0].code, "AW-DRP-01");

    const patchInv = await fetch(
      `${baseUrl}/api/v1/seller/inventory/${created.item.skus[0].id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stock: 3, lowStockThreshold: 5 }),
      },
    );
    assert.equal(patchInv.status, 200);
    const updated = await patchInv.json();
    assert.equal(updated.item.stock, 3);
  });

  it("returns admin overview metrics", async () => {
    const res = await fetch(`${baseUrl}/api/v1/admin/overview`, {
      headers: { "x-actor-role": "admin" },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.summary.totalSellers >= 3);
    assert.ok(body.summary.totalOrders >= 4);
    assert.ok(body.disputes.length >= 2);
  });

  it("streams grounded assistant responses and handles disabled flag safely", async () => {
    const streamRes = await fetch(`${baseUrl}/api/v1/assistant/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Track order ORD-1042",
        context: "customer",
      }),
    });
    assert.equal(streamRes.status, 200);
    const text = await streamRes.text();
    assert.match(text, /ORD-1042/);
    assert.match(text, /"type":"citations"/);
    assert.match(text, /"type":"done"/);

    config.aiAssistantEnabled = false;
    const disabledRes = await fetch(`${baseUrl}/api/v1/assistant/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Find lamps",
        context: "customer",
      }),
    });
    assert.equal(disabledRes.status, 503);
    const disabledBody = await disabledRes.json();
    assert.equal(disabledBody.error.code, "AI_UNAVAILABLE");
  });
});
