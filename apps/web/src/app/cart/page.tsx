"use client";

import Link from "next/link";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useCart } from "@/providers/CartProvider";
import { formatCurrency } from "@/lib/format";
import { resolveCartItemImage } from "@/lib/productImages";
import { ProductImage } from "@/components/ProductImage";
import { EmptyState } from "@/components/StatePanels";

export default function CartPage() {
  const {
    items,
    subtotalCents,
    shippingCents,
    taxCents,
    totalCents,
    updateQuantity,
    removeItem,
  } = useCart();

  if (items.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Cart
        </h1>
        <EmptyState
          title="Your cart is empty"
          description="Browse the marketplace catalog to add items and compare vendor SKUs."
          action={
            <Link
              href="/"
              className="inline-flex rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
            >
              Explore catalog
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Cart
        </h1>
        <Link
          href="/"
          className="text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:underline"
        >
          Continue shopping
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 bg-white lg:col-span-8">
          {items.map((item) => (
            <div
              key={item.skuId}
              className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center gap-4">
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100">
                  <ProductImage
                    src={resolveCartItemImage(item)}
                    alt={item.productName}
                    category="electronics"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <Link
                    href={`/products/${item.productId}`}
                    className="text-sm font-semibold text-zinc-900 hover:underline"
                  >
                    {item.productName}
                  </Link>
                  <p className="text-xs text-zinc-500">
                    {item.skuLabel} · <span className="font-mono">{item.skuCode}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {item.vendorName}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 sm:justify-end">
                <div className="inline-flex items-center rounded-md border border-zinc-200">
                  <button
                    type="button"
                    aria-label={`Decrease quantity for ${item.productName}`}
                    onClick={() => updateQuantity(item.skuId, item.quantity - 1)}
                    className="p-1.5 text-zinc-600 hover:bg-zinc-50"
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <span className="w-8 text-center text-xs font-medium text-zinc-900">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    aria-label={`Increase quantity for ${item.productName}`}
                    disabled={item.quantity >= item.maxStock}
                    onClick={() => updateQuantity(item.skuId, item.quantity + 1)}
                    className="p-1.5 text-zinc-600 hover:bg-zinc-50 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <span className="w-20 text-right text-sm font-semibold text-zinc-900">
                  {formatCurrency(item.priceCents * item.quantity)}
                </span>

                <button
                  type="button"
                  aria-label={`Remove ${item.productName}`}
                  onClick={() => removeItem(item.skuId)}
                  className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <aside className="h-fit rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-4">
          <h2 className="text-sm font-semibold text-zinc-900">Order Summary</h2>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-zinc-600">Subtotal</dt>
              <dd className="font-medium text-zinc-900">
                {formatCurrency(subtotalCents)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-600">Shipping</dt>
              <dd className="font-medium text-zinc-900">
                {shippingCents === 0 ? "Free" : formatCurrency(shippingCents)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-600">Estimated tax</dt>
              <dd className="font-medium text-zinc-900">
                {formatCurrency(taxCents)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-zinc-200 pt-2.5 text-base font-semibold">
              <dt className="text-zinc-900">Total</dt>
              <dd className="text-zinc-900">{formatCurrency(totalCents)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-zinc-500">
            Free shipping on orders of $150.00 or more.
          </p>
          <Link
            href="/checkout"
            className="mt-5 flex w-full items-center justify-center rounded-md bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800"
          >
            Proceed to checkout
          </Link>
        </aside>
      </div>
    </div>
  );
}
