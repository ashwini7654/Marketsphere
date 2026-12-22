import { store } from "../../data/store";
import type { Promotion } from "../../data/types";
import { HttpError } from "../../middleware/errorHandler";

export function evaluatePromotion(
  code: string,
  subtotalCents: number,
  nowMs = Date.now(),
): { promotion: Promotion; discountCents: number } {
  const promotion = store.findPromotionByCode(code);
  if (!promotion) {
    throw new HttpError(404, "PROMO_NOT_FOUND", "Promotion code not found.");
  }
  if (!promotion.active) {
    throw new HttpError(409, "PROMO_INACTIVE", "This promotion is no longer active.");
  }
  const validFromMs = new Date(promotion.validFrom).getTime();
  const validUntilMs = new Date(promotion.validUntil).getTime();
  if (nowMs < validFromMs || nowMs > validUntilMs) {
    throw new HttpError(409, "PROMO_EXPIRED", "This promotion is outside its valid window.");
  }
  if (promotion.usedCount >= promotion.usageLimit) {
    throw new HttpError(
      409,
      "PROMO_LIMIT_REACHED",
      "This promotion has reached its usage limit.",
    );
  }
  if (subtotalCents < promotion.minOrderCents) {
    throw new HttpError(
      400,
      "PROMO_MIN_ORDER_NOT_MET",
      `Minimum order subtotal of $${(promotion.minOrderCents / 100).toFixed(2)} is required for ${promotion.code}.`,
    );
  }

  let rawDiscount =
    promotion.type === "percentage"
      ? Math.round((subtotalCents * promotion.value) / 100)
      : promotion.value;

  if (promotion.maxDiscountCents !== undefined) {
    rawDiscount = Math.min(rawDiscount, promotion.maxDiscountCents);
  }

  const discountCents = Math.min(rawDiscount, subtotalCents);
  return { promotion, discountCents };
}
