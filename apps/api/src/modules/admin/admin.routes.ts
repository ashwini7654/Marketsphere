import { Router } from "express";
import { store } from "../../data/store";

export const adminRouter = Router();

adminRouter.get("/overview", (req, res) => {
  const totalSkus = store.products.reduce((sum, p) => sum + p.skus.length, 0);
  const lowStockSkus = store.products.reduce(
    (sum, p) =>
      sum + p.skus.filter((s) => s.stock > 0 && s.stock <= s.lowStockThreshold).length,
    0,
  );
  const gmvCents = store.orders.reduce((sum, order) => sum + order.totalCents, 0);
  const openDisputes = store.disputes.filter((d) => d.status !== "resolved").length;

  const sellers = store.vendors.map((vendor) => {
    const vendorProducts = store.products.filter((p) => p.vendorId === vendor.id);
    const skuCount = vendorProducts.reduce((sum, p) => sum + p.skus.length, 0);
    return {
      ...vendor,
      listingCount: vendorProducts.length,
      skuCount,
    };
  });

  res.status(200).json({
    summary: {
      totalSellers: store.vendors.length,
      verifiedSellers: store.vendors.filter((v) => v.status === "verified").length,
      totalListings: store.products.length,
      totalSkus,
      lowStockSkus,
      totalOrders: store.orders.length,
      gmvCents,
      openDisputes,
    },
    sellers,
    recentOrders: store.orders.slice(0, 8),
    disputes: store.disputes,
    requestId: req.requestId,
  });
});
