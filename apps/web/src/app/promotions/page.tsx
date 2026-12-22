"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Tag } from "lucide-react";
import { ApiClientError, fetchPromotions, validatePromotion } from "@/lib/api";
import { formatCurrency } from "@/lib/format";

export default function PromotionsPage() {
  const [code, setCode] = useState("");
  const [subtotalDollars, setSubtotalDollars] = useState("100");
  const [validationError, setValidationError] = useState<string | null>(null);

  const promotionsQuery = useQuery({
    queryKey: ["promotions"],
    queryFn: () => fetchPromotions(),
  });

  const validateMutation = useMutation({
    mutationFn: validatePromotion,
    onSuccess: () => setValidationError(null),
    onError: (err) => {
      setValidationError(
        err instanceof ApiClientError
          ? err.message
          : "Promotion code could not be validated.",
      );
    },
  });

  function handleValidate(e: FormEvent) {
    e.preventDefault();
    const amount = Number.parseFloat(subtotalDollars);
    if (!code.trim() || Number.isNaN(amount) || amount <= 0) {
      setValidationError("Enter a promo code and positive subtotal amount.");
      return;
    }
    validateMutation.mutate({
      code: code.trim().toUpperCase(),
      subtotalCents: Math.round(amount * 100),
    });
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-3">
        <Tag className="h-6 w-6 text-zinc-700" aria-hidden="true" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Promotions
          </h1>
          <p className="text-sm text-zinc-600">
            Browse active discount campaigns and test promo codes server-side.
          </p>
        </div>
      </div>

      <section className="rounded-xl border border-zinc-200 bg-white p-6">
        <h2 className="text-sm font-semibold text-zinc-900">
          Validate a Promo Code
        </h2>
        <form onSubmit={handleValidate} className="mt-4 flex flex-wrap gap-3">
          <input
            type="text"
            aria-label="Promo code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Code (e.g. WELCOME10)"
            className="min-w-[180px] flex-1 rounded-md border border-zinc-300 px-3 py-2 text-sm uppercase focus:border-zinc-500 focus:outline-none"
          />
          <input
            type="number"
            aria-label="Order subtotal in dollars"
            min={1}
            step="0.01"
            value={subtotalDollars}
            onChange={(e) => setSubtotalDollars(e.target.value)}
            placeholder="Subtotal ($)"
            className="w-36 rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={validateMutation.isPending}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            {validateMutation.isPending ? "Checking..." : "Check Code"}
          </button>
        </form>

        {validationError ? (
          <p role="alert" className="mt-3 text-xs text-red-700">
            {validationError}
          </p>
        ) : null}

        {validateMutation.data ? (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
            <p className="font-medium">
              {validateMutation.data.code} is valid! Discount:{" "}
              {formatCurrency(validateMutation.data.discountCents)}
            </p>
            <p className="text-xs text-emerald-800">
              Final subtotal: {formatCurrency(validateMutation.data.finalSubtotalCents)}
            </p>
          </div>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-zinc-900">
          Available Campaigns
        </h2>
        {promotionsQuery.isLoading ? (
          <p className="text-sm text-zinc-500">Loading promotions...</p>
        ) : promotionsQuery.isError ? (
          <p className="text-sm text-red-700">Failed to load promotions.</p>
        ) : (promotionsQuery.data?.items.length ?? 0) === 0 ? (
          <p className="rounded-lg border border-zinc-200 bg-white p-6 text-sm text-zinc-500">
            No promotions configured.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {promotionsQuery.data?.items.map((promo) => (
              <div
                key={promo.id}
                className="rounded-xl border border-zinc-200 bg-white p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-zinc-900">
                    {promo.code}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      promo.active
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-zinc-100 text-zinc-600"
                    }`}
                  >
                    {promo.active ? "Active" : "Inactive"}
                  </span>
                </div>
                <p className="mt-1 text-sm text-zinc-600">{promo.description}</p>
                <p className="mt-2 text-xs text-zinc-500">
                  {promo.type === "percentage"
                    ? `${promo.value}% off`
                    : `${formatCurrency(promo.value)} off`}
                  {" · "}Min order {formatCurrency(promo.minOrderCents)}
                  {" · "}Used {promo.usedCount}
                  {promo.usageLimit ? ` / ${promo.usageLimit}` : ""}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
