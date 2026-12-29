# iot-scada

[中文](./README.zh.md)

An industrial IoT & SCADA platform built as a TypeScript monorepo. Milestones 1 and 2 deliver multi-**Workspace** identity and **Role**-based access control alongside **Eclipse Mosquitto 2.x** MQTT ingestion (with Dynamic Security isolation), **TimescaleDB** time-series storage, **Gateway** / **Device** / **Tag** lifecycle management, tracked **Command** dispatch, and a direct MQTT wastewater-treatment plant simulator.

## Capabilities (M1 & M2)

- **Identity & Workspaces (M1)**: Email/password sign-up and sign-in via Better Auth, multi-**Workspace** membership with a strict single-`Owner` invariant, fixed **Roles** (`Owner`, `Editor`, `Viewer`), time-limited **Invitation** links, profile/password management, and Light/Dark/System theming.
- **MQTT Broker & Isolation (M2)**: Standalone **Eclipse Mosquitto 2.1.x** with built-in Dynamic Security Plugin enforcing bidirectional deny-by-default ACLs per **Gateway** under `iot/v1/{workspaceId}/{gatewayId}/...`, plus batched idempotent startup reconciliation against PostgreSQL.
- **Device Modeling & Telemetry (M2)**: CRUD for **Gateways**, **Devices**, and typed **Tags** (`number` / `boolean` / `string`, `ro` / `rw`, optional unit and numeric `min` / `max`); one-time plaintext MQTT password display on create/rotate; LWT-driven online/offline transitions; strict **Tag** whitelist ingestion into a **TimescaleDB** hypertable; live polling and historical range queries (`15m` / `1h` / `6h` / `24h`).
- **Command Control (M2)**: Inline controls for writable (`rw`) **Tags** with tracked state transitions (`pending` → `sent` → `succeeded` | `failed` | `timeout` after 10 seconds).
- **Wastewater Demo & Simulator (M2)**: Idempotent `城东污水处理站` seed (1 **Gateway**, 3 **Devices**, 12 **Tags**) and a lightweight TypeScript direct MQTT simulator (`pnpm sim:start`) with physical coupling and `cmd` / `cmd/ack` handling.

SCADA configuration canvases, multi-chart dashboards, alerting, and mobile clients are planned for M3–M5.

## Repository structure

```text
.
├── AGENTS.md / AGENTS.zh.md       # Project and agent rules
├── GLOSSARY.md / GLOSSARY.zh.md   # Canonical domain vocabulary
├── README.md / README.zh.md       # This quickstart guide
├── docs/
│   ├── adr/                       # Architecture Decision Records (0001–0003)
│   └── agents/                    # Issue tracker, triage, domain, and UI design agent guides
└── code/                          # pnpm workspaces monorepo
    ├── .env.example               # Local environment template
    ├── docker-compose.yml         # Local TimescaleDB (PG16) and Mosquitto 2.1 services
    ├── infra/mosquitto/           # Mosquitto 2.1 config and non-interactive entrypoint
    ├── package.json               # Root scripts (dev, build, test, db:*, sim:start, smoke:m2)
    ├── apps/
    │   ├── api/                   # Hono API, Better Auth, Drizzle ORM, broker adapter, seed, simulator
    │   └── web/                   # React + Vite + Tailwind CSS + shadcn/ui SPA
    └── packages/
        └── shared/                # Shared Zod schemas and TypeScript types
```

## Prerequisites

- Node.js >= 22.12
- pnpm 12.28.0 (for example via `corepack enable`)
- Docker with Docker Compose (for local TimescaleDB and Mosquitto containers)

## Quickstart

Run everything from `code/`:

```bash
git clone <repository-url> iot-scada
cd iot-scada/code
cp .env.example .env
pnpm install
docker compose up -d --wait
pnpm db:migrate
pnpm db:seed
pnpm dev
```

In a second terminal (from `code/`), start the wastewater-treatment plant simulator:

```bash
pnpm sim:start
```

- Web app: http://localhost:5173
- API health check: http://localhost:3000/api/health (Vite proxies `/api` to the API in development)
- API base URL: http://localhost:3000/api
- MQTT broker: `mqtt://localhost:1883`

