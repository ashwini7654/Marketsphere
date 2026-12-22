import { randomUUID } from "node:crypto";
import type { DbClient } from "./types";

export type ReservationPublicStatus =
  | "RESERVED"
  | "COMMITTED"
  | "RELEASED"
  | "EXPIRED";

const DB_TO_PUBLIC_STATUS: Record<string, ReservationPublicStatus> = {
  active: "RESERVED",
  committed: "COMMITTED",
  released: "RELEASED",
  expired: "EXPIRED",
};

export const RESERVATION_TRANSITIONS: Record<
  ReservationPublicStatus,
  ReservationPublicStatus[]
> = {
  RESERVED: ["COMMITTED", "RELEASED", "EXPIRED"],
  COMMITTED: [],
  RELEASED: [],
  EXPIRED: [],
};

export class ReservationError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ReservationError";
  }
}

export interface ReservationRecord {
  id: string;
  variantId: string;
  orderId: string | null;
  cartId: string | null;
  quantity: number;
  status: ReservationPublicStatus;
  idempotencyKey: string;
  expiresAt: string;
  idempotentReplay: boolean;
}

function toPublicStatus(dbStatus: string): ReservationPublicStatus {
  return DB_TO_PUBLIC_STATUS[dbStatus] ?? "RESERVED";
}

function mapRow(
  row: Record<string, unknown>,
  idempotentReplay: boolean,
): ReservationRecord {
  return {
    id: String(row.id),
    variantId: String(row.variant_id),
    orderId: row.order_id ? String(row.order_id) : null,
    cartId: row.cart_id ? String(row.cart_id) : null,
    quantity: Number(row.quantity),
    status: toPublicStatus(String(row.status)),
    idempotencyKey: String(row.idempotency_key),
    expiresAt:
      row.expires_at instanceof Date
        ? row.expires_at.toISOString()
        : String(row.expires_at),
    idempotentReplay,
  };
}

/**
 * Atomically reserves stock using row-level locking (`SELECT ... FOR UPDATE`)
 * plus a conditional stock update and immutable `stock_ledger` entry.
 */
export async function reserveStockInDb(
  db: DbClient,
  input: {
    variantId: string;
    quantity: number;
    idempotencyKey: string;
    orderId?: string;
    cartId?: string;
    ttlSeconds?: number;
    nowIso?: string;
  },
): Promise<ReservationRecord> {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    throw new ReservationError(
      400,
      "INVALID_QUANTITY",
      "Quantity must be a positive integer.",
    );
  }
  if (!input.idempotencyKey.trim()) {
    throw new ReservationError(
      400,
      "IDEMPOTENCY_KEY_REQUIRED",
      "Idempotency key is required.",
    );
  }

  return db.withTransaction(async (tx) => {
    const existing = await tx.query(
      `SELECT id, variant_id, order_id, cart_id, quantity, status, idempotency_key, expires_at
       FROM stock_reservations
       WHERE idempotency_key = $1`,
      [input.idempotencyKey],
    );
    if (existing.rows.length > 0) {
      return mapRow(existing.rows[0], true);
    }

    const variantRes = await tx.query<{
      id: string;
      sku_code: string;
      stock_on_hand: number;
      stock_reserved: number;
      version: number;
    }>(
      `SELECT id, sku_code, stock_on_hand, stock_reserved, version
       FROM product_variants
       WHERE id = $1
       FOR UPDATE`,
      [input.variantId],
    );
    if (variantRes.rows.length === 0) {
      throw new ReservationError(404, "VARIANT_NOT_FOUND", "Variant not found.");
    }

    const variant = variantRes.rows[0];
    const updateRes = await tx.query(
      `UPDATE product_variants
       SET stock_reserved = stock_reserved + $1,
           version = version + 1,
           updated_at = NOW()
       WHERE id = $2
         AND version = $3
         AND (stock_on_hand - stock_reserved) >= $1`,
      [input.quantity, variant.id, variant.version],
    );

    if ((updateRes.rowCount ?? 0) === 0) {
      throw new ReservationError(
        409,
        "INSUFFICIENT_STOCK",
        `Insufficient available stock for SKU ${variant.sku_code}.`,
      );
    }

    const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
    const expiresAt = new Date(
      nowMs + (input.ttlSeconds ?? 900) * 1000,
    ).toISOString();
    const reservationId = `RES-${randomUUID().slice(0, 8).toUpperCase()}`;

    await tx.query(
      `INSERT INTO stock_reservations
         (id, variant_id, order_id, cart_id, quantity, status, idempotency_key, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'active', $6, $7)`,
      [
        reservationId,
        variant.id,
        input.orderId ?? null,
        input.cartId ?? null,
        input.quantity,
        input.idempotencyKey,
        expiresAt,
      ],
    );

    await tx.query(
      `INSERT INTO stock_ledger
         (variant_id, movement_type, quantity_delta, reference_type, reference_id, idempotency_key, note)
       VALUES ($1, 'reservation', $2, 'reservation', $3, $4, 'Stock reserved')`,
      [
        variant.id,
        -input.quantity,
        reservationId,
        `ledger:reserve:${input.idempotencyKey}`,
      ],
    );

    return {
      id: reservationId,
      variantId: variant.id,
      orderId: input.orderId ?? null,
      cartId: input.cartId ?? null,
      quantity: input.quantity,
      status: "RESERVED",
      idempotencyKey: input.idempotencyKey,
      expiresAt,
      idempotentReplay: false,
    };
  });
}

