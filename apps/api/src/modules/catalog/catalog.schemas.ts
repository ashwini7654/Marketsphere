import { z } from "zod";

export const catalogQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.enum(["all", "electronics", "home", "apparel", "office"]).optional(),
  minPrice: z.coerce.number().finite().min(0).optional(),
  maxPrice: z.coerce.number().finite().min(0).optional(),
  sort: z
    .enum(["featured", "price_asc", "price_desc", "rating_desc"])
    .optional(),
});
