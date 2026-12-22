"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Wallet } from "lucide-react";
import { fetchSettlements, updateSettlementStatus } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import type { SettlementStatus } from "@/lib/types";

const STATUS_BADGE: Record<SettlementStatus, string> = {
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  on_hold: "bg-red-50 text-red-800 border-red-200",
  approved: "bg-blue-50 text-blue-800 border-blue-200",
  paid: "bg-emerald-50 text-emerald-800 border-emerald-200",
};

export default function SettlementsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const settlementsQuery = useQuery({
    queryKey: ["settlements", user?.vendorId ?? "all"],
    queryFn: () =>
      fetchSettlements(
        user?.role === "seller" && user.vendorId
          ? { vendorId: user.vendorId }
          : undefined,
      ),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: SettlementStatus }) =>
      updateSettlementStatus(id, { status }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["settlements"] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Wallet className="h-6 w-6 text-zinc-700" aria-hidden="true" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Seller Settlements
          </h1>
          <p className="text-sm text-zinc-600">
            Payout statements showing gross sales, commissions, refund adjustments,
            and net disbursements.
          </p>
        </div>
      </div>

      {settlementsQuery.isLoading ? (
        <p className="text-sm text-zinc-500">Loading settlements...</p>
      ) : settlementsQuery.isError ? (
        <p className="text-sm text-red-700">Failed to load settlement statements.</p>
      ) : (settlementsQuery.data?.items.length ?? 0) === 0 ? (
        <p className="rounded-lg border border-zinc-200 bg-white p-6 text-sm text-zinc-500">
          No settlements available yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-medium uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Vendor</th>
                <th className="px-4 py-3">Gross</th>
                <th className="px-4 py-3">Commission</th>
                <th className="px-4 py-3">Refunds</th>
                <th className="px-4 py-3">Net Payout</th>
                <th className="px-4 py-3">Status</th>
                {user?.role === "admin" ? (
                  <th className="px-4 py-3 text-right">Actions</th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {settlementsQuery.data?.items.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-mono text-xs text-zinc-900">
                    {s.id}
                  </td>
                  <td className="px-4 py-3 text-zinc-700">{s.vendorName}</td>
                  <td className="px-4 py-3 text-zinc-700">
                    {formatCurrency(s.grossCents)}
                  </td>
                  <td className="px-4 py-3 text-zinc-500">
                    -{formatCurrency(s.commissionCents)} ({(s.commissionRateBps / 100).toFixed(1)}%)
                  </td>
                  <td className="px-4 py-3 text-zinc-500">
                    -{formatCurrency(s.refundAdjustmentCents)}
                  </td>
                  <td className="px-4 py-3 font-semibold text-zinc-900">
                    {formatCurrency(s.netPayoutCents)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${STATUS_BADGE[s.status]}`}
                    >
                      {s.status.replace("_", " ")}
                    </span>
                  </td>
                  {user?.role === "admin" ? (
                    <td className="px-4 py-3 text-right">
                      {s.status === "pending" ? (
                        <button
                          type="button"
                          onClick={() =>
                            statusMutation.mutate({ id: s.id, status: "approved" })
                          }
                          className="rounded-md bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-zinc-800"
                        >
                          Approve
                        </button>
                      ) : s.status === "approved" ? (
                        <button
                          type="button"
                          onClick={() =>
                            statusMutation.mutate({ id: s.id, status: "paid" })
                          }
                          className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800"
                        >
                          Mark Paid
                        </button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
