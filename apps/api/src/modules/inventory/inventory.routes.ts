import { Router } from "express";
import { store } from "../../data/store";
import { assertVendorAccess } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";
import { updateInventorySchema } from "./inventory.schemas";

export const inventoryRouter = Router();

inventoryRouter.get("/", (req, res, next) => {
  try {
    const queryVendorId =
      typeof req.query.vendorId === "string" && req.query.vendorId.trim().length > 0
        ? req.query.vendorId.trim()
        : undefined;
    const lowStockOnly = req.query.lowStockOnly === "true";

    let vendorId = queryVendorId;
    if (req.actor.role === "seller") {
      if (queryVendorId) {
        assertVendorAccess(req, queryVendorId);
      }
      if (!req.actor.vendorId) {
        throw new HttpError(403, "FORBIDDEN", "Seller vendor context required.");
      }
      vendorId = req.actor.vendorId;
    }

  const rows = [];
  for (const product of store.products) {
    if (vendorId && product.vendorId !== vendorId) continue;
    for (const sku of product.skus) {
      const stockState =
        sku.stock === 0
          ? "out_of_stock"
          : sku.stock <= sku.lowStockThreshold
            ? "low_stock"
            : "in_stock";
      if (lowStockOnly && stockState === "in_stock") continue;
      rows.push({
        skuId: sku.id,
        skuCode: sku.code,
        variantLabel: sku.label,
        productId: product.id,
        productName: product.name,
        vendorId: product.vendorId,
        vendorName: product.vendorName,
        category: product.category,
        priceCents: sku.priceCents,
        stock: sku.stock,
        lowStockThreshold: sku.lowStockThreshold,
        stockState,
        updatedAt: product.updatedAt,
      });
    }
  }

  res.status(200).json({
    items: rows,
    total: rows.length,
    summary: {
      totalSkus: rows.length,
      lowStock: rows.filter((r) => r.stockState === "low_stock").length,
      outOfStock: rows.filter((r) => r.stockState === "out_of_stock").length,
    },
    requestId: req.requestId,
  });
  } catch (err) {
    next(err);
  }
});

inventoryRouter.patch("/:skuId", (req, res, next) => {
  try {
    const found = store.findSku(req.params.skuId);
    if (!found) {
      throw new HttpError(404, "NOT_FOUND", "SKU not found.");
    }
    if (
      req.actor.role !== "anonymous" &&
      req.actor.role !== "warehouse_operator"
    ) {
      assertVendorAccess(req, found.product.vendorId);
    }

    const input = updateInventorySchema.parse(req.body);
    const sku = found.product.skus[found.skuIndex];
    sku.stock = input.stock;
    if (input.lowStockThreshold !== undefined) {
      sku.lowStockThreshold = input.lowStockThreshold;
    }
    found.product.updatedAt = new Date().toISOString();

    res.status(200).json({
      item: {
        skuId: sku.id,
        skuCode: sku.code,
        productId: found.product.id,
        productName: found.product.name,
        stock: sku.stock,
        lowStockThreshold: sku.lowStockThreshold,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});
