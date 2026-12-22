import { z } from "zod";

export const shippingAddressSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required.").max(120),
  email: z.string().trim().email("Enter a valid email address."),
  addressLine1: z.string().trim().min(4, "Street address is required.").max(160),
  addressLine2: z.string().trim().max(160).optional(),
  city: z.string().trim().min(2, "City is required.").max(80),
  state: z.string().trim().min(2, "State/region is required.").max(60),
  postalCode: z.string().trim().min(3, "Postal code is required.").max(20),
  country: z.string().trim().min(2, "Country is required.").max(60),
});

export const lineItemInputSchema = z.object({
  skuId: z.string().trim().min(1),
  quantity: z.coerce.number().int().min(1).max(50),
});

export const createOrderSchema = z.object({
  shippingAddress: shippingAddressSchema,
  paymentMethod: z
    .enum(["card_placeholder", "invoice"])
    .default("card_placeholder"),
  promoCode: z.string().trim().max(32).optional(),
  items: z.array(lineItemInputSchema).min(1, "Your cart is empty.").max(50),
});

export const ordersQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z
    .enum(["confirmed", "packed", "shipped", "delivered", "cancelled"])
    .optional(),
  vendorId: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(["packed", "shipped", "delivered", "cancelled"]),
  location: z.string().trim().min(2).max(120).default("Fulfillment Hub"),
  label: z.string().trim().min(2).max(120).optional(),
});
