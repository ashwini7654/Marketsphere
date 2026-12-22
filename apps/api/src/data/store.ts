import { randomUUID } from "node:crypto";
import {
  createSeedDisputes,
  createSeedOrders,
  createSeedProducts,
  createSeedVendors,
  DEFAULT_SELLER_VENDOR_ID,
} from "./seed";
import type {
  AssistantFeedbackRecord,
  Dispute,
  Order,
  Product,
  Vendor,
} from "./types";

class MarketplaceStore {
  vendors: Vendor[] = createSeedVendors();
  products: Product[] = createSeedProducts();
  orders: Order[] = createSeedOrders();
  disputes: Dispute[] = createSeedDisputes();
  assistantFeedback: AssistantFeedbackRecord[] = [];
  private orderCounter = 1043;

  reset(): void {
    this.vendors = createSeedVendors();
    this.products = createSeedProducts();
    this.orders = createSeedOrders();
    this.disputes = createSeedDisputes();
    this.assistantFeedback = [];
    this.orderCounter = 1043;
  }

  getVendorById(id: string): Vendor | undefined {
    return this.vendors.find((v) => v.id === id);
  }

  getDefaultVendor(): Vendor {
    return (
      this.getVendorById(DEFAULT_SELLER_VENDOR_ID) ??
      this.vendors[0]
    );
  }

  nextOrderId(): string {
    const id = `ORD-${this.orderCounter}`;
    this.orderCounter += 1;
    return id;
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
