import "dotenv/config";
import { createPgDbClient, runMigrations } from "../src/db";

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to run migrations.");
  }
  const db = createPgDbClient(databaseUrl);
  try {
    const applied = await runMigrations(db);
    console.log(
      applied.length > 0
        ? `Applied migrations: ${applied.join(", ")}`
        : "Database schema is already up to date.",
    );
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
