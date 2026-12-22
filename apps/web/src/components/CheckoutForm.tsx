"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { ApiClientError, createOrder } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import {
  checkoutFormSchema,
  extractFieldErrors,
  type CheckoutFormValues,
} from "@/lib/schemas";
import type { Order } from "@/lib/types";
import { useCart } from "@/providers/CartProvider";
import { EmptyState, ErrorState } from "@/components/StatePanels";

const INITIAL_VALUES: CheckoutFormValues = {
  fullName: "",
  email: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  postalCode: "",
  country: "US",
  paymentMethod: "card_placeholder",
};

export function CheckoutForm() {
  const queryClient = useQueryClient();
  const { items, subtotalCents, shippingCents, taxCents, totalCents, clearCart } =
    useCart();
  const [values, setValues] = useState<CheckoutFormValues>(INITIAL_VALUES);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);

  const orderMutation = useMutation({
    mutationFn: createOrder,
    onSuccess: (data) => {
      setConfirmedOrder(data.item);
      clearCart();
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["seller"] });
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (err) => {
      if (err instanceof ApiClientError && err.fieldErrors) {
        const mapped: Record<string, string> = {};
        for (const [key, msg] of Object.entries(err.fieldErrors)) {
          mapped[key.replace(/^shippingAddress\./, "")] = msg;
        }
        setFieldErrors(mapped);
      }
    },
  });

  function setField<K extends keyof CheckoutFormValues>(
    field: K,
    value: CheckoutFormValues[K],
  ) {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = checkoutFormSchema.safeParse(values);
    if (!parsed.success) {
      setFieldErrors(extractFieldErrors(parsed.error));
      return;
    }

    setFieldErrors({});
    orderMutation.mutate({
      shippingAddress: {
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        addressLine1: parsed.data.addressLine1,
        addressLine2: parsed.data.addressLine2 || undefined,
        city: parsed.data.city,
        state: parsed.data.state,
        postalCode: parsed.data.postalCode,
        country: parsed.data.country,
      },
      paymentMethod: parsed.data.paymentMethod,
      items: items.map((item) => ({
        skuId: item.skuId,
        quantity: item.quantity,
      })),
    });
  }

  if (confirmedOrder) {
    return (
      <div className="mx-auto max-w-xl rounded-lg border border-zinc-200 bg-white p-8 text-center">
        <CheckCircle2
          className="mx-auto h-10 w-10 text-emerald-600"
          aria-hidden="true"
        />
        <h1 className="mt-4 text-xl font-semibold text-zinc-900">
          Order confirmed
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Reference{" "}
          <span className="font-mono font-semibold text-zinc-900">
            {confirmedOrder.id}
          </span>{" "}
          · Total {formatCurrency(confirmedOrder.totalCents)}
        </p>
        <p className="mt-2 text-xs text-zinc-500">
          A receipt has been prepared for {confirmedOrder.customerEmail}.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href={`/orders/${confirmedOrder.id}`}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
          >
            Track order
          </Link>
          <Link
            href="/"
            className="rounded-md border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
          >
            Continue shopping
          </Link>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Checkout
        </h1>
        <EmptyState
          title="No items ready for checkout"
          description="Add products to your cart before submitting an order."
          action={
            <Link
              href="/"
              className="inline-flex rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
            >
              Browse catalog
            </Link>
          }
        />
      </div>
    );
  }

  const submitError =
    orderMutation.error instanceof ApiClientError
      ? orderMutation.error.message
      : orderMutation.isError
        ? "Could not place your order right now. Please try again."
        : null;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
        Checkout
      </h1>

      {submitError ? (
        <ErrorState title="Order could not be placed" message={submitError} />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-6 rounded-lg border border-zinc-200 bg-white p-6 lg:col-span-8"
        >
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-zinc-900">
              Shipping details
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-1">
                <label
                  htmlFor="checkout-fullName"
                  className="mb-1 block text-xs font-medium text-zinc-700"
                >
                  Full name
                </label>
                <input
                  id="checkout-fullName"
                  type="text"
                  value={values.fullName}
                  onChange={(e) => setField("fullName", e.target.value)}
                  className="w-full rounded-md border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-400 focus:outline-none"
                />
                {fieldErrors.fullName ? (
                  <p className="mt-1 text-xs text-red-600">
                    {fieldErrors.fullName}
                  </p>
                ) : null}
              </div>

              <div className="sm:col-span-1">
                <label
                  htmlFor="checkout-email"
                  className="mb-1 block text-xs font-medium text-zinc-700"
                >
                  Email
                </label>
                <input
                  id="checkout-email"
                  type="email"
                  value={values.email}
                  onChange={(e) => setField("email", e.target.value)}
                  className="w-full rounded-md border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-400 focus:outline-none"
                />
                {fieldErrors.email ? (
                  <p className="mt-1 text-xs text-red-600">
                    {fieldErrors.email}
                  </p>
                ) : null}
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="checkout-address1"
                  className="mb-1 block text-xs font-medium text-zinc-700"
                >
                  Street address
                </label>
                <input
                  id="checkout-address1"
                  type="text"
                  value={values.addressLine1}
                  onChange={(e) => setField("addressLine1", e.target.value)}
                  className="w-full rounded-md border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-400 focus:outline-none"
                />
                {fieldErrors.addressLine1 ? (
                  <p className="mt-1 text-xs text-red-600">
                    {fieldErrors.addressLine1}
                  </p>
                ) : null}
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="checkout-address2"
                  className="mb-1 block text-xs font-medium text-zinc-700"
                >
                  Apartment, suite, etc. (optional)
                </label>
                <input
                  id="checkout-address2"
                  type="text"
                  value={values.addressLine2 ?? ""}
                  onChange={(e) => setField("addressLine2", e.target.value)}
                  className="w-full rounded-md border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="checkout-city"
                  className="mb-1 block text-xs font-medium text-zinc-700"
                >
                  City
                </label>
                <input
                  id="checkout-city"
                  type="text"
                  value={values.city}
                  onChange={(e) => setField("city", e.target.value)}
                  className="w-full rounded-md border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-400 focus:outline-none"
                />
                {fieldErrors.city ? (
                  <p className="mt-1 text-xs text-red-600">{fieldErrors.city}</p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="checkout-state"
                  className="mb-1 block text-xs font-medium text-zinc-700"
                >
                  State / Region
                </label>
                <input
                  id="checkout-state"
                  type="text"
                  value={values.state}
                  onChange={(e) => setField("state", e.target.value)}
                  className="w-full rounded-md border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-400 focus:outline-none"
                />
                {fieldErrors.state ? (
                  <p className="mt-1 text-xs text-red-600">{fieldErrors.state}</p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="checkout-postalCode"
                  className="mb-1 block text-xs font-medium text-zinc-700"
                >
                  Postal code
                </label>
                <input
                  id="checkout-postalCode"
                  type="text"
                  value={values.postalCode}
                  onChange={(e) => setField("postalCode", e.target.value)}
                  className="w-full rounded-md border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-400 focus:outline-none"
                />
                {fieldErrors.postalCode ? (
                  <p className="mt-1 text-xs text-red-600">
                    {fieldErrors.postalCode}
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="checkout-country"
                  className="mb-1 block text-xs font-medium text-zinc-700"
                >
                  Country
                </label>
                <input
                  id="checkout-country"
                  type="text"
                  value={values.country}
                  onChange={(e) => setField("country", e.target.value)}
                  className="w-full rounded-md border border-zinc-200 px-3 py-2 text-sm focus:border-zinc-400 focus:outline-none"
                />
                {fieldErrors.country ? (
                  <p className="mt-1 text-xs text-red-600">
                    {fieldErrors.country}
                  </p>
                ) : null}
              </div>
            </div>
          </section>

          <section className="space-y-3 border-t border-zinc-200 pt-5">
            <h2 className="text-sm font-semibold text-zinc-900">
              Payment method
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-xs ${
                  values.paymentMethod === "card_placeholder"
                    ? "border-zinc-900 bg-zinc-50"
                    : "border-zinc-200"
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={values.paymentMethod === "card_placeholder"}
                  onChange={() => setField("paymentMethod", "card_placeholder")}
                  className="mt-0.5"
                />
                <span>
                  <span className="block font-medium text-zinc-900">
                    Card (placeholder)
                  </span>
                  <span className="text-zinc-500">
                    No real payment is charged in this build.
                  </span>
                </span>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-xs ${
                  values.paymentMethod === "invoice"
                    ? "border-zinc-900 bg-zinc-50"
                    : "border-zinc-200"
                }`}
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={values.paymentMethod === "invoice"}
                  onChange={() => setField("paymentMethod", "invoice")}
                  className="mt-0.5"
                />
                <span>
                  <span className="block font-medium text-zinc-900">
                    Net-30 invoice
                  </span>
                  <span className="text-zinc-500">
                    For approved business accounts.
                  </span>
                </span>
              </label>
            </div>
          </section>

          <button
            type="submit"
            disabled={orderMutation.isPending}
            className="w-full rounded-md bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-50"
          >
            {orderMutation.isPending
              ? "Placing order..."
              : `Place order · ${formatCurrency(totalCents)}`}
          </button>
        </form>

        <aside className="h-fit rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-4">
          <h2 className="text-sm font-semibold text-zinc-900">
            Items ({items.reduce((sum, i) => sum + i.quantity, 0)})
          </h2>
          <ul className="mt-3 divide-y divide-zinc-100 text-xs">
            {items.map((item) => (
              <li
                key={item.skuId}
                className="flex items-start justify-between gap-3 py-2.5"
              >
                <div>
                  <p className="font-medium text-zinc-900">{item.productName}</p>
                  <p className="text-zinc-500">
                    {item.skuLabel} × {item.quantity}
                  </p>
                </div>
                <span className="font-medium text-zinc-900">
                  {formatCurrency(item.priceCents * item.quantity)}
                </span>
              </li>
            ))}
          </ul>
          <dl className="mt-3 space-y-2 border-t border-zinc-200 pt-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-zinc-600">Subtotal</dt>
              <dd className="font-medium">{formatCurrency(subtotalCents)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-600">Shipping</dt>
              <dd className="font-medium">
                {shippingCents === 0 ? "Free" : formatCurrency(shippingCents)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-zinc-600">Tax</dt>
              <dd className="font-medium">{formatCurrency(taxCents)}</dd>
            </div>
            <div className="flex justify-between border-t border-zinc-200 pt-2 font-semibold">
              <dt>Total</dt>
              <dd>{formatCurrency(totalCents)}</dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}
