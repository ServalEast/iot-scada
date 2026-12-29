# iot-scada

[中文](./README.zh.md)

An industrial IoT & SCADA platform built as a TypeScript monorepo. Milestone 1 (M1) delivers the identity, **Workspace** management, and local development foundation: email/password authentication, multi-**Workspace** membership with fixed **Roles** (`Owner`, `Editor`, `Viewer`), time-limited **Invitation** links, profile/theme preferences, Docker Compose PostgreSQL, an idempotent demo seed, and a Simplified Chinese web UI.

## Milestone 1 capabilities

- Email + password sign-up and sign-in via Better Auth, with automatic default **Workspace** provisioning and the new **User** as sole `Owner`.
- Multiple **Workspaces** per **User** with a sidebar switcher, workspace creation, and a strict single-`Owner` invariant per **Workspace**.
- Fixed three-tier **Role** model (`Owner`, `Editor`, `Viewer`) enforced across API and UI.
- Shareable, time-limited **Invitations** with a pre-assigned `Editor` or `Viewer` **Role**, plus copy, revoke, and acceptance pages.
- **Workspace** settings: rename, explicit ownership transfer (previous `Owner` becomes `Editor`), and deletion with confirmation.
- **User** profile management: display name, Light/Dark/System theme preference, and password change.
- Simplified Chinese UI with Light/Dark/System theming.
- Idempotent demo seed for the `城东污水处理站` sample **Workspace** and its three demo **Users**.

Devices, MQTT ingestion, time-series telemetry, SCADA canvases, dashboards, and alerting are planned for later milestones and are not part of M1.

## Repository structure

```text
.
├── AGENTS.md / AGENTS.zh.md       # Project and agent rules
├── GLOSSARY.md / GLOSSARY.zh.md   # Canonical domain vocabulary
├── README.md / README.zh.md       # This quickstart guide
├── docs/
│   ├── adr/                       # Architecture Decision Records
│   └── agents/                    # Issue tracker, triage, domain, and UI design agent guides
└── code/                          # pnpm workspaces monorepo
    ├── .env.example               # Local environment template
    ├── docker-compose.yml         # Local TimescaleDB (PG16) and Mosquitto 2.1 services
    ├── infra/mosquitto/           # Mosquitto 2.1 config and non-interactive entrypoint
    ├── package.json               # Root scripts (dev, build, test, db:*)
    ├── apps/
    │   ├── api/                   # Hono API, Better Auth, Drizzle ORM, migrations, seed
    │   └── web/                   # React + Vite + Tailwind CSS + shadcn/ui SPA
    └── packages/
        └── shared/                # Shared Zod schemas and TypeScript types
```

## Prerequisites

- Node.js >= 22.12
- pnpm 12.28.0 (for example via `corepack enable`)
- Docker with Docker Compose (for the local PostgreSQL container)

## Quickstart

Run everything from `code/`:

```bash
git clone <repository-url> iot-scada
cd iot-scada/code
cp .env.example .env
pnpm install
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

After the initial setup, the full local stack starts with:

```bash
pnpm db:up && pnpm db:migrate && pnpm db:seed && pnpm dev
```

- Web app: http://localhost:5173
- API health check: http://localhost:3000/api/health (Vite proxies `/api` to the API in development)
- API base URL: http://localhost:3000/api

`pnpm db:up` starts PostgreSQL with Docker Compose and waits for its health check. `pnpm db:migrate` applies the Drizzle migrations. `pnpm db:seed` creates or repairs the sample **Workspace** and demo accounts. `pnpm dev` starts the API and web dev servers together.

## Environment variables

`code/.env.example` is the committed template. Copy it to `code/.env` and adjust values as needed; never commit real credentials or real `.env` files. The defaults match `docker-compose.yml` for local development.

| Variable             | Example default                                             | Purpose                                                                                                                         |
| -------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`       | `postgres://postgres:postgres@localhost:5432/iot_scada`     | PostgreSQL connection string used by the API, migrations, and seed.                                                             |
| `PORT`               | `3000`                                                      | Port the API server listens on.                                                                                                 |
| `BETTER_AUTH_URL`    | `http://localhost:3000`                                     | API base URL used for Better Auth cookies and trusted origins.                                                                  |
| `BETTER_AUTH_SECRET`          | `iot-scada-local-development-secret-change-me` (local only) | Better Auth signing secret; replace with a long random value outside local development and required when `NODE_ENV=production`. |
| `MQTT_URL`                    | `mqtt://localhost:1883`                                     | Mosquitto MQTT broker URL used by the API.                                                                                      |
| `MOSQUITTO_DYNSEC_ADMIN_USER` | `admin`                                                     | Mosquitto Dynamic Security admin username initialized on first boot.                                                            |
| `MOSQUITTO_DYNSEC_PASSWORD`   | `iot-scada-local-dynsec-change-me` (local only)             | Mosquitto Dynamic Security admin password; replace outside local development and required when `NODE_ENV=production`.           |

