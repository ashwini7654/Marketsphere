"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, ShoppingCart, Star } from "lucide-react";
import { ApiClientError, fetchProductById } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import {
  getCategoryBadgeClasses,
  resolveProductImage,
} from "@/lib/productImages";
import { useCart } from "@/providers/CartProvider";
import { ProductImage } from "@/components/ProductImage";
import { ErrorState, LoadingRows } from "@/components/StatePanels";
import { StatusPill } from "@/components/StatusPill";

export function ProductDetailView({ productId }: { productId: string }) {
  const { addItem } = useCart();
  const [selectedSkuId, setSelectedSkuId] = useState<string>("");
  const [quantity, setQuantity] = useState(1);
  const [addedFeedback, setAddedFeedback] = useState(false);

  const productQuery = useQuery({
    queryKey: ["catalog", "product", productId],
    queryFn: () => fetchProductById(productId),
  });

  if (productQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to catalog
        </Link>
        <LoadingRows count={4} />
      </div>
    );
  }

  if (productQuery.isError || !productQuery.data) {
    const message =
      productQuery.error instanceof ApiClientError
        ? productQuery.error.message
        : "This product could not be loaded.";
    return (
      <div className="space-y-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to catalog
        </Link>
        <ErrorState
          title="Product unavailable"
          message={message}
          onRetry={() => void productQuery.refetch()}
        />
      </div>
    );
  }

  const product = productQuery.data.item;
  const activeSku =
    product.skus.find((sku) => sku.id === selectedSkuId) ?? product.skus[0];
  const isOutOfStock = activeSku.stock === 0;

  function handleAddToCart() {
    if (isOutOfStock) return;
    addItem(
      {
        productId: product.id,
        productName: product.name,
        vendorName: product.vendorName,
        skuId: activeSku.id,
        skuCode: activeSku.code,
        skuLabel: activeSku.label,
        priceCents: activeSku.priceCents,
        maxStock: activeSku.stock,
        imageUrl: resolveProductImage(product),
        imageTone: product.imageTone,
      },
      quantity,
    );
    setAddedFeedback(true);
    window.setTimeout(() => setAddedFeedback(false), 2000);
  }

  return (
    <div className="space-y-6">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back to catalog
      </Link>

      <div className="grid gap-8 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <div className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 shadow-sm">
            <ProductImage
              src={resolveProductImage(product)}
              alt={product.name}
              category={product.category}
              priority
              className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
            />
            <span
              className={`absolute left-4 top-4 rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-wider backdrop-blur-sm ${getCategoryBadgeClasses(product.category)}`}
            >
              {product.category}
            </span>
            <span className="absolute bottom-4 right-4 rounded-md bg-zinc-900/75 px-2.5 py-1 font-mono text-[11px] font-medium text-white backdrop-blur-sm">
              {activeSku.code}
            </span>
          </div>
        </div>

        <div className="space-y-6 lg:col-span-6">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              <span>Sold by {product.vendorName}</span>
              <span>·</span>
              <span className="capitalize">{product.category}</span>
              {product.reviewCount > 0 ? (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <Star
                      className="h-3.5 w-3.5 fill-amber-400 text-amber-400"
                      aria-hidden="true"
                    />
                    {product.rating.toFixed(1)} ({product.reviewCount})
                  </span>
                </>
              ) : null}
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-900">
              {product.name}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-zinc-600">
              {product.description}
            </p>
          </div>

          <div className="flex items-center justify-between border-y border-zinc-200 py-4">
            <span className="text-2xl font-semibold text-zinc-900">
              {formatCurrency(activeSku.priceCents)}
            </span>
            <StatusPill
              label={
                isOutOfStock
                  ? "out_of_stock"
                  : activeSku.stock <= activeSku.lowStockThreshold
                    ? `${activeSku.stock} left`
                    : `${activeSku.stock} in stock`
              }
              tone={
                isOutOfStock
                  ? "danger"
                  : activeSku.stock <= activeSku.lowStockThreshold
                    ? "warning"
                    : "success"
              }
            />
          </div>

          <div>
            <p className="text-xs font-medium text-zinc-700">
              Select variant / SKU
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Product variants">
              {product.skus.map((sku) => {
                const selected = sku.id === activeSku.id;
                return (
                  <button
                    key={sku.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      setSelectedSkuId(sku.id);
                      setQuantity(1);
                    }}
                    className={`flex items-center justify-between rounded-md border px-3 py-2.5 text-left text-xs transition-colors ${
                      selected
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-800 hover:border-zinc-300"
                    }`}
                  >
                    <div>
                      <p className="font-medium">{sku.label}</p>
                      <p
                        className={`font-mono text-[11px] ${
                          selected ? "text-zinc-300" : "text-zinc-500"
                        }`}
                      >
                        {sku.code}
                      </p>
                    </div>
                    <span className="font-medium">
                      {formatCurrency(sku.priceCents)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center rounded-md border border-zinc-200 bg-white">
              <label htmlFor="product-qty" className="sr-only">
                Quantity
              </label>
              <input
                id="product-qty"
                type="number"
                min={1}
                max={Math.max(1, activeSku.stock)}
                disabled={isOutOfStock}
                value={quantity}
                onChange={(e) => {
                  const next = Number.parseInt(e.target.value, 10);
                  if (Number.isInteger(next) && next >= 1) {
                    setQuantity(Math.min(next, activeSku.stock));
                  }
                }}
                className="w-16 rounded-md px-3 py-2 text-center text-sm text-zinc-900 focus:outline-none disabled:opacity-50"
              />
            </div>

            <button
              type="button"
              disabled={isOutOfStock}
              onClick={handleAddToCart}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-md bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {addedFeedback ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Added to cart</span>
                </>
              ) : (
                <>
                  <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                  <span>{isOutOfStock ? "Out of stock" : "Add to cart"}</span>
                </>
              )}
            </button>

            {addedFeedback ? (
              <Link
                href="/cart"
                className="rounded-md border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
              >
                View cart
              </Link>
            ) : null}
          </div>

          {product.specs.length > 0 ? (
            <div className="rounded-lg border border-zinc-200 bg-white">
              <div className="border-b border-zinc-200 px-4 py-2.5">
                <h2 className="text-xs font-medium text-zinc-900">
                  Specifications
                </h2>
              </div>
              <dl className="divide-y divide-zinc-100 text-sm">
                {product.specs.map((spec) => (
                  <div
                    key={spec.key}
                    className="flex justify-between gap-4 px-4 py-2.5"
                  >
                    <dt className="text-xs text-zinc-500">{spec.key}</dt>
                    <dd className="text-right text-xs font-medium text-zinc-900">
                      {spec.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
