# iot-scada Monorepo

[中文](./README.zh.md)

Application workspace for iot-scada. All application source, package manifests, and build configuration live in this directory.

## Packages

- `apps/web` — React + Vite + Tailwind CSS + shadcn/ui SPA.
- `apps/api` — Hono Node.js API with Drizzle ORM, PostgreSQL, and Zod validation.
- `packages/shared` — Shared Zod schemas and TypeScript types.

## Prerequisites

- Node.js >= 22.12
- pnpm 12.28.0
- Docker (for local PostgreSQL via Docker Compose)

## Local development

```bash
cd code
cp .env.example .env
pnpm install
pnpm db:up
pnpm db:migrate
pnpm dev
```

- Web app: http://localhost:5173
- API health check: http://localhost:3000/api/health (proxied at `/api` by Vite in development)

## Common commands

Run from `code/`:

| Command                             | Description                                      |
| ----------------------------------- | ------------------------------------------------ |
| `pnpm dev`                          | Start API and web dev servers                    |
| `pnpm build`                        | Production build for all packages                |
| `pnpm lint`                         | ESLint check                                     |
| `pnpm format` / `pnpm format:check` | Write / verify Prettier formatting               |
| `pnpm typecheck`                    | Strict TypeScript check for all packages         |
| `pnpm test`                         | Run shared, API (real PostgreSQL), and web tests |
| `pnpm db:up` / `pnpm db:down`       | Start / stop local PostgreSQL                    |
| `pnpm db:generate`                  | Generate Drizzle migrations from schema changes  |
| `pnpm db:migrate`                   | Apply Drizzle migrations to the database         |

Copy `.env.example` to `.env` when overriding defaults. Never commit real credentials.
