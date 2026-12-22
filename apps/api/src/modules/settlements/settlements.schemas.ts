import { z } from "zod";

export const settlementsQuerySchema = z.object({
  vendorId: z.string().trim().max(80).optional(),
  status: z.enum(["pending", "on_hold", "approved", "paid"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const generateSettlementSchema = z
  .object({
    vendorId: z.string().trim().min(1),
    periodStart: z.string().datetime(),
    periodEnd: z.string().datetime(),
    commissionRateBps: z.coerce.number().int().min(0).max(5000).default(1000),
  })
  .refine(
    (data) => new Date(data.periodEnd).getTime() > new Date(data.periodStart).getTime(),
    {
      message: "periodEnd must be after periodStart.",
      path: ["periodEnd"],
    },
  );

export const updateSettlementStatusSchema = z.object({
  status: z.enum(["pending", "on_hold", "approved", "paid"]),
});
