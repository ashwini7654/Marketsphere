"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiClientError,
  fetchSellerInventory,
  updateSkuInventory,
} from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { inventoryUpdateSchema } from "@/lib/schemas";
import { EmptyState, ErrorState, LoadingRows } from "@/components/StatePanels";
import { StatusPill, stockStateTone } from "@/components/StatusPill";

export function SellerInventoryView() {
  const queryClient = useQueryClient();
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [editingSkuId, setEditingSkuId] = useState<string | null>(null);
  const [draftStock, setDraftStock] = useState("");
  const [draftThreshold, setDraftThreshold] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const inventoryQuery = useQuery({
    queryKey: ["seller", "inventory", { lowStockOnly }],
    queryFn: () => fetchSellerInventory({ lowStockOnly }),
  });

  const updateMutation = useMutation({
    mutationFn: ({
      skuId,
      stock,
      lowStockThreshold,
    }: {
      skuId: string;
      stock: number;
      lowStockThreshold: number;
    }) => updateSkuInventory(skuId, { stock, lowStockThreshold }),
    onSuccess: () => {
      setEditingSkuId(null);
      setValidationError(null);
      void queryClient.invalidateQueries({ queryKey: ["seller"] });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
  });

  function startEdit(skuId: string, stock: number, threshold: number) {
    setEditingSkuId(skuId);
    setDraftStock(String(stock));
    setDraftThreshold(String(threshold));
    setValidationError(null);
  }

  function submitEdit(skuId: string) {
    const parsed = inventoryUpdateSchema.safeParse({
      stock: draftStock,
      lowStockThreshold: draftThreshold,
    });
    if (!parsed.success) {
      setValidationError(
        parsed.error.issues[0]?.message ?? "Enter valid whole numbers.",
      );
      return;
    }
    setValidationError(null);
    updateMutation.mutate({ skuId, ...parsed.data });
  }

  const errorMessage =
    inventoryQuery.error instanceof ApiClientError
      ? inventoryQuery.error.message
      : "Could not load inventory.";

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Inventory
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Monitor SKU-level stock counts and adjust alert thresholds.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => setLowStockOnly(e.target.checked)}
              className="rounded border-zinc-300"
            />
            Low & out of stock only
          </label>
          <Link
            href="/seller"
            className="rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Back to catalog
          </Link>
        </div>
      </div>

      {inventoryQuery.data ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-zinc-200 bg-white p-4">
            <p className="text-xs text-zinc-500">Tracked SKUs</p>
            <p className="mt-1 text-2xl font-semibold text-zinc-900">
              {inventoryQuery.data.summary.totalSkus}
            </p>
          </div>
          <div className="rounded-lg border border-zinc-200 bg-white p-4">
            <p className="text-xs text-zinc-500">Low stock</p>
            <p className="mt-1 text-2xl font-semibold text-amber-700">
              {inventoryQuery.data.summary.lowStock}
            </p>
          </div>
          <div className="rounded-lg border border-zinc-200 bg-white p-4">
            <p className="text-xs text-zinc-500">Out of stock</p>
            <p className="mt-1 text-2xl font-semibold text-red-700">
              {inventoryQuery.data.summary.outOfStock}
            </p>
          </div>
        </div>
      ) : null}

      {validationError ? (
        <ErrorState title="Invalid stock update" message={validationError} />
      ) : null}

      {updateMutation.isError ? (
        <ErrorState
          title="Could not update stock"
          message={
            updateMutation.error instanceof ApiClientError
              ? updateMutation.error.message
              : "Please try again."
          }
        />
      ) : null}

      {inventoryQuery.isLoading ? (
        <LoadingRows count={5} />
      ) : inventoryQuery.isError ? (
        <ErrorState
          title="Unable to load inventory"
          message={errorMessage}
          onRetry={() => void inventoryQuery.refetch()}
        />
      ) : !inventoryQuery.data || inventoryQuery.data.items.length === 0 ? (
        <EmptyState
          title="No SKUs match this filter"
          description="Turn off the low-stock filter to view all tracked variants."
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">SKU</th>
                  <th className="px-4 py-2.5 font-medium">Product</th>
                  <th className="px-4 py-2.5 font-medium">Vendor</th>
                  <th className="px-4 py-2.5 font-medium">Price</th>
                  <th className="px-4 py-2.5 font-medium">On hand</th>
                  <th className="px-4 py-2.5 font-medium">Alert at</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Adjust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {inventoryQuery.data.items.map((row) => {
                  const isEditing = editingSkuId === row.skuId;
                  return (
                    <tr key={row.skuId} className="hover:bg-zinc-50">
                      <td className="px-4 py-3 font-mono text-xs text-zinc-900">
                        {row.skuCode}
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          href={`/products/${row.productId}`}
                          className="text-xs font-medium text-zinc-900 hover:underline"
                        >
                          {row.productName}
                        </Link>
                        <p className="text-[11px] text-zinc-500">
                          {row.variantLabel}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-600">
                        {row.vendorName}
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-900">
                        {formatCurrency(row.priceCents)}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-zinc-900">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            aria-label={`Stock for ${row.skuCode}`}
                            value={draftStock}
                            onChange={(e) => setDraftStock(e.target.value)}
                            className="w-20 rounded border border-zinc-300 px-2 py-1 text-xs focus:border-zinc-500 focus:outline-none"
                          />
                        ) : (
                          row.stock
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-600">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            aria-label={`Alert threshold for ${row.skuCode}`}
                            value={draftThreshold}
                            onChange={(e) => setDraftThreshold(e.target.value)}
                            className="w-20 rounded border border-zinc-300 px-2 py-1 text-xs focus:border-zinc-500 focus:outline-none"
                          />
                        ) : (
                          row.lowStockThreshold
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill
                          label={row.stockState}
                          tone={stockStateTone(row.stockState)}
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isEditing ? (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              disabled={updateMutation.isPending}
                              onClick={() => submitEdit(row.skuId)}
                              className="rounded bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-zinc-800"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSkuId(null);
                                setValidationError(null);
                              }}
                              className="rounded border border-zinc-200 px-2 py-1 text-xs text-zinc-600 hover:bg-zinc-100"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              startEdit(
                                row.skuId,
                                row.stock,
                                row.lowStockThreshold,
                              )
                            }
                            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                          >
                            Update
                          </button>
                        )}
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
