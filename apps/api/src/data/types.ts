export type ProductCategory = "electronics" | "home" | "apparel" | "office";

export type ListingStatus = "active" | "draft" | "archived";

export type VendorStatus =
  | "pending_review"
  | "under_review"
  | "verified"
  | "pending"
  | "rejected"
  | "suspended";

export type OrderStatus =
  | "confirmed"
  | "packed"
  | "shipped"
  | "delivered"
  | "cancelled";

export type DisputeStatus = "open" | "under_review" | "resolved";

export type ReturnStatus = "requested" | "approved" | "received" | "rejected" | "refunded";

export type SettlementStatus = "pending" | "on_hold" | "approved" | "paid";

export interface Vendor {
  id: string;
  name: string;
  slug: string;
  contactEmail?: string;
  businessType?: "individual" | "company";
  taxIdLast4?: string;
  payoutMethod?: "bank_placeholder" | "stripe_connect_placeholder";
  rating: number;
  fulfillmentRate: number;
  status: VendorStatus;
  statusReason?: string;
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

export interface CartRecord {
  id: string;
  items: Array<{ skuId: string; quantity: number }>;
  promoCode?: string;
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
  promoCode?: string;
  items: OrderItem[];
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  timeline: OrderStatusEvent[];
  createdAt: string;
}

export interface Promotion {
  id: string;
  code: string;
  type: "percentage" | "fixed_amount";
  value: number; // percent (1..80) for percentage, cents for fixed_amount
  description: string;
  minOrderCents: number;
  maxDiscountCents?: number;
  usageLimit: number;
  usedCount: number;
  active: boolean;
  validFrom: string;
  validUntil: string;
}

export interface ReturnRequestItem {
  skuId: string;
  quantity: number;
  reason: string;
}

export interface ReturnRequest {
  id: string;
  orderId: string;
  customerEmail: string;
  status: ReturnStatus;
  items: ReturnRequestItem[];
  refundAmountCents: number;
  restockOnRefund: boolean;
  note?: string;
  requestedAt: string;
  updatedAt: string;
  refundedAt?: string;
}

export interface Review {
  id: string;
  productId: string;
  authorId: string;
  authorName: string;
  orderId?: string;
  verifiedPurchase: boolean;
  rating: number;
  title: string;
  comment: string;
  createdAt: string;
}

export interface Settlement {
  id: string;
  vendorId: string;
  vendorName: string;
  periodStart: string;
  periodEnd: string;
  orderIds: string[];
  grossCents: number;
  commissionRateBps: number; // e.g., 1000 = 10%
  commissionCents: number;
  refundAdjustmentCents: number;
  netPayoutCents: number;
  status: SettlementStatus;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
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

export interface AIRequestLog {
  id: string;
  correlationId: string;
  templateId: string;
  templateVersion: string;
  provider: string;
  model: string;
  outcome: "succeeded" | "fallback" | "failed";
  fallbackUsed: boolean;
  attempts: number;
  latencyMs: number;
  estimatedInputTokens: number;
  outputTokens: number;
  errorCode?: string;
  createdAt: string;
}
