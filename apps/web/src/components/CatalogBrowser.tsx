"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Check,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Star,
} from "lucide-react";
import {
  ApiClientError,
  fetchCatalogProducts,
  fetchCategories,
} from "@/lib/api";
import {
  formatCurrency,
  getMaxPriceCents,
  getMinPriceCents,
} from "@/lib/format";
import {
  getCategoryBadgeClasses,
  resolveProductImage,
} from "@/lib/productImages";
import type { Product, ProductCategory } from "@/lib/types";
import { useCart } from "@/providers/CartProvider";
import { ProductImage } from "@/components/ProductImage";
import { EmptyState, ErrorState, LoadingGrid } from "@/components/StatePanels";

const DEFAULT_CATEGORIES: Array<{
  id: ProductCategory;
  label: string;
  count: number;
}> = [
  { id: "electronics", label: "Electronics", count: 0 },
  { id: "home", label: "Home", count: 0 },
  { id: "apparel", label: "Apparel", count: 0 },
  { id: "office", label: "Office", count: 0 },
];

export function CatalogBrowser() {
  const { addItem } = useCart();
  const catalogRef = useRef<HTMLElement | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [category, setCategory] = useState<ProductCategory | "all">("all");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sort, setSort] = useState<
    "featured" | "price_asc" | "price_desc" | "rating_desc"
  >("featured");
  const [addedProductId, setAddedProductId] = useState<string | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ["catalog", "categories"],
    queryFn: fetchCategories,
  });

  const productsQuery = useQuery({
    queryKey: [
      "catalog",
      "products",
      { q: searchInput, category, minPrice, maxPrice, sort },
    ],
    queryFn: () =>
      fetchCatalogProducts({
        q: searchInput,
        category,
        minPrice,
        maxPrice,
        sort,
      }),
  });

  const categories =
    categoriesQuery.data?.categories && categoriesQuery.data.categories.length > 0
      ? categoriesQuery.data.categories
      : DEFAULT_CATEGORIES;

  function resetFilters() {
    setSearchInput("");
    setCategory("all");
    setMinPrice("");
    setMaxPrice("");
    setSort("featured");
  }

  function jumpToCategory(nextCategory: ProductCategory | "all") {
    setCategory(nextCategory);
    catalogRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }

  function handleQuickAdd(product: Product) {
    const sku = product.skus.find((s) => s.stock > 0) ?? product.skus[0];
    if (!sku || sku.stock === 0) return;

    addItem(
      {
        productId: product.id,
        productName: product.name,
        vendorName: product.vendorName,
        skuId: sku.id,
        skuCode: sku.code,
        skuLabel: sku.label,
        priceCents: sku.priceCents,
        maxStock: sku.stock,
        imageUrl: resolveProductImage(product),
        imageTone: product.imageTone,
      },
      1,
    );
    setAddedProductId(product.id);
    window.setTimeout(() => {
      setAddedProductId((current) => (current === product.id ? null : current));
    }, 1800);
  }

  const hasFilters =
    searchInput.trim() !== "" ||
    category !== "all" ||
    minPrice !== "" ||
    maxPrice !== "" ||
    sort !== "featured";

  const errorMessage =
    productsQuery.error instanceof ApiClientError
      ? productsQuery.error.message
      : "Unable to load catalog right now. Please try again.";

  return (
    <div className="space-y-6">
      {/* Compact Hero Banner */}
      <section
        aria-label="Storefront hero"
        className="relative overflow-hidden rounded-2xl border border-zinc-200/80 bg-gradient-to-br from-zinc-900 via-zinc-800 to-slate-900 px-6 py-8 text-white shadow-sm sm:px-8 sm:py-10"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-indigo-500/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-emerald-400/15 blur-3xl"
        />

        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-xl">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-zinc-300">
              Curated multi-vendor storefront
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Thoughtful goods for desk, home, and everyday carry
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-zinc-300">
              Discover verified independent vendors, compare live SKU stock, and
              enjoy free shipping on orders over $150.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => jumpToCategory(cat.id)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/20"
              >
                <span>{cat.label}</span>
                <ArrowRight className="h-3 w-3 opacity-75" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Sticky Filter Toolbar */}
      <section
        ref={catalogRef}
        aria-label="Catalog filters"
        className="sticky top-14 z-20 rounded-xl border border-zinc-200/90 bg-white/95 p-3.5 shadow-xs backdrop-blur sm:p-4"
      >
        <div className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search
              className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search products, vendors, or SKUs..."
              aria-label="Search catalog"
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 py-2 pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-zinc-400 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 md:col-span-4">
            <div>
              <label htmlFor="min-price" className="sr-only">
                Minimum price
              </label>
              <input
                id="min-price"
                type="number"
                min="0"
                step="1"
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                placeholder="Min $"
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-zinc-400 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="max-price" className="sr-only">
                Maximum price
              </label>
              <input
                id="max-price"
                type="number"
                min="0"
                step="1"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Max $"
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-zinc-400 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="catalog-sort" className="sr-only">
              Sort products
            </label>
            <div className="relative">
              <SlidersHorizontal
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400"
                aria-hidden="true"
              />
              <select
                id="catalog-sort"
                value={sort}
                onChange={(e) =>
                  setSort(
                    e.target.value as
                      | "featured"
                      | "price_asc"
                      | "price_desc"
                      | "rating_desc",
                  )
                }
                className="w-full appearance-none rounded-lg border border-zinc-200 bg-zinc-50/70 py-2 pl-9 pr-3 text-sm text-zinc-900 transition-colors focus:border-zinc-400 focus:bg-white focus:outline-none"
              >
                <option value="featured">Sort: Featured</option>
                <option value="price_asc">Price: Low to high</option>
                <option value="price_desc">Price: High to low</option>
                <option value="rating_desc">Top rated</option>
              </select>
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Categories">
            <button
              type="button"
              onClick={() => setCategory("all")}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                category === "all"
                  ? "bg-zinc-900 text-white shadow-xs"
                  : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
              }`}
            >
              All
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  category === cat.id
                    ? "bg-zinc-900 text-white shadow-xs"
                    : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
                }`}
              >
                {cat.label}
                {cat.count > 0 ? (
                  <span className="ml-1 opacity-70">{cat.count}</span>
                ) : null}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            {productsQuery.data ? (
              <p className="text-xs font-medium text-zinc-500">
                {productsQuery.data.total} item
                {productsQuery.data.total === 1 ? "" : "s"}
              </p>
            ) : null}
            {hasFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-medium text-zinc-600 underline-offset-2 hover:text-zinc-900 hover:underline"
              >
                Clear filters
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {/* Results */}
      {productsQuery.isLoading ? (
        <LoadingGrid count={8} />
      ) : productsQuery.isError ? (
        <ErrorState
          title="Could not load products"
          message={errorMessage}
          onRetry={() => void productsQuery.refetch()}
        />
      ) : !productsQuery.data || productsQuery.data.items.length === 0 ? (
        <EmptyState
          title="No matching products"
          description="Try adjusting your search query, category, or price range."
          action={
            hasFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-lg border border-zinc-300 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
              >
                Reset filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {productsQuery.data.items.map((product) => {
            const minPriceCents = getMinPriceCents(product.skus);
            const maxPriceCents = getMaxPriceCents(product.skus);
            const totalStock = product.skus.reduce((sum, s) => sum + s.stock, 0);
            const isOutOfStock = totalStock === 0;
            const isLowStock = totalStock > 0 && totalStock <= 5;
            const isAdded = addedProductId === product.id;

            return (
              <article
                key={product.id}
                className="group flex flex-col overflow-hidden rounded-xl border border-zinc-200/90 bg-white shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-zinc-300 hover:shadow-md"
              >
                <Link
                  href={`/products/${product.id}`}
                  className="relative block aspect-[4/3] overflow-hidden rounded-t-xl bg-zinc-100"
                >
                  <ProductImage
                    src={resolveProductImage(product)}
                    alt={product.name}
                    category={product.category}
                    className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
                  />
                  <span
                    className={`absolute left-3 top-3 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider backdrop-blur-sm ${getCategoryBadgeClasses(product.category)}`}
                  >
                    {product.category}
                  </span>
                </Link>

                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
                    <span className="truncate font-medium">{product.vendorName}</span>
                    {product.reviewCount > 0 ? (
                      <span className="inline-flex shrink-0 items-center gap-1 font-medium text-zinc-700">
                        <Star
                          className="h-3.5 w-3.5 fill-amber-400 text-amber-400"
                          aria-hidden="true"
                        />
                        {product.rating.toFixed(1)}
                      </span>
                    ) : null}
                  </div>

                  <Link
                    href={`/products/${product.id}`}
                    className="mt-1.5 block text-sm font-semibold leading-snug text-zinc-900 transition-colors hover:text-zinc-600"
                  >
                    {product.name}
                  </Link>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-500">
                    {product.description}
                  </p>

                  <div className="mt-auto pt-4">
                    <div className="flex items-end justify-between gap-2">
                      <div>
                        <p className="text-base font-bold tracking-tight text-zinc-900">
                          {minPriceCents === maxPriceCents
                            ? formatCurrency(minPriceCents)
                            : `${formatCurrency(minPriceCents)} – ${formatCurrency(maxPriceCents)}`}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {product.skus.length} SKU
                          {product.skus.length === 1 ? "" : "s"}
                        </p>
                      </div>

                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          isOutOfStock
                            ? "bg-red-50 text-red-700"
                            : isLowStock
                              ? "bg-amber-50 text-amber-800"
                              : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {isOutOfStock
                          ? "Out of stock"
                          : isLowStock
                            ? "Low stock"
                            : "In stock"}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={isOutOfStock}
                      onClick={() => handleQuickAdd(product)}
                      className={`mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                        isAdded
                          ? "bg-emerald-600 text-white"
                          : "bg-zinc-900 text-white hover:bg-zinc-800"
                      } disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500`}
                    >
                      {isAdded ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Added</span>
                        </>
                      ) : (
                        <>
                          <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isOutOfStock ? "Out of stock" : "Add to Cart"}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
