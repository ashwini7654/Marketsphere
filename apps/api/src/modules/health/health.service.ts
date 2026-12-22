import { config } from "../../config/env";

export interface HealthPayload {
  status: "ok";
  service: string;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
}

export interface ReadinessPayload {
  status: "ready";
  service: string;
  checks: {
    database: "not_configured";
    redis: "not_configured";
    pricingFeed: "not_configured";
  };
  timestamp: string;
}

export function getHealthStatus(): HealthPayload {
  return {
    status: "ok",
    service: config.serviceName,
    environment: config.nodeEnv,
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  };
}

export function getReadinessStatus(): ReadinessPayload {
  return {
    status: "ready",
    service: config.serviceName,
    checks: {
      database: "not_configured",
      redis: "not_configured",
      pricingFeed: "not_configured",
    },
    timestamp: new Date().toISOString(),
  };
}
