"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, Star, SlidersHorizontal } from "lucide-react";
import {
  ApiClientError,
  fetchCatalogProducts,
  fetchCategories,
} from "@/lib/api";
import {
  formatCurrency,
  getMaxPriceCents,
  getMinPriceCents,
  getToneClasses,
} from "@/lib/format";
import type { ProductCategory } from "@/lib/types";
import { EmptyState, ErrorState, LoadingGrid } from "@/components/StatePanels";

export function CatalogBrowser() {
  const [searchInput, setSearchInput] = useState("");
  const [category, setCategory] = useState<ProductCategory | "all">("all");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sort, setSort] = useState<
    "featured" | "price_asc" | "price_desc" | "rating_desc"
  >("featured");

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

  function resetFilters() {
    setSearchInput("");
    setCategory("all");
    setMinPrice("");
    setMaxPrice("");
    setSort("featured");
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
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Marketplace Catalog
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Discover products across verified vendors and compare SKU options.
          </p>
        </div>
        {productsQuery.data ? (
          <p className="text-xs text-zinc-500">
            {productsQuery.data.total} item
            {productsQuery.data.total === 1 ? "" : "s"}
          </p>
        ) : null}
      </div>

      {/* Filters */}
      <section
        aria-label="Catalog filters"
        className="rounded-lg border border-zinc-200 bg-white p-4"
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
              className="w-full rounded-md border border-zinc-200 bg-white py-2 pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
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
              className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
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
              className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
            />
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
                className="w-full appearance-none rounded-md border border-zinc-200 bg-white py-2 pl-9 pr-3 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none"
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
                  ? "bg-zinc-900 text-white"
                  : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
              }`}
            >
              All
            </button>
            {(categoriesQuery.data?.categories ?? [
              { id: "electronics" as const, label: "Electronics", count: 0 },
              { id: "home" as const, label: "Home", count: 0 },
              { id: "apparel" as const, label: "Apparel", count: 0 },
              { id: "office" as const, label: "Office", count: 0 },
            ]).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  category === cat.id
                    ? "bg-zinc-900 text-white"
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

          {hasFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-medium text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </section>

      {/* Results */}
      {productsQuery.isLoading ? (
        <LoadingGrid count={6} />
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
                className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
              >
                Reset filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {productsQuery.data.items.map((product) => {
            const minPriceCents = getMinPriceCents(product.skus);
            const maxPriceCents = getMaxPriceCents(product.skus);
            const totalStock = product.skus.reduce((sum, s) => sum + s.stock, 0);

            return (
              <Link
                key={product.id}
                href={`/products/${product.id}`}
                className="group flex flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white transition-shadow hover:shadow-sm"
              >
                <div
                  className={`flex h-36 items-center justify-between px-5 ${getToneClasses(product.imageTone)}`}
                >
                  <span className="font-mono text-xs uppercase tracking-wider opacity-75">
                    {product.category}
                  </span>
                  <span className="text-3xl font-semibold tracking-tight opacity-30">
                    {product.name.slice(0, 2).toUpperCase()}
                  </span>
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
                    <span className="truncate">{product.vendorName}</span>
                    {product.reviewCount > 0 ? (
                      <span className="inline-flex shrink-0 items-center gap-1">
                        <Star
                          className="h-3 w-3 fill-amber-400 text-amber-400"
                          aria-hidden="true"
                        />
                        {product.rating.toFixed(1)}
                      </span>
                    ) : null}
                  </div>

                  <h2 className="mt-1.5 text-sm font-semibold text-zinc-900 group-hover:underline">
                    {product.name}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-xs text-zinc-500">
                    {product.description}
                  </p>

                  <div className="mt-auto flex items-end justify-between pt-4">
                    <div>
                      <p className="text-sm font-semibold text-zinc-900">
                        {minPriceCents === maxPriceCents
                          ? formatCurrency(minPriceCents)
                          : `${formatCurrency(minPriceCents)} – ${formatCurrency(maxPriceCents)}`}
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {product.skus.length} variant
                        {product.skus.length === 1 ? "" : "s"}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        totalStock === 0
                          ? "text-red-600"
                          : totalStock <= 5
                            ? "text-amber-700"
                            : "text-emerald-700"
                      }`}
                    >
                      {totalStock === 0
                        ? "Out of stock"
                        : totalStock <= 5
                          ? "Low stock"
                          : "In stock"}
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
