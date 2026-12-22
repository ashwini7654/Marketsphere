import { z } from "zod";

export const checkoutFormSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required.").max(120),
  email: z.string().trim().email("Enter a valid email address."),
  addressLine1: z.string().trim().min(4, "Street address is required.").max(160),
  addressLine2: z.string().trim().max(160).optional(),
  city: z.string().trim().min(2, "City is required.").max(80),
  state: z.string().trim().min(2, "State/region is required.").max(60),
  postalCode: z.string().trim().min(3, "Postal code is required.").max(20),
  country: z.string().trim().min(2, "Country is required.").max(60),
  paymentMethod: z.enum(["card_placeholder", "invoice"]),
});

export type CheckoutFormValues = z.infer<typeof checkoutFormSchema>;

export const skuFormSchema = z.object({
  id: z.string().optional(),
  code: z
    .string()
    .trim()
    .min(3, "SKU code must be at least 3 characters.")
    .max(40, "SKU code must be 40 characters or fewer.")
    .regex(
      /^[A-Za-z0-9-]+$/,
      "Use letters, numbers, and hyphens only.",
    ),
  label: z.string().trim().min(1, "Variant label is required.").max(80),
  priceDollars: z.coerce
    .number()
    .finite("Enter a valid price.")
    .positive("Price must be greater than zero.")
    .max(100000, "Price is too high."),
  stock: z.coerce
    .number()
    .int("Stock must be a whole number.")
    .min(0, "Stock cannot be negative.")
    .max(1000000),
  lowStockThreshold: z.coerce
    .number()
    .int("Threshold must be a whole number.")
    .min(0, "Cannot be negative.")
    .max(10000),
});

export const sellerListingFormSchema = z.object({
  name: z.string().trim().min(3, "Product name must be at least 3 characters.").max(120),
  category: z.enum(["electronics", "home", "apparel", "office"]),
  description: z
    .string()
    .trim()
    .min(10, "Description must be at least 10 characters.")
    .max(1200),
  status: z.enum(["active", "draft", "archived"]),
  skus: z.array(skuFormSchema).min(1, "Add at least one SKU variant."),
});

export type SellerListingFormValues = z.infer<typeof sellerListingFormSchema>;

export const inventoryUpdateSchema = z.object({
  stock: z.coerce
    .number()
    .int("Stock must be a whole number.")
    .min(0, "Stock cannot be negative.")
    .max(1000000),
  lowStockThreshold: z.coerce
    .number()
    .int("Threshold must be a whole number.")
    .min(0, "Threshold cannot be negative.")
    .max(10000),
});

export function extractFieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (key && !result[key]) {
      result[key] = issue.message;
    }
  }
  return result;
}
