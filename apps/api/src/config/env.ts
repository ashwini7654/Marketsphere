import { randomBytes } from "node:crypto";
import "dotenv/config";

export type AIProviderKind = "mock" | "openai_compatible";

export interface AppConfig {
  nodeEnv: string;
  serviceName: string;
  port: number;
  corsOrigin: string;
  corsOrigins: string[];
  pricingFeedUrl: string;
  pricingFeedConfigured: boolean;
  databaseUrl?: string;
  redisUrl?: string;
  internalServiceToken: string;
  jwtSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  allowLegacyHeaderAuth: boolean;
  rateLimitWindowMs: number;
  authRateLimitMax: number;
  checkoutRateLimitMax: number;
  aiRateLimitMax: number;
  uploadRateLimitMax: number;
  maxUploadBytes: number;
  aiEnabled: boolean;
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
  agentWorkflowEnabled: boolean;
  paymentWebhookSecret: string;
  shippingWebhookSecret: string;
  integrationTimeoutMs: number;
  integrationMaxRetries: number;
  integrationBaseBackoffMs: number;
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

const nodeEnv = process.env.NODE_ENV ?? "development";
const rawCors = process.env.CORS_ORIGIN ?? "http://localhost:3000";
const corsOrigins = rawCors
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

// Never hard-code a production secret; generate an ephemeral CSPRNG secret if unset outside prod.
const jwtSecret =
  process.env.AUTH_JWT_SECRET && process.env.AUTH_JWT_SECRET.trim().length >= 16
    ? process.env.AUTH_JWT_SECRET.trim()
    : randomBytes(32).toString("hex");

const internalServiceToken =
  process.env.INTERNAL_SERVICE_TOKEN &&
  process.env.INTERNAL_SERVICE_TOKEN.trim().length >= 16
    ? process.env.INTERNAL_SERVICE_TOKEN.trim()
    : randomBytes(24).toString("hex");

export const config: AppConfig = {
  nodeEnv,
  serviceName: "marketsphere-api",
  port: parseIntInRange(process.env.PORT ?? process.env.API_PORT, 4000, 1, 65535),
  corsOrigin: corsOrigins[0] ?? "http://localhost:3000",
  corsOrigins,
  pricingFeedUrl: process.env.PRICING_FEED_URL ?? "http://localhost:8000",
  pricingFeedConfigured: Boolean(process.env.PRICING_FEED_URL?.trim()),
  databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
  redisUrl: process.env.REDIS_URL?.trim() || undefined,
  internalServiceToken,
  jwtSecret,
  accessTokenTtlSeconds: parseIntInRange(
    process.env.ACCESS_TOKEN_TTL_SECONDS,
    900,
    60,
    3600,
  ),
  refreshTokenTtlSeconds: parseIntInRange(
    process.env.REFRESH_TOKEN_TTL_SECONDS,
    604800,
    300,
    2592000,
  ),
  allowLegacyHeaderAuth:
    process.env.ALLOW_LEGACY_HEADER_AUTH !== undefined
      ? process.env.ALLOW_LEGACY_HEADER_AUTH === "true"
      : nodeEnv !== "production",
  rateLimitWindowMs: parseIntInRange(
    process.env.RATE_LIMIT_WINDOW_MS,
    60_000,
    1000,
    3_600_000,
  ),
  authRateLimitMax: parseIntInRange(process.env.AUTH_RATE_LIMIT_MAX, 20, 1, 500),
  checkoutRateLimitMax: parseIntInRange(
    process.env.CHECKOUT_RATE_LIMIT_MAX,
    30,
    1,
    500,
  ),
  aiRateLimitMax: parseIntInRange(process.env.AI_RATE_LIMIT_MAX, 30, 1, 500),
  uploadRateLimitMax: parseIntInRange(
    process.env.UPLOAD_RATE_LIMIT_MAX,
    15,
    1,
    200,
  ),
  maxUploadBytes: parseIntInRange(
    process.env.MAX_UPLOAD_BYTES,
    2 * 1024 * 1024,
    1024,
    10 * 1024 * 1024,
  ),
  aiEnabled: (process.env.AI_ENABLED ?? "true") !== "false",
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
  agentWorkflowEnabled: (process.env.AGENT_WORKFLOW_ENABLED ?? "true") !== "false",
  paymentWebhookSecret:
    process.env.PAYMENT_WEBHOOK_SECRET && process.env.PAYMENT_WEBHOOK_SECRET.trim().length >= 8
      ? process.env.PAYMENT_WEBHOOK_SECRET.trim()
      : randomBytes(24).toString("hex"),
  shippingWebhookSecret:
    process.env.SHIPPING_WEBHOOK_SECRET && process.env.SHIPPING_WEBHOOK_SECRET.trim().length >= 8
      ? process.env.SHIPPING_WEBHOOK_SECRET.trim()
      : randomBytes(24).toString("hex"),
  integrationTimeoutMs: parseIntInRange(
    process.env.INTEGRATION_TIMEOUT_MS,
    3000,
    50,
    30000,
  ),
  integrationMaxRetries: parseIntInRange(
    process.env.INTEGRATION_MAX_RETRIES,
    2,
    0,
    4,
  ),
  integrationBaseBackoffMs: parseIntInRange(
    process.env.INTEGRATION_BASE_BACKOFF_MS,
    20,
    5,
    500,
  ),
};
