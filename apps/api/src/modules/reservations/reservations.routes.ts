import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { Router } from "express";
import { z } from "zod";
import { config } from "../../config/env";
import {
  commitReservationInDb,
  getRuntimeDb,
  releaseReservationInDb,
  ReservationError,
  reserveStockInDb,
  restockVariantInDb,
  sweepExpiredReservationsInDb,
} from "../../db";
import { requireAuth, requireRole } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";
import {
  ALLOWED_RESERVATION_TRANSITIONS,
  reservationStore,
} from "./reservations.service";

export const reservationsRouter = Router();

function toHttpError(err: unknown): unknown {
  if (err instanceof ReservationError) {
    return new HttpError(err.statusCode, err.code, err.message);
  }
  return err;
}

const DB_STATUS_TO_PUBLIC: Record<string, "RESERVED" | "COMMITTED" | "RELEASED" | "EXPIRED"> = {
  active: "RESERVED",
  committed: "COMMITTED",
  released: "RELEASED",
  expired: "EXPIRED",
};

const PUBLIC_STATUS_TO_DB: Record<string, string> = {
  RESERVED: "active",
  COMMITTED: "committed",
  RELEASED: "released",
  EXPIRED: "expired",
};

function matchesInternalToken(provided: string | undefined): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided.trim());
  const b = Buffer.from(config.internalServiceToken);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function requireSweepAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const internalHeader = req.header("x-internal-service-token");
  if (internalHeader !== undefined) {
    if (matchesInternalToken(internalHeader)) {
      next();
      return;
    }
    next(
      new HttpError(
        401,
        "INVALID_SERVICE_TOKEN",
        "Invalid internal service token.",
      ),
    );
    return;
  }
  requireRole("warehouse_operator", "admin")(req, _res, next);
}

const reserveSchema = z.object({
  skuId: z.string().trim().min(1),
  quantity: z.coerce.number().int().min(1).max(100),
  ttlSeconds: z.coerce.number().int().min(1).max(86400).default(900),
  orderId: z.string().trim().max(80).optional(),
  idempotencyKey: z.string().trim().min(3).max(128).optional(),
});

const commitOrReleaseSchema = z.object({
  idempotencyKey: z.string().trim().min(3).max(128).optional(),
  orderId: z.string().trim().max(80).optional(),
  reason: z.string().trim().max(240).optional(),
});

const restockSchema = z.object({
  skuId: z.string().trim().min(1),
  quantity: z.coerce.number().int().min(1).max(10000),
  idempotencyKey: z.string().trim().min(3).max(128).optional(),
  note: z.string().trim().max(240).optional(),
});

const sweepSchema = z.object({
  nowIso: z.string().datetime().optional(),
});

function resolveIdempotencyKey(
  headerVal: string | undefined,
  bodyVal: string | undefined,
): string {
  const key = (headerVal?.trim() || bodyVal?.trim() || "");
  if (key.length < 3) {
    throw new HttpError(
      400,
      "IDEMPOTENCY_KEY_REQUIRED",
      "Provide an idempotencyKey in the body or Idempotency-Key header.",
    );
  }
  return key;
}

reservationsRouter.get(
  "/",
  requireRole("seller", "warehouse_operator", "support_agent", "admin"),
  async (req, res, next) => {
    try {
      const status =
        typeof req.query.status === "string"
          ? req.query.status.toUpperCase()
          : undefined;
      const skuId =
        typeof req.query.skuId === "string" ? req.query.skuId : undefined;

      const db = getRuntimeDb();
      if (db) {
        const params: unknown[] = [];
        const clauses: string[] = [];
        if (status && PUBLIC_STATUS_TO_DB[status]) {
          params.push(PUBLIC_STATUS_TO_DB[status]);
          clauses.push(`status = $${params.length}`);
        }
        if (skuId) {
          params.push(skuId);
          clauses.push(`variant_id = $${params.length}`);
        }
        const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
        const result = await db.query(
          `SELECT id, variant_id, order_id, cart_id, quantity, status, idempotency_key, expires_at
           FROM stock_reservations ${where}
           ORDER BY created_at DESC`,
          params,
        );
        const items = result.rows.map((row) => ({
          id: String(row.id),
          skuId: String(row.variant_id),
          orderId: row.order_id ? String(row.order_id) : undefined,
          cartId: row.cart_id ? String(row.cart_id) : undefined,
          quantity: Number(row.quantity),
          status: DB_STATUS_TO_PUBLIC[String(row.status)] ?? "RESERVED",
          idempotencyKey: String(row.idempotency_key),
          expiresAt:
            row.expires_at instanceof Date
              ? row.expires_at.toISOString()
              : String(row.expires_at),
        }));
        res.status(200).json({
          items,
          total: items.length,
          backend: "postgres",
          requestId: req.requestId,
        });
        return;
      }

      const items = reservationStore.reservations.filter((r) => {
        if (status && r.status !== status) return false;
        if (skuId && r.skuId !== skuId) return false;
        return true;
      });

      res.status(200).json({
        items,
        total: items.length,
        backend: "memory",
        requestId: req.requestId,
      });
    } catch (err) {
      next(toHttpError(err));
    }
  },
);

