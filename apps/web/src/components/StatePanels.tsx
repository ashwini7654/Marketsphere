"use client";

import type { ReactNode } from "react";
import { AlertCircle, PackageOpen } from "lucide-react";

export function LoadingRows({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3" role="status" aria-label="Loading">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="h-14 animate-pulse rounded-lg border border-zinc-200 bg-zinc-100/80"
        />
      ))}
    </div>
  );
}

export function LoadingGrid({ count = 8 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      role="status"
      aria-label="Loading products"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xs"
        >
          <div className="aspect-[4/3] animate-pulse bg-zinc-100" />
          <div className="space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="h-3 w-1/3 animate-pulse rounded bg-zinc-100" />
              <div className="h-3 w-10 animate-pulse rounded bg-zinc-100" />
            </div>
            <div className="h-4 w-4/5 animate-pulse rounded bg-zinc-100" />
            <div className="h-3 w-full animate-pulse rounded bg-zinc-100" />
            <div className="flex items-center justify-between pt-2">
              <div className="h-5 w-20 animate-pulse rounded bg-zinc-100" />
              <div className="h-5 w-16 animate-pulse rounded-full bg-zinc-100" />
            </div>
            <div className="h-9 w-full animate-pulse rounded-lg bg-zinc-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-white px-6 py-12 text-center">
      <PackageOpen className="h-8 w-8 text-zinc-400" aria-hidden="true" />
      <h3 className="mt-3 text-sm font-medium text-zinc-900">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-zinc-500">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "Unable to load data",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start justify-between gap-4 rounded-lg border border-red-200 bg-red-50/70 p-4 sm:flex-row sm:items-center"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
        <div>
          <h3 className="text-sm font-medium text-red-900">{title}</h3>
          <p className="mt-0.5 text-sm text-red-700">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-800 transition-colors hover:bg-red-50"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}
