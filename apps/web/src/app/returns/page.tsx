"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import {
  ApiClientError,
  createReturnRequest,
  fetchReturns,
  updateReturnStatus,
} from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import type { ReturnStatus } from "@/lib/types";

const STATUS_BADGE: Record<ReturnStatus, string> = {
  requested: "bg-amber-50 text-amber-800 border-amber-200",
  approved: "bg-blue-50 text-blue-800 border-blue-200",
  received: "bg-indigo-50 text-indigo-800 border-indigo-200",
  refunded: "bg-emerald-50 text-emerald-800 border-emerald-200",
  rejected: "bg-red-50 text-red-800 border-red-200",
};

export default function ReturnsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [orderId, setOrderId] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [skuId, setSkuId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [note, setNote] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const returnsQuery = useQuery({
    queryKey: ["returns"],
    queryFn: () => fetchReturns(),
  });

  const createMutation = useMutation({
    mutationFn: createReturnRequest,
    onSuccess: (data) => {
      setFormError(null);
      setFormSuccess(`Return request ${data.item.id} submitted.`);
      setOrderId("");
      setSkuId("");
      setQuantity("1");
      setNote("");
      void queryClient.invalidateQueries({ queryKey: ["returns"] });
    },
    onError: (err) => {
      setFormSuccess(null);
      setFormError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to submit return request.",
      );
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ReturnStatus }) =>
      updateReturnStatus(id, { status }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["returns"] });
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    const parsedQty = Number.parseInt(quantity, 10);
    if (!orderId.trim() || !customerEmail.trim() || !skuId.trim() || !Number.isInteger(parsedQty) || parsedQty < 1) {
      setFormError("Order ID, customer email, SKU ID, and a positive quantity are required.");
      return;
    }
    createMutation.mutate({
      orderId: orderId.trim(),
      customerEmail: customerEmail.trim(),
      items: [{ skuId: skuId.trim(), quantity: parsedQty }],
      note: note.trim() || undefined,
      restockOnRefund: true,
    });
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-3">
        <RotateCcw className="h-6 w-6 text-zinc-700" aria-hidden="true" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Returns &amp; Refunds
          </h1>
          <p className="text-sm text-zinc-600">
            Submit return requests for delivered orders and track refund status.
          </p>
        </div>
      </div>

      <section className="rounded-xl border border-zinc-200 bg-white p-6">
        <h2 className="text-sm font-semibold text-zinc-900">
          Request a Return
        </h2>
        <form onSubmit={handleSubmit} className="mt-4 grid gap-3 sm:grid-cols-2">
          <input
            type="text"
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            placeholder="Order ID (e.g. ORD-1042)"
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
          />
          <input
            type="email"
            value={customerEmail}
            onChange={(e) => setCustomerEmail(e.target.value)}
            placeholder="Customer email on order"
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
          />
          <input
            type="text"
            value={skuId}
            onChange={(e) => setSkuId(e.target.value)}
            placeholder="SKU ID (e.g. sku-arc-blk)"
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
          />
          <input
            type="number"
            min={1}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="Quantity"
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
          />
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional reason or note"
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none sm:col-span-2"
          />
          {formError ? (
            <p role="alert" className="text-xs text-red-700 sm:col-span-2">
              {formError}
            </p>
          ) : null}
          {formSuccess ? (
            <p className="text-xs text-emerald-700 sm:col-span-2">
              {formSuccess}
            </p>
          ) : null}
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {createMutation.isPending ? "Submitting..." : "Submit Return Request"}
            </button>
          </div>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-zinc-900">Return Requests</h2>
        {returnsQuery.isLoading ? (
          <p className="text-sm text-zinc-500">Loading return requests...</p>
        ) : returnsQuery.isError ? (
          <p className="text-sm text-red-700">Failed to load return requests.</p>
        ) : (returnsQuery.data?.items.length ?? 0) === 0 ? (
          <p className="rounded-lg border border-zinc-200 bg-white p-6 text-sm text-zinc-500">
            No return requests found.
          </p>
        ) : (
          <div className="space-y-3">
            {returnsQuery.data?.items.map((ret) => (
              <div
                key={ret.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-medium text-zinc-900">
                      {ret.id}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize ${STATUS_BADGE[ret.status]}`}
                    >
                      {ret.status}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-600">
                    Order <span className="font-mono">{ret.orderId}</span> · Refund{" "}
                    <span className="font-medium text-zinc-900">
                      {formatCurrency(ret.refundAmountCents)}
                    </span>
                  </p>
                  {ret.note ? (
                    <p className="text-xs text-zinc-500">{ret.note}</p>
                  ) : null}
                </div>

                {user?.role === "admin" && ret.status === "requested" ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        statusMutation.mutate({ id: ret.id, status: "approved" })
                      }
                      className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        statusMutation.mutate({ id: ret.id, status: "rejected" })
                      }
                      className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      Reject
                    </button>
                  </div>
                ) : null}
                {user?.role === "admin" &&
                (ret.status === "approved" || ret.status === "received") ? (
                  <button
                    type="button"
                    onClick={() =>
                      statusMutation.mutate({ id: ret.id, status: "refunded" })
                    }
                    className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                  >
                    Issue Refund
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
