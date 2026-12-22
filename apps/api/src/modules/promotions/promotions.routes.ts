import { randomUUID } from "node:crypto";
import { Router } from "express";
import { store } from "../../data/store";
import type { Promotion } from "../../data/types";
import { paginate } from "../../lib/pagination";
import { requireRole } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";
import {
  createPromotionSchema,
  promotionsQuerySchema,
  updatePromotionSchema,
  validatePromotionSchema,
} from "./promotions.schemas";
import { evaluatePromotion } from "./promotions.service";

export const promotionsRouter = Router();

promotionsRouter.get("/", (req, res, next) => {
  try {
    const query = promotionsQuerySchema.parse(req.query);
    const filtered = store.promotions.filter((promo) => {
      if (query.active === "true" && !promo.active) return false;
      if (query.active === "false" && promo.active) return false;
      return true;
    });
    const { items, pagination } = paginate(filtered, query.page, query.limit);
    res.status(200).json({
      items,
      total: pagination.total,
      pagination,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

promotionsRouter.post("/", requireRole("admin"), (req, res, next) => {
  try {
    const input = createPromotionSchema.parse(req.body);
    const normalizedCode = input.code.toUpperCase();
    if (store.findPromotionByCode(normalizedCode)) {
      throw new HttpError(
        409,
        "DUPLICATE_PROMO",
        `Promotion code "${normalizedCode}" already exists.`,
      );
    }

    const promo: Promotion = {
      id: `prm-${randomUUID().slice(0, 8)}`,
      code: normalizedCode,
      type: input.type,
      value: input.value,
      description: input.description,
      minOrderCents: input.minOrderCents,
      maxDiscountCents: input.maxDiscountCents,
      usageLimit: input.usageLimit,
      usedCount: 0,
      active: input.active,
      validFrom: input.validFrom,
      validUntil: input.validUntil,
    };

    store.promotions.unshift(promo);
    res.status(201).json({ item: promo, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

promotionsRouter.post("/validate", (req, res, next) => {
  try {
    const input = validatePromotionSchema.parse(req.body);
    const { promotion, discountCents } = evaluatePromotion(
      input.code,
      input.subtotalCents,
    );
    res.status(200).json({
      valid: true,
      code: promotion.code,
      type: promotion.type,
      discountCents,
      finalSubtotalCents: Math.max(0, input.subtotalCents - discountCents),
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

promotionsRouter.patch("/:id", requireRole("admin"), (req, res, next) => {
  try {
    const promo = store.promotions.find((p) => p.id === req.params.id);
    if (!promo) {
      throw new HttpError(404, "NOT_FOUND", "Promotion not found.");
    }
    const input = updatePromotionSchema.parse(req.body);
    if (input.active !== undefined) promo.active = input.active;
    if (input.usageLimit !== undefined) promo.usageLimit = input.usageLimit;
    res.status(200).json({ item: promo, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});
