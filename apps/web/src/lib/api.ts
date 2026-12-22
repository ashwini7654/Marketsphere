import { env } from "@/lib/env";

export interface HealthResponse {
  status: string;
  service: string;
  timestamp: string;
  uptimeSeconds?: number;
}

export interface ReadinessResponse {
  status: string;
  service: string;
  checks: Record<string, string>;
  timestamp: string;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${env.apiUrl}${path}`, {
    headers: {
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Request to ${path} failed with status ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export function fetchApiHealth(): Promise<HealthResponse> {
  return getJson<HealthResponse>("/health");
}

export function fetchApiReadiness(): Promise<ReadinessResponse> {
  return getJson<ReadinessResponse>("/ready");
}
