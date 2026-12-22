import { Router } from "express";
import { store } from "../../data/store";
import type { Order, OrderItem } from "../../data/types";
import { HttpError } from "../../middleware/errorHandler";
import { createOrderSchema } from "./orders.schemas";

export const ordersRouter = Router();

const FREE_SHIPPING_THRESHOLD_CENTS = 15000;
const FLAT_SHIPPING_CENTS = 1200;
const TAX_RATE = 0.08;

ordersRouter.get("/", (req, res) => {
  const q =
    typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";

  const items = q
    ? store.orders.filter(
        (order) =>
          order.id.toLowerCase().includes(q) ||
          order.customerName.toLowerCase().includes(q) ||
          order.customerEmail.toLowerCase().includes(q) ||
          order.items.some((item) =>
            item.productName.toLowerCase().includes(q),
          ),
      )
    : store.orders;

  res.status(200).json({
    items,
    total: items.length,
    requestId: req.requestId,
  });
});

ordersRouter.get("/:id", (req, res, next) => {
  try {
    const order = store.orders.find(
      (o) => o.id.toLowerCase() === req.params.id.toLowerCase(),
    );
    if (!order) {
      throw new HttpError(404, "NOT_FOUND", "Order not found.");
    }
    res.status(200).json({
      item: order,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post("/", (req, res, next) => {
  try {
    const input = createOrderSchema.parse(req.body);

    const resolvedItems: Array<{
      productId: string;
      skuIndex: number;
      orderItem: OrderItem;
    }> = [];

    for (const line of input.items) {
      const found = store.findSku(line.skuId);
      if (!found) {
        throw new HttpError(
          400,
          "INVALID_SKU",
          "One or more items in your cart are no longer available.",
        );
      }
      const sku = found.product.skus[found.skuIndex];
      if (sku.stock < line.quantity) {
        throw new HttpError(
          409,
          "INSUFFICIENT_STOCK",
          `Only ${sku.stock} unit(s) left for ${found.product.name} (${sku.label}).`,
        );
      }
      resolvedItems.push({
        productId: found.product.id,
        skuIndex: found.skuIndex,
        orderItem: {
          productId: found.product.id,
          productName: found.product.name,
          vendorId: found.product.vendorId,
          vendorName: found.product.vendorName,
          skuId: sku.id,
          skuCode: sku.code,
          skuLabel: sku.label,
          unitPriceCents: sku.priceCents,
          quantity: line.quantity,
        },
      });
    }

    // Decrement stock only after all lines are validated.
    for (const entry of resolvedItems) {
      const product = store.products.find((p) => p.id === entry.productId);
      if (product) {
        product.skus[entry.skuIndex].stock -= entry.orderItem.quantity;
        product.updatedAt = new Date().toISOString();
      }
    }

    const subtotalCents = resolvedItems.reduce(
      (sum, entry) => sum + entry.orderItem.unitPriceCents * entry.orderItem.quantity,
      0,
    );
    const shippingCents =
      subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS ? 0 : FLAT_SHIPPING_CENTS;
    const taxCents = Math.round(subtotalCents * TAX_RATE);
    const totalCents = subtotalCents + shippingCents + taxCents;
    const now = new Date().toISOString();

    const order: Order = {
      id: store.nextOrderId(),
      customerName: input.shippingAddress.fullName,
      customerEmail: input.shippingAddress.email,
      status: "confirmed",
      shippingAddress: input.shippingAddress,
      paymentMethod: input.paymentMethod,
      items: resolvedItems.map((entry) => entry.orderItem),
      subtotalCents,
      shippingCents,
      taxCents,
      totalCents,
      timeline: [
        {
          status: "confirmed",
          label: "Order confirmed",
          location: "Online",
          timestamp: now,
        },
      ],
      createdAt: now,
    };

    store.orders.unshift(order);

    res.status(201).json({
      item: order,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});