export async function commitReservationInDb(
  db: DbClient,
  input: {
    reservationId: string;
    idempotencyKey: string;
    orderId?: string;
    nowIso?: string;
  },
): Promise<ReservationRecord> {
  return db.withTransaction(async (tx) => {
    const ledgerCheck = await tx.query(
      `SELECT reference_id FROM stock_ledger WHERE idempotency_key = $1`,
      [`ledger:commit:${input.idempotencyKey}`],
    );
    if (ledgerCheck.rows.length > 0) {
      const existing = await tx.query(
        `SELECT id, variant_id, order_id, cart_id, quantity, status, idempotency_key, expires_at
         FROM stock_reservations WHERE id = $1`,
        [String(ledgerCheck.rows[0].reference_id)],
      );
      if (existing.rows.length > 0) {
        return mapRow(existing.rows[0], true);
      }
    }

    const resRow = await tx.query<{
      id: string;
      variant_id: string;
      order_id: string | null;
      cart_id: string | null;
      quantity: number;
      status: string;
      idempotency_key: string;
      expires_at: Date | string;
    }>(
      `SELECT id, variant_id, order_id, cart_id, quantity, status, idempotency_key, expires_at
       FROM stock_reservations
       WHERE id = $1
       FOR UPDATE`,
      [input.reservationId],
    );
    if (resRow.rows.length === 0) {
      throw new ReservationError(404, "NOT_FOUND", "Reservation not found.");
    }

    const reservation = resRow.rows[0];
    const currentStatus = toPublicStatus(reservation.status);
    if (!RESERVATION_TRANSITIONS[currentStatus].includes("COMMITTED")) {
      throw new ReservationError(
        409,
        "INVALID_STATE_TRANSITION",
        `Cannot commit reservation in status "${currentStatus}".`,
      );
    }

    const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
    const expMs =
      reservation.expires_at instanceof Date
        ? reservation.expires_at.getTime()
        : Date.parse(String(reservation.expires_at));
    if (expMs <= nowMs) {
      throw new ReservationError(
        409,
        "RESERVATION_EXPIRED",
        "Reservation has expired and cannot be committed.",
      );
    }

    await tx.query(
      `UPDATE stock_reservations
       SET status = 'committed',
           order_id = COALESCE($2, order_id),
           updated_at = NOW()
       WHERE id = $1`,
      [reservation.id, input.orderId ?? null],
    );

    await tx.query(
      `UPDATE product_variants
       SET stock_on_hand = stock_on_hand - $1,
           stock_reserved = stock_reserved - $1,
           version = version + 1,
           updated_at = NOW()
       WHERE id = $2`,
      [reservation.quantity, reservation.variant_id],
    );

    await tx.query(
      `INSERT INTO stock_ledger
         (variant_id, movement_type, quantity_delta, reference_type, reference_id, idempotency_key, note)
       VALUES ($1, 'sale', $2, 'reservation', $3, $4, 'Reservation committed to order')`,
      [
        reservation.variant_id,
        -Number(reservation.quantity),
        reservation.id,
        `ledger:commit:${input.idempotencyKey}`,
      ],
    );

    return {
      ...mapRow(reservation, false),
      orderId: input.orderId ?? reservation.order_id,
      status: "COMMITTED",
    };
  });
}

export async function releaseReservationInDb(
  db: DbClient,
  input: {
    reservationId: string;
    idempotencyKey: string;
    reason?: string;
  },
): Promise<ReservationRecord> {
  return db.withTransaction(async (tx) => {
    const ledgerCheck = await tx.query(
      `SELECT reference_id FROM stock_ledger WHERE idempotency_key = $1`,
      [`ledger:release:${input.idempotencyKey}`],
    );
    if (ledgerCheck.rows.length > 0) {
      const existing = await tx.query(
        `SELECT id, variant_id, order_id, cart_id, quantity, status, idempotency_key, expires_at
         FROM stock_reservations WHERE id = $1`,
        [String(ledgerCheck.rows[0].reference_id)],
      );
      if (existing.rows.length > 0) {
        return mapRow(existing.rows[0], true);
      }
    }

    const resRow = await tx.query<{
      id: string;
      variant_id: string;
      order_id: string | null;
      cart_id: string | null;
      quantity: number;
      status: string;
      idempotency_key: string;
      expires_at: Date | string;
    }>(
      `SELECT id, variant_id, order_id, cart_id, quantity, status, idempotency_key, expires_at
       FROM stock_reservations
       WHERE id = $1
       FOR UPDATE`,
      [input.reservationId],
    );
    if (resRow.rows.length === 0) {
      throw new ReservationError(404, "NOT_FOUND", "Reservation not found.");
    }

    const reservation = resRow.rows[0];
    const currentStatus = toPublicStatus(reservation.status);
    if (!RESERVATION_TRANSITIONS[currentStatus].includes("RELEASED")) {
      throw new ReservationError(
        409,
        "INVALID_STATE_TRANSITION",
        `Cannot release reservation in status "${currentStatus}".`,
      );
    }

    await tx.query(
      `UPDATE stock_reservations SET status = 'released', updated_at = NOW() WHERE id = $1`,
      [reservation.id],
    );

    await tx.query(
      `UPDATE product_variants
       SET stock_reserved = stock_reserved - $1,
           version = version + 1,
           updated_at = NOW()
       WHERE id = $2`,
      [reservation.quantity, reservation.variant_id],
    );

    await tx.query(
      `INSERT INTO stock_ledger
         (variant_id, movement_type, quantity_delta, reference_type, reference_id, idempotency_key, note)
       VALUES ($1, 'release', $2, 'reservation', $3, $4, $5)`,
      [
        reservation.variant_id,
        Number(reservation.quantity),
        reservation.id,
        `ledger:release:${input.idempotencyKey}`,
        input.reason ?? "Manual release",
      ],
    );

    return {
      ...mapRow(reservation, false),
      status: "RELEASED",
    };
  });
}