## Database and demo seed

Local PostgreSQL with TimescaleDB is provided by Docker Compose (`timescale/timescaledb:2.32.3-pg16`, `TIMESCALEDB_TELEMETRY=off`, port `5432`, database `iot_scada`, persistent volume `iot_scada_pgdata`), alongside Eclipse Mosquitto (`eclipse-mosquitto:2.1.4-alpine`, port `1883`, volume `iot_scada_mosquitto_data`). If upgrading from an existing M1 `postgres:16-alpine` volume, either recreate it (`docker compose down -v && docker compose up -d --wait`) or start PostgreSQL with `-c shared_preload_libraries=timescaledb -c timescaledb.telemetry_level=off` before running migrations.

```bash
cd code
pnpm db:up        # start local PostgreSQL
pnpm db:migrate   # apply Drizzle migrations
pnpm db:seed      # create/repair the demo Workspace and accounts
pnpm db:down      # stop local PostgreSQL
```

`pnpm db:migrate` can be re-run safely. `pnpm db:generate` generates a new Drizzle migration after schema changes.

`pnpm db:seed` is strictly idempotent: running it repeatedly produces no duplicates or errors and repairs missing or drifted demo records (**Workspace** name, **Member** **Roles**, credential accounts, and the demo password). It seeds one sample **Workspace** named `城东污水处理站` with exactly three demo **Members**:

| Role     | Email                | Password       | Display name |
| -------- | -------------------- | -------------- | ------------ |
| `Owner`  | `owner@example.com`  | `DemoPass123!` | 周站长       |
| `Editor` | `editor@example.com` | `DemoPass123!` | 李工         |
| `Viewer` | `viewer@example.com` | `DemoPass123!` | 王工         |

The demo **Users** are created with Better Auth's real email/password flow, so these credentials sign in through `/api/auth/sign-in/email` and each account gets its expected **Role** in `城东污水处理站`. Signing in activates the sample **Workspace** deterministically. These credentials are for local development and demos only.

## Tests and checks

Make sure PostgreSQL is running (`pnpm db:up`) before running tests; the API integration tests connect to real PostgreSQL and apply migrations themselves. Run from `code/`:

```bash
pnpm lint          # ESLint
pnpm format:check  # Prettier formatting check
pnpm typecheck     # strict TypeScript check for all packages
pnpm test          # shared, API (real PostgreSQL), and web tests
pnpm build         # production builds for all packages
```

Use `pnpm format` to apply Prettier formatting.

## API overview (M1)

- `GET /api/health` — API and database health.
- `/api/auth/*` — Better Auth email/password and session endpoints (`sign-up/email`, `sign-in/email`, `sign-out`, `get-session`, organization plugin endpoints).
- `GET /api/me`, `PATCH /api/me`, `POST /api/me/password` — current **User**, active **Workspace** with **Role**, profile update, and password change.
- `/api/workspaces` — list, create, activate, rename, transfer ownership, and delete **Workspaces**.
- `/api/workspaces/:id/members` — list, update **Roles**, remove **Members**, and leave a **Workspace**.
- `/api/workspaces/:id/invitations`, `/api/invitations/:token` — create, list, revoke, inspect, and accept **Invitations**.

## Related documentation

- [code/README.md](./code/README.md) — monorepo package and command details.
- [GLOSSARY.md](./GLOSSARY.md) — canonical domain vocabulary.
- [docs/adr/0001-core-tech-stack.md](./docs/adr/0001-core-tech-stack.md) — core tech stack decision.
