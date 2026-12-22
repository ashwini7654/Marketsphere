import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  CheckoutDomainError,
  DeterministicEmbeddingProvider,
  executeTransactionalCheckout,
  ingestDocument,
  retrieveIsolatedChunks,
  revokeDocument,
  runMigrations,
  runSeed,
  softDeleteDocument,
} from "../dist/db/index.js";

function createPgliteDbClient(pg) {
  return {
    async query(text, params) {
      const res = await pg.query(text, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async exec(sql) {
      return pg.exec(sql);
    },
    async withTransaction(fn) {
      await pg.exec("BEGIN");
      try {
        const result = await fn({
          async query(text, params) {
            const res = await pg.query(text, params);
            return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
          },
          async exec(sql) {
            return pg.exec(sql);
          },
        });
        await pg.exec("COMMIT");
        return result;
      } catch (err) {
        await pg.exec("ROLLBACK");
        throw err;
      }
    },
    async close() {
      await pg.close();
    },
  };
}

let pg;
let db;

beforeEach(async () => {
  pg = new PGlite();
  db = createPgliteDbClient(pg);
  await runMigrations(db);
  await runSeed(db);
});

afterEach(async () => {
  await db.close();
});

describe("Assessment 03 PostgreSQL schema, transactions, and AI retrieval", () => {
  it("applies migrations idempotently and seeds deterministic records", async () => {
    const secondRun = await runMigrations(db);
    assert.deepEqual(secondRun, []);

    // Re-running seed must be idempotent
    await runSeed(db);

    const sellers = await db.query("SELECT COUNT(*)::int AS cnt FROM sellers");
    const variants = await db.query(
      "SELECT COUNT(*)::int AS cnt FROM product_variants",
    );
    const ledger = await db.query(
      "SELECT COUNT(*)::int AS cnt FROM stock_ledger",
    );
    assert.equal(sellers.rows[0].cnt, 3);
    assert.equal(variants.rows[0].cnt, 4);
    assert.equal(ledger.rows[0].cnt, 4);
  });

  it("enforces CHECK, UNIQUE, and FOREIGN KEY constraints", async () => {
    // Negative price rejected by CHECK constraint
    await assert.rejects(
      () =>
        db.query(
          `INSERT INTO product_variants (id, product_id, seller_id, sku_code, label, price_cents, stock_on_hand)
           VALUES ('sku-bad-price', 'prd-arc-headphones', 'vnd-northstar', 'NS-BAD-1', 'Bad', -100, 5)`,
        ),
      /price_cents|check constraint/i,
    );

    // stock_reserved > stock_on_hand rejected by CHECK constraint
    await assert.rejects(
      () =>
        db.query(
          `UPDATE product_variants SET stock_reserved = 999 WHERE id = 'sku-arc-blk'`,
        ),
      /check constraint/i,
    );

    // Duplicate SKU rejected by UNIQUE constraint
    await assert.rejects(
      () =>
        db.query(
          `INSERT INTO product_variants (id, product_id, seller_id, sku_code, label, price_cents, stock_on_hand)
           VALUES ('sku-dup', 'prd-arc-headphones', 'vnd-northstar', 'NS-ARC-BLK', 'Dup', 1000, 5)`,
        ),
      /unique|duplicate/i,
    );

    // Orphan product seller FK rejected
    await assert.rejects(
      () =>
        db.query(
          `INSERT INTO products (id, seller_id, slug, name, category, description)
           VALUES ('prd-orphan', 'nonexistent-seller', 'orphan', 'Orphan Item', 'home', 'Should fail FK')`,
        ),
      /foreign key/i,
    );

    // Invalid order status rejected
    await assert.rejects(
      () =>
        db.query(
          `UPDATE orders SET status = 'bogus_status' WHERE id = 'ORD-SEED-101'`,
        ),
      /check constraint/i,
    );
  });

  it("commits multi-step checkout atomically and supports idempotency replay", async () => {
    const before = await db.query(
      "SELECT stock_on_hand, stock_reserved FROM product_variants WHERE id = 'sku-arc-blk'",
    );
    assert.equal(before.rows[0].stock_on_hand, 28);

    const input = {
      idempotencyKey: "idem-checkout-001",
      customerRef: "cust-test-01",
      customerEmail: "buyer@example.com",
      shippingRegion: "us-west",
      paymentMethod: "card_placeholder",
      discountCode: "WELCOME10",
      items: [{ variantId: "sku-arc-blk", quantity: 2 }],
    };

    const first = await executeTransactionalCheckout(db, input);
    assert.equal(first.idempotentReplay, false);
    assert.equal(first.subtotalCents, 37800);
    assert.equal(first.discountCents, 3780);

    // Replay with the same idempotencyKey must NOT deduct stock again
    const replay = await executeTransactionalCheckout(db, input);
    assert.equal(replay.idempotentReplay, true);
    assert.equal(replay.orderId, first.orderId);

    const after = await db.query(
      "SELECT stock_on_hand, stock_reserved FROM product_variants WHERE id = 'sku-arc-blk'",
    );
    assert.equal(after.rows[0].stock_on_hand, 26);
    assert.equal(after.rows[0].stock_reserved, 0);

    const ordersCount = await db.query(
      "SELECT COUNT(*)::int AS cnt FROM orders WHERE idempotency_key = 'idem-checkout-001'",
    );
    assert.equal(ordersCount.rows[0].cnt, 1);

    const ledgerRows = await db.query(
      "SELECT movement_type, quantity_delta FROM stock_ledger WHERE reference_id = $1",
      [first.orderId],
    );
    assert.equal(ledgerRows.rows.length, 1);
    assert.equal(ledgerRows.rows[0].movement_type, "sale");
    assert.equal(ledgerRows.rows[0].quantity_delta, -2);
  });

  it("rolls back stock reservation and version increment when checkout fails mid-transaction", async () => {
    const before = await db.query(
      "SELECT stock_on_hand, stock_reserved, version FROM product_variants WHERE id = 'sku-lumen-chk'",
    );

    await assert.rejects(
      () =>
        executeTransactionalCheckout(db, {
          idempotencyKey: "idem-rollback-001",
          customerRef: "cust-test-02",
          customerEmail: "rollback@example.com",
          shippingRegion: "us-east",
          paymentMethod: "card_placeholder",
          items: [{ variantId: "sku-lumen-chk", quantity: 3 }],
          simulateFailureAfterReserve: true,
        }),
      (err) => err instanceof CheckoutDomainError && err.code === "SIMULATED_FAILURE",
    );

    const after = await db.query(
      "SELECT stock_on_hand, stock_reserved, version FROM product_variants WHERE id = 'sku-lumen-chk'",
    );
    assert.deepEqual(after.rows[0], before.rows[0]);

    const reservations = await db.query(
      "SELECT COUNT(*)::int AS cnt FROM stock_reservations",
    );
    assert.equal(reservations.rows[0].cnt, 0);
  });

  it("isolates AI retrieval by tenant, seller, role, retention, deletion, and revocation", async () => {
    const embedder = new DeterministicEmbeddingProvider();

    // Public catalog doc in tenant-a
    const pubIngest = await ingestDocument(
      db,
      {
        tenantId: "tenant-a",
        sellerId: "vnd-northstar",
        sourceRef: "product:prd-arc-headphones",
        title: "Arc Wireless Headphones",
        content: "Closed-back wireless headphones with adaptive noise cancellation and 36 hour battery life.",
        roleScope: "public",
        accessScope: "public",
      },
      embedder,
    );
    assert.equal(pubIngest.reindexed, false);

    // Same content re-ingest skips re-indexing
    const unchanged = await ingestDocument(
      db,
      {
        tenantId: "tenant-a",
        sellerId: "vnd-northstar",
        sourceRef: "product:prd-arc-headphones",
        title: "Arc Wireless Headphones",
        content: "Closed-back wireless headphones with adaptive noise cancellation and 36 hour battery life.",
        roleScope: "public",
        accessScope: "public",
      },
      embedder,
    );
    assert.equal(unchanged.reindexed, false);
    assert.equal(unchanged.documentId, pubIngest.documentId);

    // Changed content triggers re-indexing atomically
    const updated = await ingestDocument(
      db,
      {
        tenantId: "tenant-a",
        sellerId: "vnd-northstar",
        sourceRef: "product:prd-arc-headphones",
        title: "Arc Wireless Headphones v2",
        content: "Updated wireless headphones with spatial audio and 40 hour battery life.",
        roleScope: "public",
        accessScope: "public",
      },
      embedder,
    );
    assert.equal(updated.reindexed, true);
    assert.equal(updated.documentId, pubIngest.documentId);

    // Seller-only confidential margin doc for Northstar in tenant-a
    await ingestDocument(
      db,
      {
        tenantId: "tenant-a",
        sellerId: "vnd-northstar",
        sourceRef: "seller-note:ns-margin",
        title: "Northstar Margin Policy",
        content: "Confidential wireless headphones wholesale margin guidance for Northstar.",
        roleScope: "seller",
        accessScope: "seller_only",
      },
      embedder,
    );

    // Admin-only doc in tenant-a
    await ingestDocument(
      db,
      {
        tenantId: "tenant-a",
        sourceRef: "admin-policy:disputes",
        title: "Admin Dispute Escalation",
        content: "Internal wireless headphones fraud escalation playbook for admins only.",
        roleScope: "admin",
        accessScope: "admin_only",
      },
      embedder,
    );

    // Another tenant's doc
    await ingestDocument(
      db,
      {
        tenantId: "tenant-b",
        sourceRef: "product:tenant-b-secret",
        title: "Tenant B Headphones",
        content: "Private tenant-b wireless headphones roadmap document.",
        roleScope: "public",
        accessScope: "tenant",
      },
      embedder,
    );

    // Expired retention doc in tenant-a
    await ingestDocument(
      db,
      {
        tenantId: "tenant-a",
        sourceRef: "product:expired-doc",
        title: "Expired Headphones Guide",
        content: "Expired wireless headphones guide past retention_until.",
        roleScope: "public",
        accessScope: "public",
        retentionUntil: "2020-01-01T00:00:00.000Z",
      },
      embedder,
    );

    // Customer in tenant-a ONLY sees public active non-expired doc
    const custHits = await retrieveIsolatedChunks(
      db,
      "wireless headphones",
      { tenantId: "tenant-a", role: "customer" },
      embedder,
    );
    assert.deepEqual(
      custHits.map((h) => h.sourceRef),
      ["product:prd-arc-headphones"],
    );

    // Different seller (Atelier) MUST NOT see Northstar's seller_only doc or admin doc
    const atelierHits = await retrieveIsolatedChunks(
      db,
      "wireless headphones",
      { tenantId: "tenant-a", role: "seller", sellerId: "vnd-atelier" },
      embedder,
    );
    assert.equal(
      atelierHits.some((h) => h.sourceRef === "seller-note:ns-margin"),
      false,
    );
    assert.equal(
      atelierHits.some((h) => h.sourceRef === "admin-policy:disputes"),
      false,
    );

    // Owning seller (Northstar) DOES see its seller_only doc, NOT admin doc or tenant-b
    const nsHits = await retrieveIsolatedChunks(
      db,
      "wireless headphones",
      { tenantId: "tenant-a", role: "seller", sellerId: "vnd-northstar" },
      embedder,
    );
    assert.ok(nsHits.some((h) => h.sourceRef === "seller-note:ns-margin"));
    assert.equal(
      nsHits.some((h) => h.sourceRef === "admin-policy:disputes"),
      false,
    );
    assert.equal(
      nsHits.some((h) => h.tenantId === "tenant-b"),
      false,
    );

    // Soft delete removes document from retrieval immediately
    await softDeleteDocument(db, "tenant-a", "seller-note:ns-margin");
    const nsAfterDelete = await retrieveIsolatedChunks(
      db,
      "wireless headphones",
      { tenantId: "tenant-a", role: "seller", sellerId: "vnd-northstar" },
      embedder,
    );
    assert.equal(
      nsAfterDelete.some((h) => h.sourceRef === "seller-note:ns-margin"),
      false,
    );

    // Revoke removes admin document from admin retrieval immediately
    await revokeDocument(db, "tenant-a", "admin-policy:disputes");
    const adminAfterRevoke = await retrieveIsolatedChunks(
      db,
      "wireless headphones",
      { tenantId: "tenant-a", role: "admin" },
      embedder,
    );
    assert.equal(
      adminAfterRevoke.some((h) => h.sourceRef === "admin-policy:disputes"),
      false,
    );
  });
});
