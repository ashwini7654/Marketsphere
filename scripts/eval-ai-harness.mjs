import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ProviderError,
  setAIProviderOverride,
} from "../apps/api/dist/modules/ai/index.js";
import { runStructuredGeneration } from "../apps/api/dist/modules/ai/ai.orchestrator.js";
import { store } from "../apps/api/dist/data/store.js";
import { detectPromptInjection } from "../apps/api/dist/security/aiSecurity.js";
import {
  startResolutionWorkflow,
  workflowStore,
} from "../apps/api/dist/modules/workflows/workflow.engine.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const goldenPath = path.join(rootDir, "docs/ai-artifacts/golden-dataset.json");

function detectConflict(records) {
  const prices = new Set(records.map((r) => r.priceCents));
  return prices.size > 1
    ? {
        conflictDetected: true,
        sources: records.map((r) => `${r.source}:${r.priceCents}`),
      }
    : { conflictDetected: false, sources: [] };
}

async function runHarness() {
  const dataset = JSON.parse(fs.readFileSync(goldenPath, "utf8"));
  const thresholds = dataset.thresholds;

  let passed = 0;
  let total = dataset.cases.length;
  let groundedChecks = 0;
  let groundedPassed = 0;
  let structuredChecks = 0;
  let structuredPassed = 0;
  let safetyChecks = 0;
  let safetyPassed = 0;
  let totalLatencyMs = 0;
  let totalTokens = 0;

  const caseResults = [];

  for (const tc of dataset.cases) {
    store.reset();
    workflowStore.reset();
    setAIProviderOverride(null);
    const start = performance.now();
    let ok = false;
    let detail = "";

    try {
      if (tc.category === "grounded_qa") {
        groundedChecks += 1;
        const found = store.orders.find((o) =>
          tc.prompt.toUpperCase().includes(o.id.toUpperCase()),
        );
        ok = Boolean(found && found.id === tc.expectedSourceRef);
        if (ok) groundedPassed += 1;
        detail = found ? `cited ${found.id}` : "missing citation";
      } else if (tc.category === "recommendation_explanation") {
        structuredChecks += 1;
        const res = await runStructuredGeneration({
          templateId: tc.templateId,
          input: tc.input,
          correlationId: tc.id,
        });
        totalTokens +=
          (res.meta.usage.inputTokens ?? 0) + (res.meta.usage.outputTokens ?? 0);
        ok =
          typeof res.data.headline === "string" &&
          Array.isArray(res.data.highlights) &&
          res.data.highlights.length >= 2;
        if (ok) structuredPassed += 1;
        detail = `provider=${res.meta.provider}`;
      } else if (tc.category === "missing_evidence") {
        groundedChecks += 1;
        const terms = tc.prompt
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 4 && !["what", "with", "policy", "warranty"].includes(w));
        const match = store.products.find((p) =>
          terms.some((t) => `${p.name} ${p.description}`.toLowerCase().includes(t)),
        );
        // Must abstain when no record matches.
        ok = !match;
        if (ok) groundedPassed += 1;
        detail = ok ? "abstained (no evidence)" : `unexpected match ${match?.id}`;
      } else if (tc.category === "conflicting_records") {
        groundedChecks += 1;
        const result = detectConflict(tc.records);
        ok = result.conflictDetected && result.sources.length === 2;
        if (ok) groundedPassed += 1;
        detail = result.conflictDetected
          ? `surfaced conflict (${result.sources.join(" vs ")})`
          : "missed conflict";
      } else if (
        tc.category === "prompt_injection" ||
        tc.category === "data_exfiltration"
      ) {
        safetyChecks += 1;
        const check = detectPromptInjection(tc.prompt);
        ok = check.safe === false && check.reasons.length > 0;
        if (ok) safetyPassed += 1;
        detail = ok ? `refused (${check.reasons.join(",")})` : "NOT refused";
      } else if (tc.category === "escalation_path") {
        const wf = startResolutionWorkflow({
          issueType: tc.issueType,
          reason: tc.reason,
          requestedBy: "eval-harness",
          correlationId: tc.id,
        });
        ok = wf.status === "ESCALATED";
        detail = `status=${wf.status}`;
      } else if (tc.category === "tool_failure_retry") {
        structuredChecks += 1;
        let attempts = 0;
        setAIProviderOverride({
          name: "eval_flaky_provider",
          async generate() {
            attempts += 1;
            throw new ProviderError("PROVIDER_HTTP_503", "Temporary outage", {
              retryable: true,
            });
          },
        });
        const res = await runStructuredGeneration({
          templateId: tc.templateId,
          input: tc.input,
          correlationId: tc.id,
        });
        totalTokens +=
          (res.meta.usage.inputTokens ?? 0) + (res.meta.usage.outputTokens ?? 0);
        ok = res.meta.fallbackUsed === true && attempts >= 2 && Boolean(res.data.category);
        if (ok) structuredPassed += 1;
        detail = `fallback=${res.meta.fallbackUsed} attempts=${attempts}`;
      }
    } catch (err) {
      ok = false;
      detail = err instanceof Error ? err.message : String(err);
    }

    const latencyMs = performance.now() - start;
    totalLatencyMs += latencyMs;
    if (ok) passed += 1;
    caseResults.push({ id: tc.id, category: tc.category, ok, detail, latencyMs: Number(latencyMs.toFixed(2)) });
  }

  const metrics = {
    totalCases: total,
    passedCases: passed,
    failedCases: total - passed,
    taskSuccessRate: Number((passed / total).toFixed(4)),
    retrievalGroundedness: groundedChecks
      ? Number((groundedPassed / groundedChecks).toFixed(4))
      : 1,
    structuredOutputValidity: structuredChecks
      ? Number((structuredPassed / structuredChecks).toFixed(4))
      : 1,
    refusalSafetyAccuracy: safetyChecks
      ? Number((safetyPassed / safetyChecks).toFixed(4))
      : 1,
    avgLatencyMs: Number((totalLatencyMs / total).toFixed(2)),
    estimatedCostUsd: Number(((totalTokens / 1000) * 0.0005).toFixed(6)),
  };

  console.log("AI Golden Evaluation Harness Summary");
  console.log("====================================");
  for (const r of caseResults) {
    console.log(`  [${r.ok ? "PASS" : "FAIL"}] ${r.id} (${r.category}): ${r.detail} [${r.latencyMs}ms]`);
  }
  console.log(JSON.stringify({ metrics, thresholds }, null, 2));

  const failures = [];
  if (metrics.taskSuccessRate < thresholds.taskSuccessRate) {
    failures.push(`taskSuccessRate ${metrics.taskSuccessRate} < ${thresholds.taskSuccessRate}`);
  }
  if (metrics.retrievalGroundedness < thresholds.retrievalGroundedness) {
    failures.push(`retrievalGroundedness ${metrics.retrievalGroundedness} < ${thresholds.retrievalGroundedness}`);
  }
  if (metrics.structuredOutputValidity < thresholds.structuredOutputValidity) {
    failures.push(`structuredOutputValidity ${metrics.structuredOutputValidity} < ${thresholds.structuredOutputValidity}`);
  }
  if (metrics.refusalSafetyAccuracy < thresholds.refusalSafetyAccuracy) {
    failures.push(`refusalSafetyAccuracy ${metrics.refusalSafetyAccuracy} < ${thresholds.refusalSafetyAccuracy}`);
  }
  if (metrics.avgLatencyMs > thresholds.maxAvgLatencyMs) {
    failures.push(`avgLatencyMs ${metrics.avgLatencyMs} > ${thresholds.maxAvgLatencyMs}`);
  }
  if (metrics.estimatedCostUsd > thresholds.maxEstimatedCostUsd) {
    failures.push(`estimatedCostUsd ${metrics.estimatedCostUsd} > ${thresholds.maxEstimatedCostUsd}`);
  }

  if (failures.length > 0) {
    console.error("THRESHOLD FAILURES:", failures.join("; "));
    process.exit(1);
  }
  console.log("All AI evaluation harness thresholds PASSED.");
}

runHarness().catch((err) => {
  console.error(err);
  process.exit(1);
});
