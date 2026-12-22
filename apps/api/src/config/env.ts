import "dotenv/config";

export interface AppConfig {
  nodeEnv: string;
  serviceName: string;
  port: number;
  corsOrigin: string;
  pricingFeedUrl: string;
  aiAssistantEnabled: boolean;
}

function parsePort(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535
    ? parsed
    : fallback;
}

export const config: AppConfig = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  serviceName: "marketsphere-api",
  port: parsePort(process.env.PORT ?? process.env.API_PORT, 4000),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:3000",
  pricingFeedUrl: process.env.PRICING_FEED_URL ?? "http://localhost:8000",
  aiAssistantEnabled: (process.env.AI_ASSISTANT_ENABLED ?? "true") !== "false",
};
