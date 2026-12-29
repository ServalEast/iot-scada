# iot-scada Monorepo

[中文](./README.zh.md)

Application workspace for iot-scada. All application source, package manifests, and build configuration live in this directory.

## Packages

- `apps/web` — React + Vite + Tailwind CSS + shadcn/ui SPA.
- `apps/api` — Hono Node.js API with Drizzle ORM, TimescaleDB, Mosquitto MQTT integration, and Zod validation.
- `packages/shared` — Shared Zod schemas and TypeScript types.

## Prerequisites

- Node.js >= 22.12
- pnpm 12.28.0
- Docker (for local TimescaleDB and Mosquitto via Docker Compose)

## Local development

```bash
cd code
cp .env.example .env
pnpm install
docker compose up -d --wait
pnpm db:migrate
pnpm db:seed
pnpm dev
```

In a second terminal (from `code/`), launch the direct MQTT wastewater-treatment plant simulator:

```bash
pnpm sim:start
```

To verify the full M2 stack (TimescaleDB + Mosquitto + reconciliation + simulator + commands + LWT offline):

```bash
pnpm smoke:m2
```

- Web app: http://localhost:5173
- API health check: http://localhost:3000/api/health (proxied at `/api` by Vite in development)
- Auth endpoints: `/api/auth/*` (Better Auth email/password + organization plugin); `GET /api/me` returns the signed-in User and active Workspace, or `401` when unauthenticated.

`.env.example` includes `BETTER_AUTH_URL` (API base URL used for cookies and trusted origins), `BETTER_AUTH_SECRET`, and Mosquitto Dynamic Security / MQTT settings (`MQTT_URL`, `MQTT_PUBLIC_HOST`, `MQTT_PUBLIC_PORT`, `MOSQUITTO_DYNSEC_ADMIN_USER`, `MOSQUITTO_DYNSEC_PASSWORD`, `DEMO_GATEWAY_PASSWORD`). The example secrets are for local development only; set strong secrets in any shared, staging, or production environment (required when `NODE_ENV=production`).

## Infrastructure images & upgrading existing PostgreSQL volumes

`docker-compose.yml` pins `timescale/timescaledb:2.32.3-pg16` (`TIMESCALEDB_TELEMETRY=off`) and `eclipse-mosquitto:2.1.4-alpine` (with built-in Dynamic Security storing `/mosquitto/data/dynamic-security.json` across restarts).

When upgrading from an existing M1 `postgres:16-alpine` volume (`iot_scada_pgdata`), the image bootstrap scripts do not run against non-empty data directories. Either recreate the volume (recommended for local development):

```bash
cd code
docker compose down -v
docker compose up -d --wait
pnpm db:migrate && pnpm db:seed
```

or pass `-c shared_preload_libraries=timescaledb -c timescaledb.telemetry_level=off` to PostgreSQL before running `pnpm db:migrate`.

## Demo seed

`pnpm db:seed` is idempotent and prepares the `城东污水处理站` sample Workspace with three demo Members (`Owner`, `Editor`, `Viewer`) and the demo Gateway (`gw_cd_main_01`, 3 Devices, 12 Tags) for `pnpm sim:start`:

| Role     | Email                | Password       | Display name |
| -------- | -------------------- | -------------- | ------------ |
| `Owner`  | `owner@example.com`  | `DemoPass123!` | 周站长       |
| `Editor` | `editor@example.com` | `DemoPass123!` | 李工         |
| `Viewer` | `viewer@example.com` | `DemoPass123!` | 王工         |

See the [root README](../README.md) for the full quickstart, environment variables, and demo account details.

## Common commands

Run from `code/`:

| Command                             | Description                                                         |
| ----------------------------------- | ------------------------------------------------------------------- |
| `pnpm dev`                          | Start API and web dev servers                                       |
| `pnpm build`                        | Production build for all packages                                   |
| `pnpm lint`                         | ESLint check                                                        |
| `pnpm format` / `pnpm format:check` | Write / verify Prettier formatting                                  |
| `pnpm typecheck`                    | Strict TypeScript check for all packages                            |
| `pnpm test`                         | Run shared, API (real TimescaleDB), and web tests                   |
| `pnpm db:up` / `pnpm db:down`       | Start / stop local TimescaleDB (PostgreSQL)                         |
| `pnpm db:generate`                  | Generate Drizzle migrations from schema changes                     |
| `pnpm db:migrate`                   | Apply Drizzle migrations to the database                            |
| `pnpm db:seed`                      | Idempotently seed demo Workspace, Users, Gateway, Devices, and Tags |
| `pnpm sim:start`                    | Start the direct MQTT wastewater-treatment plant simulator          |
| `pnpm smoke:m2`                     | Run the local M2 end-to-end smoke check against TimescaleDB + MQTT  |

Copy `.env.example` to `.env` when overriding defaults. Never commit real credentials.
