import { z } from "zod";

export const returnsQuerySchema = z.object({
  status: z
    .enum(["requested", "approved", "received", "rejected", "refunded"])
    .optional(),
  orderId: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createReturnSchema = z.object({
  orderId: z.string().trim().min(1),
  customerEmail: z.string().trim().email("Enter a valid email address."),
  restockOnRefund: z.boolean().default(true),
  note: z.string().trim().max(400).optional(),
  items: z
    .array(
      z.object({
        skuId: z.string().trim().min(1),
        quantity: z.coerce.number().int().min(1).max(50),
        reason: z.string().trim().min(3, "Provide a return reason.").max(240),
      }),
    )
    .min(1, "Select at least one item to return."),
});

export const updateReturnStatusSchema = z.object({
  status: z.enum(["approved", "received", "rejected", "refunded"]),
  note: z.string().trim().max(400).optional(),
  restockOnRefund: z.boolean().optional(),
});
