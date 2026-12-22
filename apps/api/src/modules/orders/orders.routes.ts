import { Router } from "express";
import { store } from "../../data/store";
import type { Order, OrderStatus } from "../../data/types";
import { paginate } from "../../lib/pagination";
import { assertOrderReadAccess, requireRole } from "../../middleware/auth";
import { HttpError } from "../../middleware/errorHandler";
import { priceLineItems } from "../cart";
import {
  createOrderSchema,
  ordersQuerySchema,
  updateOrderStatusSchema,
} from "./orders.schemas";

export const ordersRouter = Router();

export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  confirmed: ["packed", "cancelled"],
  packed: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
};

const DEFAULT_STATUS_LABELS: Record<OrderStatus, string> = {
  confirmed: "Order confirmed",
  packed: "Packed at fulfillment hub",
  shipped: "In transit with carrier",
  delivered: "Delivered to destination",
  cancelled: "Order cancelled and restocked",
};

export function commitOrderFromPricing(
  input: {
    shippingAddress: Order["shippingAddress"];
    paymentMethod: Order["paymentMethod"];
    items: Array<{ skuId: string; quantity: number }>;
    promoCode?: string;
  },
): Order {
  const priced = priceLineItems(input.items, input.promoCode);

  for (const entry of priced.resolvedItems) {
    const product = store.products.find((p) => p.id === entry.productId);
    if (product) {
      product.skus[entry.skuIndex].stock -= entry.orderItem.quantity;
      product.updatedAt = new Date().toISOString();
    }
  }

  if (priced.appliedPromo) {
    priced.appliedPromo.usedCount += 1;
  }

  const now = new Date().toISOString();
  const order: Order = {
    id: store.nextOrderId(),
    customerName: input.shippingAddress.fullName,
    customerEmail: input.shippingAddress.email,
    status: "confirmed",
    shippingAddress: input.shippingAddress,
    paymentMethod: input.paymentMethod,
    promoCode: priced.appliedPromo?.code,
    items: priced.resolvedItems.map((entry) => entry.orderItem),
    subtotalCents: priced.subtotalCents,
    discountCents: priced.discountCents,
    shippingCents: priced.shippingCents,
    taxCents: priced.taxCents,
    totalCents: priced.totalCents,
    timeline: [
      {
        status: "confirmed",
        label: DEFAULT_STATUS_LABELS.confirmed,
        location: "Online",
        timestamp: now,
      },
    ],
    createdAt: now,
  };

  store.orders.unshift(order);
  return order;
}

ordersRouter.get("/", (req, res, next) => {
  try {
    const query = ordersQuerySchema.parse(req.query);
    const q = query.q?.toLowerCase();

    const filtered = store.orders.filter((order) => {
      if (req.actor.role === "customer") {
        if (
          !req.actor.email ||
          order.customerEmail.toLowerCase() !== req.actor.email.toLowerCase()
        ) {
          return false;
        }
      } else if (req.actor.role === "seller") {
        if (
          !req.actor.vendorId ||
          !order.items.some((item) => item.vendorId === req.actor.vendorId)
        ) {
          return false;
        }
      }
      if (query.status && order.status !== query.status) return false;
      if (
        query.vendorId &&
        !order.items.some((item) => item.vendorId === query.vendorId)
      ) {
        return false;
      }
      if (q) {
        const hit =
          order.id.toLowerCase().includes(q) ||
          order.customerName.toLowerCase().includes(q) ||
          order.customerEmail.toLowerCase().includes(q) ||
          order.items.some((item) =>
            item.productName.toLowerCase().includes(q),
          );
        if (!hit) return false;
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

ordersRouter.get("/:id", (req, res, next) => {
  try {
    const order = store.orders.find(
      (o) => o.id.toLowerCase() === req.params.id.toLowerCase(),
    );
    if (!order) {
      throw new HttpError(404, "NOT_FOUND", "Order not found.");
    }
    assertOrderReadAccess(req, order);
    res.status(200).json({
      item: order,
      allowedNextStatuses: ORDER_STATUS_TRANSITIONS[order.status],
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post("/", (req, res, next) => {
  try {
    const input = createOrderSchema.parse(req.body);
    const order = commitOrderFromPricing(input);

    res.status(201).json({
      item: order,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

ordersRouter.patch(
  "/:id/status",
  requireRole("seller", "warehouse_operator", "admin"),
  (req, res, next) => {
    try {
      const order = store.orders.find(
        (o) => o.id.toLowerCase() === req.params.id.toLowerCase(),
      );
      if (!order) {
        throw new HttpError(404, "NOT_FOUND", "Order not found.");
      }

      if (
        req.actor.role === "seller" &&
        (!req.actor.vendorId ||
          !order.items.some((item) => item.vendorId === req.actor.vendorId))
      ) {
        throw new HttpError(
          403,
          "FORBIDDEN",
          "Sellers can only update orders containing their items.",
        );
      }

      const input = updateOrderStatusSchema.parse(req.body);
      const allowed = ORDER_STATUS_TRANSITIONS[order.status];
      if (!allowed.includes(input.status)) {
        throw new HttpError(
          409,
          "INVALID_STATE_TRANSITION",
          `Cannot transition order ${order.id} from "${order.status}" to "${input.status}".`,
        );
      }

      // Restock line items when transitioning to cancelled.
      if (input.status === "cancelled") {
        for (const item of order.items) {
          const found = store.findSku(item.skuId);
          if (found) {
            found.product.skus[found.skuIndex].stock += item.quantity;
            found.product.updatedAt = new Date().toISOString();
          }
        }
      }

      order.status = input.status;
      order.timeline.push({
        status: input.status,
        label: input.label ?? DEFAULT_STATUS_LABELS[input.status],
        location: input.location,
        timestamp: new Date().toISOString(),
      });

      res.status(200).json({
        item: order,
        allowedNextStatuses: ORDER_STATUS_TRANSITIONS[order.status],
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  },
);
