"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, X } from "lucide-react";
import {
  ApiClientError,
  createSellerListing,
  fetchSellerProducts,
  fetchVendors,
  updateSellerListing,
} from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import {
  extractFieldErrors,
  sellerListingFormSchema,
  type SellerListingFormValues,
} from "@/lib/schemas";
import type { Product, ProductCategory, ListingStatus } from "@/lib/types";
import { EmptyState, ErrorState, LoadingRows } from "@/components/StatePanels";
import { StatusPill } from "@/components/StatusPill";

function emptyForm(): SellerListingFormValues {
  return {
    name: "",
    category: "electronics",
    description: "",
    status: "active",
    skus: [
      {
        code: "",
        label: "Default",
        priceDollars: 0,
        stock: 0,
        lowStockThreshold: 5,
      },
    ],
  };
}

function productToForm(product: Product): SellerListingFormValues {
  return {
    name: product.name,
    category: product.category,
    description: product.description,
    status: product.status,
    skus: product.skus.map((sku) => ({
      id: sku.id,
      code: sku.code,
      label: sku.label,
      priceDollars: Number((sku.priceCents / 100).toFixed(2)),
      stock: sku.stock,
      lowStockThreshold: sku.lowStockThreshold,
    })),
  };
}

export function SellerCatalogManager() {
  const queryClient = useQueryClient();
  const [vendorFilter, setVendorFilter] = useState<string>("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SellerListingFormValues>(emptyForm);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const vendorsQuery = useQuery({
    queryKey: ["vendors"],
    queryFn: fetchVendors,
  });

  const listingsQuery = useQuery({
    queryKey: ["seller", "products", vendorFilter],
    queryFn: () => fetchSellerProducts(vendorFilter || undefined),
  });

  const saveMutation = useMutation({
    mutationFn: async (payload: SellerListingFormValues) => {
      if (editingId) {
        return updateSellerListing(editingId, payload);
      }
      return createSellerListing({
        ...payload,
        vendorId: vendorFilter || undefined,
      });
    },
    onSuccess: (data) => {
      setNotice(
        editingId
          ? `Updated listing "${data.item.name}".`
          : `Created listing "${data.item.name}".`,
      );
      setEditorOpen(false);
      setEditingId(null);
      setForm(emptyForm());
      setFieldErrors({});
      void queryClient.invalidateQueries({ queryKey: ["seller"] });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (err) => {
      if (err instanceof ApiClientError && err.fieldErrors) {
        setFieldErrors(err.fieldErrors);
      }
    },
  });

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm());
    setFieldErrors({});
    setNotice(null);
    setEditorOpen(true);
  }

  function openEdit(product: Product) {
    setEditingId(product.id);
    setForm(productToForm(product));
    setFieldErrors({});
    setNotice(null);
    setEditorOpen(true);
  }

  function updateSku(
    index: number,
    patch: Partial<SellerListingFormValues["skus"][number]>,
  ) {
    setForm((prev) => ({
      ...prev,
      skus: prev.skus.map((sku, idx) =>
        idx === index ? { ...sku, ...patch } : sku,
      ),
    }));
  }

  function addSkuRow() {
    setForm((prev) => ({
      ...prev,
      skus: [
        ...prev.skus,
        {
          code: "",
          label: "",
          priceDollars: 0,
          stock: 0,
          lowStockThreshold: 5,
        },
      ],
    }));
  }

  function removeSkuRow(index: number) {
    setForm((prev) => ({
      ...prev,
      skus: prev.skus.filter((_, idx) => idx !== index),
    }));
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = sellerListingFormSchema.safeParse(form);
    if (!parsed.success) {
      setFieldErrors(extractFieldErrors(parsed.error));
      return;
    }
    setFieldErrors({});
    saveMutation.mutate(parsed.data);
  }

  const listError =
    listingsQuery.error instanceof ApiClientError
      ? listingsQuery.error.message
      : "Could not load seller listings.";

  const mutationError =
    saveMutation.error instanceof ApiClientError
      ? saveMutation.error.message
      : saveMutation.isError
        ? "Could not save listing. Please try again."
        : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Seller Catalog
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Create and manage product listings and SKU variants.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by vendor"
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
            className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-800 focus:border-zinc-400 focus:outline-none"
          >
            <option value="">All vendors</option>
            {(vendorsQuery.data?.items ?? []).map((vendor) => (
              <option key={vendor.id} value={vendor.id}>
                {vendor.name}
              </option>
            ))}
          </select>

          <Link
            href="/seller/inventory"
            className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Inventory view
          </Link>

          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New listing</span>
          </button>
        </div>
      </div>

      {notice ? (
        <div
          role="status"
          className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800"
        >
          {notice}
        </div>
      ) : null}

      {editorOpen ? (
        <section
          aria-label={editingId ? "Edit listing" : "Create listing"}
          className="rounded-lg border border-zinc-200 bg-white p-5"
        >
          <div className="mb-4 flex items-center justify-between border-b border-zinc-100 pb-3">
            <h2 className="text-sm font-semibold text-zinc-900">
              {editingId ? "Edit listing" : "Create listing"}
            </h2>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              aria-label="Close editor"
              className="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {mutationError ? (
            <div className="mb-4">
              <ErrorState title="Could not save listing" message={mutationError} />
            </div>
          ) : null}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-1">
                <label
                  htmlFor="listing-name"
                  className="mb-1 block text-xs font-medium text-zinc-700"
                >
                  Product name
                </label>
                <input
                  id="listing-name"
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-md border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-400 focus:outline-none"
                />
                {fieldErrors.name ? (
                  <p className="mt-1 text-xs text-red-600">{fieldErrors.name}</p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="listing-category"
                  className="mb-1 block text-xs font-medium text-zinc-700"
                >
                  Category
                </label>
                <select
                  id="listing-category"
                  value={form.category}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      category: e.target.value as ProductCategory,
                    })
                  }
                  className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm focus:border-zinc-400 focus:outline-none"
                >
                  <option value="electronics">Electronics</option>
                  <option value="home">Home</option>
                  <option value="apparel">Apparel</option>
                  <option value="office">Office</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="listing-status"
                  className="mb-1 block text-xs font-medium text-zinc-700"
                >
                  Status
                </label>
                <select
                  id="listing-status"
                  value={form.status}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      status: e.target.value as ListingStatus,
                    })
                  }
                  className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm focus:border-zinc-400 focus:outline-none"
                >
                  <option value="active">Active</option>
                  <option value="draft">Draft</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="listing-description"
                className="mb-1 block text-xs font-medium text-zinc-700"
              >
                Description
              </label>
              <textarea
                id="listing-description"
                rows={3}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                className="w-full rounded-md border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-400 focus:outline-none"
              />
              {fieldErrors.description ? (
                <p className="mt-1 text-xs text-red-600">
                  {fieldErrors.description}
                </p>
              ) : null}
            </div>

            <div className="space-y-2 border-t border-zinc-100 pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-zinc-900">
                  SKUs & variants
                </h3>
                <button
                  type="button"
                  onClick={addSkuRow}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  Add SKU
                </button>
              </div>
              {fieldErrors.skus ? (
                <p className="text-xs text-red-600">{fieldErrors.skus}</p>
              ) : null}

              <div className="space-y-3">
                {form.skus.map((sku, idx) => (
                  <div
                    key={sku.id ?? `new-${idx}`}
                    className="grid gap-2 rounded-md border border-zinc-200 bg-zinc-50 p-3 sm:grid-cols-12"
                  >
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-[11px] font-medium text-zinc-600">
                        SKU code
                      </label>
                      <input
                        type="text"
                        placeholder="NS-NEW-01"
                        value={sku.code}
                        onChange={(e) =>
                          updateSku(idx, { code: e.target.value })
                        }
                        className="w-full rounded border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs focus:border-zinc-400 focus:outline-none"
                      />
                      {fieldErrors[`skus.${idx}.code`] ? (
                        <p className="mt-0.5 text-[11px] text-red-600">
                          {fieldErrors[`skus.${idx}.code`]}
                        </p>
                      ) : null}
                    </div>

                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-[11px] font-medium text-zinc-600">
                        Variant label
                      </label>
                      <input
                        type="text"
                        placeholder="Matte Black"
                        value={sku.label}
                        onChange={(e) =>
                          updateSku(idx, { label: e.target.value })
                        }
                        className="w-full rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs focus:border-zinc-400 focus:outline-none"
                      />
                      {fieldErrors[`skus.${idx}.label`] ? (
                        <p className="mt-0.5 text-[11px] text-red-600">
                          {fieldErrors[`skus.${idx}.label`]}
                        </p>
                      ) : null}
                    </div>

                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-zinc-600">
                        Price ($)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={sku.priceDollars}
                        onChange={(e) =>
                          updateSku(idx, {
                            priceDollars: Number(e.target.value),
                          })
                        }
                        className="w-full rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs focus:border-zinc-400 focus:outline-none"
                      />
                      {fieldErrors[`skus.${idx}.priceDollars`] ? (
                        <p className="mt-0.5 text-[11px] text-red-600">
                          {fieldErrors[`skus.${idx}.priceDollars`]}
                        </p>
                      ) : null}
                    </div>

                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-zinc-600">
                        Stock
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={sku.stock}
                        onChange={(e) =>
                          updateSku(idx, { stock: Number(e.target.value) })
                        }
                        className="w-full rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs focus:border-zinc-400 focus:outline-none"
                      />
                      {fieldErrors[`skus.${idx}.stock`] ? (
                        <p className="mt-0.5 text-[11px] text-red-600">
                          {fieldErrors[`skus.${idx}.stock`]}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex items-end gap-1 sm:col-span-2">
                      <div className="flex-1">
                        <label className="mb-1 block text-[11px] font-medium text-zinc-600">
                          Min alert
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={sku.lowStockThreshold}
                          onChange={(e) =>
                            updateSku(idx, {
                              lowStockThreshold: Number(e.target.value),
                            })
                          }
                          className="w-full rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs focus:border-zinc-400 focus:outline-none"
                        />
                      </div>
                      {form.skus.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => removeSkuRow(idx)}
                          aria-label={`Remove SKU ${idx + 1}`}
                          className="mb-0.5 rounded p-1.5 text-zinc-400 hover:bg-zinc-200 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-md border border-zinc-200 px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saveMutation.isPending}
                className="rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                {saveMutation.isPending
                  ? "Saving..."
                  : editingId
                    ? "Save changes"
                    : "Create listing"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {listingsQuery.isLoading ? (
        <LoadingRows count={4} />
      ) : listingsQuery.isError ? (
        <ErrorState
          title="Could not load listings"
          message={listError}
          onRetry={() => void listingsQuery.refetch()}
        />
      ) : !listingsQuery.data || listingsQuery.data.items.length === 0 ? (
        <EmptyState
          title="No listings yet"
          description="Create your first marketplace listing to manage SKUs and stock."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800"
            >
              Create listing
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Listing</th>
                  <th className="px-4 py-2.5 font-medium">Vendor</th>
                  <th className="px-4 py-2.5 font-medium">Category</th>
                  <th className="px-4 py-2.5 font-medium">SKUs</th>
                  <th className="px-4 py-2.5 font-medium">Price range</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {listingsQuery.data.items.map((product) => {
                  const minP = Math.min(...product.skus.map((s) => s.priceCents));
                  const maxP = Math.max(...product.skus.map((s) => s.priceCents));
                  const totalStock = product.skus.reduce(
                    (sum, s) => sum + s.stock,
                    0,
                  );

                  return (
                    <tr key={product.id} className="hover:bg-zinc-50">
                      <td className="px-4 py-3">
                        <Link
                          href={`/products/${product.id}`}
                          className="font-medium text-zinc-900 hover:underline"
                        >
                          {product.name}
                        </Link>
                        <p className="text-xs text-zinc-500">
                          {totalStock} units total
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-600">
                        {product.vendorName}
                      </td>
                      <td className="px-4 py-3 text-xs capitalize text-zinc-600">
                        {product.category}
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-600">
                        {product.skus.length}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-zinc-900">
                        {minP === maxP
                          ? formatCurrency(minP)
                          : `${formatCurrency(minP)} – ${formatCurrency(maxP)}`}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill
                          label={product.status}
                          tone={
                            product.status === "active"
                              ? "success"
                              : product.status === "draft"
                                ? "warning"
                                : "neutral"
                          }
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(product)}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
