# M2 Ingestion Integration Research: Mosquitto, Broker Selection, and TimescaleDB

[中文](./m2-ingestion-integration.zh.md)

## 1. Overview & Scope

This research note captures primary-source findings supporting [ADR-0002](../adr/0002-mosquitto-mqtt-ingestion.md) and [ADR-0003](../adr/0003-timescaledb-telemetry-storage.md) prior to finalizing the M2 data model, Penpot UI designs, and implementation spec:

1. **Eclipse Mosquitto 2.x & Dynamic Security Plugin** (Docker image, `mosquitto.conf`, headless initialization, `$CONTROL/dynamic-security/v1` JSON contract, ACL semantics, disconnect behavior, and reconciliation).
2. **Broker & Edge Gateway Selection Summary** (primary-source findings from evaluating EMQX 5.x/6.0 and `emqx/neuron` that informed ADR-0002).
3. **TimescaleDB + Drizzle ORM Migration Patterns** (aligned with repository dependencies `drizzle-orm@0.45.4`, `drizzle-kit@0.31.11`, `pg@8.23.1`, and PostgreSQL 16).

> **Verification note**: Findings are compiled from official vendor documentation, GitHub repositories, Docker Hub pages, and local installed `node_modules` source (`drizzle-orm@0.45.4`, `drizzle-kit@0.31.11`). Items requiring confirmation against a pulled container (exact latest patch tags, exact error strings, and nested response keys) are explicitly flagged as **verify against target container**.

---

## 2. Eclipse Mosquitto 2.x & Dynamic Security Plugin

### 2.1 Official Docker Image (`eclipse-mosquitto`)

- **License**: Dual-licensed under **`EPL-2.0 OR EDL-1.0`** (`EPL-2.0 OR BSD-3-Clause`).
- **Release lines**:
  - `2.1.x` (current `2` / `latest` line; e.g., `2.1.0` Jan 2026, `2.1.3`/`2.1.4` Nov 2026 — `2.1.4` fixes a legacy `sha512` regression introduced in `2.1.3`).
  - `2.0.x` (maintenance line; e.g., `2.0.22`, `2.0.23` Nov 2026, also offers `-openssl` variants for TLS-PSK).
- **Base OS & footprint**: Standard tags are Alpine Linux (~3–13 MB compressed depending on arch and variant).
- **User, directories & permissions**:
  - Runs as `mosquitto` user/group (`UID:GID 1883:1883`); exposes port `1883`.
  - Default paths: `/mosquitto/config/mosquitto.conf`, `/mosquitto/data`, `/mosquitto/log`.
  - **Entrypoint permission trap**: Official `docker-entrypoint.sh` only runs `chown -R ${PUID}:${PGID} /mosquitto/data` when started as root—it does **not** fix ownership of `/mosquitto/config` or `/mosquitto/log`. Always place `dynamic-security.json` inside **`/mosquitto/data/dynamic-security.json`** so `$CONTROL` writes remain writable across host mounts.
- **Built-in tooling verified**: The official Alpine image includes **`/usr/lib/mosquitto_dynamic_security.so`** and **`/usr/bin/mosquitto_ctrl`**.

### 2.2 `mosquitto.conf` Setup

Starting with Mosquitto 2.0, listeners bind to loopback only unless an address is specified; always bind `0.0.0.0` inside containers.

**Mosquitto 2.1.x (recommended — avoids deprecated `per_listener_settings`)**:

```conf
plugin_load dynsec /usr/lib/mosquitto_dynamic_security.so
plugin_opt_config_file /mosquitto/data/dynamic-security.json

listener 1883 0.0.0.0
plugin_use dynsec
allow_anonymous false

persistence true
persistence_location /mosquitto/data/

log_dest stdout
```

