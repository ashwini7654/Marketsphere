import { store } from "../../data/store";
import type { CartRecord, OrderItem, Promotion } from "../../data/types";
import { HttpError } from "../../middleware/errorHandler";
import { evaluatePromotion } from "../promotions";

export const FREE_SHIPPING_THRESHOLD_CENTS = 15000;
export const FLAT_SHIPPING_CENTS = 1200;
export const TAX_RATE = 0.08;

export interface PricingBreakdown {
  resolvedItems: Array<{
    productId: string;
    skuIndex: number;
    orderItem: OrderItem;
  }>;
  appliedPromo?: Promotion;
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
}

export function priceLineItems(
  items: Array<{ skuId: string; quantity: number }>,
  promoCode?: string,
): PricingBreakdown {
  const resolvedItems: PricingBreakdown["resolvedItems"] = [];

  for (const line of items) {
    const found = store.findSku(line.skuId);
    if (!found) {
      throw new HttpError(
        400,
        "INVALID_SKU",
        "One or more items in your cart are no longer available.",
      );
    }
    const sku = found.product.skus[found.skuIndex];
    if (sku.stock < line.quantity) {
      throw new HttpError(
        409,
        "INSUFFICIENT_STOCK",
        `Only ${sku.stock} unit(s) left for ${found.product.name} (${sku.label}).`,
      );
    }

    resolvedItems.push({
      productId: found.product.id,
      skuIndex: found.skuIndex,
      orderItem: {
        productId: found.product.id,
        productName: found.product.name,
        vendorId: found.product.vendorId,
        vendorName: found.product.vendorName,
        skuId: sku.id,
        skuCode: sku.code,
        skuLabel: sku.label,
        unitPriceCents: sku.priceCents,
        quantity: line.quantity,
      },
    });
  }

  const subtotalCents = resolvedItems.reduce(
    (sum, entry) => sum + entry.orderItem.unitPriceCents * entry.orderItem.quantity,
    0,
  );

  let appliedPromo: Promotion | undefined;
  let discountCents = 0;
  if (promoCode && promoCode.trim() !== "" && subtotalCents > 0) {
    const evaluated = evaluatePromotion(promoCode, subtotalCents);
    appliedPromo = evaluated.promotion;
    discountCents = evaluated.discountCents;
  }

  const discountedSubtotal = Math.max(0, subtotalCents - discountCents);
  const shippingCents =
    discountedSubtotal === 0
      ? 0
      : discountedSubtotal >= FREE_SHIPPING_THRESHOLD_CENTS
        ? 0
        : FLAT_SHIPPING_CENTS;
  const taxCents = Math.round(discountedSubtotal * TAX_RATE);
  const totalCents = discountedSubtotal + shippingCents + taxCents;

  return {
    resolvedItems,
    appliedPromo,
    subtotalCents,
    discountCents,
    shippingCents,
    taxCents,
    totalCents,
  };
}

export function buildCartView(cart: CartRecord) {
  let subtotalCents = 0;
  const items = cart.items
    .map((line) => {
      const found = store.findSku(line.skuId);
      if (!found) return null;
      const sku = found.product.skus[found.skuIndex];
      const lineTotalCents = sku.priceCents * line.quantity;
      subtotalCents += lineTotalCents;
      return {
        skuId: sku.id,
        skuCode: sku.code,
        skuLabel: sku.label,
        productId: found.product.id,
        productName: found.product.name,
        vendorId: found.product.vendorId,
        vendorName: found.product.vendorName,
        unitPriceCents: sku.priceCents,
        quantity: line.quantity,
        availableStock: sku.stock,
        lineTotalCents,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  let discountCents = 0;
  let appliedPromoCode: string | undefined;
  let promoWarning: string | undefined;
  if (cart.promoCode && subtotalCents > 0) {
    try {
      const evaluated = evaluatePromotion(cart.promoCode, subtotalCents);
      discountCents = evaluated.discountCents;
      appliedPromoCode = evaluated.promotion.code;
    } catch (err) {
      promoWarning =
        err instanceof HttpError ? err.message : "Promotion could not be applied.";
    }
  }

  const discountedSubtotal = Math.max(0, subtotalCents - discountCents);
  const shippingCents =
    discountedSubtotal === 0
      ? 0
      : discountedSubtotal >= FREE_SHIPPING_THRESHOLD_CENTS
        ? 0
        : FLAT_SHIPPING_CENTS;
  const taxCents = Math.round(discountedSubtotal * TAX_RATE);
  const totalCents = discountedSubtotal + shippingCents + taxCents;

  return {
    id: cart.id,
    items,
    promoCode: appliedPromoCode,
    promoWarning,
    subtotalCents,
    discountCents,
    shippingCents,
    taxCents,
    totalCents,
    updatedAt: cart.updatedAt,
  };
}
