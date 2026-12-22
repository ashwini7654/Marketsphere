import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { DbClient } from "./types";

export const DEFAULT_MIGRATIONS_DIR = path.resolve(
  __dirname,
  "../../db/migrations",
);
export const DEFAULT_SEED_FILE = path.resolve(
  __dirname,
  "../../db/seed/001_seed.sql",
);

export async function runMigrations(
  db: DbClient,
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
): Promise<string[]> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const entries = await readdir(migrationsDir, { withFileTypes: true });
  const sqlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const appliedRes = await db.query<{ version: string }>(
    "SELECT version FROM schema_migrations",
  );
  const applied = new Set(appliedRes.rows.map((r) => r.version));

  const newlyApplied: string[] = [];
  for (const file of sqlFiles) {
    if (applied.has(file)) continue;
    const sql = await readFile(path.join(migrationsDir, file), "utf8");
    await db.withTransaction(async (tx) => {
      if (tx.exec) {
        await tx.exec(sql);
      } else {
        await tx.query(sql);
      }
      await tx.query("INSERT INTO schema_migrations (version) VALUES ($1)", [
        file,
      ]);
    });
    newlyApplied.push(file);
  }

  return newlyApplied;
}

export async function runSeed(
  db: DbClient,
  seedFile = DEFAULT_SEED_FILE,
): Promise<void> {
  const sql = await readFile(seedFile, "utf8");
  await db.withTransaction(async (tx) => {
    if (tx.exec) {
      await tx.exec(sql);
    } else {
      await tx.query(sql);
    }
  });
}