Once `pnpm sim:start` connects, open **设备接入** (`Gateways`) in the console to see `gw_cd_main_01` online, live **Tag** values updating every 2 seconds, historical **Telemetry** charts growing, inline **Command** controls (stopping `inlet_pump_run` drops `inlet_flow` toward `0`; raising `blower_freq` raises `do_level`), and automatic offline status via LWT when the simulator exits.

To run the automated local end-to-end smoke check (migrations → idempotent seed → Mosquitto DynSec reconciliation → simulator → TimescaleDB telemetry → HTTP **Command** dispatch & coupling → LWT offline):

```bash
pnpm smoke:m2
```

## Environment variables

`code/.env.example` is the committed template. Copy it to `code/.env` and adjust values as needed; never commit real credentials or real `.env` files. The defaults match `docker-compose.yml` for local development.

| Variable                      | Example default                                             | Purpose                                                                                                                         |
| ----------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                | `postgres://postgres:postgres@localhost:5432/iot_scada`     | PostgreSQL/TimescaleDB connection string used by the API, migrations, seed, and simulator lookup.                               |
| `PORT`                        | `3000`                                                      | Port the API server listens on.                                                                                                 |
| `BETTER_AUTH_URL`             | `http://localhost:3000`                                     | API base URL used for Better Auth cookies and trusted origins.                                                                  |
| `BETTER_AUTH_SECRET`          | `iot-scada-local-development-secret-change-me` (local only) | Better Auth signing secret; replace with a long random value outside local development and required when `NODE_ENV=production`. |
| `MQTT_URL`                    | `mqtt://localhost:1883`                                     | Mosquitto MQTT broker URL used by the API and simulator.                                                                        |
| `MQTT_PUBLIC_HOST`            | `localhost`                                                 | Broker hostname displayed in generated **Gateway** connection credentials.                                                      |
| `MQTT_PUBLIC_PORT`            | `1883`                                                      | Broker port displayed in generated **Gateway** connection credentials.                                                          |
| `MOSQUITTO_DYNSEC_ADMIN_USER` | `admin`                                                     | Mosquitto Dynamic Security admin username initialized on first boot.                                                            |
| `MOSQUITTO_DYNSEC_PASSWORD`   | `iot-scada-local-dynsec-change-me` (local only)             | Mosquitto Dynamic Security admin password; replace outside local development and required when `NODE_ENV=production`.           |
| `DEMO_GATEWAY_PASSWORD`       | `DemoGatewayPass123!` (local only)                          | Deterministic local demo password shared by `db:seed`, broker reconciliation, and `pnpm sim:start`.                             |

Optional simulator overrides: `SIM_WORKSPACE_ID` (skips the one-time DB lookup when provided), `SIM_GATEWAY_ID`, `SIM_MQTT_USERNAME`, `SIM_MQTT_CLIENT_ID`, `SIM_MQTT_PASSWORD`, and `SIM_INTERVAL_MS` (default `2000`).

## Database and demo seed

Docker Compose provisions `timescale/timescaledb:2.32.3-pg16` (`TIMESCALEDB_TELEMETRY=off`, port `5432`, volume `iot_scada_pgdata`) and `eclipse-mosquitto:2.1.4-alpine` (port `1883`, volume `iot_scada_mosquitto_data`). If upgrading from an M1 `postgres:16-alpine` volume, recreate local volumes (`docker compose down -v && docker compose up -d --wait`) before running migrations.

```bash
cd code
docker compose up -d --wait   # start TimescaleDB and Mosquitto
pnpm db:migrate               # apply Drizzle migrations (including TimescaleDB hypertable)
pnpm db:seed                  # idempotently seed demo Workspace, Users, Gateway, Devices, and Tags
pnpm sim:start                # start the direct MQTT wastewater simulator
pnpm db:down                  # stop Docker Compose services
```

`pnpm db:seed` is strictly idempotent and repairs missing or drifted demo records without duplicates. It seeds `城东污水处理站` with:

**Demo Users**:

| Role     | Email                | Password       | Display name |
| -------- | -------------------- | -------------- | ------------ |
| `Owner`  | `owner@example.com`  | `DemoPass123!` | 周站长       |
| `Editor` | `editor@example.com` | `DemoPass123!` | 李工         |
| `Viewer` | `viewer@example.com` | `DemoPass123!` | 王工         |

