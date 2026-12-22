import "dotenv/config";
import { createPgDbClient, runSeed } from "../src/db";

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to run seed.");
  }
  const db = createPgDbClient(databaseUrl);
  try {
    await runSeed(db);
    console.log("Seed data applied cleanly.");
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
