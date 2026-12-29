# iot-scada

[English](./README.md)

工业物联网与 SCADA 平台，采用 TypeScript Monorepo 构建。M1 与 M2 已交付多 **Workspace** 身份认证、**Role** 权限控制，以及基于 **Eclipse Mosquitto 2.x**（Dynamic Security 隔离）、**TimescaleDB** 时序存储、**Gateway** / **Device** / **Tag** 管理、带回执追踪的 **Command** 下发与直连 MQTT 污水处理站模拟器的完整采集控制闭环。

## 能力概览（M1 & M2）

- **身份与多空间（M1）**：基于 Better Auth 的邮箱密码登录注册、多 **Workspace** 成员体系与单一 `Owner` 不变量、三档固定 **Role**（`Owner`、`Editor`、`Viewer`）、限时 **Invitation** 链接、个人资料/密码管理与浅色/深色/跟随系统主题。
- **MQTT Broker 与隔离（M2）**：独立部署 **Eclipse Mosquitto 2.1.x**，启用内置 Dynamic Security Plugin，将每台 **Gateway** 严格隔离在 `iot/v1/{workspaceId}/{gatewayId}/...` Topic 下（双向默认拒绝 ACL），API 启动/重连时批量幂等对账 PostgreSQL。
- **设备建模与时序采集（M2）**：**Gateway** / **Device** / **Tag** 增删改查（支持 `number` / `boolean` / `string`、`ro` / `rw`、单位与 `min` / `max`）；创建/轮换时一次性明文展示 MQTT 密码；LWT 驱动上下线状态；严格 **Tag** 白名单入库 **TimescaleDB** 超表；支持实时轮询与历史区间查询（`15m` / `1h` / `6h` / `24h`）。
- **控制指令追踪（M2）**：可写（`rw`）**Tag** 行内下发 **Command**，完整追踪状态机（`pending` → `sent` → `succeeded` | `failed` | 10 秒 `timeout`）。
- **污水站示范与模拟器（M2）**：幂等 `城东污水处理站` 演示数据（1 网关、3 设备、12 点位）及轻量 TypeScript 直连 MQTT 模拟器（`pnpm sim:start`），内置物理联动与 `cmd` / `cmd/ack` 执行。

SCADA 组态画布、多图大屏、告警引擎与移动端将在 M3–M5 交付。

## 仓库结构

```text
.
├── AGENTS.md / AGENTS.zh.md       # 项目与协作规则
├── GLOSSARY.md / GLOSSARY.zh.md   # 领域术语表
├── README.md / README.zh.md       # 本快速开始文档
├── docs/
│   ├── adr/                       # 架构决策记录（0001–0003）
│   └── agents/                    # Issue tracker、triage、领域与 UI 设计代理指南
└── code/                          # pnpm workspaces Monorepo
    ├── .env.example               # 本地环境变量模板
    ├── docker-compose.yml         # 本地 TimescaleDB (PG16) 与 Mosquitto 2.1 服务
    ├── infra/mosquitto/           # Mosquitto 2.1 配置与非交互初始化脚本
    ├── package.json               # 根脚本（dev、build、test、db:*、sim:start、smoke:m2）
    ├── apps/
    │   ├── api/                   # Hono API、Better Auth、Drizzle ORM、Broker 适配、seed 与模拟器
    │   └── web/                   # React + Vite + Tailwind CSS + shadcn/ui 单页应用
    └── packages/
        └── shared/                # 共享 Zod Schema 与 TypeScript 类型
```

## 环境要求

- Node.js >= 22.12
- pnpm 12.28.0（例如通过 `corepack enable` 启用）
- Docker 与 Docker Compose（用于启动本地 TimescaleDB 与 Mosquitto 容器）

## 快速开始

在 `code/` 目录下执行：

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

打开第二个终端（仍在 `code/` 目录下）启动污水处理站模拟器：

```bash
pnpm sim:start
```

- Web 应用：http://localhost:5173
- API 健康检查：http://localhost:3000/api/health（开发模式下由 Vite 将 `/api` 代理到 API）
- API 基础地址：http://localhost:3000/api
- MQTT Broker：`mqtt://localhost:1883`

`pnpm sim:start` 连上后，在控制台进入「设备接入」即可看到 `gw_cd_main_01` 在线、点位每 2 秒刷新、历史曲线增长、行内控制物理联动（停 `inlet_pump_run` 后 `inlet_flow` 趋近 `0`；提高 `blower_freq` 后 `do_level` 上升），以及退出模拟器后通过 LWT 自动变离线。

