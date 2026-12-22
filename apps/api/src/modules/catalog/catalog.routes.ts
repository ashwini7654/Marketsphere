import { Router } from "express";
import { store } from "../../data/store";
import type { Product } from "../../data/types";
import { HttpError } from "../../middleware/errorHandler";
import { catalogQuerySchema } from "./catalog.schemas";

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
      if (query.category && query.category !== "all" && product.category !== query.category) {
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

    res.status(200).json({
      items: results,
      total: results.length,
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
