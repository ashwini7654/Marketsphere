import { randomUUID } from "node:crypto";
import { Router } from "express";
import { store } from "../../data/store";
import type { Product } from "../../data/types";
import { assertVendorAccess } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";
import { createListingSchema, updateListingSchema } from "./vendors.schemas";

export const vendorsRouter = Router();
export const sellerProductsRouter = Router();

const IMAGE_TONES = ["slate", "stone", "zinc", "neutral", "orange", "emerald"];

vendorsRouter.get("/", (req, res) => {
  res.status(200).json({
    items: store.vendors,
    requestId: req.requestId,
  });
});

sellerProductsRouter.get("/", (req, res) => {
  const queryVendorId =
    typeof req.query.vendorId === "string" && req.query.vendorId.trim().length > 0
      ? req.query.vendorId.trim()
      : undefined;

  let vendorId = queryVendorId;
  if (req.actor.role === "seller") {
    if (queryVendorId) {
      assertVendorAccess(req, queryVendorId);
    }
    vendorId = req.actor.vendorId;
  }

  const items = vendorId
    ? store.products.filter((p) => p.vendorId === vendorId)
    : store.products;

  res.status(200).json({
    items,
    total: items.length,
    defaultVendorId: store.getDefaultVendor().id,
    requestId: req.requestId,
  });
});

sellerProductsRouter.post("/", (req, res, next) => {
  try {
    const input = createListingSchema.parse(req.body);
    const vendor = input.vendorId
      ? store.getVendorById(input.vendorId)
      : store.getDefaultVendor();
    if (!vendor) {
      throw new HttpError(400, "VALIDATION_ERROR", "Selected vendor not found.");
    }

    const codeSet = new Set<string>();
    for (const sku of input.skus) {
      const normalized = sku.code.toUpperCase();
      if (codeSet.has(normalized)) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          `Duplicate SKU code "${normalized}" in listing.`,
          { skus: `Duplicate SKU code "${normalized}".` },
        );
      }
      codeSet.add(normalized);
    }

    const now = new Date().toISOString();
    const product: Product = {
      id: `prd-${randomUUID().slice(0, 8)}`,
      slug: store.slugify(input.name),
      vendorId: vendor.id,
      vendorName: vendor.name,
      name: input.name,
      category: input.category,
      description: input.description,
      specs: [{ key: "Seller", value: vendor.name }],
      status: input.status,
      imageTone: IMAGE_TONES[store.products.length % IMAGE_TONES.length],
      rating: 0,
      reviewCount: 0,
      updatedAt: now,
      skus: input.skus.map((sku) => ({
        id: `sku-${randomUUID().slice(0, 8)}`,
        code: sku.code.toUpperCase(),
        label: sku.label,
        attributes: { variant: sku.label },
        priceCents: Math.round(sku.priceDollars * 100),
        stock: sku.stock,
        lowStockThreshold: sku.lowStockThreshold,
      })),
    };

    store.products.unshift(product);

    res.status(201).json({
      item: product,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

sellerProductsRouter.put("/:id", (req, res, next) => {
  try {
    const idx = store.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      throw new HttpError(404, "NOT_FOUND", "Listing not found.");
    }

    const input = updateListingSchema.parse(req.body);
    const existing = store.products[idx];
    if (req.actor.role !== "anonymous") {
      assertVendorAccess(req, existing.vendorId);
    }

    const updated: Product = {
      ...existing,
      ...(input.name ? { name: input.name, slug: store.slugify(input.name) } : {}),
      ...(input.category ? { category: input.category } : {}),
      ...(input.description ? { description: input.description } : {}),
      ...(input.status ? { status: input.status } : {}),
      skus: input.skus.map((sku) => ({
        id: sku.id && sku.id.trim() ? sku.id : `sku-${randomUUID().slice(0, 8)}`,
        code: sku.code.toUpperCase(),
        label: sku.label,
        attributes: { variant: sku.label },
        priceCents: Math.round(sku.priceDollars * 100),
        stock: sku.stock,
        lowStockThreshold: sku.lowStockThreshold,
      })),
      updatedAt: new Date().toISOString(),
    };

    store.products[idx] = updated;

    res.status(200).json({
      item: updated,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});
