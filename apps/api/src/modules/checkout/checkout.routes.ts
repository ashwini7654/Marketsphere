import { Router } from "express";
import { z } from "zod";
import { store } from "../../data/store";
import { HttpError } from "../../middleware/errorHandler";
import { priceLineItems, resolveCartId } from "../cart";
import { commitOrderFromPricing } from "../orders";
import { lineItemInputSchema, shippingAddressSchema } from "../orders/orders.schemas";

export const checkoutRouter = Router();

const previewSchema = z.object({
  items: z.array(lineItemInputSchema).min(1).max(50).optional(),
  promoCode: z.string().trim().max(32).optional(),
});

const checkoutSubmitSchema = z.object({
  shippingAddress: shippingAddressSchema,
  paymentMethod: z
    .enum(["card_placeholder", "invoice"])
    .default("card_placeholder"),
  promoCode: z.string().trim().max(32).optional(),
  items: z.array(lineItemInputSchema).min(1).max(50).optional(),
});

checkoutRouter.post("/preview", (req, res, next) => {
  try {
    const input = previewSchema.parse(req.body);
    const cart = store.getOrCreateCart(resolveCartId(req));
    const items = input.items ?? cart.items;
    if (items.length === 0) {
      throw new HttpError(400, "EMPTY_CART", "No items available to price.");
    }

    const priced = priceLineItems(items, input.promoCode ?? cart.promoCode);
    res.status(200).json({
      items: priced.resolvedItems.map((entry) => entry.orderItem),
      promoCode: priced.appliedPromo?.code,
      subtotalCents: priced.subtotalCents,
      discountCents: priced.discountCents,
      shippingCents: priced.shippingCents,
      taxCents: priced.taxCents,
      totalCents: priced.totalCents,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

checkoutRouter.post("/", (req, res, next) => {
  try {
    const input = checkoutSubmitSchema.parse(req.body);
    const cart = store.getOrCreateCart(resolveCartId(req));
    const usingCart = !input.items;
    const items = input.items ?? cart.items;
    if (items.length === 0) {
      throw new HttpError(400, "EMPTY_CART", "Your cart is empty.");
    }

    const order = commitOrderFromPricing({
      shippingAddress: input.shippingAddress,
      paymentMethod: input.paymentMethod,
      promoCode: input.promoCode ?? cart.promoCode,
      items,
    });

    if (usingCart) {
      cart.items = [];
      cart.promoCode = undefined;
      cart.updatedAt = new Date().toISOString();
    }

    res.status(201).json({
      item: order,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});
