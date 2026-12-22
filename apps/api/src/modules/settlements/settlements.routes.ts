import { Router } from "express";
import { store } from "../../data/store";
import type { Settlement, SettlementStatus } from "../../data/types";
import { paginate } from "../../lib/pagination";
import { assertVendorAccess, requireRole } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";
import {
  generateSettlementSchema,
  settlementsQuerySchema,
  updateSettlementStatusSchema,
} from "./settlements.schemas";

export const settlementsRouter = Router();

export const SETTLEMENT_STATUS_TRANSITIONS: Record<
  SettlementStatus,
  SettlementStatus[]
> = {
  pending: ["approved", "on_hold"],
  on_hold: ["pending", "approved"],
  approved: ["paid"],
  paid: [],
};

settlementsRouter.get("/", (req, res, next) => {
  try {
    const query = settlementsQuerySchema.parse(req.query);

    let scopedVendorId = query.vendorId;
    if (req.actor.role === "seller") {
      if (!req.actor.vendorId) {
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Seller context is missing vendor identifier.",
        );
      }
      if (query.vendorId && query.vendorId !== req.actor.vendorId) {
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Sellers can only view their own settlements.",
        );
      }
      scopedVendorId = req.actor.vendorId;
    }

    const filtered = store.settlements.filter((settlement) => {
      if (scopedVendorId && settlement.vendorId !== scopedVendorId) return false;
      if (query.status && settlement.status !== query.status) return false;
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

settlementsRouter.get("/:id", (req, res, next) => {
  try {
    const settlement = store.settlements.find(
      (s) => s.id.toLowerCase() === req.params.id.toLowerCase(),
    );
    if (!settlement) {
      throw new HttpError(404, "NOT_FOUND", "Settlement not found.");
    }
    if (req.actor.role === "seller" || req.actor.role === "customer") {
      assertVendorAccess(req, settlement.vendorId);
    }

    res.status(200).json({
      item: settlement,
      allowedNextStatuses: SETTLEMENT_STATUS_TRANSITIONS[settlement.status],
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

settlementsRouter.post("/generate", requireRole("admin"), (req, res, next) => {
  try {
    const input = generateSettlementSchema.parse(req.body);
    const vendor = store.getVendorById(input.vendorId);
    if (!vendor) {
      throw new HttpError(404, "NOT_FOUND", "Vendor not found.");
    }

    const startMs = new Date(input.periodStart).getTime();
    const endMs = new Date(input.periodEnd).getTime();

    const matchedOrderIds = new Set<string>();
    let grossCents = 0;

    for (const order of store.orders) {
      if (order.status === "cancelled") continue;
      const createdMs = new Date(order.createdAt).getTime();
      if (createdMs < startMs || createdMs > endMs) continue;

      for (const item of order.items) {
        if (item.vendorId === vendor.id) {
          grossCents += item.unitPriceCents * item.quantity;
          matchedOrderIds.add(order.id);
        }
      }
    }

    // Deduct refunded returns for this vendor's orders in period.
    let refundAdjustmentCents = 0;
    for (const ret of store.returns) {
      if (ret.status !== "refunded" || !ret.refundedAt) continue;
      const order = store.orders.find((o) => o.id === ret.orderId);
      if (!order) continue;
      for (const retItem of ret.items) {
        const orderItem = order.items.find(
          (li) => li.skuId === retItem.skuId && li.vendorId === vendor.id,
        );
        if (orderItem) {
          refundAdjustmentCents += orderItem.unitPriceCents * retItem.quantity;
        }
      }
    }

    const commissionCents = Math.round(
      (grossCents * input.commissionRateBps) / 10000,
    );
    const netPayoutCents = Math.max(
      0,
      grossCents - commissionCents - refundAdjustmentCents,
    );
    const now = new Date().toISOString();

    const settlement: Settlement = {
      id: store.nextSettlementId(),
      vendorId: vendor.id,
      vendorName: vendor.name,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      orderIds: Array.from(matchedOrderIds),
      grossCents,
      commissionRateBps: input.commissionRateBps,
      commissionCents,
      refundAdjustmentCents,
      netPayoutCents,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    };

    store.settlements.unshift(settlement);
    res.status(201).json({ item: settlement, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

settlementsRouter.patch(
  "/:id/status",
  requireRole("admin"),
  (req, res, next) => {
    try {
      const settlement = store.settlements.find(
        (s) => s.id.toLowerCase() === req.params.id.toLowerCase(),
      );
      if (!settlement) {
        throw new HttpError(404, "NOT_FOUND", "Settlement not found.");
      }

      const input = updateSettlementStatusSchema.parse(req.body);
      const allowed = SETTLEMENT_STATUS_TRANSITIONS[settlement.status];
      if (!allowed.includes(input.status)) {
        throw new HttpError(
          409,
          "INVALID_STATE_TRANSITION",
          `Cannot transition settlement ${settlement.id} from "${settlement.status}" to "${input.status}".`,
        );
      }

      const now = new Date().toISOString();
      settlement.status = input.status;
      settlement.updatedAt = now;
      if (input.status === "paid") {
        settlement.paidAt = now;
      }

      res.status(200).json({
        item: settlement,
        allowedNextStatuses: SETTLEMENT_STATUS_TRANSITIONS[settlement.status],
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);
