import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const OWNER_RE = /^@[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?$/;
const SECRET_PATTERNS = [
  { name: "api_key_prefix", re: /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}\b/ },
  { name: "aws_access_key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "github_token", re: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/ },
  { name: "bearer_token", re: /\bBearer\s+[A-Za-z0-9._~+/-]{16,}/i },
  { name: "password_assignment", re: /\bpassword\s*[:=]\s*["'][^"']+["']/i },
];

function scanForSecrets(text, label, errors) {
  for (const pat of SECRET_PATTERNS) {
    if (pat.re.test(text)) {
      errors.push(`${label}: embedded secret detected (${pat.name})`);
    }
  }
}

export function validateAiRegistry(rootDir, registryOverride = null) {
  const errors = [];
  const registryPath = path.join(rootDir, "docs/ai-artifacts/registry.json");

  let registry = registryOverride;
  if (!registry) {
    if (!fs.existsSync(registryPath)) {
      return { ok: false, errors: ["Missing docs/ai-artifacts/registry.json"], summary: null };
    }
    const raw = fs.readFileSync(registryPath, "utf8");
    scanForSecrets(raw, "registry.json", errors);
    registry = JSON.parse(raw);
  } else {
    scanForSecrets(JSON.stringify(registry), "registry.json", errors);
  }

  if (!SEMVER_RE.test(registry.schemaVersion ?? "")) {
    errors.push(`Invalid schemaVersion: ${registry.schemaVersion}`);
  }

  // Index prompt versions by id for rollback validation.
  const promptVersionsById = new Map();
  const promptArtifacts = new Map();

  for (const prompt of registry.prompts ?? []) {
    const label = `prompt ${prompt.id}@${prompt.version}`;
    if (!prompt.id || !SEMVER_RE.test(prompt.version ?? "")) {
      errors.push(`${label}: invalid id or semver version`);
    }
    if (!OWNER_RE.test(prompt.owner ?? "")) {
      errors.push(`${label}: owner must be a GitHub @handle`);
    }
    if (!prompt.changeRationale || prompt.changeRationale.length < 10) {
      errors.push(`${label}: missing changeRationale`);
    }
    if (prompt.modelConfig) {
      const { maxTokens, temperature } = prompt.modelConfig;
      if (typeof maxTokens !== "number" || maxTokens < 32 || maxTokens > 2048) {
        errors.push(`${label}: maxTokens out of safe range (32..2048)`);
      }
      if (typeof temperature !== "number" || temperature < 0 || temperature > 1) {
        errors.push(`${label}: temperature out of safe range (0..1)`);
      }
    }

    const versionSet = promptVersionsById.get(prompt.id) ?? new Set();
    if (versionSet.has(prompt.version)) {
      errors.push(`${label}: duplicate prompt version`);
    }
    versionSet.add(prompt.version);
    promptVersionsById.set(prompt.id, versionSet);

    const artifactFullPath = path.join(rootDir, prompt.artifactPath ?? "");
    if (!prompt.artifactPath || !fs.existsSync(artifactFullPath)) {
      errors.push(`${label}: missing artifactPath (${prompt.artifactPath})`);
    } else {
      const artRaw = fs.readFileSync(artifactFullPath, "utf8");
      scanForSecrets(artRaw, prompt.artifactPath, errors);
      try {
        const parsed = JSON.parse(artRaw);
        promptArtifacts.set(`${prompt.id}@${prompt.version}`, {
          meta: prompt,
          artifact: parsed,
        });
      } catch {
        errors.push(`${label}: artifact JSON is invalid`);
      }
    }
  }

  // Validate rollbackTargetVersion references exist.
  for (const prompt of registry.prompts ?? []) {
    if (prompt.rollbackTargetVersion) {
      const versions = promptVersionsById.get(prompt.id);
      if (!versions?.has(prompt.rollbackTargetVersion)) {
        errors.push(
          `prompt ${prompt.id}@${prompt.version}: rollbackTargetVersion "${prompt.rollbackTargetVersion}" does not exist`,
        );
      }
    }
  }

  // Validate tools.
  const toolNames = new Set();
  for (const tool of registry.tools ?? []) {
    const label = `tool ${tool.name}@${tool.version}`;
    if (!tool.name || toolNames.has(tool.name)) {
      errors.push(`${label}: missing or duplicate tool name`);
    }
    toolNames.add(tool.name);
    if (!SEMVER_RE.test(tool.version ?? "")) {
      errors.push(`${label}: invalid semver version`);
    }
    if (!OWNER_RE.test(tool.owner ?? "")) {
      errors.push(`${label}: owner must be a GitHub @handle`);
    }
    if (!["read", "write"].includes(tool.accessMode)) {
      errors.push(`${label}: accessMode must be read or write`);
    }
    if (!Array.isArray(tool.allowedRoles) || tool.allowedRoles.length === 0) {
      errors.push(`${label}: allowedRoles must be non-empty`);
    }
  }

  // Validate agents & rollback targets.
  const agentVersionsById = new Map();
  for (const agent of registry.agents ?? []) {
    const label = `agent ${agent.id}@${agent.version}`;
    if (!agent.id || !SEMVER_RE.test(agent.version ?? "")) {
      errors.push(`${label}: invalid id or semver version`);
    }
    if (!OWNER_RE.test(agent.owner ?? "")) {
      errors.push(`${label}: owner must be a GitHub @handle`);
    }
    if (typeof agent.maxSteps !== "number" || agent.maxSteps < 1 || agent.maxSteps > 20) {
      errors.push(`${label}: maxSteps must be between 1 and 20`);
    }
    const set = agentVersionsById.get(agent.id) ?? new Set();
    set.add(agent.version);
    agentVersionsById.set(agent.id, set);

    const artPath = path.join(rootDir, agent.artifactPath ?? "");
    if (!agent.artifactPath || !fs.existsSync(artPath)) {
      errors.push(`${label}: missing artifactPath (${agent.artifactPath})`);
    } else {
      scanForSecrets(fs.readFileSync(artPath, "utf8"), agent.artifactPath, errors);
    }
  }
  for (const agent of registry.agents ?? []) {
    if (agent.rollbackTargetVersion) {
      const set = agentVersionsById.get(agent.id);
      if (!set?.has(agent.rollbackTargetVersion)) {
        errors.push(
          `agent ${agent.id}@${agent.version}: rollbackTargetVersion "${agent.rollbackTargetVersion}" does not exist`,
        );
      }
    }
  }

  // Run deterministic evaluation fixtures (no live model calls).
  let fixturesChecked = 0;
  if (registry.evalFixturesPath) {
    const fixturesFull = path.join(rootDir, registry.evalFixturesPath);
    if (!fs.existsSync(fixturesFull)) {
      errors.push(`Missing evalFixturesPath: ${registry.evalFixturesPath}`);
    } else {
      const fixtureRaw = fs.readFileSync(fixturesFull, "utf8");
      scanForSecrets(fixtureRaw, registry.evalFixturesPath, errors);
      const fixtureDoc = JSON.parse(fixtureRaw);
      for (const fx of fixtureDoc.fixtures ?? []) {
        fixturesChecked += 1;
        const entry = promptArtifacts.get(`${fx.promptId}@${fx.promptVersion}`);
        if (!entry) {
          errors.push(`fixture ${fx.id}: referenced prompt ${fx.promptId}@${fx.promptVersion} missing`);
          continue;
        }
        if (
          fx.mustContainInSystemPrompt &&
          !String(entry.artifact.systemPrompt ?? "").includes(fx.mustContainInSystemPrompt)
        ) {
          errors.push(
            `fixture ${fx.id}: systemPrompt missing "${fx.mustContainInSystemPrompt}"`,
          );
        }
        if (
          fx.maxAllowedHighlights !== undefined &&
          entry.artifact.maxHighlights > fx.maxAllowedHighlights
        ) {
          errors.push(`fixture ${fx.id}: maxHighlights exceeds ${fx.maxAllowedHighlights}`);
        }
        if (
          fx.maxAllowedTokens !== undefined &&
          entry.meta.modelConfig?.maxTokens > fx.maxAllowedTokens
        ) {
          errors.push(`fixture ${fx.id}: maxTokens exceeds ${fx.maxAllowedTokens}`);
        }
        if (Array.isArray(fx.requiredOutputKeys)) {
          for (const key of fx.requiredOutputKeys) {
            if (!entry.artifact.outputKeys?.includes(key)) {
              errors.push(`fixture ${fx.id}: missing outputKey "${key}"`);
            }
          }
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    summary: {
      prompts: (registry.prompts ?? []).length,
      tools: (registry.tools ?? []).length,
      agents: (registry.agents ?? []).length,
      fixturesChecked,
    },
  };
}

// Run as CLI when executed directly.
const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const result = validateAiRegistry(rootDir);
  if (!result.ok) {
    console.error("AI artifact evaluation FAILED:");
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(
    `AI artifact evaluation PASSED: prompts=${result.summary.prompts} tools=${result.summary.tools} agents=${result.summary.agents} fixtures=${result.summary.fixturesChecked}`,
  );
}
