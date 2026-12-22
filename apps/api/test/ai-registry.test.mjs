import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { validateAiRegistry } from "../../../scripts/eval-ai.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");

describe("Assessment 10 AI Artifact Registry Integrity", () => {
  it("passes validation for committed registry, artifacts, rollback targets, and eval fixtures", () => {
    const result = validateAiRegistry(repoRoot);
    assert.equal(result.ok, true, result.errors.join("; "));
    assert.ok(result.summary.prompts >= 4);
    assert.ok(result.summary.tools >= 4);
    assert.ok(result.summary.agents >= 1);
    assert.ok(result.summary.fixturesChecked >= 3);
  });

  it("rejects missing rollback targets, invalid versions, missing owners, and embedded secrets", () => {
    const base = JSON.parse(
      fs.readFileSync(
        path.join(repoRoot, "docs/ai-artifacts/registry.json"),
        "utf8",
      ),
    );
    const mutated = structuredClone(base);
    mutated.prompts[1].rollbackTargetVersion = "9.9.9";
    mutated.prompts[0].owner = "not-a-handle";
    mutated.prompts[0].changeRationale = "apiKey sk-1234567890abcdef1234";
    mutated.prompts[0].version = "bad-version";

    const result = validateAiRegistry(repoRoot, mutated);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes("rollbackTargetVersion")));
    assert.ok(result.errors.some((e) => e.includes("GitHub @handle")));
    assert.ok(result.errors.some((e) => e.includes("embedded secret")));
    assert.ok(result.errors.some((e) => e.includes("invalid id or semver")));
  });
});
