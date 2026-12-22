import { z } from "zod";

export const createOrderSchema = z.object({
  shippingAddress: z.object({
    fullName: z.string().trim().min(2, "Full name is required.").max(120),
    email: z.string().trim().email("Enter a valid email address."),
    addressLine1: z.string().trim().min(4, "Street address is required.").max(160),
    addressLine2: z.string().trim().max(160).optional(),
    city: z.string().trim().min(2, "City is required.").max(80),
    state: z.string().trim().min(2, "State/region is required.").max(60),
    postalCode: z
      .string()
      .trim()
      .min(3, "Postal code is required.")
      .max(20),
    country: z.string().trim().min(2, "Country is required.").max(60),
  }),
  paymentMethod: z.enum(["card_placeholder", "invoice"]).default("card_placeholder"),
  items: z
    .array(
      z.object({
        skuId: z.string().trim().min(1),
        quantity: z.coerce.number().int().min(1).max(50),
      }),
    )
    .min(1, "Your cart is empty.")
    .max(50),
});
