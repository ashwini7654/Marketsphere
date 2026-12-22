import { ServiceStatusCard } from "@/components/ServiceStatusCard";

const modules = [
  { name: "Vendors", path: "apps/api/src/modules/vendors", status: "Scaffold" },
  { name: "Catalog", path: "apps/api/src/modules/catalog", status: "Scaffold" },
  { name: "Inventory", path: "apps/api/src/modules/inventory", status: "Scaffold" },
  { name: "Orders", path: "apps/api/src/modules/orders", status: "Scaffold" },
  {
    name: "Pricing & Feeds",
    path: "services/pricing-feed",
    status: "Scaffold",
  },
] as const;

export default function HomePage() {
  return (
    <div className="min-h-screen">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-6">
          <span className="text-sm font-semibold tracking-tight text-zinc-900">
            MarketSphere
          </span>
          <span className="font-mono text-xs text-zinc-500">v0.1.0</span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-8 px-6 py-10">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Platform Workspace
          </h1>
          <p className="mt-1.5 text-sm text-zinc-600">
            Multi-vendor commerce, inventory, and order platform.
          </p>
        </div>

        <ServiceStatusCard />

        <section aria-label="Service boundaries">
          <h2 className="mb-3 text-sm font-medium text-zinc-900">
            Domain Boundaries
          </h2>
          <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Module</th>
                  <th className="px-5 py-2.5 font-medium">Location</th>
                  <th className="px-5 py-2.5 font-medium text-right">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {modules.map((mod) => (
                  <tr key={mod.name}>
                    <td className="px-5 py-3 font-medium text-zinc-900">
                      {mod.name}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-zinc-500">
                      {mod.path}
                    </td>
                    <td className="px-5 py-3 text-right text-xs text-zinc-500">
                      {mod.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