*(On `2.0.x`, replace `plugin_load`/`plugin_use` with `per_listener_settings false` and `plugin /usr/lib/mosquitto_dynamic_security.so` placed before `listener 1883 0.0.0.0`. Note that `2.1.0` deprecated `per_listener_settings`, `acl_file`, and `password_file`, and lowered default `max_packet_size` from 256 MB to `2000000` bytes.)*

### 2.3 Non-Interactive First-Boot Initialization

- **Mosquitto 2.1.x native bootstrap** (not available in `2.0.x`):
  - When `/mosquitto/data/dynamic-security.json` does not exist yet, the plugin auto-creates it using either **`MOSQUITTO_DYNSEC_PASSWORD`** (env var) or **`plugin_opt_password_init_file <path>`** (single-line file, safe to delete after init). If neither is set, it generates a random password and writes it to `dynamic-security.json.pw`.
- **Portable entrypoint script** (works on both `2.0.x` and `2.1.x`):

```sh
#!/bin/ash
set -e

PUID="${PUID:-mosquitto}"
PGID="${PGID:-mosquitto}"
DYNSEC_FILE="/mosquitto/data/dynamic-security.json"
ADMIN_USER="${MOSQUITTO_DYNSEC_ADMIN_USER:-admin}"

mkdir -p /mosquitto/data /mosquitto/log

if [ ! -f "$DYNSEC_FILE" ]; then
  if [ -z "${MOSQUITTO_DYNSEC_PASSWORD:-}" ]; then
    echo "ERROR: MOSQUITTO_DYNSEC_PASSWORD must be set on first boot" >&2
    exit 1
  fi
  /usr/bin/mosquitto_ctrl dynsec init "$DYNSEC_FILE" "$ADMIN_USER" "$MOSQUITTO_DYNSEC_PASSWORD"
  chmod 600 "$DYNSEC_FILE"
fi

if [ "$(id -u)" = "0" ]; then
  chown -R "${PUID}:${PGID}" /mosquitto/data /mosquitto/log
fi

exec "$@"
```

*(Never overwrite an existing `dynamic-security.json` on restart. Note: piping passwords via stdin into `mosquitto_ctrl dynsec init` was not confirmed against termios handling; pass via env-backed arg inside the entrypoint or use `2.1.x` native bootstrap.)*

### 2.4 `$CONTROL/dynamic-security/v1` JSON Contract

- **Request topic**: `$CONTROL/dynamic-security/v1`
- **Response topic**: `$CONTROL/dynamic-security/v1/response`
- **Envelope**: Request carries `{ "commands": [ { "command": "...", "correlationData": "..." } ] }`; response returns `{ "responses": [ { "command": "...", "data"?: {...}, "error"?: "...", "correlationData"?: "..." } ] }` (`correlationData` is echoed only when supplied; `error` appears only on failure).

| Command | Required fields | Notable optional fields |
| --- | --- | --- |
| `createClient` | `username`, `password` | `clientid`, `textname`, `textdescription`, `groups`, `roles` (`[{ "rolename", "priority"? }]`) |
| `modifyClient` | `username` | `clientid`, `password`, `textname`, `textdescription`, `groups`, `roles` |
| `setClientPassword` | `username`, `password` | `correlationData` |
| `deleteClient` | `username` | `correlationData` |
| `disableClient` | `username` | `correlationData` |
| `enableClient` | `username` | `correlationData` |
| `createRole` | `rolename` | `textname`, `textdescription`, `acls` (`[{ "acltype", "topic", "priority", "allow" }]`) |
| `addRoleACL` | `rolename`, `acltype`, `topic`, `allow` (`boolean`) | `priority` (default `-1`, max `100000`) |
| `deleteRole` | `rolename` | `correlationData` |
| `addClientRole` | `username`, `rolename` | `priority` (default `-1`) |
| `listClients` | none | `verbose`, `count` (`-1` for all), `offset` |
| `listRoles` | none | `verbose`, `count` (`-1` for all), `offset` |

### 2.5 `acltype` Values, Topic Isolation & Default Access

