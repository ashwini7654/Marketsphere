import { randomUUID } from "node:crypto";
import { store } from "../../data/store";
import { HttpError } from "../../middleware/errorHandler";

export type ReservationStatus = "RESERVED" | "COMMITTED" | "RELEASED" | "EXPIRED";

export const ALLOWED_RESERVATION_TRANSITIONS: Record<
  ReservationStatus,
  ReservationStatus[]
> = {
  RESERVED: ["COMMITTED", "RELEASED", "EXPIRED"],
  COMMITTED: [],
  RELEASED: [],
  EXPIRED: [],
};

export interface InMemoryReservation {
  id: string;
  skuId: string;
  skuCode: string;
  orderId?: string;
  quantity: number;
  status: ReservationStatus;
  idempotencyKey: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface StockLedgerEntry {
  id: string;
  skuId: string;
  skuCode: string;
  movementType: "reservation" | "release" | "sale" | "restock";
  quantityDelta: number;
  referenceId: string;
  idempotencyKey: string;
  note: string;
  createdAt: string;
}

class ReservationEngineStore {
  reservations: InMemoryReservation[] = [];
  ledger: StockLedgerEntry[] = [];
  private readonly reservedBySku = new Map<string, number>();
  private readonly ledgerKeys = new Map<string, string>(); // ledger idempotency key -> reservationId / skuId

  reset(): void {
    this.reservations = [];
    this.ledger = [];
    this.reservedBySku.clear();
    this.ledgerKeys.clear();
  }

  getReservedCount(skuId: string): number {
    return this.reservedBySku.get(skuId) ?? 0;
  }

  private setReservedCount(skuId: string, value: number): void {
    this.reservedBySku.set(skuId, Math.max(0, value));
  }

  reserve(input: {
    skuId: string;
    quantity: number;
    ttlSeconds: number;
    idempotencyKey: string;
    orderId?: string;
    nowMs?: number;
  }): { reservation: InMemoryReservation; replayed: boolean } {
    const existing = this.reservations.find(
      (r) => r.idempotencyKey === input.idempotencyKey,
    );
    if (existing) {
      return { reservation: existing, replayed: true };
    }

    const found = store.findSku(input.skuId);
    if (!found) {
      throw new HttpError(404, "SKU_NOT_FOUND", "SKU not found.");
    }
    const sku = found.product.skus[found.skuIndex];
    const currentReserved = this.getReservedCount(sku.id);
    const available = sku.stock - currentReserved;
    if (available < input.quantity) {
      throw new HttpError(
        409,
        "INSUFFICIENT_STOCK",
        `Only ${available} unit(s) available for ${sku.code}.`,
      );
    }

    const nowMs = input.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + input.ttlSeconds * 1000).toISOString();
    const id = `RES-${randomUUID().slice(0, 8).toUpperCase()}`;

    this.setReservedCount(sku.id, currentReserved + input.quantity);

    const reservation: InMemoryReservation = {
      id,
      skuId: sku.id,
      skuCode: sku.code,
      orderId: input.orderId,
      quantity: input.quantity,
      status: "RESERVED",
      idempotencyKey: input.idempotencyKey,
      expiresAt,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.reservations.unshift(reservation);

    this.ledger.unshift({
      id: `led-${randomUUID().slice(0, 8)}`,
      skuId: sku.id,
      skuCode: sku.code,
      movementType: "reservation",
      quantityDelta: -input.quantity,
      referenceId: id,
      idempotencyKey: `reserve:${input.idempotencyKey}`,
      note: "Stock reserved",
      createdAt: nowIso,
    });
    this.ledgerKeys.set(`reserve:${input.idempotencyKey}`, id);

    return { reservation, replayed: false };
  }

  commit(input: {
    reservationId: string;
    idempotencyKey: string;
    orderId?: string;
    nowMs?: number;
  }): { reservation: InMemoryReservation; replayed: boolean } {
    const ledgerKey = `commit:${input.idempotencyKey}`;
    const replayId = this.ledgerKeys.get(ledgerKey);
    if (replayId) {
      const existing = this.reservations.find((r) => r.id === replayId);
      if (existing) return { reservation: existing, replayed: true };
    }

    const reservation = this.reservations.find(
      (r) => r.id === input.reservationId,
    );
    if (!reservation) {
      throw new HttpError(404, "NOT_FOUND", "Reservation not found.");
    }
    if (!ALLOWED_RESERVATION_TRANSITIONS[reservation.status].includes("COMMITTED")) {
      throw new HttpError(
        409,
        "INVALID_STATE_TRANSITION",
        `Cannot commit reservation in status "${reservation.status}".`,
      );
    }

    const nowMs = input.nowMs ?? Date.now();
    if (Date.parse(reservation.expiresAt) <= nowMs) {
      throw new HttpError(
        409,
        "RESERVATION_EXPIRED",
        "Reservation has expired and cannot be committed.",
      );
    }

    const found = store.findSku(reservation.skuId);
    if (!found) {
      throw new HttpError(404, "SKU_NOT_FOUND", "SKU no longer exists.");
    }
    const sku = found.product.skus[found.skuIndex];
    sku.stock = Math.max(0, sku.stock - reservation.quantity);
    this.setReservedCount(
      sku.id,
      this.getReservedCount(sku.id) - reservation.quantity,
    );

    const nowIso = new Date(nowMs).toISOString();
    reservation.status = "COMMITTED";
    reservation.orderId = input.orderId ?? reservation.orderId;
    reservation.updatedAt = nowIso;

    this.ledger.unshift({
      id: `led-${randomUUID().slice(0, 8)}`,
      skuId: sku.id,
      skuCode: sku.code,
      movementType: "sale",
      quantityDelta: -reservation.quantity,
      referenceId: reservation.id,
      idempotencyKey: ledgerKey,
      note: "Reservation committed to order",
      createdAt: nowIso,
    });
    this.ledgerKeys.set(ledgerKey, reservation.id);

    return { reservation, replayed: false };
  }