**Demo Gateway (`gw_cd_main_01`) — 3 Devices, 12 Tags**:

| Device         | Device Key         | Tags                                                                                                                            |
| -------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `进水提升泵房` | `inlet_pump_house` | `inlet_pump_run` (`boolean`, `rw`), `inlet_flow` (`m³/h`), `sump_level` (`m`), `inlet_pump_status` (`string`)                   |
| `生化曝气池`   | `aeration_basin`   | `do_level` (`mg/L`), `water_temp` (`°C`), `ph_value` (`pH`), `blower_run` (`boolean`, `rw`), `blower_freq` (`Hz`, `rw`, `0–50`) |
| `出水监测口`   | `effluent_monitor` | `cod_mg_l` (`mg/L`, `ro`), `nh3_n_mg_l` (`mg/L`, `ro`), `effluent_total_flow` (`m³`, `ro`)                                      |

These credentials are for local development and demos only.

## Canonical MQTT contract (external DTUs / Node-RED)

Any external DTU, Node-RED flow, or industrial edge gateway can connect directly to Mosquitto using the credentials shown once when creating a **Gateway** in the console. Each **Gateway** is strictly isolated to its own topic prefix `iot/v1/{workspaceId}/{gatewayId}/...` (bidirectional deny-by-default ACLs):

| Topic suffix | Direction (from Gateway) | QoS / Retain        | JSON payload schema                                                                                      |
| ------------ | ------------------------ | ------------------- | -------------------------------------------------------------------------------------------------------- |
| `/telemetry` | `PUB`                    | QoS 1, non-retained | `{ "ts"?: "2026-01-01T00:00:00.000Z", "values": { "<tagKey>": number \| boolean \| string } }`           |
| `/status`    | `PUB` (configure LWT)    | QoS 1, **retained** | `{ "online": true }` on connect; LWT `{ "online": false }`                                               |
| `/cmd`       | `SUB`                    | QoS 1, non-retained | `{ "commandId": "cmd_...", "tagKey": "<rwTagKey>", "value": ... }`                                       |
| `/cmd/ack`   | `PUB`                    | QoS 1, non-retained | `{ "commandId": "cmd_...", "ok": true }` or `{ "commandId": "cmd_...", "ok": false, "error": "reason" }` |

Notes for external clients:

- `ts` is optional on `/telemetry`; when omitted, the API fills the server UTC timestamp.
- Only registered **Tag** keys matching their configured `dataType` (`number` / `boolean` / `string`) are persisted; unknown or mistyped entries are discarded and logged as structured warnings.
- Configure MQTT Last Will and Testament (LWT) on `/status` with `{"online": false}` and `retain: true` so abrupt disconnects flip the **Gateway** offline automatically.
- In Node-RED, use an `mqtt out` node for `/telemetry`, `/status` (retain `true`), and `/cmd/ack`, and an `mqtt in` node for `/cmd` connected to the same broker client credentials.

## Tests and checks

Make sure TimescaleDB is running before running API integration tests (CI uses `timescale/timescaledb:2.32.3-pg16`). Run from `code/`:

```bash
pnpm lint          # ESLint
pnpm format:check  # Prettier formatting check
pnpm typecheck     # strict TypeScript check for all packages
pnpm test          # shared, API (TimescaleDB + simulator), and web tests
pnpm build         # production builds for all packages
```

To also run the live Mosquitto adapter test locally, start Mosquitto and pass `MQTT_TEST_URL`, `MQTT_TEST_USER`, and `MQTT_TEST_PASSWORD` to `@iot-scada/api test tests/broker-mosquitto.test.ts`.

## Related documentation

- [code/README.md](./code/README.md) — monorepo package and command details.
- [GLOSSARY.md](./GLOSSARY.md) — canonical domain vocabulary.
- [docs/adr/0001-core-tech-stack.md](./docs/adr/0001-core-tech-stack.md) — core tech stack decision.
- [docs/adr/0002-mosquitto-mqtt-ingestion.md](./docs/adr/0002-mosquitto-mqtt-ingestion.md) — Mosquitto broker, Dynamic Security, and simulator decision.
- [docs/adr/0003-timescaledb-telemetry-storage.md](./docs/adr/0003-timescaledb-telemetry-storage.md) — TimescaleDB telemetry storage decision.
