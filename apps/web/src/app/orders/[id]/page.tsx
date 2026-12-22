"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Circle } from "lucide-react";
import { ApiClientError, fetchOrderById } from "@/lib/api";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { ErrorState, LoadingRows } from "@/components/StatePanels";
import { orderStatusTone, StatusPill } from "@/components/StatusPill";

const STEPS = ["confirmed", "packed", "shipped", "delivered"] as const;

export default function OrderDetailPage() {
  const params = useParams<{ id: string }>();
  const orderId = params?.id ?? "";

  const orderQuery = useQuery({
    queryKey: ["orders", orderId],
    queryFn: () => fetchOrderById(orderId),
    enabled: Boolean(orderId),
  });

  if (orderQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Link
          href="/orders"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to orders
        </Link>
        <LoadingRows count={4} />
      </div>
    );
  }

  if (orderQuery.isError || !orderQuery.data) {
    const message =
      orderQuery.error instanceof ApiClientError
        ? orderQuery.error.message
        : "Unable to find that order.";
    return (
      <div className="space-y-4">
        <Link
          href="/orders"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to orders
        </Link>
        <ErrorState
          title="Order not found"
          message={message}
          onRetry={() => void orderQuery.refetch()}
        />
      </div>
    );
  }

  const order = orderQuery.data.item;
  const currentStepIdx = STEPS.indexOf(order.status as (typeof STEPS)[number]);

  return (
    <div className="space-y-6">
      <Link
        href="/orders"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back to orders
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-mono text-2xl font-semibold text-zinc-900">
            {order.id}
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Placed {formatDateTime(order.createdAt)} · {order.customerName}
          </p>
        </div>
        <StatusPill label={order.status} tone={orderStatusTone(order.status)} />
      </div>

      {/* Progress strip */}
      <section className="rounded-lg border border-zinc-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-zinc-900">Shipment progress</h2>
        <ol className="mt-4 grid gap-3 sm:grid-cols-4">
          {STEPS.map((step, idx) => {
            const done = idx <= currentStepIdx;
            return (
              <li
                key={step}
                className="flex items-center gap-2 text-xs capitalize"
              >
                {done ? (
                  <CheckCircle2
                    className="h-4 w-4 text-emerald-600"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle className="h-4 w-4 text-zinc-300" aria-hidden="true" />
                )}
                <span className={done ? "font-medium text-zinc-900" : "text-zinc-400"}>
                  {step}
                </span>
              </li>
            );
          })}
        </ol>

        <ul className="mt-5 divide-y divide-zinc-100 border-t border-zinc-100 text-xs">
          {[...order.timeline].reverse().map((event, idx) => (
            <li key={idx} className="flex items-center justify-between py-2.5">
              <div>
                <p className="font-medium text-zinc-900">{event.label}</p>
                <p className="text-zinc-500">{event.location}</p>
              </div>
              <span className="text-zinc-500">
                {formatDateTime(event.timestamp)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="overflow-hidden rounded-lg border border-zinc-200 bg-white lg:col-span-8">
          <div className="border-b border-zinc-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-zinc-900">Items</h2>
          </div>
          <ul className="divide-y divide-zinc-100">
            {order.items.map((item) => (
              <li
                key={item.skuId}
                className="flex items-center justify-between px-4 py-3 text-sm"
              >
                <div>
                  <Link
                    href={`/products/${item.productId}`}
                    className="font-medium text-zinc-900 hover:underline"
                  >
                    {item.productName}
                  </Link>
                  <p className="text-xs text-zinc-500">
                    {item.skuLabel} · <span className="font-mono">{item.skuCode}</span> ·{" "}
                    {item.vendorName}
                  </p>
                </div>
                <div className="text-right text-xs">
                  <p className="font-medium text-zinc-900">
                    {formatCurrency(item.unitPriceCents * item.quantity)}
                  </p>
                  <p className="text-zinc-500">Qty {item.quantity}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <aside className="space-y-4 lg:col-span-4">
          <div className="rounded-lg border border-zinc-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-zinc-900">Shipping to</h2>
            <address className="mt-2 text-xs not-italic leading-relaxed text-zinc-600">
              <p className="font-medium text-zinc-900">
                {order.shippingAddress.fullName}
              </p>
              <p>{order.shippingAddress.addressLine1}</p>
              {order.shippingAddress.addressLine2 ? (
                <p>{order.shippingAddress.addressLine2}</p>
              ) : null}
              <p>
                {order.shippingAddress.city}, {order.shippingAddress.state}{" "}
                {order.shippingAddress.postalCode}
              </p>
              <p>{order.shippingAddress.country}</p>
            </address>
          </div>

          <div className="rounded-lg border border-zinc-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-zinc-900">Summary</h2>
            <dl className="mt-2 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-zinc-500">Subtotal</dt>
                <dd>{formatCurrency(order.subtotalCents)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500">Shipping</dt>
                <dd>
                  {order.shippingCents === 0
                    ? "Free"
                    : formatCurrency(order.shippingCents)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500">Tax</dt>
                <dd>{formatCurrency(order.taxCents)}</dd>
              </div>
              <div className="flex justify-between border-t border-zinc-100 pt-1.5 text-sm font-semibold">
                <dt>Total</dt>
                <dd>{formatCurrency(order.totalCents)}</dd>
              </div>
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
}
