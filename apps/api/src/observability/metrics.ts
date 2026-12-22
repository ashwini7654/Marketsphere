import { Router } from "express";
import { config } from "../config/env";
import { aiApprovalRecords } from "../modules/ai/ai.routes";
import { reservationStore } from "../modules/reservations";

// Simple zero-PII Prometheus metrics registry.
// Never store prompt text, user content, emails, tokens, or secrets in labels or values.

const LATENCY_BUCKETS_MS = [10, 25, 50, 100, 250, 500, 1000, 2500];

// Rough conservative estimate for usage budget alerting (USD per 1k tokens).
const INPUT_USD_PER_1K = 0.00015;
const OUTPUT_USD_PER_1K = 0.0006;

const httpRequests = new Map<string, number>();
const httpErrors = new Map<string, number>();
let httpDurationSumMs = 0;
let httpDurationCount = 0;
const httpDurationBuckets = new Array<number>(LATENCY_BUCKETS_MS.length).fill(0);

const aiRequests = new Map<string, number>();
let aiInputTokens = 0;
let aiOutputTokens = 0;
let aiEstimatedCostUsd = 0;
let aiFallbacks = 0;
let retrievalQueriesTotal = 0;
let retrievalQueriesGrounded = 0;

const toolCalls = new Map<string, number>();

function statusClass(statusCode: number): string {
  if (statusCode >= 500) return "5xx";
  if (statusCode >= 400) return "4xx";
  if (statusCode >= 300) return "3xx";
  if (statusCode >= 200) return "2xx";
  return "1xx";
}

function escapeLabel(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ");
}

