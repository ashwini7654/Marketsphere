import { Router, type Request } from "express";
import { store } from "../../data/store";
import { HttpError } from "../../middleware/errorHandler";
import { evaluatePromotion } from "../promotions";
import {
  addCartItemSchema,
  applyCartPromoSchema,
  updateCartItemSchema,
} from "./cart.schemas";
import { buildCartView } from "./cart.service";

export const cartRouter = Router();

export function resolveCartId(req: Request): string {
  const headerCart = req.header("x-cart-id")?.trim();
  if (headerCart) return headerCart;
  if (req.actor.userId) return `user:${req.actor.userId}`;
  return "default";
}

cartRouter.get("/", (req, res) => {
  const cart = store.getOrCreateCart(resolveCartId(req));
  res.status(200).json({
    cart: buildCartView(cart),
    requestId: req.requestId,
  });
});

cartRouter.post("/items", (req, res, next) => {
  try {
    const input = addCartItemSchema.parse(req.body);
    const found = store.findSku(input.skuId);
    if (!found) {
      throw new HttpError(404, "SKU_NOT_FOUND", "Requested SKU does not exist.");
    }
    const sku = found.product.skus[found.skuIndex];

    const cart = store.getOrCreateCart(resolveCartId(req));
    const existing = cart.items.find((i) => i.skuId === input.skuId);
    const desiredQty = (existing?.quantity ?? 0) + input.quantity;
    if (desiredQty > sku.stock) {
      throw new HttpError(
        409,
        "INSUFFICIENT_STOCK",
        `Only ${sku.stock} unit(s) available for ${sku.code}.`,
      );
    }

    if (existing) {
      existing.quantity = desiredQty;
    } else {
      cart.items.push({ skuId: input.skuId, quantity: input.quantity });
    }
    cart.updatedAt = new Date().toISOString();

    res.status(200).json({
      cart: buildCartView(cart),
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

cartRouter.patch("/items/:skuId", (req, res, next) => {
  try {
    const input = updateCartItemSchema.parse(req.body);
    const cart = store.getOrCreateCart(resolveCartId(req));
    const idx = cart.items.findIndex((i) => i.skuId === req.params.skuId);
    if (idx === -1) {
      throw new HttpError(404, "NOT_FOUND", "Item is not in this cart.");
    }

    if (input.quantity === 0) {
      cart.items.splice(idx, 1);
    } else {
      const found = store.findSku(req.params.skuId);
      if (!found) {
        throw new HttpError(404, "SKU_NOT_FOUND", "SKU no longer exists.");
      }
      const sku = found.product.skus[found.skuIndex];
      if (input.quantity > sku.stock) {
        throw new HttpError(
          409,
          "INSUFFICIENT_STOCK",
          `Only ${sku.stock} unit(s) available for ${sku.code}.`,
        );
      }
      cart.items[idx].quantity = input.quantity;
    }
    cart.updatedAt = new Date().toISOString();

    res.status(200).json({
      cart: buildCartView(cart),
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

cartRouter.delete("/items/:skuId", (req, res) => {
  const cart = store.getOrCreateCart(resolveCartId(req));
  cart.items = cart.items.filter((i) => i.skuId !== req.params.skuId);
  cart.updatedAt = new Date().toISOString();
  res.status(200).json({
    cart: buildCartView(cart),
    requestId: req.requestId,
  });
});

cartRouter.post("/promo", (req, res, next) => {
  try {
    const input = applyCartPromoSchema.parse(req.body);
    const cart = store.getOrCreateCart(resolveCartId(req));
    const currentView = buildCartView(cart);
    const { promotion } = evaluatePromotion(input.code, currentView.subtotalCents);
    cart.promoCode = promotion.code;
    cart.updatedAt = new Date().toISOString();

    res.status(200).json({
      cart: buildCartView(cart),
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

cartRouter.delete("/promo", (req, res) => {
  const cart = store.getOrCreateCart(resolveCartId(req));
  cart.promoCode = undefined;
  cart.updatedAt = new Date().toISOString();
  res.status(200).json({
    cart: buildCartView(cart),
    requestId: req.requestId,
  });
});

cartRouter.delete("/", (req, res) => {
  const cart = store.getOrCreateCart(resolveCartId(req));
  cart.items = [];
  cart.promoCode = undefined;
  cart.updatedAt = new Date().toISOString();
  res.status(200).json({
    cart: buildCartView(cart),
    requestId: req.requestId,
  });
});
