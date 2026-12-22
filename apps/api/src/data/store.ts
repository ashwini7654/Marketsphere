import { randomUUID } from "node:crypto";
import {
  createSeedDisputes,
  createSeedOrders,
  createSeedProducts,
  createSeedPromotions,
  createSeedReturns,
  createSeedReviews,
  createSeedSettlements,
  createSeedVendors,
  DEFAULT_SELLER_VENDOR_ID,
} from "./seed";
import type {
  AIRequestLog,
  AssistantFeedbackRecord,
  CartRecord,
  Dispute,
  Order,
  Product,
  Promotion,
  ReturnRequest,
  Review,
  Settlement,
  Vendor,
} from "./types";

class MarketplaceStore {
  vendors: Vendor[] = createSeedVendors();
  products: Product[] = createSeedProducts();
  orders: Order[] = createSeedOrders();
  disputes: Dispute[] = createSeedDisputes();
  promotions: Promotion[] = createSeedPromotions();
  returns: ReturnRequest[] = createSeedReturns();
  reviews: Review[] = createSeedReviews();
  settlements: Settlement[] = createSeedSettlements();
  carts: Map<string, CartRecord> = new Map();
  assistantFeedback: AssistantFeedbackRecord[] = [];
  aiRequestLogs: AIRequestLog[] = [];

  private orderCounter = 1043;
  private returnCounter = 202;
  private settlementCounter = 503;

  reset(): void {
    this.vendors = createSeedVendors();
    this.products = createSeedProducts();
    this.orders = createSeedOrders();
    this.disputes = createSeedDisputes();
    this.promotions = createSeedPromotions();
    this.returns = createSeedReturns();
    this.reviews = createSeedReviews();
    this.settlements = createSeedSettlements();
    this.carts.clear();
    this.assistantFeedback = [];
    this.aiRequestLogs = [];
    this.orderCounter = 1043;
    this.returnCounter = 202;
    this.settlementCounter = 503;
  }

  getVendorById(id: string): Vendor | undefined {
    return this.vendors.find((v) => v.id === id);
  }

  getDefaultVendor(): Vendor {
    return this.getVendorById(DEFAULT_SELLER_VENDOR_ID) ?? this.vendors[0];
  }

  nextOrderId(): string {
    const id = `ORD-${this.orderCounter}`;
    this.orderCounter += 1;
    return id;
  }

  nextReturnId(): string {
    const id = `RET-${this.returnCounter}`;
    this.returnCounter += 1;
    return id;
  }

  nextSettlementId(): string {
    const id = `SET-${this.settlementCounter}`;
    this.settlementCounter += 1;
    return id;
  }

  getOrCreateCart(cartId: string): CartRecord {
    const existing = this.carts.get(cartId);
    if (existing) return existing;
    const created: CartRecord = {
      id: cartId,
      items: [],
      updatedAt: new Date().toISOString(),
    };
    this.carts.set(cartId, created);
    return created;
  }

  findSku(skuId: string): { product: Product; skuIndex: number } | undefined {
    for (const product of this.products) {
      const skuIndex = product.skus.findIndex((s) => s.id === skuId);
      if (skuIndex !== -1) {
        return { product, skuIndex };
      }
    }
    return undefined;
  }

  findPromotionByCode(code: string): Promotion | undefined {
    const normalized = code.trim().toUpperCase();
    return this.promotions.find((p) => p.code.toUpperCase() === normalized);
  }

  slugify(name: string): string {
    return (
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "") || `item-${randomUUID().slice(0, 6)}`
    );
  }
}

export const store = new MarketplaceStore();
