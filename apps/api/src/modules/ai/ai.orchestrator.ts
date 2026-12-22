import { randomUUID } from "node:crypto";
import { config } from "../../config/env";
import { store } from "../../data/store";
import type { AIRequestLog } from "../../data/types";
import { HttpError } from "../../middleware/errorHandler";
import { PROMPT_TEMPLATES } from "./ai.prompts";
import {
  createConfiguredProvider,
  DeterministicMockProvider,
} from "./ai.providers";
import {
  ProviderError,
  type LLMGenerateRequest,
  type LLMProvider,
} from "./ai.types";

let providerOverride: LLMProvider | null = null;

/** Test helper to inject a custom/failing provider without touching env vars. */
export function setAIProviderOverride(provider: LLMProvider | null): void {
  providerOverride = provider;
}

export interface OrchestrateOptions {
  templateId: string;
  input: unknown;
  correlationId: string;
  maxTokens?: number;
}

export interface OrchestrateResult {
  data: Record<string, unknown>;
  meta: {
    requestId: string;
    correlationId: string;
    templateId: string;
    templateVersion: string;
    provider: string;
    model: string;
    fallbackUsed: boolean;
    attempts: number;
    latencyMs: number;
    usage: {
      inputTokens: number;
      outputTokens: number;
    };
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callWithTimeout(
  provider: LLMProvider,
  request: LLMGenerateRequest,
  timeoutMs: number,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await provider.generate(request, controller.signal);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new ProviderError("PROVIDER_TIMEOUT", "AI provider request timed out.", {
        retryable: true,
        statusCode: 504,
      });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function runStructuredGeneration(
  options: OrchestrateOptions,
): Promise<OrchestrateResult> {
  if (!config.aiAssistantEnabled) {
    throw new HttpError(
      503,
      "AI_DISABLED",
      "AI features are currently disabled. Core commerce APIs remain unaffected.",
    );
  }

  const template = PROMPT_TEMPLATES[options.templateId];
  if (!template) {
    throw new HttpError(
      404,
      "TEMPLATE_NOT_FOUND",
      `Prompt template "${options.templateId}" is not registered.`,
    );
  }

  const validatedInput = template.inputSchema.parse(options.input) as Record<
    string,
    unknown
  >;
  const userPrompt = template.renderUserPrompt(validatedInput);

  if (userPrompt.length > config.aiMaxInputChars) {
    throw new HttpError(
      400,
      "INPUT_TOKEN_LIMIT_EXCEEDED",
      "Prompt input exceeds the configured token budget.",
    );
  }

  const requestedMaxTokens = options.maxTokens ?? config.aiMaxTokens;
  const maxTokens = Math.min(Math.max(32, requestedMaxTokens), config.aiMaxTokens);

  const llmRequest: LLMGenerateRequest = {
    systemPrompt: template.systemPrompt,
    userPrompt,
    model: config.aiModel,
    maxTokens,
    templateId: template.id,
    templateVersion: template.version,
    structuredInput: validatedInput,
  };

  const primaryProvider = providerOverride ?? createConfiguredProvider();
  const startedAt = Date.now();
  const logId = `air-${randomUUID().slice(0, 8)}`;

  let attempts = 0;
  let lastError: ProviderError | undefined;
  let response = null;

  const maxAttempts = config.aiMaxRetries + 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attempts = attempt;
    try {
      const candidate = await callWithTimeout(
        primaryProvider,
        llmRequest,
        config.aiTimeoutMs,
      );
      // Validate structured JSON output against Zod schema before accepting.
      const parsedJson = JSON.parse(candidate.content) as unknown;
      const validatedOutput = template.outputSchema.parse(parsedJson) as Record<
        string,
        unknown
      >;

      const latencyMs = Date.now() - startedAt;
      const logEntry: AIRequestLog = {
        id: logId,
        correlationId: options.correlationId,
        templateId: template.id,
        templateVersion: template.version,
        provider: candidate.provider,
        model: candidate.model,
        outcome: "succeeded",
        fallbackUsed: false,
        attempts,
        latencyMs,
        estimatedInputTokens: candidate.usage.inputTokens,
        outputTokens: candidate.usage.outputTokens,
        createdAt: new Date().toISOString(),
      };
      // Metadata only — never persist raw prompts, secrets, or user content.
      store.aiRequestLogs.unshift(logEntry);

      return {
        data: validatedOutput,
        meta: {
          requestId: logId,
          correlationId: options.correlationId,
          templateId: template.id,
          templateVersion: template.version,
          provider: candidate.provider,
          model: candidate.model,
          fallbackUsed: false,
          attempts,
          latencyMs,
          usage: candidate.usage,
        },
      };
    } catch (err) {
      if (err instanceof ProviderError) {
        lastError = err;
        if (!err.retryable || attempt === maxAttempts) break;
      } else {
        lastError = new ProviderError(
          "INVALID_MODEL_OUTPUT",
          "AI provider returned malformed structured output.",
          { retryable: false, statusCode: 502 },
        );
        break;
      }

      // Bounded exponential backoff: 50ms, 100ms, 200ms... capped at 500ms.
      const backoffMs = Math.min(50 * 2 ** (attempt - 1), 500);
      await sleep(backoffMs);
    }
  }

  // Fallback to deterministic mock provider when enabled.
  if (config.aiFallbackToMock && primaryProvider.name !== "mock") {
    const fallbackProvider = new DeterministicMockProvider();
    response = await fallbackProvider.generate(
      llmRequest,
      new AbortController().signal,
    );
    const parsedFallback = template.outputSchema.parse(
      JSON.parse(response.content),
    ) as Record<string, unknown>;
    const latencyMs = Date.now() - startedAt;

    store.aiRequestLogs.unshift({
      id: logId,
      correlationId: options.correlationId,
      templateId: template.id,
      templateVersion: template.version,
      provider: fallbackProvider.name,
      model: response.model,
      outcome: "fallback",
      fallbackUsed: true,
      attempts,
      latencyMs,
      estimatedInputTokens: response.usage.inputTokens,
      outputTokens: response.usage.outputTokens,
      errorCode: lastError?.code,
      createdAt: new Date().toISOString(),
    });

    return {
      data: parsedFallback,
      meta: {
        requestId: logId,
        correlationId: options.correlationId,
        templateId: template.id,
        templateVersion: template.version,
        provider: fallbackProvider.name,
        model: response.model,
        fallbackUsed: true,
        attempts,
        latencyMs,
        usage: response.usage,
      },
    };
  }

  const latencyMs = Date.now() - startedAt;
  store.aiRequestLogs.unshift({
    id: logId,
    correlationId: options.correlationId,
    templateId: template.id,
    templateVersion: template.version,
    provider: primaryProvider.name,
    model: config.aiModel,
    outcome: "failed",
    fallbackUsed: false,
    attempts,
    latencyMs,
    estimatedInputTokens: Math.ceil(userPrompt.length / 4),
    outputTokens: 0,
    errorCode: lastError?.code ?? "PROVIDER_ERROR",
    createdAt: new Date().toISOString(),
  });

  throw new HttpError(
    lastError?.statusCode ?? 502,
    lastError?.code ?? "AI_PROVIDER_ERROR",
    "AI generation is temporarily unavailable. Please try again or continue manually.",
  );
}
