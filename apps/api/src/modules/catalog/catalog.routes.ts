import { randomUUID } from "node:crypto";
import { Router } from "express";
import { store } from "../../data/store";
import type { Product } from "../../data/types";
import { paginate } from "../../lib/pagination";
import { assertVendorAccess, requireRole } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";
import {
  catalogQuerySchema,
  createSkuSchema,
  updateSkuSchema,
} from "./catalog.schemas";

export const catalogRouter = Router();

function getMinSkuPrice(product: Product): number {
  return Math.min(...product.skus.map((sku) => sku.priceCents));
}

catalogRouter.get("/categories", (req, res) => {
  const counts: Record<string, number> = {};
  for (const product of store.products) {
    if (product.status !== "active") continue;
    counts[product.category] = (counts[product.category] ?? 0) + 1;
  }

  res.status(200).json({
    categories: [
      { id: "electronics", label: "Electronics", count: counts.electronics ?? 0 },
      { id: "home", label: "Home", count: counts.home ?? 0 },
      { id: "apparel", label: "Apparel", count: counts.apparel ?? 0 },
      { id: "office", label: "Office", count: counts.office ?? 0 },
    ],
    requestId: req.requestId,
  });
});

catalogRouter.get("/products", (req, res, next) => {
  try {
    const query = catalogQuerySchema.parse(req.query);
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        "Minimum price cannot exceed maximum price.",
        { minPrice: "Must be less than or equal to maximum price." },
      );
    }

    const q = query.q?.toLowerCase();
    const minCents =
      query.minPrice !== undefined ? Math.round(query.minPrice * 100) : undefined;
    const maxCents =
      query.maxPrice !== undefined ? Math.round(query.maxPrice * 100) : undefined;

    let results = store.products.filter((product) => {
      if (product.status !== "active") return false;
      if (
        query.category &&
        query.category !== "all" &&
        product.category !== query.category
      ) {
        return false;
      }
      if (query.vendorId && product.vendorId !== query.vendorId) {
        return false;
      }
      if (q) {
        const haystack = [
          product.name,
          product.description,
          product.vendorName,
          product.category,
          ...product.skus.map((s) => `${s.code} ${s.label}`),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      const lowestPrice = getMinSkuPrice(product);
      if (minCents !== undefined && lowestPrice < minCents) return false;
      if (maxCents !== undefined && lowestPrice > maxCents) return false;
      return true;
    });

    switch (query.sort) {
      case "price_asc":
        results = [...results].sort((a, b) => getMinSkuPrice(a) - getMinSkuPrice(b));
        break;
      case "price_desc":
        results = [...results].sort((a, b) => getMinSkuPrice(b) - getMinSkuPrice(a));
        break;
      case "rating_desc":
        results = [...results].sort((a, b) => b.rating - a.rating);
        break;
      default:
        break;
    }

    const { items, pagination } = paginate(results, query.page, query.limit);

    res.status(200).json({
      items,
      total: pagination.total,
      pagination,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

catalogRouter.get("/products/:id", (req, res, next) => {
  try {
    const product = store.products.find(
      (item) => item.id === req.params.id || item.slug === req.params.id,
    );
    if (!product || product.status === "archived") {
      throw new HttpError(404, "NOT_FOUND", "Product not found.");
    }
    res.status(200).json({
      item: product,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

catalogRouter.post(
  "/products/:id/skus",
  requireRole("seller", "admin"),
  (req, res, next) => {
    try {
      const product = store.products.find((p) => p.id === req.params.id);
      if (!product) {
        throw new HttpError(404, "NOT_FOUND", "Product not found.");
      }
      assertVendorAccess(req, product.vendorId);

      const input = createSkuSchema.parse(req.body);
      const code = input.code.toUpperCase();
      if (product.skus.some((s) => s.code.toUpperCase() === code)) {
        throw new HttpError(
          409,
          "DUPLICATE_SKU",
          `SKU code "${code}" already exists on this product.`,
        );
      }

      const sku = {
        id: `sku-${randomUUID().slice(0, 8)}`,
        code,
        label: input.label,
        attributes:
          Object.keys(input.attributes).length > 0
            ? input.attributes
            : { variant: input.label },
        priceCents: input.priceCents,
        stock: input.stock,
        lowStockThreshold: input.lowStockThreshold,
      };
      product.skus.push(sku);
      product.updatedAt = new Date().toISOString();

      res.status(201).json({
        item: sku,
        productId: product.id,
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);

catalogRouter.patch(
  "/products/:id/skus/:skuId",
  requireRole("seller", "admin"),
  (req, res, next) => {
    try {
      const product = store.products.find((p) => p.id === req.params.id);
      if (!product) {
        throw new HttpError(404, "NOT_FOUND", "Product not found.");
      }
      assertVendorAccess(req, product.vendorId);

      const sku = product.skus.find((s) => s.id === req.params.skuId);
      if (!sku) {
        throw new HttpError(404, "NOT_FOUND", "SKU not found.");
      }

      const input = updateSkuSchema.parse(req.body);
      if (input.label !== undefined) sku.label = input.label;
      if (input.priceCents !== undefined) sku.priceCents = input.priceCents;
      if (input.stock !== undefined) sku.stock = input.stock;
      if (input.lowStockThreshold !== undefined) {
        sku.lowStockThreshold = input.lowStockThreshold;
      }
      product.updatedAt = new Date().toISOString();

      res.status(200).json({
        item: sku,
        productId: product.id,
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);
