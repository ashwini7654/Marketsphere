"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ApiClientError, fetchAdminOverview } from "@/lib/api";
import { formatCurrency, formatShortDate } from "@/lib/format";
import { ErrorState, LoadingRows } from "@/components/StatePanels";
import { orderStatusTone, StatusPill } from "@/components/StatusPill";

export function AdminOverview() {
  const overviewQuery = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: fetchAdminOverview,
  });

  if (overviewQuery.isLoading) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Admin Overview
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Marketplace health across sellers, orders, and open disputes.
          </p>
        </div>
        <LoadingRows count={5} />
      </div>
    );
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    const message =
      overviewQuery.error instanceof ApiClientError
        ? overviewQuery.error.message
        : "Unable to load admin overview.";
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Admin Overview
        </h1>
        <ErrorState
          title="Dashboard unavailable"
          message={message}
          onRetry={() => void overviewQuery.refetch()}
        />
      </div>
    );
  }

  const { summary, sellers, recentOrders, disputes } = overviewQuery.data;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Admin Overview
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Marketplace health across sellers, orders, and open disputes.
        </p>
      </div>

      {/* KPI Cards */}
      <section aria-label="Marketplace metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">Gross Merchandise Value</p>
          <p className="mt-1 text-2xl font-semibold text-zinc-900">
            {formatCurrency(summary.gmvCents)}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            Across {summary.totalOrders} orders
          </p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">Active Sellers</p>
          <p className="mt-1 text-2xl font-semibold text-zinc-900">
            {summary.totalSellers}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            {summary.verifiedSellers} verified
          </p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">Catalog SKUs</p>
          <p className="mt-1 text-2xl font-semibold text-zinc-900">
            {summary.totalSkus}
          </p>
          <p className="mt-0.5 text-xs text-amber-700">
            {summary.lowStockSkus} low-stock alerts
          </p>
        </div>

        <div className="rounded-lg border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">Open Disputes</p>
          <p className="mt-1 text-2xl font-semibold text-zinc-900">
            {summary.openDisputes}
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            {disputes.length} total recorded
          </p>
        </div>
      </section>

      {/* Sellers table */}
      <section aria-label="Sellers summary" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-900">Sellers</h2>
          <Link
            href="/seller"
            className="text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:underline"
          >
            Manage catalog
          </Link>
        </div>
        <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Vendor</th>
                  <th className="px-4 py-2.5 font-medium">Listings</th>
                  <th className="px-4 py-2.5 font-medium">SKUs</th>
                  <th className="px-4 py-2.5 font-medium">Rating</th>
                  <th className="px-4 py-2.5 font-medium">Fulfillment</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {sellers.map((seller) => (
                  <tr key={seller.id}>
                    <td className="px-4 py-3 font-medium text-zinc-900">
                      {seller.name}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600">
                      {seller.listingCount}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600">
                      {seller.skuCount}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600">
                      {seller.rating.toFixed(1)}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600">
                      {seller.fulfillmentRate.toFixed(1)}%
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill
                        label={seller.status}
                        tone={seller.status === "verified" ? "success" : "warning"}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Recent orders */}
        <section aria-label="Recent orders" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-900">
              Recent Orders
            </h2>
            <Link
              href="/orders"
              className="text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:underline"
            >
              View all
            </Link>
          </div>
          <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Order</th>
                  <th className="px-4 py-2.5 font-medium">Customer</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {recentOrders.map((order) => (
                  <tr key={order.id}>
                    <td className="px-4 py-3 font-mono text-xs font-medium text-zinc-900">
                      <Link
                        href={`/orders/${order.id}`}
                        className="hover:underline"
                      >
                        {order.id}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600">
                      {order.customerName}
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill
                        label={order.status}
                        tone={orderStatusTone(order.status)}
                      />
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-medium text-zinc-900">
                      {formatCurrency(order.totalCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Disputes */}
        <section aria-label="Disputes summary" className="space-y-3">
          <h2 className="text-sm font-semibold text-zinc-900">
            Disputes Summary
          </h2>
          <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Case</th>
                  <th className="px-4 py-2.5 font-medium">Reason</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {disputes.map((dispute) => (
                  <tr key={dispute.id}>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-medium text-zinc-900">
                        {dispute.id}
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {dispute.orderId} · {formatShortDate(dispute.openedAt)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-600">
                      <p>{dispute.reason}</p>
                      <p className="text-[11px] text-zinc-400">
                        {dispute.vendorName}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill
                        label={dispute.status}
                        tone={
                          dispute.status === "resolved"
                            ? "success"
                            : dispute.status === "under_review"
                              ? "warning"
                              : "danger"
                        }
                      />
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-medium text-zinc-900">
                      {formatCurrency(dispute.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