All six `acltype` values:
1. `publishClientSend`: client publishing to a topic (supports wildcards and `%u` / `%c`).
2. `publishClientReceive`: broker delivering a topic to the client (supports wildcards and `%u` / `%c`).
3. `subscribeLiteral`: exact literal match on the subscription filter (wildcards in rule are not expanded).
4. `subscribePattern`: wildcard match (`+`, `#`) on subscription filters, supports `%u` / `%c`.
5. `unsubscribeLiteral`: exact literal match on unsubscribe filter.
6. `unsubscribePattern`: wildcard match on unsubscribe filter, supports `%u` / `%c`.

`priority` evaluates **highest numeric value first** (default `-1`, max `100000`).

**Default ACL pitfall (`setDefaultACLAccess`)**: When no explicit rule matches, Mosquitto defaults `publishClientSend = false`, `subscribe = false`, **`publishClientReceive = true`**, and `unsubscribe = true`. For strict bidirectional tenant isolation, explicitly deny `publishClientReceive` globally on initialization:

```json
{
  "commands": [
    {
      "command": "setDefaultACLAccess",
      "acls": [
        { "acltype": "publishClientSend", "allow": false },
        { "acltype": "publishClientReceive", "allow": false },
        { "acltype": "subscribe", "allow": false },
        { "acltype": "unsubscribe", "allow": true }
      ]
    }
  ]
}
```

**Example per-`Gateway` role ACL** (for `workspace = ws1`, `gateway = g1`):

```json
{
  "commands": [
    {
      "command": "createRole",
      "rolename": "role-gw-ws1-g1",
      "acls": [
        { "acltype": "publishClientSend",    "topic": "iot/v1/ws1/g1/telemetry", "priority": 1, "allow": true },
        { "acltype": "publishClientSend",    "topic": "iot/v1/ws1/g1/status",    "priority": 1, "allow": true },
        { "acltype": "subscribeLiteral",     "topic": "iot/v1/ws1/g1/cmd",       "priority": 1, "allow": true },
        { "acltype": "publishClientReceive", "topic": "iot/v1/ws1/g1/cmd",       "priority": 1, "allow": true },
        { "acltype": "publishClientSend",    "topic": "iot/v1/ws1/g1/cmd/ack",   "priority": 1, "allow": true }
      ]
    }
  ]
}
```

### 2.6 Disconnect Behavior & Startup Reconciliation

