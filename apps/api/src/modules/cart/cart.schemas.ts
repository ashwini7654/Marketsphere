import { z } from "zod";

export const addCartItemSchema = z.object({
  skuId: z.string().trim().min(1, "SKU ID is required."),
  quantity: z.coerce.number().int().min(1).max(50).default(1),
});

export const updateCartItemSchema = z.object({
  quantity: z.coerce.number().int().min(0).max(50),
});

export const applyCartPromoSchema = z.object({
  code: z.string().trim().min(1, "Promotion code is required."),
});
