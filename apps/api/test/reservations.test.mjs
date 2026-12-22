import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import request from "supertest";
import { createApp } from "../dist/app.js";
import { config } from "../dist/config/env.js";
import { store } from "../dist/data/store.js";
import {
  commitReservationInDb,
  releaseReservationInDb,
  ReservationError,
  reserveStockInDb,
  restockVariantInDb,
  runMigrations,
  runSeed,
  setRuntimeDb,
  sweepExpiredReservationsInDb,
} from "../dist/db/index.js";
import { reservationStore } from "../dist/modules/reservations/index.js";
import {
  invokeAllowlistedTool,
  workflowStore,
} from "../dist/modules/workflows/index.js";

const app = createApp();

function createPgliteDbClient(pg) {
  // PGlite uses a single underlying connection; serialize transactions like
  // independent PostgreSQL sessions waiting on row locks (`SELECT ... FOR UPDATE`).
  let txChain = Promise.resolve();

  return {
    async query(text, params) {
      const res = await pg.query(text, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async exec(sql) {
      return pg.exec(sql);
    },
    withTransaction(fn) {
      const run = async () => {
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
      };
      const next = txChain.then(run, run);
      txChain = next.catch(() => undefined);
      return next;
    },
    async close() {
      await pg.close();
    },
  };
}

beforeEach(() => {
  store.reset();
  reservationStore.reset();
  workflowStore.reset();
  config.agentWorkflowEnabled = true;
});

describe("Assessment 07 Inventory Reservation Engine (PGlite PostgreSQL)", () => {
  it("prevents double-reservation on the last available unit and supports idempotent replay", async () => {
    const pg = new PGlite();
    const db = createPgliteDbClient(pg);
    try {
      await runMigrations(db);
      await runSeed(db);

      // Force exactly 1 available unit on sku-arc-slv
      await db.query(
        "UPDATE product_variants SET stock_on_hand = 1, stock_reserved = 0 WHERE id = 'sku-arc-slv'",
      );

      // Concurrent reserve race for the last unit
      const results = await Promise.allSettled([
        reserveStockInDb(db, {
          variantId: "sku-arc-slv",
          quantity: 1,
          idempotencyKey: "pg-race-user-a",
        }),
        reserveStockInDb(db, {
          variantId: "sku-arc-slv",
          quantity: 1,
          idempotencyKey: "pg-race-user-b",
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);
      assert.ok(rejected[0].reason instanceof ReservationError);
      assert.equal(rejected[0].reason.statusCode, 409);

      const winner = fulfilled[0].value;
      assert.equal(winner.status, "RESERVED");

      // Idempotent duplicate reserve replays winner cleanly
      const replay = await reserveStockInDb(db, {
        variantId: "sku-arc-slv",
        quantity: 1,
        idempotencyKey: winner.idempotencyKey,
      });
      assert.equal(replay.idempotentReplay, true);
      assert.equal(replay.id, winner.id);

      // Commit reservation + idempotent duplicate commit
      const committed = await commitReservationInDb(db, {
        reservationId: winner.id,
        idempotencyKey: "pg-commit-1",
        orderId: "ORD-SEED-101",
      });
      assert.equal(committed.status, "COMMITTED");

      const commitReplay = await commitReservationInDb(db, {
        reservationId: winner.id,
        idempotencyKey: "pg-commit-1",
      });
      assert.equal(commitReplay.idempotentReplay, true);

      // Invalid transition: COMMITTED -> RELEASED rejected with 409
      await assert.rejects(
        () =>
          releaseReservationInDb(db, {
            reservationId: winner.id,
            idempotencyKey: "pg-bad-release",
          }),
        (err) => err instanceof ReservationError && err.statusCode === 409,
      );

      // Restock + duplicate replay
      const restock1 = await restockVariantInDb(db, {
        variantId: "sku-arc-slv",
        quantity: 5,
        idempotencyKey: "pg-restock-1",
      });
      assert.equal(restock1.stockOnHand, 5);
      const restock2 = await restockVariantInDb(db, {
        variantId: "sku-arc-slv",
        quantity: 5,
        idempotencyKey: "pg-restock-1",
      });
      assert.equal(restock2.idempotentReplay, true);
      assert.equal(restock2.stockOnHand, 5);
    } finally {
      await db.close();
    }
  });

  it("expires overdue RESERVED holds and releases stock back via sweep", async () => {
    const pg = new PGlite();
    const db = createPgliteDbClient(pg);
    try {
      await runMigrations(db);
      await runSeed(db);

      const pastIso = new Date(Date.now() - 3600_000).toISOString();
      const res = await reserveStockInDb(db, {
        variantId: "sku-lumen-chk",
        quantity: 4,
        ttlSeconds: 60,
        nowIso: pastIso,
        idempotencyKey: "pg-exp-1",
      });
      assert.equal(res.status, "RESERVED");

      const mid = await db.query(
        "SELECT stock_reserved FROM product_variants WHERE id = 'sku-lumen-chk'",
      );
      assert.equal(mid.rows[0].stock_reserved, 4);

      const sweep = await sweepExpiredReservationsInDb(db);
      assert.equal(sweep.expiredCount, 1);
      assert.equal(sweep.releasedQuantity, 4);

      const after = await db.query(
        "SELECT stock_reserved FROM product_variants WHERE id = 'sku-lumen-chk'",
      );
      assert.equal(after.rows[0].stock_reserved, 0);

      // Second sweep is safe no-op
      const sweep2 = await sweepExpiredReservationsInDb(db);
      assert.equal(sweep2.expiredCount, 0);
    } finally {
      await db.close();
    }
  });

  it("wires live REST /api/v1/reservations endpoints to PostgreSQL when runtime DB is set", async () => {
    const pg = new PGlite();
    const db = createPgliteDbClient(pg);
    try {
      await runMigrations(db);
      await runSeed(db);
      setRuntimeDb(db);

      const reserve = await request(app)
        .post("/api/v1/reservations")
        .set("x-actor-role", "customer")
        .set("Idempotency-Key", "http-pg-res-1")
        .send({ skuId: "sku-arc-slv", quantity: 1, ttlSeconds: 300 });
      assert.equal(reserve.status, 201);
      assert.equal(reserve.body.backend, "postgres");

      const list = await request(app)
        .get("/api/v1/reservations?skuId=sku-arc-slv")
        .set("x-actor-role", "warehouse_operator");
      assert.equal(list.status, 200);
      assert.equal(list.body.backend, "postgres");
      assert.equal(list.body.total, 1);

      const ledger = await request(app)
        .get("/api/v1/reservations/ledger?skuId=sku-arc-slv")
        .set("x-actor-role", "warehouse_operator");
      assert.equal(ledger.status, 200);
      assert.equal(ledger.body.backend, "postgres");
      assert.ok(ledger.body.total >= 1);

      const release = await request(app)
        .post(`/api/v1/reservations/${reserve.body.item.id}/release`)
        .set("x-actor-role", "customer")
        .set("Idempotency-Key", "http-pg-rel-1")
        .send({ reason: "User cancelled" });
      assert.equal(release.status, 200);
      assert.equal(release.body.backend, "postgres");
      assert.equal(release.body.item.status, "RELEASED");
    } finally {
      setRuntimeDb(undefined);
      await db.close();
    }
  });
});

describe("Assessment 07 Reservations REST & Stateful Agentic Workflow", () => {
  it("enforces authentication, RBAC, and internal service token on reservation routes", async () => {
    // Unauthenticated callers rejected with 401
    assert.equal((await request(app).get("/api/v1/reservations")).status, 401);
    assert.equal((await request(app).get("/api/v1/reservations/ledger")).status, 401);
    assert.equal(
      (
        await request(app)
          .post("/api/v1/reservations")
          .set("Idempotency-Key", "unauth-res-1")
          .send({ skuId: "sku-tot-tan", quantity: 1 })
      ).status,
      401,
    );
    assert.equal(
      (
        await request(app)
          .post("/api/v1/reservations/restock")
          .set("Idempotency-Key", "unauth-restock-1")
          .send({ skuId: "sku-tot-tan", quantity: 1 })
      ).status,
      401,
    );
    assert.equal(
      (await request(app).post("/api/v1/reservations/sweep").send({})).status,
      401,
    );

    // Customer cannot read ledger, restock, or sweep -> 403
    assert.equal(
      (
        await request(app)
          .get("/api/v1/reservations/ledger")
          .set("x-actor-role", "customer")
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .post("/api/v1/reservations/restock")
          .set("x-actor-role", "customer")
          .set("Idempotency-Key", "cust-restock-1")
          .send({ skuId: "sku-tot-tan", quantity: 1 })
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .post("/api/v1/reservations/sweep")
          .set("x-actor-role", "customer")
          .send({})
      ).status,
      403,
    );

    // Internal service token validation for expiry-worker sweep
    assert.equal(
      (
        await request(app)
          .post("/api/v1/reservations/sweep")
          .set("X-Internal-Service-Token", "wrong-token-value")
          .send({})
      ).status,
      401,
    );
    assert.equal(
      (
        await request(app)
          .post("/api/v1/reservations/sweep")
          .set("X-Internal-Service-Token", config.internalServiceToken)
          .send({})
      ).status,
      200,
    );
  });

  it("handles concurrent REST last-unit race, TTL sweep, idempotency, and invalid transitions", async () => {
    // Field Tan tote has stock = 2; set to 1
    const tote = store.findSku("sku-tot-tan");
    tote.product.skus[tote.skuIndex].stock = 1;

    const [a, b] = await Promise.all([
      request(app)
        .post("/api/v1/reservations")
        .set("x-actor-role", "customer")
        .set("x-user-id", "usr-cust-a")
        .set("Idempotency-Key", "api-race-a")
        .send({ skuId: "sku-tot-tan", quantity: 1, ttlSeconds: 300 }),
      request(app)
        .post("/api/v1/reservations")
        .set("x-actor-role", "customer")
        .set("x-user-id", "usr-cust-b")
        .set("Idempotency-Key", "api-race-b")
        .send({ skuId: "sku-tot-tan", quantity: 1, ttlSeconds: 300 }),
    ]);

    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    const winnerRes = a.status === 201 ? a : b;
    const resId = winnerRes.body.item.id;
    const winnerKey = winnerRes.body.item.idempotencyKey;

    // Replay returns 200 idempotentReplay
    const replay = await request(app)
      .post("/api/v1/reservations")
      .set("x-actor-role", "customer")
      .set("Idempotency-Key", winnerKey)
      .send({ skuId: "sku-tot-tan", quantity: 1 });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.idempotentReplay, true);

    // Release -> valid, then commit -> 409 invalid transition
    const rel = await request(app)
      .post(`/api/v1/reservations/${resId}/release`)
      .set("x-actor-role", "customer")
      .set("Idempotency-Key", "api-rel-1")
      .send({ reason: "Customer cancelled" });
    assert.equal(rel.status, 200);
    assert.equal(rel.body.item.status, "RELEASED");

    const badCommit = await request(app)
      .post(`/api/v1/reservations/${resId}/commit`)
      .set("x-actor-role", "customer")
      .set("Idempotency-Key", "api-bad-commit")
      .send({});
    assert.equal(badCommit.status, 409);

    // Sweep endpoint expires short-TTL hold
    const expHold = await request(app)
      .post("/api/v1/reservations")
      .set("x-actor-role", "customer")
      .set("Idempotency-Key", "api-exp-hold")
      .send({ skuId: "sku-tot-tan", quantity: 1, ttlSeconds: 1 });
    assert.equal(expHold.status, 201);

    const futureIso = new Date(Date.now() + 10_000).toISOString();
    const sweepRes = await request(app)
      .post("/api/v1/reservations/sweep")
      .set("x-actor-role", "warehouse_operator")
      .send({ nowIso: futureIso });
    assert.equal(sweepRes.status, 200);
    assert.equal(sweepRes.body.expiredCount, 1);

    const ledgerRes = await request(app)
      .get("/api/v1/reservations/ledger?skuId=sku-tot-tan")
      .set("x-actor-role", "warehouse_operator");
    assert.equal(ledgerRes.status, 200);
    assert.ok(ledgerRes.body.total >= 4);
  });

  it("runs stateful agentic workflow with checkpoint resume, HITL approval, bounds, and feature flag", async () => {
    const beforeStock = store.findSku("sku-arc-slv").product.skus[1].stock;

    // 1. Start paused at INSPECTING checkpoint
    const started = await request(app)
      .post("/api/v1/workflows/resolutions")
      .set("x-actor-role", "support_agent")
      .set("x-user-id", "usr-support")
      .send({
        issueType: "low_stock_restock",
        skuId: "sku-arc-slv",
        requestedQuantity: 5,
        reason: "Replenish low stock before weekend promotion",
        simulateInterruption: true,
      });
    assert.equal(started.status, 201);
    const wfId = started.body.workflow.id;
    assert.equal(started.body.workflow.status, "INSPECTING");

    // 2. Resume from checkpoint -> advances to AWAITING_APPROVAL
    const resumed = await request(app).post(
      `/api/v1/workflows/resolutions/${wfId}/resume`,
    );
    assert.equal(resumed.status, 200);
    assert.equal(resumed.body.workflow.status, "AWAITING_APPROVAL");
    assert.equal(resumed.body.workflow.proposedAction.kind, "restock");

    // Stock MUST NOT have changed before human approval!
    assert.equal(
      store.findSku("sku-arc-slv").product.skus[1].stock,
      beforeStock,
    );

    // Non-admin cannot approve -> 403
    assert.equal(
      (
        await request(app)
          .post(`/api/v1/workflows/resolutions/${wfId}/approve`)
          .set("x-actor-role", "support_agent")
          .set("x-user-id", "usr-support-2")
          .send({ decision: "approved" })
      ).status,
      403,
    );

    // Admin approves -> executes idempotent restock -> COMPLETED
    const approved = await request(app)
      .post(`/api/v1/workflows/resolutions/${wfId}/approve`)
      .set("x-actor-role", "admin")
      .set("x-user-id", "usr-admin")
      .send({ decision: "approved", note: "Approved replenishment" });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.workflow.status, "COMPLETED");
    assert.equal(
      store.findSku("sku-arc-slv").product.skus[1].stock,
      beforeStock + 5,
    );

    // Bounded iteration limit escalates cleanly
    const bounded = await request(app)
      .post("/api/v1/workflows/resolutions")
      .set("x-actor-role", "support_agent")
      .send({
        issueType: "low_stock_restock",
        skuId: "sku-arc-slv",
        requestedQuantity: 3,
        reason: "Test maxSteps escalation bound",
        maxSteps: 1,
      });
    assert.equal(bounded.status, 201);
    assert.equal(bounded.body.workflow.status, "ESCALATED");

    // Tool permission + Zod argument validation check
    assert.throws(() =>
      invokeAllowlistedTool(bounded.body.workflow, "execute_restock", {
        skuId: "sku-arc-slv",
        quantity: 5,
        idempotencyKey: "bad-step",
      }),
    );

    // Disabling AGENT_WORKFLOW_ENABLED leaves core reservations 100% usable
    config.agentWorkflowEnabled = false;
    const wfDisabled = await request(app)
      .post("/api/v1/workflows/resolutions")
      .send({
        issueType: "unknown_issue",
        reason: "Workflow should be disabled",
      });
    assert.equal(wfDisabled.status, 503);
    assert.equal(wfDisabled.body.error.code, "AGENT_WORKFLOW_DISABLED");

    const reserveStillWorks = await request(app)
      .post("/api/v1/reservations")
      .set("x-actor-role", "customer")
      .set("Idempotency-Key", "res-while-wf-off")
      .send({ skuId: "sku-arc-blk", quantity: 1 });
    assert.equal(reserveStillWorks.status, 201);
  });
});
