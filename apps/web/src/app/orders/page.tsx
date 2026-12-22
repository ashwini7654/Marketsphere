"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, ChevronRight } from "lucide-react";
import { ApiClientError, fetchOrders } from "@/lib/api";
import { formatCurrency, formatShortDate } from "@/lib/format";
import { EmptyState, ErrorState, LoadingRows } from "@/components/StatePanels";
import { orderStatusTone, StatusPill } from "@/components/StatusPill";

export default function OrdersPage() {
  const [query, setQuery] = useState("");

  const ordersQuery = useQuery({
    queryKey: ["orders", query],
    queryFn: () => fetchOrders(query),
  });

  const errorMessage =
    ordersQuery.error instanceof ApiClientError
      ? ordersQuery.error.message
      : "Could not load orders right now.";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Order Tracking
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Look up shipments by order ID, customer name, or product.
        </p>
      </div>

      <div className="relative max-w-md">
        <Search
          className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400"
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search e.g. ORD-1042 or product..."
          aria-label="Search orders"
          className="w-full rounded-md border border-zinc-200 bg-white py-2 pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
        />
      </div>

      {ordersQuery.isLoading ? (
        <LoadingRows count={4} />
      ) : ordersQuery.isError ? (
        <ErrorState
          title="Unable to load orders"
          message={errorMessage}
          onRetry={() => void ordersQuery.refetch()}
        />
      ) : !ordersQuery.data || ordersQuery.data.items.length === 0 ? (
        <EmptyState
          title="No orders found"
          description="Try a different order ID or clear the search box."
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Order</th>
                  <th className="px-4 py-2.5 font-medium">Customer</th>
                  <th className="px-4 py-2.5 font-medium">Date</th>
                  <th className="px-4 py-2.5 font-medium">Items</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Total</th>
                  <th className="w-8 px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {ordersQuery.data.items.map((order) => (
                  <tr key={order.id} className="hover:bg-zinc-50">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-zinc-900">
                      <Link
                        href={`/orders/${order.id}`}
                        className="hover:underline"
                      >
                        {order.id}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-zinc-700">
                      {order.customerName}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-500">
                      {formatShortDate(order.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600">
                      {order.items.reduce((s, i) => s + i.quantity, 0)} unit(s)
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill
                        label={order.status}
                        tone={orderStatusTone(order.status)}
                      />
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-zinc-900">
                      {formatCurrency(order.totalCents)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/orders/${order.id}`}
                        aria-label={`View ${order.id}`}
                        className="text-zinc-400 hover:text-zinc-900"
                      >
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