运行本地自动化端到端冒烟验证（迁移 → 幂等 seed → Mosquitto DynSec 对账 → 模拟器 → TimescaleDB 遥测 → HTTP **Command** 下发与物理联动 → LWT 离线）：

```bash
pnpm smoke:m2
```

## 环境变量

`code/.env.example` 是受版本控制的模板。将其复制为 `code/.env` 后按需调整；切勿提交真实凭据或真实 `.env` 文件。默认值已与 `docker-compose.yml` 匹配，适合本地开发。

| 变量                          | 示例默认值                                               | 用途                                                                                        |
| ----------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                | `postgres://postgres:postgres@localhost:5432/iot_scada`  | API、迁移、`seed` 及模拟器自动发现演示 `workspaceId` 使用的 PostgreSQL/TimescaleDB 连接串。 |
| `PORT`                        | `3000`                                                   | API 服务监听端口。                                                                          |
| `BETTER_AUTH_URL`             | `http://localhost:3000`                                  | 用于 Better Auth Cookie 与受信任来源的 API 基础地址。                                       |
| `BETTER_AUTH_SECRET`          | `iot-scada-local-development-secret-change-me`（仅本地） | Better Auth 签名密钥；非本地环境必须替换为足够长的随机值，`NODE_ENV=production` 时必填。    |
| `MQTT_URL`                    | `mqtt://localhost:1883`                                  | API 与模拟器连接的 Mosquitto MQTT Broker 地址。                                             |
| `MQTT_PUBLIC_HOST`            | `localhost`                                              | 新建/轮换 **Gateway** 时在凭证弹窗展示的 Broker 主机名。                                    |
| `MQTT_PUBLIC_PORT`            | `1883`                                                   | 新建/轮换 **Gateway** 时在凭证弹窗展示的 Broker 端口。                                      |
| `MOSQUITTO_DYNSEC_ADMIN_USER` | `admin`                                                  | 首次启动初始化的 Mosquitto Dynamic Security 管理员用户名。                                  |
| `MOSQUITTO_DYNSEC_PASSWORD`   | `iot-scada-local-dynsec-change-me`（仅本地）             | Mosquitto Dynamic Security 管理员密码；非本地环境必须替换，`NODE_ENV=production` 时必填。   |
| `DEMO_GATEWAY_PASSWORD`       | `DemoGatewayPass123!`（仅本地）                          | `db:seed`、Broker 对账与 `pnpm sim:start` 共用的确定性本地演示网关密码。                    |

模拟器可选环境变量：`SIM_WORKSPACE_ID`（显式指定时跳过一次性 DB 查询）、`SIM_GATEWAY_ID`、`SIM_MQTT_USERNAME`、`SIM_MQTT_CLIENT_ID`、`SIM_MQTT_PASSWORD` 与 `SIM_INTERVAL_MS`（默认 `2000`）。

## 数据库与演示数据 seed

Docker Compose 启动 `timescale/timescaledb:2.32.3-pg16`（`TIMESCALEDB_TELEMETRY=off`，端口 `5432`，数据卷 `iot_scada_pgdata`）与 `eclipse-mosquitto:2.1.4-alpine`（端口 `1883`，数据卷 `iot_scada_mosquitto_data`）。若本地保留了 M1 时期 `postgres:16-alpine` 的旧卷，建议先执行 `docker compose down -v && docker compose up -d --wait` 重建卷再运行迁移。

```bash
cd code
docker compose up -d --wait   # 启动 TimescaleDB 与 Mosquitto
pnpm db:migrate               # 执行 Drizzle 迁移（含 TimescaleDB 超表）
pnpm db:seed                  # 幂等初始化演示 Workspace、账号、网关、设备与点位
pnpm sim:start                # 启动直连 MQTT 污水站模拟器
pnpm db:down                  # 停止 Docker Compose 服务
```

`pnpm db:seed` 严格幂等，重复执行不会产生重复数据并会修复缺失或漂移的演示记录。预置的 `城东污水处理站` 包含：

**演示账号**：

| Role     | Email                | Password       | 显示名称 |
| -------- | -------------------- | -------------- | -------- |
| `Owner`  | `owner@example.com`  | `DemoPass123!` | 周站长   |
| `Editor` | `editor@example.com` | `DemoPass123!` | 李工     |
| `Viewer` | `viewer@example.com` | `DemoPass123!` | 王工     |

**演示网关（`gw_cd_main_01`）—— 3 台 Device，12 个 Tag**：

