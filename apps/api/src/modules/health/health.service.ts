import net from "node:net";
import { Client } from "pg";
import { config } from "../../config/env";
import { buildPgConnectionOptions } from "../../db/pool";

export type DependencyCheckState = "ready" | "unavailable" | "not_configured";

export interface HealthPayload {
  status: "ok";
  service: string;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
}

export interface ReadinessPayload {
  status: "ready" | "degraded";
  service: string;
  checks: {
    database: DependencyCheckState;
    redis: DependencyCheckState;
    pricingFeed: DependencyCheckState;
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

async function probePostgres(url: string | undefined): Promise<DependencyCheckState> {
  if (!url) return "not_configured";
  const client = new Client({
    ...buildPgConnectionOptions(url),
    connectionTimeoutMillis: 1500,
    query_timeout: 1500,
  });
  try {
    await client.connect();
    await client.query("SELECT 1");
    return "ready";
  } catch {
    return "unavailable";
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function probeRedis(url: string | undefined): Promise<DependencyCheckState> {
  if (!url) return "not_configured";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "unavailable";
  }
  const host = parsed.hostname;
  const port = Number(parsed.port || 6379);

  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (state: DependencyCheckState) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(state);
    };

    socket.setTimeout(1500, () => finish("unavailable"));
    socket.on("error", () => finish("unavailable"));
    socket.on("connect", () => {
      socket.write("PING\r\n");
    });
    socket.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      finish(text.includes("+PONG") ? "ready" : "unavailable");
    });
  });
}

async function probePricingFeed(
  configured: boolean,
  baseUrl: string,
): Promise<DependencyCheckState> {
  if (!configured) return "not_configured";
  try {
    const target = `${baseUrl.replace(/\/+$/, "")}/health`;
    const res = await fetch(target, { signal: AbortSignal.timeout(1500) });
    return res.ok ? "ready" : "unavailable";
  } catch {
    return "unavailable";
  }
}

export async function getReadinessStatus(): Promise<ReadinessPayload> {
  const [database, redis, pricingFeed] = await Promise.all([
    probePostgres(config.databaseUrl),
    probeRedis(config.redisUrl),
    probePricingFeed(config.pricingFeedConfigured, config.pricingFeedUrl),
  ]);

  const anyUnavailable =
    database === "unavailable" ||
    redis === "unavailable" ||
    pricingFeed === "unavailable";

  return {
    status: anyUnavailable ? "degraded" : "ready",
    service: config.serviceName,
    checks: {
      database,
      redis,
      pricingFeed,
    },
    timestamp: new Date().toISOString(),
  };
}
