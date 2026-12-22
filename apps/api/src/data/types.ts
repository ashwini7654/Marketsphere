export type ProductCategory = "electronics" | "home" | "apparel" | "office";

export type ListingStatus = "active" | "draft" | "archived";

export type OrderStatus =
  | "confirmed"
  | "packed"
  | "shipped"
  | "delivered"
  | "cancelled";

export type DisputeStatus = "open" | "under_review" | "resolved";

export interface Vendor {
  id: string;
  name: string;
  slug: string;
  rating: number;
  fulfillmentRate: number;
  status: "verified" | "pending";
  joinedAt: string;
}

export interface ProductSku {
  id: string;
  code: string;
  label: string;
  attributes: Record<string, string>;
  priceCents: number;
  stock: number;
  lowStockThreshold: number;
}

export interface Product {
  id: string;
  slug: string;
  vendorId: string;
  vendorName: string;
  name: string;
  category: ProductCategory;
  description: string;
  specs: Array<{ key: string; value: string }>;
  status: ListingStatus;
  imageTone: string;
  rating: number;
  reviewCount: number;
  skus: ProductSku[];
  updatedAt: string;
}

export interface OrderItem {
  productId: string;
  productName: string;
  vendorId: string;
  vendorName: string;
  skuId: string;
  skuCode: string;
  skuLabel: string;
  unitPriceCents: number;
  quantity: number;
}

export interface OrderStatusEvent {
  status: OrderStatus;
  label: string;
  location: string;
  timestamp: string;
}

export interface ShippingAddress {
  fullName: string;
  email: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface Order {
  id: string;
  customerName: string;
  customerEmail: string;
  status: OrderStatus;
  shippingAddress: ShippingAddress;
  paymentMethod: "card_placeholder" | "invoice";
  items: OrderItem[];
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  timeline: OrderStatusEvent[];
  createdAt: string;
}

export interface Dispute {
  id: string;
  orderId: string;
  vendorName: string;
  reason: string;
  amountCents: number;
  status: DisputeStatus;
  openedAt: string;
}

export interface AssistantCitation {
  type: "product" | "order";
  id: string;
  title: string;
  href: string;
  detail: string;
}

export interface AssistantFeedbackRecord {
  id: string;
  messageId: string;
  rating: "helpful" | "not_helpful";
  correction?: string;
  createdAt: string;
}
