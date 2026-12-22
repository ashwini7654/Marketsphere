import { z } from "zod";

export const skuInputSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  code: z
    .string()
    .trim()
    .min(3, "SKU code must be at least 3 characters.")
    .max(40, "SKU code must be 40 characters or fewer.")
    .regex(
      /^[A-Za-z0-9-]+$/,
      "SKU code can only contain letters, numbers, and hyphens.",
    ),
  label: z.string().trim().min(1, "Variant label is required.").max(80),
  priceDollars: z.coerce
    .number()
    .finite()
    .positive("Price must be greater than zero.")
    .max(100000, "Price is above allowed maximum."),
  stock: z.coerce
    .number()
    .int("Stock must be a whole number.")
    .min(0, "Stock cannot be negative.")
    .max(1000000),
  lowStockThreshold: z.coerce.number().int().min(0).max(10000).default(5),
});

export const createListingSchema = z.object({
  vendorId: z.string().trim().min(1).optional(),
  name: z
    .string()
    .trim()
    .min(3, "Product name must be at least 3 characters.")
    .max(120),
  category: z.enum(["electronics", "home", "apparel", "office"]),
  description: z
    .string()
    .trim()
    .min(10, "Description must be at least 10 characters.")
    .max(1200),
  status: z.enum(["active", "draft", "archived"]).default("active"),
  skus: z
    .array(skuInputSchema)
    .min(1, "Add at least one SKU variant.")
    .max(12),
});

export const updateListingSchema = createListingSchema.partial().extend({
  skus: z.array(skuInputSchema).min(1, "Keep at least one SKU variant.").max(12),
});