reservationsRouter.get(
  "/ledger",
  requireRole("warehouse_operator", "support_agent", "admin"),
  async (req, res, next) => {
    try {
      const skuId =
        typeof req.query.skuId === "string" ? req.query.skuId : undefined;
      const db = getRuntimeDb();
      if (db) {
        const result = await db.query(
          skuId
            ? `SELECT id, variant_id, movement_type, quantity_delta, reference_type, reference_id, idempotency_key, note, created_at
               FROM stock_ledger WHERE variant_id = $1 ORDER BY created_at DESC`
            : `SELECT id, variant_id, movement_type, quantity_delta, reference_type, reference_id, idempotency_key, note, created_at
               FROM stock_ledger ORDER BY created_at DESC`,
          skuId ? [skuId] : [],
        );
        const items = result.rows.map((row) => ({
          id: String(row.id),
          skuId: String(row.variant_id),
          movementType: String(row.movement_type),
          quantityDelta: Number(row.quantity_delta),
          referenceType: row.reference_type ? String(row.reference_type) : undefined,
          referenceId: row.reference_id ? String(row.reference_id) : undefined,
          idempotencyKey: String(row.idempotency_key),
          note: row.note ? String(row.note) : undefined,
          createdAt:
            row.created_at instanceof Date
              ? row.created_at.toISOString()
              : String(row.created_at),
        }));
        res.status(200).json({
          items,
          total: items.length,
          backend: "postgres",
          requestId: req.requestId,
        });
        return;
      }

      const items = skuId
        ? reservationStore.ledger.filter((e) => e.skuId === skuId)
        : reservationStore.ledger;
      res.status(200).json({
        items,
        total: items.length,
        backend: "memory",
        requestId: req.requestId,
      });
    } catch (err) {
      next(toHttpError(err));
    }
  },
);

reservationsRouter.post("/sweep", requireSweepAuth, async (req, res, next) => {
  try {
    const input = sweepSchema.parse(req.body ?? {});
    const db = getRuntimeDb();
    if (db) {
      const result = await sweepExpiredReservationsInDb(db, {
        nowIso: input.nowIso,
      });
      res.status(200).json({
        ...result,
        backend: "postgres",
        requestId: req.requestId,
      });
      return;
    }

    const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
    const result = reservationStore.sweepExpired(nowMs);
    res.status(200).json({
      ...result,
      backend: "memory",
      requestId: req.requestId,
    });
  } catch (err) {
    next(toHttpError(err));
  }
});

reservationsRouter.post(
  "/restock",
  requireRole("seller", "warehouse_operator", "admin"),
  async (req, res, next) => {
    try {
      const input = restockSchema.parse(req.body);
      const idempotencyKey = resolveIdempotencyKey(
        req.header("idempotency-key"),
        input.idempotencyKey,
      );
      const db = getRuntimeDb();
      if (db) {
        const result = await restockVariantInDb(db, {
          variantId: input.skuId,
          quantity: input.quantity,
          idempotencyKey,
          note: input.note,
        });
        res.status(result.idempotentReplay ? 200 : 201).json({
          skuId: result.variantId,
          stockOnHand: result.stockOnHand,
          replayed: result.idempotentReplay,
          backend: "postgres",
          requestId: req.requestId,
        });
        return;
      }

      const result = reservationStore.restock({
        skuId: input.skuId,
        quantity: input.quantity,
        idempotencyKey,
        note: input.note,
      });
      res.status(result.replayed ? 200 : 201).json({
        ...result,
        backend: "memory",
        requestId: req.requestId,
      });
    } catch (err) {
      next(toHttpError(err));
    }
  },
);

reservationsRouter.get("/:id", requireAuth, async (req, res, next) => {
  try {
    const db = getRuntimeDb();
    if (db) {
      const result = await db.query(
        `SELECT id, variant_id, order_id, cart_id, quantity, status, idempotency_key, expires_at
         FROM stock_reservations WHERE id = $1`,
        [req.params.id],
      );
      if (result.rows.length === 0) {
        throw new HttpError(404, "NOT_FOUND", "Reservation not found.");
      }
      const row = result.rows[0];
      const status = DB_STATUS_TO_PUBLIC[String(row.status)] ?? "RESERVED";
      res.status(200).json({
        item: {
          id: String(row.id),
          skuId: String(row.variant_id),
          orderId: row.order_id ? String(row.order_id) : undefined,
          cartId: row.cart_id ? String(row.cart_id) : undefined,
          quantity: Number(row.quantity),
          status,
          idempotencyKey: String(row.idempotency_key),
          expiresAt:
            row.expires_at instanceof Date
              ? row.expires_at.toISOString()
              : String(row.expires_at),
        },
        allowedNextStatuses: ALLOWED_RESERVATION_TRANSITIONS[status],
        backend: "postgres",
        requestId: req.requestId,
      });
      return;
    }

    const reservation = reservationStore.reservations.find(
      (r) => r.id === req.params.id,
    );
    if (!reservation) {
      throw new HttpError(404, "NOT_FOUND", "Reservation not found.");
    }
    res.status(200).json({
      item: reservation,
      allowedNextStatuses: ALLOWED_RESERVATION_TRANSITIONS[reservation.status],
      backend: "memory",
      requestId: req.requestId,
    });
  } catch (err) {
    next(toHttpError(err));
  }
});

