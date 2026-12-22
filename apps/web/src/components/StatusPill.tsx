export function StatusPill({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "success" | "warning" | "danger" | "info";
}) {
  const styles: Record<string, string> = {
    neutral: "bg-zinc-100 text-zinc-700 ring-zinc-200",
    success: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    warning: "bg-amber-50 text-amber-800 ring-amber-200",
    danger: "bg-red-50 text-red-700 ring-red-200",
    info: "bg-sky-50 text-sky-700 ring-sky-200",
  };

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${styles[tone]}`}
    >
      {label.replace(/_/g, " ")}
    </span>
  );
}

export function orderStatusTone(status: string) {
  switch (status) {
    case "delivered":
      return "success" as const;
    case "shipped":
      return "info" as const;
    case "packed":
      return "warning" as const;
    case "cancelled":
      return "danger" as const;
    default:
      return "neutral" as const;
  }
}

export function stockStateTone(state: string) {
  switch (state) {
    case "in_stock":
      return "success" as const;
    case "low_stock":
      return "warning" as const;
    case "out_of_stock":
      return "danger" as const;
    default:
      return "neutral" as const;
  }
}
