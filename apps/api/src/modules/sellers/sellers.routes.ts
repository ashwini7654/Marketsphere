import { randomUUID } from "node:crypto";
import { Router } from "express";
import { store } from "../../data/store";
import type { Vendor, VendorStatus } from "../../data/types";
import { paginate } from "../../lib/pagination";
import { requireRole } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";
import {
  onboardSellerSchema,
  sellerListQuerySchema,
  updateSellerStatusSchema,
} from "./sellers.schemas";

export const sellersRouter = Router();

export const SELLER_STATUS_TRANSITIONS: Record<VendorStatus, VendorStatus[]> = {
  pending: ["under_review", "verified", "rejected"],
  pending_review: ["under_review", "rejected"],
  under_review: ["verified", "rejected"],
  verified: ["suspended"],
  suspended: ["verified"],
  rejected: ["under_review"],
};

sellersRouter.get("/", (req, res, next) => {
  try {
    const query = sellerListQuerySchema.parse(req.query);
    const q = query.q?.toLowerCase();

    const filtered = store.vendors.filter((vendor) => {
      if (query.status && vendor.status !== query.status) return false;
      if (q) {
        const hay = `${vendor.name} ${vendor.slug} ${vendor.contactEmail ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const { items, pagination } = paginate(filtered, query.page, query.limit);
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

sellersRouter.get("/:id", (req, res, next) => {
  try {
    const vendor = store.getVendorById(req.params.id);
    if (!vendor) {
      throw new HttpError(404, "NOT_FOUND", "Seller not found.");
    }
    res.status(200).json({
      item: vendor,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

sellersRouter.post("/onboard", (req, res, next) => {
  try {
    const input = onboardSellerSchema.parse(req.body);
    const slug = store.slugify(input.name);
    if (store.vendors.some((v) => v.slug === slug)) {
      throw new HttpError(
        409,
        "DUPLICATE_SELLER",
        "A seller with this business name already exists.",
      );
    }

    const vendor: Vendor = {
      id: `vnd-${randomUUID().slice(0, 8)}`,
      name: input.name,
      slug,
      contactEmail: input.contactEmail,
      businessType: input.businessType,
      taxIdLast4: input.taxIdLast4,
      payoutMethod: input.payoutMethod,
      rating: 0,
      fulfillmentRate: 100,
      status: "pending_review",
      joinedAt: new Date().toISOString(),
    };

    store.vendors.unshift(vendor);

    res.status(201).json({
      item: vendor,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

sellersRouter.patch(
  "/:id/status",
  requireRole("admin"),
  (req, res, next) => {
    try {
      const vendor = store.getVendorById(req.params.id);
      if (!vendor) {
        throw new HttpError(404, "NOT_FOUND", "Seller not found.");
      }

      const input = updateSellerStatusSchema.parse(req.body);
      const allowed = SELLER_STATUS_TRANSITIONS[vendor.status] ?? [];
      if (!allowed.includes(input.status)) {
        throw new HttpError(
          409,
          "INVALID_STATE_TRANSITION",
          `Cannot transition seller from "${vendor.status}" to "${input.status}".`,
        );
      }

      vendor.status = input.status;
      vendor.statusReason = input.reason;

      res.status(200).json({
        item: vendor,
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);