export async function restockVariantInDb(
  db: DbClient,
  input: {
    variantId: string;
    quantity: number;
    idempotencyKey: string;
    note?: string;
  },
): Promise<{ variantId: string; stockOnHand: number; idempotentReplay: boolean }> {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    throw new ReservationError(
      400,
      "INVALID_QUANTITY",
      "Restock quantity must be a positive integer.",
    );
  }

  return db.withTransaction(async (tx) => {
    const ledgerKey = `ledger:restock:${input.idempotencyKey}`;
    const existing = await tx.query(
      `SELECT id FROM stock_ledger WHERE idempotency_key = $1`,
      [ledgerKey],
    );
    if (existing.rows.length > 0) {
      const current = await tx.query<{ stock_on_hand: number }>(
        `SELECT stock_on_hand FROM product_variants WHERE id = $1`,
        [input.variantId],
      );
      return {
        variantId: input.variantId,
        stockOnHand: Number(current.rows[0]?.stock_on_hand ?? 0),
        idempotentReplay: true,
      };
    }

    const updated = await tx.query<{ stock_on_hand: number }>(
      `UPDATE product_variants
       SET stock_on_hand = stock_on_hand + $1,
           version = version + 1,
           updated_at = NOW()
       WHERE id = $2
       RETURNING stock_on_hand`,
      [input.quantity, input.variantId],
    );
    if (updated.rows.length === 0) {
      throw new ReservationError(404, "VARIANT_NOT_FOUND", "Variant not found.");
    }

    await tx.query(
      `INSERT INTO stock_ledger
         (variant_id, movement_type, quantity_delta, reference_type, reference_id, idempotency_key, note)
       VALUES ($1, 'restock', $2, 'restock', $3, $4, $5)`,
      [
        input.variantId,
        input.quantity,
        input.idempotencyKey,
        ledgerKey,
        input.note ?? "Restock adjustment",
      ],
    );

    return {
      variantId: input.variantId,
      stockOnHand: Number(updated.rows[0].stock_on_hand),
      idempotentReplay: false,
    };
  });
}

export async function sweepExpiredReservationsInDb(
  db: DbClient,
  input: { nowIso?: string; batchLimit?: number } = {},
): Promise<{ expiredCount: number; releasedQuantity: number; expiredIds: string[] }> {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const limit = input.batchLimit ?? 100;

  return db.withTransaction(async (tx) => {
    const expiredRes = await tx.query<{
      id: string;
      variant_id: string;
      quantity: number;
    }>(
      `SELECT id, variant_id, quantity
       FROM stock_reservations
       WHERE status = 'active' AND expires_at <= $1
       ORDER BY expires_at ASC
       LIMIT $2
       FOR UPDATE`,
      [nowIso, limit],
    );

    let releasedQuantity = 0;
    const expiredIds: string[] = [];

    for (const row of expiredRes.rows) {
      await tx.query(
        `UPDATE stock_reservations SET status = 'expired', updated_at = NOW() WHERE id = $1`,
        [row.id],
      );
      await tx.query(
        `UPDATE product_variants
         SET stock_reserved = stock_reserved - $1,
             version = version + 1,
             updated_at = NOW()
         WHERE id = $2`,
        [row.quantity, row.variant_id],
      );
      await tx.query(
        `INSERT INTO stock_ledger
           (variant_id, movement_type, quantity_delta, reference_type, reference_id, idempotency_key, note)
         VALUES ($1, 'release', $2, 'reservation_expiry', $3, $4, 'Auto-released expired reservation')
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          row.variant_id,
          Number(row.quantity),
          row.id,
          `ledger:expiry:${row.id}`,
        ],
      );
      expiredIds.push(row.id);
      releasedQuantity += Number(row.quantity);
    }

    return {
      expiredCount: expiredIds.length,
      releasedQuantity,
      expiredIds,
    };
  });
}
