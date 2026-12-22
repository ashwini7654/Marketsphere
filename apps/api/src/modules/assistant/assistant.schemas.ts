import { z } from "zod";

export const assistantStreamSchema = z.object({
  message: z
    .string()
    .trim()
    .min(2, "Enter a question or prompt.")
    .max(500, "Prompt must be 500 characters or fewer."),
  context: z.enum(["customer", "seller", "admin"]).default("customer"),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(1200),
      }),
    )
    .max(12)
    .optional(),
});

export const assistantFeedbackSchema = z.object({
  messageId: z.string().trim().min(1).max(120),
  rating: z.enum(["helpful", "not_helpful"]),
  correction: z.string().trim().max(500).optional(),
});
