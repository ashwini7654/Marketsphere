import { z } from "zod";

export const updateInventorySchema = z.object({
  stock: z.coerce
    .number()
    .int("Stock must be a whole number.")
    .min(0, "Stock cannot be negative.")
    .max(1000000),
  lowStockThreshold: z.coerce
    .number()
    .int("Threshold must be a whole number.")
    .min(0, "Threshold cannot be negative.")
    .max(10000)
    .optional(),
});
