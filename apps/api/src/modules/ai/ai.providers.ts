import { config } from "../../config/env";
import {
  ProviderError,
  type LLMGenerateRequest,
  type LLMGenerateResponse,
  type LLMProvider,
} from "./ai.types";

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export class DeterministicMockProvider implements LLMProvider {
  readonly name = "mock";

  async generate(
    request: LLMGenerateRequest,
    signal: AbortSignal,
  ): Promise<LLMGenerateResponse> {
    if (signal.aborted) {
      throw new ProviderError("ABORTED", "Request was aborted.", {
        retryable: false,
        statusCode: 499,
      });
    }

    let payload: Record<string, unknown>;
    const input = request.structuredInput;

    if (request.templateId === "catalog-summary") {
      const name = String(input.productName ?? "Product");
      const category = String(input.category ?? "general");
      const priceCents = Number(input.priceCents ?? 0);
      payload = {
        headline: `${name} — dependable ${category} choice at $${(priceCents / 100).toFixed(2)}`,
        highlights: [
          `Listed in the ${category} category`,
          "Transparent pricing with tracked vendor fulfillment",
          "Eligible for marketplace support and order tracking",
        ],
        recommendedAudience: `Shoppers comparing reliable ${category} essentials.`,
      };
    } else if (request.templateId === "seller-listing-copy") {
      const title = String(input.title ?? "Marketplace Item");
      const features = Array.isArray(input.features)
        ? input.features.map(String)
        : ["Quality build"];
      payload = {
        suggestedTitle: title,
        shortDescription: `${title} built for daily use. Highlights include ${features.slice(0, 3).join(", ")}.`,
        tags: [
          "marketplace",
          ...title
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter((t) => t.length >= 3)
            .slice(0, 3),
        ],
      };
    } else {
      const reason = String(input.reason ?? "").toLowerCase();
      const days = Number(input.daysSinceDelivery ?? 0);
      const isDamage =
        reason.includes("broken") ||
        reason.includes("scratch") ||
        reason.includes("dent") ||
        reason.includes("defect");
      const isWrong = reason.includes("wrong") || reason.includes("missing");

      const category = isDamage
        ? "damage"
        : isWrong
          ? "wrong_item"
          : reason.includes("size") || reason.includes("color")
            ? "fit_or_preference"
            : "other";

      const recommendedAction =
        days > 30 ? "manual_review" : isDamage || isWrong ? "approve" : "manual_review";

      payload = {
        category,
        recommendedAction,
        rationale:
          days > 30
            ? "Return submitted outside standard 30-day window; route for manual review."
            : `Classified as ${category.replace(/_/g, " ")} within the return window.`,
      };
    }

    const content = JSON.stringify(payload);
    return {
      content,
      provider: this.name,
      model: "deterministic-mock-v1",
      usage: {
        inputTokens: estimateTokens(`${request.systemPrompt}\n${request.userPrompt}`),
        outputTokens: estimateTokens(content),
      },
    };
  }
}

export class OpenAICompatibleProvider implements LLMProvider {
  readonly name = "openai_compatible";
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(baseUrl: string, apiKey: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
  }

  async generate(
    request: LLMGenerateRequest,
    signal: AbortSignal,
  ): Promise<LLMGenerateResponse> {
    if (!this.apiKey) {
      throw new ProviderError(
        "PROVIDER_MISCONFIGURED",
        "AI provider credentials are not configured.",
        { retryable: false, statusCode: 503 },
      );
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: request.model,
          max_tokens: request.maxTokens,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: request.systemPrompt },
            { role: "user", content: request.userPrompt },
          ],
        }),
        signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new ProviderError("PROVIDER_TIMEOUT", "AI provider request timed out.", {
          retryable: true,
          statusCode: 504,
        });
      }
      throw new ProviderError("PROVIDER_NETWORK_ERROR", "AI provider unreachable.", {
        retryable: true,
        statusCode: 502,
      });
    }

    if (response.status === 429 || response.status >= 500) {
      throw new ProviderError(
        `PROVIDER_HTTP_${response.status}`,
        "AI provider is temporarily unavailable.",
        { retryable: true, statusCode: 502 },
      );
    }

    if (!response.ok) {
      throw new ProviderError(
        `PROVIDER_HTTP_${response.status}`,
        "AI provider rejected the request.",
        { retryable: false, statusCode: 502 },
      );
    }

    const body = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      model?: string;
    };

    const content = body.choices?.[0]?.message?.content;
    if (!content) {
      throw new ProviderError(
        "PROVIDER_EMPTY_RESPONSE",
        "AI provider returned an empty response.",
        { retryable: true, statusCode: 502 },
      );
    }

    return {
      content,
      provider: this.name,
      model: body.model ?? request.model,
      usage: {
        inputTokens:
          body.usage?.prompt_tokens ??
          estimateTokens(`${request.systemPrompt}\n${request.userPrompt}`),
        outputTokens: body.usage?.completion_tokens ?? estimateTokens(content),
      },
    };
  }
}

export function createConfiguredProvider(): LLMProvider {
  if (config.aiProvider === "openai_compatible") {
    return new OpenAICompatibleProvider(config.aiBaseUrl, config.aiApiKey);
  }
  return new DeterministicMockProvider();
}