  release(input: {
    reservationId: string;
    idempotencyKey: string;
    reason?: string;
  }): { reservation: InMemoryReservation; replayed: boolean } {
    const ledgerKey = `release:${input.idempotencyKey}`;
    const replayId = this.ledgerKeys.get(ledgerKey);
    if (replayId) {
      const existing = this.reservations.find((r) => r.id === replayId);
      if (existing) return { reservation: existing, replayed: true };
    }

    const reservation = this.reservations.find(
      (r) => r.id === input.reservationId,
    );
    if (!reservation) {
      throw new HttpError(404, "NOT_FOUND", "Reservation not found.");
    }
    if (!ALLOWED_RESERVATION_TRANSITIONS[reservation.status].includes("RELEASED")) {
      throw new HttpError(
        409,
        "INVALID_STATE_TRANSITION",
        `Cannot release reservation in status "${reservation.status}".`,
      );
    }

    this.setReservedCount(
      reservation.skuId,
      this.getReservedCount(reservation.skuId) - reservation.quantity,
    );

    const nowIso = new Date().toISOString();
    reservation.status = "RELEASED";
    reservation.updatedAt = nowIso;

    this.ledger.unshift({
      id: `led-${randomUUID().slice(0, 8)}`,
      skuId: reservation.skuId,
      skuCode: reservation.skuCode,
      movementType: "release",
      quantityDelta: reservation.quantity,
      referenceId: reservation.id,
      idempotencyKey: ledgerKey,
      note: input.reason ?? "Manual release",
      createdAt: nowIso,
    });
    this.ledgerKeys.set(ledgerKey, reservation.id);

    return { reservation, replayed: false };
  }

  restock(input: {
    skuId: string;
    quantity: number;
    idempotencyKey: string;
    note?: string;
  }): { skuId: string; stock: number; replayed: boolean } {
    const ledgerKey = `restock:${input.idempotencyKey}`;
    const found = store.findSku(input.skuId);
    if (!found) {
      throw new HttpError(404, "SKU_NOT_FOUND", "SKU not found.");
    }
    const sku = found.product.skus[found.skuIndex];

    if (this.ledgerKeys.has(ledgerKey)) {
      return { skuId: sku.id, stock: sku.stock, replayed: true };
    }

    sku.stock += input.quantity;
    const nowIso = new Date().toISOString();
    this.ledger.unshift({
      id: `led-${randomUUID().slice(0, 8)}`,
      skuId: sku.id,
      skuCode: sku.code,
      movementType: "restock",
      quantityDelta: input.quantity,
      referenceId: input.idempotencyKey,
      idempotencyKey: ledgerKey,
      note: input.note ?? "Restock adjustment",
      createdAt: nowIso,
    });
    this.ledgerKeys.set(ledgerKey, sku.id);

    return { skuId: sku.id, stock: sku.stock, replayed: false };
  }

  sweepExpired(nowMs = Date.now()): {
    expiredCount: number;
    releasedQuantity: number;
    expiredIds: string[];
  } {
    let releasedQuantity = 0;
    const expiredIds: string[] = [];
    const nowIso = new Date(nowMs).toISOString();

    for (const res of this.reservations) {
      if (res.status !== "RESERVED") continue;
      if (Date.parse(res.expiresAt) > nowMs) continue;

      res.status = "EXPIRED";
      res.updatedAt = nowIso;
      this.setReservedCount(
        res.skuId,
        this.getReservedCount(res.skuId) - res.quantity,
      );

      const ledgerKey = `expiry:${res.id}`;
      if (!this.ledgerKeys.has(ledgerKey)) {
        this.ledger.unshift({
          id: `led-${randomUUID().slice(0, 8)}`,
          skuId: res.skuId,
          skuCode: res.skuCode,
          movementType: "release",
          quantityDelta: res.quantity,
          referenceId: res.id,
          idempotencyKey: ledgerKey,
          note: "Auto-released expired reservation",
          createdAt: nowIso,
        });
        this.ledgerKeys.set(ledgerKey, res.id);
      }

      expiredIds.push(res.id);
      releasedQuantity += res.quantity;
    }

    return {
      expiredCount: expiredIds.length,
      releasedQuantity,
      expiredIds,
    };
  }
}

export const reservationStore = new ReservationEngineStore();