reservationsRouter.post("/", requireAuth, async (req, res, next) => {
  try {
    const input = reserveSchema.parse(req.body);
    const idempotencyKey = resolveIdempotencyKey(
      req.header("idempotency-key"),
      input.idempotencyKey,
    );
    const db = getRuntimeDb();
    if (db) {
      const record = await reserveStockInDb(db, {
        variantId: input.skuId,
        quantity: input.quantity,
        ttlSeconds: input.ttlSeconds,
        orderId: input.orderId,
        idempotencyKey,
      });
      res.status(record.idempotentReplay ? 200 : 201).json({
        item: {
          id: record.id,
          skuId: record.variantId,
          orderId: record.orderId ?? undefined,
          quantity: record.quantity,
          status: record.status,
          idempotencyKey: record.idempotencyKey,
          expiresAt: record.expiresAt,
        },
        idempotentReplay: record.idempotentReplay,
        backend: "postgres",
        requestId: req.requestId,
      });
      return;
    }

    const { reservation, replayed } = reservationStore.reserve({
      skuId: input.skuId,
      quantity: input.quantity,
      ttlSeconds: input.ttlSeconds,
      orderId: input.orderId,
      idempotencyKey,
    });
    res.status(replayed ? 200 : 201).json({
      item: reservation,
      idempotentReplay: replayed,
      backend: "memory",
      requestId: req.requestId,
    });
  } catch (err) {
    next(toHttpError(err));
  }
});

reservationsRouter.post("/:id/commit", requireAuth, async (req, res, next) => {
  try {
    const input = commitOrReleaseSchema.parse(req.body ?? {});
    const idempotencyKey = resolveIdempotencyKey(
      req.header("idempotency-key"),
      input.idempotencyKey,
    );
    const db = getRuntimeDb();
    if (db) {
      const record = await commitReservationInDb(db, {
        reservationId: req.params.id,
        idempotencyKey,
        orderId: input.orderId,
      });
      res.status(200).json({
        item: {
          id: record.id,
          skuId: record.variantId,
          orderId: record.orderId ?? undefined,
          quantity: record.quantity,
          status: record.status,
          idempotencyKey: record.idempotencyKey,
          expiresAt: record.expiresAt,
        },
        idempotentReplay: record.idempotentReplay,
        allowedNextStatuses: ALLOWED_RESERVATION_TRANSITIONS[record.status],
        backend: "postgres",
        requestId: req.requestId,
      });
      return;
    }

    const { reservation, replayed } = reservationStore.commit({
      reservationId: req.params.id,
      idempotencyKey,
      orderId: input.orderId,
    });
    res.status(200).json({
      item: reservation,
      idempotentReplay: replayed,
      allowedNextStatuses: ALLOWED_RESERVATION_TRANSITIONS[reservation.status],
      backend: "memory",
      requestId: req.requestId,
    });
  } catch (err) {
    next(toHttpError(err));
  }
});

reservationsRouter.post("/:id/release", requireAuth, async (req, res, next) => {
  try {
    const input = commitOrReleaseSchema.parse(req.body ?? {});
    const idempotencyKey = resolveIdempotencyKey(
      req.header("idempotency-key"),
      input.idempotencyKey,
    );
    const db = getRuntimeDb();
    if (db) {
      const record = await releaseReservationInDb(db, {
        reservationId: req.params.id,
        idempotencyKey,
        reason: input.reason,
      });
      res.status(200).json({
        item: {
          id: record.id,
          skuId: record.variantId,
          orderId: record.orderId ?? undefined,
          quantity: record.quantity,
          status: record.status,
          idempotencyKey: record.idempotencyKey,
          expiresAt: record.expiresAt,
        },
        idempotentReplay: record.idempotentReplay,
        allowedNextStatuses: ALLOWED_RESERVATION_TRANSITIONS[record.status],
        backend: "postgres",
        requestId: req.requestId,
      });
      return;
    }

    const { reservation, replayed } = reservationStore.release({
      reservationId: req.params.id,
      idempotencyKey,
      reason: input.reason,
    });
    res.status(200).json({
      item: reservation,
      idempotentReplay: replayed,
      allowedNextStatuses: ALLOWED_RESERVATION_TRANSITIONS[reservation.status],
      backend: "memory",
      requestId: req.requestId,
    });
  } catch (err) {
    next(toHttpError(err));
  }
});
