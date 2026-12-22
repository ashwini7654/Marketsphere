# `apps/web`

Next.js App Router frontend for MarketSphere (TypeScript, Tailwind CSS, TanStack Query).

## Commands

Run from repository root:

```bash
npm run dev:web
npm run build:web
npm run typecheck --workspace=apps/web
```

## Structure

- `src/app/` — App Router layout, global styles, and initial page shell.
- `src/components/` — Reusable UI components (`ServiceStatusCard`).
- `src/lib/` — Environment config and typed REST API helper.
- `src/providers/` — `QueryProvider` (TanStack Query).
