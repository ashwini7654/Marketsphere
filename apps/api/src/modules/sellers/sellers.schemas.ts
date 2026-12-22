import { z } from "zod";

export const sellerListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z
    .enum([
      "pending_review",
      "under_review",
      "verified",
      "pending",
      "rejected",
      "suspended",
    ])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const onboardSellerSchema = z.object({
  name: z.string().trim().min(2, "Business name is required.").max(120),
  contactEmail: z.string().trim().email("Enter a valid contact email."),
  businessType: z.enum(["individual", "company"]).default("company"),
  taxIdLast4: z
    .string()
    .trim()
    .regex(/^\d{4}$/, "Provide the last 4 digits of the tax ID.")
    .optional(),
  payoutMethod: z
    .enum(["bank_placeholder", "stripe_connect_placeholder"])
    .default("bank_placeholder"),
});

export const updateSellerStatusSchema = z.object({
  status: z.enum(["under_review", "verified", "rejected", "suspended"]),
  reason: z.string().trim().max(300).optional(),
});
