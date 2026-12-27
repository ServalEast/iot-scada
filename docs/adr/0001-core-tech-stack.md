# 0001. Core TypeScript Monorepo & Application Tech Stack

[中文](./0001-core-tech-stack.zh.md)

All application source code lives in a `pnpm workspaces` monorepo under `code/` (`apps/web`, `apps/api`, `packages/shared`) using **React + Vite + Tailwind CSS + shadcn/ui** for the web client, **Hono + Zod** (with Hono RPC and OpenAPI) on Node.js for the API server, **PostgreSQL + Drizzle ORM** for persistence, and **Better Auth** (with its `organization` plugin) for authentication and workspace RBAC. We intentionally omit Turborepo in M1 because three small packages run quickly with native `pnpm -r` scripts and Turborepo can be layered on later without restructuring.

## Considered Options

- **Next.js (Web)**: Rejected because an interactive SCADA editor and real-time dashboard are client-heavy applications that do not benefit from SSR, while a Vite SPA builds to portable static assets with simpler hosting.
- **NestJS / Express (API)**: NestJS adds heavy decorator/DI boilerplate for a lean monorepo; Express lacks first-class TypeScript contract inference. Hono provides end-to-end typed RPC (`hc`) and Zod-based OpenAPI generation with minimal runtime overhead.
- **Prisma (ORM)**: Rejected in favor of Drizzle ORM because Drizzle stays close to raw SQL (important for future time-series queries and PostgreSQL partitioning) without a heavy query-engine binary.
- **Auth.js / Custom Auth**: Better Auth ships maintained, first-party multi-workspace (`organization`), invitation, RBAC, and Expo mobile plugins on top of Drizzle, avoiding custom auth boilerplate.
- **Ant Design (UI)**: Offers heavier out-of-the-box enterprise widgets, but `shadcn/ui` gives direct source ownership over Tailwind components and cleaner dark-mode customization for industrial dashboards.

## Consequences

- Frontend and future mobile clients (`apps/mobile` via Expo) share Zod schemas and typed Hono RPC contracts from `packages/shared`.
- `shadcn/ui` does not ship a built-in complex tree view; hierarchical device/asset trees in later milestones will adopt a dedicated headless tree library styled with Tailwind.
- Every `Workspace` enforces a single-`Owner` invariant alongside fixed `Editor` and `Viewer` roles in application/auth rules, avoiding ambiguous multi-owner ownership conflicts.
