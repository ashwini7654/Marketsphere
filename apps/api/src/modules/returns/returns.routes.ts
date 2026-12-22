import { Router } from "express";
import { store } from "../../data/store";
import type { ReturnRequest, ReturnStatus } from "../../data/types";
import { paginate } from "../../lib/pagination";
import { requireRole } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";
import {
  createReturnSchema,
  returnsQuerySchema,
  updateReturnStatusSchema,
} from "./returns.schemas";

export const returnsRouter = Router();

export const RETURN_STATUS_TRANSITIONS: Record<ReturnStatus, ReturnStatus[]> = {
  requested: ["approved", "rejected"],
  approved: ["received", "refunded"],
  received: ["refunded"],
  rejected: [],
  refunded: [],
};

returnsRouter.get("/", (req, res, next) => {
  try {
    const query = returnsQuerySchema.parse(req.query);
    const filtered = store.returns.filter((ret) => {
      if (req.actor.role === "customer") {
        if (
          !req.actor.email ||
          ret.customerEmail.toLowerCase() !== req.actor.email.toLowerCase()
        ) {
          return false;
        }
      }
      if (query.status && ret.status !== query.status) return false;
      if (
        query.orderId &&
        ret.orderId.toLowerCase() !== query.orderId.toLowerCase()
      ) {
        return false;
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

returnsRouter.get("/:id", (req, res, next) => {
  try {
    const ret = store.returns.find(
      (r) => r.id.toLowerCase() === req.params.id.toLowerCase(),
    );
    if (!ret) {
      throw new HttpError(404, "NOT_FOUND", "Return request not found.");
    }
    if (
      req.actor.role === "customer" &&
      (!req.actor.email ||
        ret.customerEmail.toLowerCase() !== req.actor.email.toLowerCase())
    ) {
      throw new HttpError(
        403,
        "FORBIDDEN",
        "You can only access your own return requests.",
      );
    }
    res.status(200).json({
      item: ret,
      allowedNextStatuses: RETURN_STATUS_TRANSITIONS[ret.status],
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

returnsRouter.post("/", (req, res, next) => {
  try {
    const input = createReturnSchema.parse(req.body);
    const order = store.orders.find(
      (o) => o.id.toLowerCase() === input.orderId.toLowerCase(),
    );
    if (!order) {
      throw new HttpError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    if (order.status !== "delivered") {
      throw new HttpError(
        409,
        "RETURN_NOT_ELIGIBLE",
        `Returns are only eligible for delivered orders (current status: "${order.status}").`,
      );
    }
    if (
      order.customerEmail.toLowerCase() !== input.customerEmail.toLowerCase()
    ) {
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Customer email does not match the order record.",
      );
    }

    let refundAmountCents = 0;
    for (const item of input.items) {
      const orderLine = order.items.find((line) => line.skuId === item.skuId);
      if (!orderLine) {
        throw new HttpError(
          400,
          "INVALID_RETURN_ITEM",
          `SKU "${item.skuId}" was not part of order ${order.id}.`,
        );
      }
      if (item.quantity > orderLine.quantity) {
        throw new HttpError(
          400,
          "INVALID_RETURN_QUANTITY",
          `Cannot return ${item.quantity} unit(s) of ${orderLine.skuCode}; purchased ${orderLine.quantity}.`,
        );
      }
      const alreadyReturned = store.returns
        .filter((r) => r.orderId === order.id && r.status !== "rejected")
        .flatMap((r) => r.items)
        .filter((ri) => ri.skuId === item.skuId)
        .reduce((sum, ri) => sum + ri.quantity, 0);
      if (alreadyReturned + item.quantity > orderLine.quantity) {
        throw new HttpError(
          409,
          "RETURN_EXCEEDS_PURCHASED",
          `Total returned quantity (${alreadyReturned + item.quantity}) exceeds purchased quantity (${orderLine.quantity}) for ${orderLine.skuCode}.`,
        );
      }
      refundAmountCents += orderLine.unitPriceCents * item.quantity;
    }

    const now = new Date().toISOString();
    const record: ReturnRequest = {
      id: store.nextReturnId(),
      orderId: order.id,
      customerEmail: order.customerEmail,
      status: "requested",
      items: input.items,
      refundAmountCents,
      restockOnRefund: input.restockOnRefund,
      note: input.note,
      requestedAt: now,
      updatedAt: now,
    };

    store.returns.unshift(record);
    res.status(201).json({ item: record, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

returnsRouter.patch("/:id/status", requireRole("admin"), (req, res, next) => {
  try {
    const ret = store.returns.find(
      (r) => r.id.toLowerCase() === req.params.id.toLowerCase(),
    );
    if (!ret) {
      throw new HttpError(404, "NOT_FOUND", "Return request not found.");
    }

    const input = updateReturnStatusSchema.parse(req.body);
    const allowed = RETURN_STATUS_TRANSITIONS[ret.status];
    if (!allowed.includes(input.status)) {
      throw new HttpError(
        409,
        "INVALID_STATE_TRANSITION",
        `Cannot transition return ${ret.id} from "${ret.status}" to "${input.status}".`,
      );
    }

    if (input.restockOnRefund !== undefined) {
      ret.restockOnRefund = input.restockOnRefund;
    }

    const now = new Date().toISOString();
    ret.status = input.status;
    ret.note = input.note ?? ret.note;
    ret.updatedAt = now;

    if (input.status === "refunded") {
      ret.refundedAt = now;
      if (ret.restockOnRefund) {
        for (const item of ret.items) {
          const found = store.findSku(item.skuId);
          if (found) {
            found.product.skus[found.skuIndex].stock += item.quantity;
            found.product.updatedAt = now;
          }
        }
      }
    }

    res.status(200).json({
      item: ret,
      allowedNextStatuses: RETURN_STATUS_TRANSITIONS[ret.status],
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});
