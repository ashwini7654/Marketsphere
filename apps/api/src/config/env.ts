import "dotenv/config";

export type AIProviderKind = "mock" | "openai_compatible";

export interface AppConfig {
  nodeEnv: string;
  serviceName: string;
  port: number;
  corsOrigin: string;
  pricingFeedUrl: string;
  aiAssistantEnabled: boolean;
  aiProvider: AIProviderKind;
  aiBaseUrl: string;
  aiApiKey: string;
  aiModel: string;
  aiTimeoutMs: number;
  aiMaxRetries: number;
  aiMaxTokens: number;
  aiMaxInputChars: number;
  aiFallbackToMock: boolean;
}

function parseIntInRange(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max
    ? parsed
    : fallback;
}

export const config: AppConfig = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  serviceName: "marketsphere-api",
  port: parseIntInRange(process.env.PORT ?? process.env.API_PORT, 4000, 1, 65535),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:3000",
  pricingFeedUrl: process.env.PRICING_FEED_URL ?? "http://localhost:8000",
  aiAssistantEnabled: (process.env.AI_ASSISTANT_ENABLED ?? "true") !== "false",
  aiProvider:
    process.env.AI_PROVIDER === "openai_compatible"
      ? "openai_compatible"
      : "mock",
  aiBaseUrl: (process.env.AI_BASE_URL ?? "https://api.openai.com/v1").replace(
    /\/+$/,
    "",
  ),
  aiApiKey: process.env.AI_API_KEY ?? "",
  aiModel: process.env.AI_MODEL ?? "gpt-4o-mini",
  aiTimeoutMs: parseIntInRange(process.env.AI_TIMEOUT_MS, 5000, 50, 30000),
  aiMaxRetries: parseIntInRange(process.env.AI_MAX_RETRIES, 2, 0, 4),
  aiMaxTokens: parseIntInRange(process.env.AI_MAX_TOKENS, 400, 32, 2048),
  aiMaxInputChars: parseIntInRange(process.env.AI_MAX_INPUT_CHARS, 4000, 200, 16000),
  aiFallbackToMock: (process.env.AI_FALLBACK_TO_MOCK ?? "true") !== "false",
};
