import { config } from "../config/env";
import { createPgDbClient } from "./pool";
import type { DbClient } from "./types";

let injectedDb: DbClient | null | undefined = undefined;
let defaultPgDb: DbClient | null = null;

/**
 * Returns the active PostgreSQL DbClient when DATABASE_URL is configured
 * (or when a DbClient such as PGlite is injected for tests), or null when
 * running in in-memory mode.
 */
export function getRuntimeDb(): DbClient | null {
  if (injectedDb !== undefined) {
    return injectedDb;
  }
  if (!config.databaseUrl) {
    return null;
  }
  if (!defaultPgDb) {
    defaultPgDb = createPgDbClient(config.databaseUrl);
  }
  return defaultPgDb;
}

/**
 * Overrides the runtime DbClient (e.g., inject PGlite in tests or force null
 * to exercise in-memory fallback). Pass `undefined` to restore default env behavior.
 */
export function setRuntimeDb(client: DbClient | null | undefined): void {
  injectedDb = client;
}

/**
 * Closes the lazily created pg Pool during graceful shutdown.
 */
export async function closeRuntimeDb(): Promise<void> {
  if (defaultPgDb) {
    const closing = defaultPgDb;
    defaultPgDb = null;
    await closing.close().catch(() => undefined);
  }
}