- **`disableClient` / `deleteClient` / `setClientPassword` / ACL mutations**: All actively disconnect matching connected clients (MQTT 5 Reason Code `152` `Administrative action` for ACL changes).
- **2.1.0 fix (Issue #2474)**: Earlier `2.0.x` builds disconnected clients synchronously inside the command handler (risking dropping QoS 1 `PUBACK` before delivery); `2.1.0` defers disconnection to the next network loop iteration.
- **Reconciliation pattern**:
  1. On API startup / broker reconnect, subscribe to `$CONTROL/dynamic-security/v1/response` and correlate replies via `correlationData`.
  2. Query `listRoles` and `listClients` (`count: -1`), diff against PostgreSQL `gateway` records, and batch missing/drifted mutations into a single `commands` array message (Dynamic Security synchronously rewrites `dynamic-security.json` on each message, so batching avoids unnecessary disk churn).
  3. Duplicate creates return errors (`"Client already exists"` / `"Role already exists"`) rather than overwriting.

**Verify against target container**: Exact latest `2.1.x` tag and image size; exact `data` object keys of `listClients` / `listRoles` (including `2.1.0` connection-status fields); exact error strings on duplicate creates; `modifyClient` partial-update semantics; and disconnect behavior across multiple concurrent sessions sharing one `username`.

---

## 3. Broker & Edge Gateway Selection Summary (Why ADR-0002 Chose Mosquitto)

Primary-source findings collected earlier for **EMQX** and **`emqx/neuron`** explain why ADR-0002 shifted to Eclipse Mosquitto + a direct MQTT simulator:

- **EMQX Broker (`emqx/emqx`)**:
  - `library/emqx` was deprecated starting in `5.9.0`; `emqx/emqx` is the sole official repo.
  - **EMQX 5.8** (last pure Apache 2.0 release) reached **EOL on February 28, 2026**.
  - **EMQX 5.9+ / 6.0+** merged OSS and Enterprise into a **BSL 1.1** distribution (single-node free use granted with SaaS/embedding restrictions; multi-node clustering requires a commercial license; converts to Apache 2.0 after 4 years).
  - `6.0` changed `authorization.no_match` default from `allow` to `deny` and checks LWT AuthZ at disconnect time.
  - Direct PostgreSQL AuthN/AuthZ uses `backend = postgresql` (AuthN) vs `type = postgresql` (AuthZ) and cannot split a single `username` into `{workspaceId}`/`{gatewayId}` via Topic placeholders (requiring an explicit `mqtt_acl` table or SQL `VIEW`).
- **Open-source `emqx/neuron`**:
  - Product consolidation rebranded commercial **NeuronEX** as **EMQX Neuron** (port `8085`, proxying `/api/neuron` → `127.0.0.1:7000/api/v2`), whereas open-source `emqx/neuron` 2.x serves `/api/v2/*` on port `7000`.
  - While `plugins/modbus` and `plugins/mqtt` remain LGPLv3, official docs mix references to **30-tag** (v2.4.4+ embedded trial) and **100-tag** (unified EMQX Neuron permanent free tier) caps, plus minor payload key discrepancies in batch writes (`"tag"` vs `"name"`).
  - For demonstrating an IoT & SCADA platform, introducing a virtual Modbus PLC plus an external gateway container adds avoidable setup, config, and version-drift overhead when external gateways can simply conform to the documented MQTT JSON contract directly.

---

## 4. TimescaleDB + Drizzle ORM Migration Patterns

### 4.1 Image Selection & Docker Volume Compatibility

| Criteria | `postgres:16-alpine` (current) | `timescale/timescaledb:latest-pg16` | `timescale/timescaledb:2.x.x-pg16` (recommended) | `timescale/timescaledb-ha:pg16` |
| --- | --- | --- | --- | --- |
| **Base OS** | Alpine | Alpine | Alpine | Ubuntu |
| **Compressed size (ref.)** | ~110–119 MB | ~629 MB | Same as `latest-pg16` | ~823–872 MB |
| **Architectures** | `amd64`, `arm64` | `amd64`, `arm64` | `amd64`, `arm64` | `amd64`, `arm64` |
| **`PGDATA`** | `/var/lib/postgresql/data` | `/var/lib/postgresql/data` | `/var/lib/postgresql/data` | `/home/postgres/pgdata/data` (UID `1000`) |
| **Extras** | Standard PG16 | PG16 + `timescaledb` + `timescaledb-tune` | Same as `latest-pg16` | Adds Toolkit, PostGIS, Patroni, pgBackRest |
| **License** | PostgreSQL | Apache-2.0 core + **TSL** (compression, continuous aggregates, auto retention) | Same | Same |

- **Recommendation**: Pin a concrete `timescale/timescaledb:2.x.x-pg16` tag (avoid `latest-pg16` to prevent unannounced minor upgrades across dev/CI; avoid `timescaledb-ha:pg16` due to incompatible `PGDATA`, UID `1000`, and unnecessary size).
- **License note for M3**: Core hypertables are Apache-2.0; M3 features like compression (columnstore), continuous aggregates, and automated retention policies fall under the Timescale License (TSL, allows self-hosting/internal use, forbids offering managed DBaaS).
- **Existing Docker volume gotcha**: Image entrypoint scripts (`000_install_timescaledb.sh`, `001_timescaledb_tune.sh`) only run when the data volume is empty. Switching from `postgres:16-alpine` against an **existing** volume without `shared_preload_libraries = 'timescaledb'` fails on `CREATE EXTENSION timescaledb`.
  - **Recommended (dev/CI)**: Recreate the volume (`docker compose down -v && docker compose up -d`), set `TIMESCALEDB_TELEMETRY: 'off'`, and re-run migrate + seed.
  - **If preserving an existing volume**: Add `command: ['postgres', '-c', 'shared_preload_libraries=timescaledb', '-c', 'timescaledb.telemetry_level=off']` to `db` in `code/docker-compose.yml` before running `CREATE EXTENSION IF NOT EXISTS timescaledb;`.

### 4.2 Hypertable Constraints (`create_hypertable`)

- **Modern API (v2.13+)**: Use `by_range('ts', INTERVAL '7 days')` (default chunk interval is 7 days; adjust as needed for ingest rate), `create_default_indexes => FALSE`, and `if_not_exists => TRUE`. Pass `migrate_data => TRUE` only when converting a non-empty table.
- **Primary key / unique index rule**: Every `PRIMARY KEY` or `UNIQUE` constraint/index on a hypertable **must include all partitioning columns** (at minimum `ts`, which must be `NOT NULL`). A single-column `id PRIMARY KEY` fails with:
  `ERROR: cannot create a unique index without the column "ts" (used in partitioning)`
- **Foreign keys**:
  - **Hypertable → regular table** (`telemetry.tag_id → tag.id`, `telemetry.workspace_id → workspace.id`): **Supported**. TimescaleDB propagates FKs to chunks. *(M3 caveat: `drop_chunks` / retention policies acquire an `ACCESS EXCLUSIVE` lock on referenced parent tables.)*
  - **Regular table → hypertable**: Supported in modern versions, but best avoided because active chunk references can block `drop_chunks`.
  - **Hypertable → hypertable**: **Not supported**.

### 4.3 Drizzle ORM (`0.45.4`) + Drizzle Kit (`0.31.11`) Workflow

Verified directly against local `code/apps/api/node_modules`:

1. Keep the `telemetry` table in `code/apps/api/src/db/schema.ts` using standard `pgTable` with composite `primaryKey({ columns: [...] })` (object form; positional form is deprecated in `0.45.4`) and explicit `.desc()` indexes.
2. Run `pnpm --filter @iot-scada/api db:generate` to emit the normal `CREATE TABLE` migration.
3. Run `pnpm --filter @iot-scada/api exec drizzle-kit generate --custom --name=timescaledb-telemetry-hypertable` (verified supported in `drizzle-kit@0.31.11`) and add:

```sql
CREATE EXTENSION IF NOT EXISTS timescaledb;
--> statement-breakpoint
SELECT create_hypertable(
  relation => 'telemetry',
  dimension => by_range('ts', INTERVAL '7 days'),
  create_default_indexes => FALSE,
  if_not_exists => TRUE
);
```

4. Run `pnpm --filter @iot-scada/api db:migrate`.
   - **Transaction constraint**: `drizzle-orm@0.45.4` wraps all pending migrations in a single `session.transaction(...)` (`drizzle-orm/pg-core/dialect.js`). Both `CREATE EXTENSION` and `create_hypertable` run safely inside a transaction; **do not** use `CREATE INDEX CONCURRENTLY` in migration files.

### 4.4 Drift Avoidance & M2 Index Design

Verified directly against local `drizzle-kit@0.31.11` (`index.d.ts`, `bin.cjs`):

- **`extensionsFilters` does NOT support `'timescaledb'`**: In `drizzle-kit@0.31.11`, `extensionsFilters` is typed strictly as `'postgis'[]`. Passing `'timescaledb'` causes a type error and does nothing.
- **Internal schemas stay isolated**: `schemaFilter` defaults to `['public']`, so `_timescaledb_internal`, `_timescaledb_catalog`, `_timescaledb_config`, `_timescaledb_cache`, and `_timescaledb_functions` are excluded automatically. Keep `schemaFilter: ['public']`.
- **Stick to `generate` + `migrate` (avoid `drizzle-kit push`)**: `generate` diffs offline snapshots (`drizzle/meta/*_snapshot.json`), so runtime chunks never cause false diffs. Setting `create_default_indexes => FALSE` prevents TimescaleDB from creating an untracked `telemetry_ts_idx (ts DESC)` that `drizzle-kit push` would try to drop.
- **Recommended M2 indexes**:
  - Composite primary key: `(tag_id, ts)` (supports idempotent `ON CONFLICT (tag_id, ts)` and single-tag reverse index scans).
  - Explicit `(tag_id, ts DESC)` (if using `DISTINCT ON (tag_id) ... ORDER BY tag_id, ts DESC` or aligning with M3 columnstore `segmentby = 'tag_id', orderby = 'ts DESC'`).
  - Explicit `(workspace_id, ts DESC)` for tenant-scoped time-range queries.
  - Keep `create_default_indexes => FALSE`; add an explicit `(ts DESC)` index in Drizzle only if unscoped global time-range queries are introduced.

---

## 5. Design Implications for M2

1. **Broker & Compose (`code/docker-compose.yml`)**:
   - Use only two infrastructure services: `db` (`timescale/timescaledb:<2.x.x>-pg16` with `TIMESCALEDB_TELEMETRY=off`) and `mqtt` (`eclipse-mosquitto:<2.1.x>-alpine`).
   - Store `dynamic-security.json` inside `/mosquitto/data/` (never `/mosquitto/config/`), use `plugin_load`/`plugin_use` on `2.1.x`, and bootstrap the admin account non-interactively via `MOSQUITTO_DYNSEC_PASSWORD` (or the portable entrypoint script).
   - Explicitly apply `setDefaultACLAccess` with `publishClientReceive = false` so isolation is strict in both directions.
2. **Database schema & credential sync**:
   - PostgreSQL remains the source of truth for `gateway` records (including salted/hashed or secret-managed MQTT credentials metadata, role mapping, online status, and `lastSeenAt`).
   - Note that Mosquitto Dynamic Security requires sending the plaintext password on `createClient` / `setClientPassword` (it hashes internally). To support full startup reconciliation after a wiped Mosquitto volume, decide whether API rotates/re-provisions demo seed credentials deterministically or flags gateways needing credential re-issue if the broker volume is reset.
   - Design `telemetry` with a composite primary key containing `ts` (e.g., `(tag_id, ts)`), explicit `(workspace_id, ts DESC)` (plus `(tag_id, ts DESC)` if needed), and `create_default_indexes => FALSE`.
3. **API & simulator**:
   - Build a clean MQTT ingestion/control seam in the Hono API handling: (a) Dynamic Security lifecycle commands (`createRole` + `createClient` + `setClientPassword` + `disableClient`/`deleteClient`), (b) batched idempotent reconciliation on connect, (c) telemetry whitelist validation + persistence, (d) LWT status tracking, and (e) `Command` dispatch/ack correlation.
   - Implement a lightweight TypeScript wastewater-treatment simulator that speaks the canonical MQTT JSON contract directly (no virtual PLC or Neuron container required).
4. **Pre-implementation smoke checks**:
   - Pin exact Docker Hub tags (`eclipse-mosquitto:2.1.x-alpine`, `timescale/timescaledb:2.x.x-pg16`).
   - Verify `listClients` / `listRoles` `data` keys, duplicate-create error strings, and `setClientPassword` / ACL disconnect behavior on the pinned Mosquitto image.
   - Verify `db:migrate` + `db:generate` ("No schema changes") against the pinned TimescaleDB image.

---

## 6. Sources

### Eclipse Mosquitto 2.x & Dynamic Security
- Official Docker Image: https://hub.docker.com/_/eclipse-mosquitto
- License (`EPL-2.0 OR EDL-1.0`): https://github.com/eclipse-mosquitto/mosquitto/blob/master/LICENSE.txt
- Official Docker Entrypoint: https://github.com/eclipse-mosquitto/mosquitto/blob/master/docker/local/docker-entrypoint.sh
- Dynamic Security Documentation & README: https://mosquitto.org/documentation/dynamic-security/ · https://github.com/eclipse-mosquitto/mosquitto/blob/master/plugins/dynamic-security/README.md
- `mosquitto.conf` & `mosquitto_ctrl dynsec` Man Pages: https://mosquitto.org/man/mosquitto-conf-5.html · https://mosquitto.org/man/mosquitto_ctrl_dynsec-1.html
- Mosquitto Blog / Release Notes (`2.1.x`, `2.0.x`): https://mosquitto.org/blog/
- Deferred Disconnect Issue (#2474): https://github.com/eclipse-mosquitto/mosquitto/issues/2474

### EMQX & Neuron (Evaluated Alternatives)
- EMQX Official Docker Repo & Deprecated `library/emqx`: https://hub.docker.com/r/emqx/emqx · https://hub.docker.com/_/emqx
- EMQX License (BSL 1.1) & 5.9 Changes: https://github.com/emqx/emqx/blob/master/LICENSE · https://docs.emqx.com/en/emqx/v5.9/changes/changes-5.9.html
- EMQX PostgreSQL AuthN / AuthZ: https://docs.emqx.com/en/emqx/v5.8/access-control/authn/postgresql.html · https://docs.emqx.com/en/emqx/v5.8/access-control/authz/postgresql.html · https://docs.emqx.com/en/emqx/v6.0/access-control/authz/postgresql.html
- EMQX Neuron Repo, Releases, OpenAPI Spec & Docker Hub: https://github.com/emqx/neuron · https://github.com/emqx/neuron/releases · https://github.com/emqx/neuron-docs/blob/master/neuron-api.json · https://hub.docker.com/r/emqx/neuron · https://docs.emqx.com/en/neuron/latest/

### TimescaleDB & Drizzle ORM
- TimescaleDB Repository, Releases & Licenses: https://github.com/timescale/timescaledb · https://github.com/timescale/timescaledb/releases · https://github.com/timescale/timescaledb/blob/main/LICENSE-APACHE · https://github.com/timescale/timescaledb/blob/main/tsl/LICENSE-TIMESCALE
- TimescaleDB Docker Repositories & Images: https://github.com/timescale/timescaledb-docker · https://github.com/timescale/timescaledb-docker-ha · https://hub.docker.com/r/timescale/timescaledb · https://hub.docker.com/r/timescale/timescaledb-ha · https://hub.docker.com/_/postgres
- TimescaleDB Docs (`docs.timescale.com`, redirecting to Tiger Data docs): https://docs.timescale.com/api/latest/hypertable/create_hypertable/ · https://docs.timescale.com/use-timescale/latest/hypertables/ · https://docs.timescale.com/use-timescale/latest/hypertables/improve-query-performance/ · https://docs.timescale.com/about/latest/timescaledb-editions/
- Drizzle ORM Docs & Issue Tracker: https://orm.drizzle.team/docs/drizzle-kit-generate · https://orm.drizzle.team/docs/drizzle-config-file · https://github.com/drizzle-team/drizzle-orm/issues/2962
- Local workspace source verified: `code/apps/api/node_modules/drizzle-kit/index.d.ts`, `code/apps/api/node_modules/drizzle-kit/bin.cjs`, `code/apps/api/node_modules/drizzle-orm/pg-core/dialect.js`, `code/apps/api/node_modules/drizzle-orm/pg-core/columns/common.d.ts`, `code/apps/api/node_modules/drizzle-orm/pg-core/primary-keys.d.ts`, `code/apps/api/node_modules/drizzle-orm/migrator.js`
