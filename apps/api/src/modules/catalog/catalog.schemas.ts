import { z } from "zod";

export const catalogQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.enum(["all", "electronics", "home", "apparel", "office"]).optional(),
  vendorId: z.string().trim().max(80).optional(),
  minPrice: z.coerce.number().finite().min(0).optional(),
  maxPrice: z.coerce.number().finite().min(0).optional(),
  sort: z
    .enum(["featured", "price_asc", "price_desc", "rating_desc"])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createSkuSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[A-Za-z0-9-]+$/, "SKU code can only contain letters, numbers, and hyphens."),
  label: z.string().trim().min(1).max(80),
  attributes: z.record(z.string(), z.string()).default({}),
  priceCents: z.coerce.number().int().positive().max(10000000),
  stock: z.coerce.number().int().min(0).max(1000000),
  lowStockThreshold: z.coerce.number().int().min(0).max(10000).default(5),
});

export const updateSkuSchema = z
  .object({
    label: z.string().trim().min(1).max(80).optional(),
    priceCents: z.coerce.number().int().positive().max(10000000).optional(),
    stock: z.coerce.number().int().min(0).max(1000000).optional(),
    lowStockThreshold: z.coerce.number().int().min(0).max(10000).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one field to update.",
  });
