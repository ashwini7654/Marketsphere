import assert from "node:assert/strict";
import { describe, it } from "node:test";
import request from "supertest";
import { createApp } from "../dist/app.js";
import { config } from "../dist/config/env.js";

describe("Assessment 14 Deployment & AI Observability", () => {
  it("exposes /health, /ready, and /metrics with expected Prometheus metric names and zero secret/prompt leakage", async () => {
    const app = createApp();

    const health = await request(app).get("/health");
    assert.equal(health.status, 200);
    assert.ok(health.body.requestId);

    const ready = await request(app).get("/ready");
    assert.equal(ready.status, 200);
    assert.ok(ready.body.requestId);

    // Trigger normal catalog + AI + assistant traffic containing canary secret/prompt values.
    const promptCanary = "SENSITIVE_PROMPT_CANARY_987654";
    const secretCanary = "sk-live-canary-secret-token-000111";

    await request(app).get("/api/v1/catalog/products?page=1&limit=2");

    const aiRes = await request(app)
      .post("/api/v1/ai/generate")
      .send({
        templateId: "catalog-summary",
        input: {
          productName: "Arc Wireless Headphones",
          category: "electronics",
          description: `Noise cancelling ${promptCanary} token=${secretCanary}`,
          priceCents: 24900,
        },
      });
    assert.equal(aiRes.status, 200);

    const assistantRes = await request(app)
      .post("/api/v1/assistant/stream")
      .send({
        message: `Track order ORD-1042 ${promptCanary} ${secretCanary}`,
        context: "customer",
      });
    assert.equal(assistantRes.status, 200);

    const metrics = await request(app).get("/metrics");
    assert.equal(metrics.status, 200);
    assert.match(String(metrics.headers["content-type"]), /text\/plain/);
    assert.equal(metrics.headers["cache-control"], "no-store");

    const body = metrics.text;
    for (const metricName of [
      "marketsphere_http_requests_total",
      "marketsphere_http_errors_total",
      "marketsphere_http_request_duration_ms_sum",
      "marketsphere_http_request_duration_ms_count",
      "marketsphere_ai_requests_total",
      "marketsphere_ai_tokens_total",
      "marketsphere_ai_estimated_cost_usd_total",
      "marketsphere_ai_fallback_total",
      "marketsphere_ai_retrieval_quality_ratio",
      "marketsphere_queue_depth",
      "marketsphere_feature_flag_enabled",
    ]) {
      assert.ok(body.includes(metricName), `Expected metric ${metricName} in /metrics output`);
    }

    assert.ok(!body.includes(promptCanary), "Prompt content must never appear in /metrics");
    assert.ok(!body.includes(secretCanary), "Secrets/tokens must never appear in /metrics");
    assert.ok(!body.includes("ORD-1042"), "Order IDs must not appear in /metrics");
  });

  it("enforces AI_ENABLED, AI_ASSISTANT_ENABLED, and AGENT_WORKFLOW_ENABLED kill switches without breaking core commerce", async () => {
    const app = createApp();
    const original = {
      aiEnabled: config.aiEnabled,
      aiAssistantEnabled: config.aiAssistantEnabled,
      agentWorkflowEnabled: config.agentWorkflowEnabled,
    };

    try {
      // Master kill switch AI_ENABLED=false disables AI, assistant, workflows, and MCP invoke.
      config.aiEnabled = false;

      const aiStatus = await request(app).get("/api/v1/ai/templates");
      assert.equal(aiStatus.status, 200);
      assert.equal(aiStatus.body.enabled, false);

      const genRes = await request(app)
        .post("/api/v1/ai/generate")
        .send({
          templateId: "catalog-summary",
          input: {
            productName: "Kettle",
            category: "home",
            description: "Pour-over gooseneck kettle",
            priceCents: 8900,
          },
        });
      assert.equal(genRes.status, 503);
      assert.equal(genRes.body.error.code, "AI_DISABLED");

      const assistantRes = await request(app)
        .post("/api/v1/assistant/stream")
        .send({ message: "Show me headphones", context: "customer" });
      assert.equal(assistantRes.status, 503);
      assert.equal(assistantRes.body.error.code, "AI_UNAVAILABLE");

      const wfRes = await request(app)
        .post("/api/v1/workflows/resolutions")
        .send({
          issueType: "low_stock_restock",
          skuId: "sku-arc-blk",
          requestedQuantity: 5,
          reason: "Restock request while kill switch is active",
        });
      assert.equal(wfRes.status, 503);
      assert.equal(wfRes.body.error.code, "AGENT_WORKFLOW_DISABLED");

      const metrics = await request(app).get("/metrics");
      assert.equal(metrics.status, 200);
      assert.ok(metrics.text.includes('marketsphere_feature_flag_enabled{flag="AI_ENABLED"} 0'));

      // Core commerce endpoints stay fully available.
      const catalogRes = await request(app).get("/api/v1/catalog/products");
      assert.equal(catalogRes.status, 200);
      const healthRes = await request(app).get("/health");
      assert.equal(healthRes.status, 200);

      // Re-enable master flag and test granular assistant & workflow flags.
      config.aiEnabled = true;
      config.aiAssistantEnabled = false;
      config.agentWorkflowEnabled = true;

      const assistantOff = await request(app)
        .post("/api/v1/assistant/stream")
        .send({ message: "Hello", context: "customer" });
      assert.equal(assistantOff.status, 503);

      const wfStillOn = await request(app)
        .post("/api/v1/workflows/resolutions")
        .send({
          issueType: "low_stock_restock",
          skuId: "sku-arc-blk",
          requestedQuantity: 2,
          reason: "Restock still permitted when only assistant is off",
          simulateInterruption: true,
        });
      assert.equal(wfStillOn.status, 201);

      config.aiAssistantEnabled = true;
      config.agentWorkflowEnabled = false;
      const wfOff = await request(app)
        .post("/api/v1/workflows/resolutions")
        .send({
          issueType: "low_stock_restock",
          skuId: "sku-arc-blk",
          requestedQuantity: 2,
          reason: "Blocked when workflow flag is off",
        });
      assert.equal(wfOff.status, 503);
    } finally {
      config.aiEnabled = original.aiEnabled;
      config.aiAssistantEnabled = original.aiAssistantEnabled;
      config.agentWorkflowEnabled = original.agentWorkflowEnabled;
    }
  });
});
