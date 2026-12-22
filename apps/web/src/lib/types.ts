export type ProductCategory = "electronics" | "home" | "apparel" | "office";

export type ListingStatus = "active" | "draft" | "archived";

export type OrderStatus =
  | "confirmed"
  | "packed"
  | "shipped"
  | "delivered"
  | "cancelled";

export type DisputeStatus = "open" | "under_review" | "resolved";

export interface CategorySummary {
  id: ProductCategory;
  label: string;
  count: number;
}

export interface Vendor {
  id: string;
  name: string;
  slug: string;
  rating: number;
  fulfillmentRate: number;
  status: "verified" | "pending";
  joinedAt: string;
}

export interface SellerSummary extends Vendor {
  listingCount: number;
  skuCount: number;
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
  imageUrl?: string;
  imageTone: string;
  rating: number;
  reviewCount: number;
  skus: ProductSku[];
  updatedAt: string;
}

export interface InventoryRow {
  skuId: string;
  skuCode: string;
  variantLabel: string;
  productId: string;
  productName: string;
  vendorId: string;
  vendorName: string;
  category: ProductCategory;
  priceCents: number;
  stock: number;
  lowStockThreshold: number;
  stockState: "in_stock" | "low_stock" | "out_of_stock";
  updatedAt: string;
}

export interface CartItem {
  productId: string;
  productName: string;
  vendorName: string;
  skuId: string;
  skuCode: string;
  skuLabel: string;
  priceCents: number;
  maxStock: number;
  imageUrl?: string;
  imageTone: string;
  quantity: number;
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

export interface AdminOverviewResponse {
  summary: {
    totalSellers: number;
    verifiedSellers: number;
    totalListings: number;
    totalSkus: number;
    lowStockSkus: number;
    totalOrders: number;
    gmvCents: number;
    openDisputes: number;
  };
  sellers: SellerSummary[];
  recentOrders: Order[];
  disputes: Dispute[];
  requestId?: string;
}

export interface AssistantCitation {
  type: "product" | "order";
  id: string;
  title: string;
  href: string;
  detail: string;
}

export interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: AssistantCitation[];
  feedback?: "helpful" | "not_helpful";
  correctionSubmitted?: boolean;
  isStreaming?: boolean;
  isError?: boolean;
}

export type ReturnStatus =
  | "requested"
  | "approved"
  | "received"
  | "rejected"
  | "refunded";

export interface ReturnRequestItem {
  skuId: string;
  quantity: number;
  reason?: string;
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

export interface Promotion {
  id: string;
  code: string;
  type: "percentage" | "fixed_cents";
  value: number;
  description: string;
  minOrderCents: number;
  maxDiscountCents?: number;
  usageLimit?: number;
  usedCount: number;
  active: boolean;
  validFrom?: string;
  validUntil?: string;
}

export type SettlementStatus = "pending" | "on_hold" | "approved" | "paid";

export interface Settlement {
  id: string;
  vendorId: string;
  vendorName: string;
  periodStart: string;
  periodEnd: string;
  orderIds: string[];
  grossCents: number;
  commissionRateBps: number;
  commissionCents: number;
  refundAdjustmentCents: number;
  netPayoutCents: number;
  status: SettlementStatus;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
}
