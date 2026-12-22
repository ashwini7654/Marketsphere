import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createApp } from "../dist/app.js";
import { config } from "../dist/config/env.js";

let server;
let baseUrl;

before(async () => {
  const app = createApp();
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())),
  );
});

describe("apps/api Step 0 endpoints", () => {
  it("GET /health returns ok and generates X-Request-Id", async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const requestId = res.headers.get("x-request-id");
    assert.ok(requestId && requestId.length > 0);

    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.service, "marketsphere-api");
    assert.equal(body.requestId, requestId);
  });

  it("GET /ready preserves incoming X-Request-Id", async () => {
    const customId = "req-step0-check-123";
    const res = await fetch(`${baseUrl}/ready`, {
      headers: { "X-Request-Id": customId },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-request-id"), customId);

    const body = await res.json();
    assert.equal(body.status, "ready");
    assert.equal(body.requestId, customId);
  });

  it("GET /ready returns 503 degraded when a configured dependency is unreachable", async () => {
    const prevConfigured = config.pricingFeedConfigured;
    const prevUrl = config.pricingFeedUrl;
    config.pricingFeedConfigured = true;
    config.pricingFeedUrl = "http://127.0.0.1:1";
    try {
      const res = await fetch(`${baseUrl}/ready`);
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.equal(body.status, "degraded");
      assert.equal(body.checks.pricingFeed, "unavailable");
    } finally {
      config.pricingFeedConfigured = prevConfigured;
      config.pricingFeedUrl = prevUrl;
    }
  });

  it("GET /api/v1 lists registered module boundaries", async () => {
    const res = await fetch(`${baseUrl}/api/v1`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.modules, [
      "auth",
      "vendors",
      "sellers",
      "catalog",
      "cart",
      "checkout",
      "inventory",
      "reservations",
      "orders",
      "promotions",
      "returns",
      "reviews",
      "settlements",
      "uploads",
      "admin",
      "assistant",
      "ai",
      "workflows",
      "integrations",
      "mcp",
    ]);
  });

  it("returns 404 JSON envelope with requestId for unknown routes", async () => {
    const res = await fetch(`${baseUrl}/does-not-exist`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error.code, "NOT_FOUND");
    assert.equal(body.requestId, res.headers.get("x-request-id"));
  });
});
