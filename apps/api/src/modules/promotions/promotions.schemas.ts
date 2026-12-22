import { z } from "zod";

export const promotionsQuerySchema = z.object({
  active: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createPromotionSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(3)
      .max(32)
      .regex(/^[A-Za-z0-9_-]+$/, "Code may only contain letters, digits, _ and -."),
    type: z.enum(["percentage", "fixed_amount"]),
    value: z.coerce.number().int().positive(),
    description: z.string().trim().min(4).max(200),
    minOrderCents: z.coerce.number().int().min(0).default(0),
    maxDiscountCents: z.coerce.number().int().positive().optional(),
    usageLimit: z.coerce.number().int().min(1).max(1000000).default(100),
    active: z.boolean().default(true),
    validFrom: z.string().datetime(),
    validUntil: z.string().datetime(),
  })
  .refine(
    (data) => (data.type === "percentage" ? data.value <= 80 : true),
    {
      message: "Percentage discount cannot exceed 80%.",
      path: ["value"],
    },
  )
  .refine(
    (data) => new Date(data.validUntil).getTime() > new Date(data.validFrom).getTime(),
    {
      message: "End date must be after start date.",
      path: ["validUntil"],
    },
  );

export const updatePromotionSchema = z.object({
  active: z.boolean().optional(),
  usageLimit: z.coerce.number().int().min(1).max(1000000).optional(),
});

export const validatePromotionSchema = z.object({
  code: z.string().trim().min(1),
  subtotalCents: z.coerce.number().int().min(0),
});