function inc(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

export function recordHttpRequest(
  method: string,
  statusCode: number,
  durationMs: number,
): void {
  const safeMethod = method.toUpperCase().replace(/[^A-Z]/g, "") || "OTHER";
  const cls = statusClass(statusCode);
  const key = `${safeMethod}|${cls}`;
  inc(httpRequests, key);
  if (statusCode >= 400) {
    inc(httpErrors, key);
  }
  httpDurationSumMs += Math.max(0, durationMs);
  httpDurationCount += 1;
  for (let i = 0; i < LATENCY_BUCKETS_MS.length; i += 1) {
    if (durationMs <= LATENCY_BUCKETS_MS[i]) {
      httpDurationBuckets[i] += 1;
    }
  }
}

export function recordAIRequest(params: {
  outcome: "success" | "fallback" | "failed" | "disabled";
  provider: string;
  inputTokens?: number;
  outputTokens?: number;
  fallbackUsed?: boolean;
}): void {
  const safeProvider =
    params.provider === "openai_compatible" ? "openai_compatible" : "mock";
  inc(aiRequests, `${params.outcome}|${safeProvider}`);

  const inTok = Math.max(0, Math.round(params.inputTokens ?? 0));
  const outTok = Math.max(0, Math.round(params.outputTokens ?? 0));
  aiInputTokens += inTok;
  aiOutputTokens += outTok;
  aiEstimatedCostUsd +=
    (inTok / 1000) * INPUT_USD_PER_1K + (outTok / 1000) * OUTPUT_USD_PER_1K;

  if (params.fallbackUsed || params.outcome === "fallback") {
    aiFallbacks += 1;
  }
}

export function recordRetrievalSignal(grounded: boolean): void {
  retrievalQueriesTotal += 1;
  if (grounded) {
    retrievalQueriesGrounded += 1;
  }
}

export function recordToolCall(params: {
  tool: string;
  accessMode: "read" | "write";
  outcome: "success" | "replayed" | "denied" | "error";
}): void {
  const safeTool = params.tool.replace(/[^a-z0-9_]/gi, "_").slice(0, 64) || "unknown";
  inc(toolCalls, `${safeTool}|${params.accessMode}|${params.outcome}`);
}

export function renderPrometheusMetrics(): string {
  const lines: string[] = [];

  lines.push("# HELP marketsphere_http_requests_total Total HTTP requests by method and status class.");
  lines.push("# TYPE marketsphere_http_requests_total counter");
  for (const [key, value] of httpRequests) {
    const [method, cls] = key.split("|");
    lines.push(`marketsphere_http_requests_total{method="${escapeLabel(method)}",status_class="${escapeLabel(cls)}"} ${value}`);
  }

  lines.push("# HELP marketsphere_http_errors_total Total HTTP 4xx/5xx responses by method and status class.");
  lines.push("# TYPE marketsphere_http_errors_total counter");
  for (const [key, value] of httpErrors) {
    const [method, cls] = key.split("|");
    lines.push(`marketsphere_http_errors_total{method="${escapeLabel(method)}",status_class="${escapeLabel(cls)}"} ${value}`);
  }

  lines.push("# HELP marketsphere_http_request_duration_ms HTTP request latency histogram in milliseconds.");
  lines.push("# TYPE marketsphere_http_request_duration_ms histogram");
  for (let i = 0; i < LATENCY_BUCKETS_MS.length; i += 1) {
    lines.push(`marketsphere_http_request_duration_ms_bucket{le="${LATENCY_BUCKETS_MS[i]}"} ${httpDurationBuckets[i]}`);
  }
  lines.push(`marketsphere_http_request_duration_ms_bucket{le="+Inf"} ${httpDurationCount}`);
  lines.push(`marketsphere_http_request_duration_ms_sum ${httpDurationSumMs.toFixed(2)}`);
  lines.push(`marketsphere_http_request_duration_ms_count ${httpDurationCount}`);

  lines.push("# HELP marketsphere_ai_requests_total Total AI generation requests by outcome and provider.");
  lines.push("# TYPE marketsphere_ai_requests_total counter");
  for (const [key, value] of aiRequests) {
    const [outcome, provider] = key.split("|");
    lines.push(`marketsphere_ai_requests_total{outcome="${escapeLabel(outcome)}",provider="${escapeLabel(provider)}"} ${value}`);
  }

  lines.push("# HELP marketsphere_ai_tokens_total Total estimated AI tokens processed by direction.");
  lines.push("# TYPE marketsphere_ai_tokens_total counter");
  lines.push(`marketsphere_ai_tokens_total{direction="input"} ${aiInputTokens}`);
  lines.push(`marketsphere_ai_tokens_total{direction="output"} ${aiOutputTokens}`);

  lines.push("# HELP marketsphere_ai_estimated_cost_usd_total Estimated cumulative AI usage cost in USD.");
  lines.push("# TYPE marketsphere_ai_estimated_cost_usd_total counter");
  lines.push(`marketsphere_ai_estimated_cost_usd_total ${aiEstimatedCostUsd.toFixed(6)}`);

  lines.push("# HELP marketsphere_ai_fallback_total Total AI calls that degraded to fallback provider.");
  lines.push("# TYPE marketsphere_ai_fallback_total counter");
  lines.push(`marketsphere_ai_fallback_total ${aiFallbacks}`);

  const qualityRatio =
    retrievalQueriesTotal === 0
      ? 1
      : retrievalQueriesGrounded / retrievalQueriesTotal;
  lines.push("# HELP marketsphere_ai_retrieval_quality_ratio Ratio of assistant responses grounded with catalog/order citations.");
  lines.push("# TYPE marketsphere_ai_retrieval_quality_ratio gauge");
  lines.push(`marketsphere_ai_retrieval_quality_ratio ${qualityRatio.toFixed(4)}`);

  lines.push("# HELP marketsphere_tool_calls_total Total MCP tool invocations by tool, access mode, and outcome.");
  lines.push("# TYPE marketsphere_tool_calls_total counter");
  for (const [key, value] of toolCalls) {
    const [tool, mode, outcome] = key.split("|");
    lines.push(`marketsphere_tool_calls_total{tool="${escapeLabel(tool)}",access_mode="${escapeLabel(mode)}",outcome="${escapeLabel(outcome)}"} ${value}`);
  }

  const pendingApprovals = aiApprovalRecords.filter(
    (record) => record.status === "pending_approval",
  ).length;
  const activeReservations = reservationStore.reservations.filter(
    (r) => r.status === "RESERVED",
  ).length;
  lines.push("# HELP marketsphere_queue_depth Current backlog/depth for internal approval and reservation queues.");
  lines.push("# TYPE marketsphere_queue_depth gauge");
  lines.push(`marketsphere_queue_depth{queue="hitl_pending_approvals"} ${pendingApprovals}`);
  lines.push(`marketsphere_queue_depth{queue="reservations_active"} ${activeReservations}`);

  lines.push("# HELP marketsphere_feature_flag_enabled Runtime AI feature-flag state (1=enabled, 0=disabled).");
  lines.push("# TYPE marketsphere_feature_flag_enabled gauge");
  lines.push(`marketsphere_feature_flag_enabled{flag="AI_ENABLED"} ${config.aiEnabled ? 1 : 0}`);
  lines.push(`marketsphere_feature_flag_enabled{flag="AI_ASSISTANT_ENABLED"} ${config.aiAssistantEnabled ? 1 : 0}`);
  lines.push(`marketsphere_feature_flag_enabled{flag="AGENT_WORKFLOW_ENABLED"} ${config.agentWorkflowEnabled ? 1 : 0}`);

  return `${lines.join("\n")}\n`;
}

export const metricsRouter = Router();

metricsRouter.get("/metrics", (_req, res) => {
  res
    .status(200)
    .setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
    .setHeader("Cache-Control", "no-store")
    .send(renderPrometheusMetrics());
});
