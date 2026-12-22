"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchApiHealth, fetchApiReadiness } from "@/lib/api";
import { env } from "@/lib/env";

function StatusBadge({ state }: { state: "ok" | "loading" | "error" }) {
  const styles =
    state === "ok"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
      : state === "loading"
        ? "bg-zinc-100 text-zinc-600 ring-zinc-200"
        : "bg-amber-50 text-amber-800 ring-amber-200";

  const label =
    state === "ok" ? "Online" : state === "loading" ? "Checking" : "Offline";

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${styles}`}
    >
      {label}
    </span>
  );
}

export function ServiceStatusCard() {
  const healthQuery = useQuery({
    queryKey: ["api", "health"],
    queryFn: fetchApiHealth,
  });

  const readyQuery = useQuery({
    queryKey: ["api", "ready"],
    queryFn: fetchApiReadiness,
  });

  const healthState = healthQuery.isLoading
    ? "loading"
    : healthQuery.isError
      ? "error"
      : "ok";

  const readyState = readyQuery.isLoading
    ? "loading"
    : readyQuery.isError
      ? "error"
      : "ok";

  return (
    <section
      aria-label="Service status"
      className="rounded-lg border border-zinc-200 bg-white"
    >
      <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5">
        <div>
          <h2 className="text-sm font-medium text-zinc-900">API Connectivity</h2>
          <p className="mt-0.5 font-mono text-xs text-zinc-500">{env.apiUrl}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            void healthQuery.refetch();
            void readyQuery.refetch();
          }}
          className="rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50"
        >
          Refresh
        </button>
      </div>

      <dl className="divide-y divide-zinc-100 text-sm">
        <div className="flex items-center justify-between px-5 py-3">
          <dt className="font-mono text-xs text-zinc-600">GET /health</dt>
          <dd>
            <StatusBadge state={healthState} />
          </dd>
        </div>
        <div className="flex items-center justify-between px-5 py-3">
          <dt className="font-mono text-xs text-zinc-600">GET /ready</dt>
          <dd>
            <StatusBadge state={readyState} />
          </dd>
        </div>
      </dl>

      {(healthQuery.isError || readyQuery.isError) && (
        <p className="border-t border-zinc-100 px-5 py-3 text-xs text-zinc-500">
          Start the API with <code className="font-mono">npm run dev:api</code>{" "}
          to verify live connectivity.
        </p>
      )}
    </section>
  );
}
