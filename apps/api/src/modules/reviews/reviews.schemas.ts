import { z } from "zod";

export const reviewsQuerySchema = z.object({
  productId: z.string().trim().max(80).optional(),
  minRating: z.coerce.number().int().min(1).max(5).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createReviewSchema = z.object({
  productId: z.string().trim().min(1),
  authorName: z.string().trim().min(2, "Display name is required.").max(80),
  orderId: z.string().trim().max(40).optional(),
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().trim().min(3, "Title is required.").max(120),
  comment: z.string().trim().min(10, "Comment must be at least 10 characters.").max(1000),
});
