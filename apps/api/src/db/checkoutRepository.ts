import { createHash, randomUUID } from "node:crypto";
import type { DbClient } from "./types";

export interface TransactionalCheckoutInput {
  idempotencyKey: string;
  customerRef: string;
  customerEmail: string;
  shippingRegion: string;
  paymentMethod: "card_placeholder" | "invoice";
  discountCode?: string;
  items: Array<{
    variantId: string;
    quantity: number;
  }>;
  reservationTtlMinutes?: number;
  simulateFailureAfterReserve?: boolean;
}

export interface PersistedOrderResult {
  orderId: string;
  status: string;
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  idempotentReplay: boolean;
}

export class CheckoutDomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "CheckoutDomainError";
  }
}

function hashEmail(email: string): string {
  return `sha256:${createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 16)}`;
}

/**
 * Executes multi-step checkout atomically inside a single PostgreSQL transaction:
 * 1. Idempotency lookup on orders.idempotency_key
 * 2. Sorted SELECT ... FOR UPDATE row locks on product_variants (prevents deadlocks)
 * 3. Stock availability check + reservation + ledger write
 * 4. Discount validation/usage increment (when provided)
 * 5. Order, line items, and payment record creation
 * 6. Reservation commit + stock deduction
 */
export async function executeTransactionalCheckout(
  db: DbClient,
  input: TransactionalCheckoutInput,
): Promise<PersistedOrderResult> {
  if (input.items.length === 0) {
    throw new CheckoutDomainError("EMPTY_CART", "Cannot checkout an empty cart.");
  }

  return db.withTransaction(async (tx) => {
    // 1. Idempotency guard: replay safely if key was already committed.
    const existing = await tx.query<{
      id: string;
      status: string;
      subtotal_cents: number;
      discount_cents: number;
      shipping_cents: number;
      tax_cents: number;
      total_cents: number;
    }>(
      `SELECT id, status, subtotal_cents, discount_cents, shipping_cents, tax_cents, total_cents
       FROM orders
       WHERE idempotency_key = $1`,
      [input.idempotencyKey],
    );

    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      return {
        orderId: row.id,
        status: row.status,
        subtotalCents: Number(row.subtotal_cents),
        discountCents: Number(row.discount_cents),
        shippingCents: Number(row.shipping_cents),
        taxCents: Number(row.tax_cents),
        totalCents: Number(row.total_cents),
        idempotentReplay: true,
      };
    }

    const orderId = `ORD-${randomUUID().slice(0, 8).toUpperCase()}`;
    const ttlMinutes = input.reservationTtlMinutes ?? 15;
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();

    // Sort variant IDs to enforce deterministic lock ordering and prevent deadlocks.
    const sortedItems = [...input.items].sort((a, b) =>
      a.variantId.localeCompare(b.variantId),
    );

    const lockedLines: Array<{
      variantId: string;
      productId: string;
      sellerId: string;
      skuCode: string;
      unitPriceCents: number;
      quantity: number;
      reservationId: string;
    }> = [];

    // 2 & 3. Lock variants, check available stock, create reservation + ledger entries.
    for (const line of sortedItems) {
      if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
        throw new CheckoutDomainError(
          "INVALID_QUANTITY",
          "Quantity must be a positive integer.",
        );
      }

      const variantRes = await tx.query<{
        id: string;
        product_id: string;
        seller_id: string;
        sku_code: string;
        price_cents: number;
        stock_on_hand: number;
        stock_reserved: number;
        version: number;
      }>(
        `SELECT id, product_id, seller_id, sku_code, price_cents, stock_on_hand, stock_reserved, version
         FROM product_variants
         WHERE id = $1
         FOR UPDATE`,
        [line.variantId],
      );

      if (variantRes.rows.length === 0) {
        throw new CheckoutDomainError(
          "VARIANT_NOT_FOUND",
          `Variant "${line.variantId}" does not exist.`,
        );
      }

      const variant = variantRes.rows[0];
      const available = Number(variant.stock_on_hand) - Number(variant.stock_reserved);
      if (available < line.quantity) {
        throw new CheckoutDomainError(
          "INSUFFICIENT_STOCK",
          `Only ${available} unit(s) available for SKU ${variant.sku_code}.`,
        );
      }

      const reservationId = `RES-${randomUUID().slice(0, 8).toUpperCase()}`;

      await tx.query(
        `UPDATE product_variants
         SET stock_reserved = stock_reserved + $1,
             version = version + 1,
             updated_at = NOW()
         WHERE id = $2 AND version = $3`,
        [line.quantity, variant.id, variant.version],
      );

      await tx.query(
        `INSERT INTO stock_reservations
           (id, variant_id, order_id, quantity, status, idempotency_key, expires_at)
         VALUES ($1, $2, $3, $4, 'active', $5, $6)`,
        [
          reservationId,
          variant.id,
          orderId,
          line.quantity,
          `${input.idempotencyKey}:res:${variant.id}`,
          expiresAt,
        ],
      );

      lockedLines.push({
        variantId: variant.id,
        productId: variant.product_id,
        sellerId: variant.seller_id,
        skuCode: variant.sku_code,
        unitPriceCents: Number(variant.price_cents),
        quantity: line.quantity,
        reservationId,
      });
    }

    if (input.simulateFailureAfterReserve) {
      throw new CheckoutDomainError(
        "SIMULATED_FAILURE",
        "Simulated failure after reservation to verify rollback.",
      );
    }

    const subtotalCents = lockedLines.reduce(
      (sum, li) => sum + li.unitPriceCents * li.quantity,
      0,
    );

    // 4. Optional discount evaluation and usage increment under row lock.
    let discountCents = 0;
    let appliedCode: string | null = null;
    if (input.discountCode) {
      const code = input.discountCode.trim().toUpperCase();
      const promoRes = await tx.query<{
        code: string;
        discount_type: "percentage" | "fixed_amount";
        value: number;
        min_order_cents: number;
        max_discount_cents: number | null;
        usage_limit: number;
        used_count: number;
        active: boolean;
      }>(
        `SELECT code, discount_type, value, min_order_cents, max_discount_cents, usage_limit, used_count, active
         FROM discounts
         WHERE code = $1
         FOR UPDATE`,
        [code],
      );

      if (promoRes.rows.length === 0 || !promoRes.rows[0].active) {
        throw new CheckoutDomainError(
          "INVALID_DISCOUNT",
          "Discount code is invalid or inactive.",
        );
      }
      const promo = promoRes.rows[0];
      if (Number(promo.used_count) >= Number(promo.usage_limit)) {
        throw new CheckoutDomainError(
          "DISCOUNT_LIMIT_REACHED",
          "Discount code has reached its usage limit.",
        );
      }
      if (subtotalCents < Number(promo.min_order_cents)) {
        throw new CheckoutDomainError(
          "DISCOUNT_MIN_ORDER_NOT_MET",
          "Order subtotal does not meet discount minimum.",
        );
      }

      let raw =
        promo.discount_type === "percentage"
          ? Math.round((subtotalCents * Number(promo.value)) / 100)
          : Number(promo.value);
      if (promo.max_discount_cents !== null) {
        raw = Math.min(raw, Number(promo.max_discount_cents));
      }
      discountCents = Math.min(raw, subtotalCents);
      appliedCode = promo.code;

      await tx.query(
        `UPDATE discounts SET used_count = used_count + 1 WHERE code = $1`,
        [promo.code],
      );
    }

    const discountedSubtotal = Math.max(0, subtotalCents - discountCents);
    const shippingCents = discountedSubtotal >= 15000 ? 0 : 1200;
    const taxCents = Math.round(discountedSubtotal * 0.08);
    const totalCents = discountedSubtotal + shippingCents + taxCents;

    // 5. Persist order, line items, and payment record.
    await tx.query(
      `INSERT INTO orders
         (id, customer_ref, customer_email_hash, status, discount_code, subtotal_cents,
          discount_cents, shipping_cents, tax_cents, total_cents, shipping_region, idempotency_key)
       VALUES ($1, $2, $3, 'confirmed', $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        orderId,
        input.customerRef,
        hashEmail(input.customerEmail),
        appliedCode,
        subtotalCents,
        discountCents,
        shippingCents,
        taxCents,
        totalCents,
        input.shippingRegion,
        input.idempotencyKey,
      ],
    );

    for (const line of lockedLines) {
      await tx.query(
        `INSERT INTO order_line_items
           (id, order_id, product_id, variant_id, seller_id, sku_code, unit_price_cents, quantity, line_total_cents)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          `oli-${randomUUID().slice(0, 8)}`,
          orderId,
          line.productId,
          line.variantId,
          line.sellerId,
          line.skuCode,
          line.unitPriceCents,
          line.quantity,
          line.unitPriceCents * line.quantity,
        ],
      );

      // 6. Commit reservation: deduct on-hand and reserved, append immutable ledger entry.
      await tx.query(
        `UPDATE stock_reservations
         SET status = 'committed', updated_at = NOW()
         WHERE id = $1`,
        [line.reservationId],
      );

      await tx.query(
        `UPDATE product_variants
         SET stock_on_hand = stock_on_hand - $1,
             stock_reserved = stock_reserved - $1,
             updated_at = NOW()
         WHERE id = $2`,
        [line.quantity, line.variantId],
      );

      await tx.query(
        `INSERT INTO stock_ledger
           (variant_id, movement_type, quantity_delta, reference_type, reference_id, idempotency_key, note)
         VALUES ($1, 'sale', $2, 'order', $3, $4, 'Committed checkout sale')`,
        [
          line.variantId,
          -line.quantity,
          orderId,
          `${input.idempotencyKey}:sale:${line.variantId}`,
        ],
      );
    }

    await tx.query(
      `INSERT INTO payments
         (id, order_id, method, amount_cents, currency, status, provider_ref, idempotency_key)
       VALUES ($1, $2, $3, $4, 'USD', 'authorized', $5, $6)`,
      [
        `pay-${randomUUID().slice(0, 8)}`,
        orderId,
        input.paymentMethod,
        totalCents,
        `auth_${orderId.toLowerCase()}`,
        `${input.idempotencyKey}:payment`,
      ],
    );

    return {
      orderId,
      status: "confirmed",
      subtotalCents,
      discountCents,
      shippingCents,
      taxCents,
      totalCents,
      idempotentReplay: false,
    };
  });
}
