export function formatCurrency(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

export function formatShortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(iso));
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function getToneClasses(tone: string): string {
  switch (tone) {
    case "slate":
      return "bg-slate-100 text-slate-600";
    case "stone":
      return "bg-stone-100 text-stone-600";
    case "orange":
      return "bg-orange-50 text-orange-700";
    case "amber":
      return "bg-amber-50 text-amber-700";
    case "emerald":
      return "bg-emerald-50 text-emerald-700";
    case "indigo":
      return "bg-indigo-50 text-indigo-700";
    default:
      return "bg-zinc-100 text-zinc-600";
  }
}

export function getMinPriceCents(skus: Array<{ priceCents: number }>): number {
  return skus.length > 0 ? Math.min(...skus.map((s) => s.priceCents)) : 0;
}

export function getMaxPriceCents(skus: Array<{ priceCents: number }>): number {
  return skus.length > 0 ? Math.max(...skus.map((s) => s.priceCents)) : 0;
}
