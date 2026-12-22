import { Pool, type PoolClient, type PoolConfig } from "pg";
import type { DbClient, DbExecutor, DbQueryResult, QueryResultRow } from "./types";

/**
 * Normalizes pg connection options so `sslmode=require` matches standard libpq
 * semantics (encrypted TLS, works with AWS RDS/Lightsail self-signed chain)
 * without triggering pg-connection-string deprecation warnings.
 * Use `sslmode=verify-full` (with a CA bundle) for strict chain verification.
 */
export function buildPgConnectionOptions(connectionString: string): PoolConfig {
  try {
    const parsed = new URL(connectionString);
    const sslMode = parsed.searchParams.get("sslmode");
    const hasCustomCa = Boolean(process.env.PGSSLROOTCERT || process.env.NODE_EXTRA_CA_CERTS);
    if (sslMode === "require" && !hasCustomCa) {
      parsed.searchParams.delete("sslmode");
      parsed.searchParams.delete("uselibpqcompat");
      return {
        connectionString: parsed.toString(),
        ssl: { rejectUnauthorized: false },
      };
    }
  } catch {
    // Fall back to passing the raw connection string.
  }
  return { connectionString };
}

function wrapPoolClient(client: PoolClient): DbExecutor {
  return {
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<T>> {
      const res = await client.query<T>(text, params as unknown[] | undefined);
      return { rows: res.rows, rowCount: res.rowCount };
    },
    async exec(sql: string) {
      return client.query(sql);
    },
  };
}

export function createPgDbClient(connectionString: string): DbClient {
  const pool = new Pool({
    ...buildPgConnectionOptions(connectionString),
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  return {
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<T>> {
      const res = await pool.query<T>(text, params as unknown[] | undefined);
      return { rows: res.rows, rowCount: res.rowCount };
    },
    async exec(sql: string) {
      return pool.query(sql);
    },
    async withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(wrapPoolClient(client));
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}