| Device         | Device Key         | Tag 列表                                                                                                                             |
| -------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `进水提升泵房` | `inlet_pump_house` | `inlet_pump_run`（`boolean`，`rw`）、`inlet_flow`（`m³/h`）、`sump_level`（`m`）、`inlet_pump_status`（`string`）                    |
| `生化曝气池`   | `aeration_basin`   | `do_level`（`mg/L`）、`water_temp`（`°C`）、`ph_value`（`pH`）、`blower_run`（`boolean`，`rw`）、`blower_freq`（`Hz`，`rw`，`0–50`） |
| `出水监测口`   | `effluent_monitor` | `cod_mg_l`（`mg/L`，`ro`）、`nh3_n_mg_l`（`mg/L`，`ro`）、`effluent_total_flow`（`m³`，`ro`）                                        |

上述凭据仅用于本地开发与演示。

## 标准 MQTT 接入契约（外部 DTU / Node-RED）

任意外部 DTU、Node-RED 流程或工业边缘网关均可使用控制台创建 **Gateway** 时一次性展示的连接凭证直连 Mosquitto。每台 **Gateway** 被双向默认拒绝 ACL 隔离在专属 Topic 前缀 `iot/v1/{workspaceId}/{gatewayId}/...` 下：

| Topic 后缀   | 方向（网关视角）  | QoS / Retain    | JSON 载荷格式                                                                                          |
| ------------ | ----------------- | --------------- | ------------------------------------------------------------------------------------------------------ |
| `/telemetry` | `PUB`             | QoS 1，非保留   | `{ "ts"?: "2026-01-01T00:00:00.000Z", "values": { "<tagKey>": number \| boolean \| string } }`         |
| `/status`    | `PUB`（配置 LWT） | QoS 1，**保留** | 连接时发布 `{ "online": true }`；遗嘱消息（LWT）配置 `{ "online": false }`                             |
| `/cmd`       | `SUB`             | QoS 1，非保留   | `{ "commandId": "cmd_...", "tagKey": "<rwTagKey>", "value": ... }`                                     |
| `/cmd/ack`   | `PUB`             | QoS 1，非保留   | `{ "commandId": "cmd_...", "ok": true }` 或 `{ "commandId": "cmd_...", "ok": false, "error": "原因" }` |

接入注意事项：

- `/telemetry` 的 `ts` 字段可选；省略时由服务端补齐 UTC 时间戳。
- 平台仅入库已注册且数据类型（`number` / `boolean` / `string`）匹配的 **Tag**；未知或类型不符的字段将被丢弃并记录结构化告警日志。
- 务必在 `/status` 上配置 LWT 遗嘱消息 `{"online": false}` 且 `retain: true`，以便异常断线时自动置为离线。
- 使用 Node-RED 接入时，使用同一套凭证配置 `mqtt out`（发 `/telemetry`、保留模式的 `/status` 与 `/cmd/ack`）及 `mqtt in`（订阅 `/cmd`）节点即可。

## 测试与检查

运行 API 集成测试前请确保 TimescaleDB 已启动（CI 使用 `timescale/timescaledb:2.32.3-pg16`）。在 `code/` 目录下执行：

```bash
pnpm lint          # ESLint 检查
pnpm format:check  # Prettier 格式校验
pnpm typecheck     # 所有包的严格 TypeScript 类型检查
pnpm test          # shared、API（TimescaleDB + 模拟器）与 Web 测试
pnpm build         # 构建所有包的生产产物
```

如需在本地一并执行连接真实 Mosquitto 的适配器测试，请在启动 Mosquitto 后传入 `MQTT_TEST_URL`、`MQTT_TEST_USER`、`MQTT_TEST_PASSWORD` 运行 `@iot-scada/api test tests/broker-mosquitto.test.ts`。

## 相关文档

- [code/README.zh.md](./code/README.zh.md) — Monorepo 包结构与命令说明。
- [GLOSSARY.zh.md](./GLOSSARY.zh.md) — 领域术语表。
- [docs/adr/0001-core-tech-stack.zh.md](./docs/adr/0001-core-tech-stack.zh.md) — 核心技术栈决策。
- [docs/adr/0002-mosquitto-mqtt-ingestion.zh.md](./docs/adr/0002-mosquitto-mqtt-ingestion.zh.md) — Mosquitto Broker、Dynamic Security 与模拟器决策。
- [docs/adr/0003-timescaledb-telemetry-storage.zh.md](./docs/adr/0003-timescaledb-telemetry-storage.zh.md) — TimescaleDB 时序存储决策。
