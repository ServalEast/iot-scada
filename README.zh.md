# iot-scada

[English](./README.md)

工业物联网与 SCADA 平台，采用 TypeScript Monorepo 构建。第一里程碑（M1）交付身份认证、**Workspace** 管理与本地开发底座：邮箱密码登录注册、多 **Workspace** 成员体系与固定 **Role**（`Owner`、`Editor`、`Viewer`）、限时 **Invitation** 链接、个人资料与主题偏好、Docker Compose PostgreSQL、幂等演示数据 `seed`，以及简体中文 Web 界面。

## M1 能力概览

- 基于 Better Auth 的邮箱 + 密码注册登录，注册时自动创建默认 **Workspace**，新 **User** 成为唯一 `Owner`。
- 每个 **User** 可加入多个 **Workspace**，支持侧边栏切换、新建空间，并严格执行每个 **Workspace** 仅有一名 `Owner` 的不变量。
- 固定三档 **Role** 模型（`Owner`、`Editor`、`Viewer`），在 API 与界面同时校验。
- 可分享、带有效期的 **Invitation** 链接，预设 `Editor` 或 `Viewer` **Role**，支持复制、撤销与接受邀请页。
- **Workspace** 设置：重命名、二次确认的所有权转让（原 `Owner` 自动变为 `Editor`）以及删除。
- **User** 个人资料管理：显示名称、浅色/深色/跟随系统主题偏好以及修改密码。
- 简体中文界面，支持浅色 / 深色 / 跟随系统主题。
- 幂等演示数据 `seed`，初始化 `城东污水处理站` 示例 **Workspace** 及三个演示 **User**。

设备接入、MQTT 采集、时序数据、SCADA 画布、仪表盘与告警属于后续里程碑，不在 M1 范围内。

## 仓库结构

```text
.
├── AGENTS.md / AGENTS.zh.md       # 项目与协作规则
├── GLOSSARY.md / GLOSSARY.zh.md   # 领域术语表
├── README.md / README.zh.md       # 本快速开始文档
├── docs/
│   ├── adr/                       # 架构决策记录
│   └── agents/                    # Issue tracker、triage、领域与 UI 设计代理指南
└── code/                          # pnpm workspaces Monorepo
    ├── .env.example               # 本地环境变量模板
    ├── docker-compose.yml         # 本地 TimescaleDB (PG16) 与 Mosquitto 2.1 服务
    ├── infra/mosquitto/           # Mosquitto 2.1 配置与非交互初始化脚本
    ├── package.json               # 根脚本（dev、build、test、db:*）
    ├── apps/
    │   ├── api/                   # Hono API、Better Auth、Drizzle ORM、迁移与 seed
    │   └── web/                   # React + Vite + Tailwind CSS + shadcn/ui 单页应用
    └── packages/
        └── shared/                # 共享 Zod Schema 与 TypeScript 类型
```

## 环境要求

- Node.js >= 22.12
- pnpm 12.28.0（例如通过 `corepack enable` 启用）
- Docker 与 Docker Compose（用于启动本地 PostgreSQL 容器）

## 快速开始

在 `code/` 目录下执行：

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

首次初始化完成后，可用以下方式启动完整本地开发环境：

```bash
pnpm db:up && pnpm db:migrate && pnpm db:seed && pnpm dev
```

- Web 应用：http://localhost:5173
- API 健康检查：http://localhost:3000/api/health（开发模式下由 Vite 将 `/api` 代理到 API）
- API 基础地址：http://localhost:3000/api

`pnpm db:up` 通过 Docker Compose 启动 PostgreSQL 并等待其健康检查通过。`pnpm db:migrate` 执行 Drizzle 迁移。`pnpm db:seed` 创建或修复示例 **Workspace** 与演示账号。`pnpm dev` 同时启动 API 与 Web 开发服务器。

## 环境变量

`code/.env.example` 是受版本控制的模板。将其复制为 `code/.env` 后按需调整；切勿提交真实凭据或真实 `.env` 文件。默认值已与 `docker-compose.yml` 匹配，适合本地开发。

| 变量                 | 示例默认值                                               | 用途                                                                                     |
| -------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `DATABASE_URL`       | `postgres://postgres:postgres@localhost:5432/iot_scada`  | API、迁移与 `seed` 使用的 PostgreSQL 连接串。                                            |
| `PORT`               | `3000`                                                   | API 服务监听端口。                                                                       |
| `BETTER_AUTH_URL`    | `http://localhost:3000`                                  | 用于 Better Auth Cookie 与受信任来源的 API 基础地址。                                    |
| `BETTER_AUTH_SECRET`          | `iot-scada-local-development-secret-change-me`（仅本地） | Better Auth 签名密钥；非本地环境必须替换为足够长的随机值，`NODE_ENV=production` 时必填。 |
| `MQTT_URL`                    | `mqtt://localhost:1883`                                  | API 连接 Mosquitto MQTT Broker 的地址。                                                  |
| `MOSQUITTO_DYNSEC_ADMIN_USER` | `admin`                                                  | 首次启动初始化的 Mosquitto Dynamic Security 管理员用户名。                               |
| `MOSQUITTO_DYNSEC_PASSWORD`   | `iot-scada-local-dynsec-change-me`（仅本地）             | Mosquitto Dynamic Security 管理员密码；非本地环境必须替换，`NODE_ENV=production` 时必填。 |

## 数据库与演示数据 seed

本地 PostgreSQL + TimescaleDB 由 Docker Compose 提供（`timescale/timescaledb:2.32.3-pg16`，`TIMESCALEDB_TELEMETRY=off`，端口 `5432`，数据库 `iot_scada`，持久化卷 `iot_scada_pgdata`），同时提供 Eclipse Mosquitto（`eclipse-mosquitto:2.1.4-alpine`，端口 `1883`，持久化卷 `iot_scada_mosquitto_data`）。若从 M1 时期旧 `postgres:16-alpine` 卷升级，推荐执行 `docker compose down -v && docker compose up -d --wait` 重建卷，或在迁移前向 PostgreSQL 传入 `-c shared_preload_libraries=timescaledb -c timescaledb.telemetry_level=off`。

```bash
cd code
pnpm db:up        # 启动本地 PostgreSQL
pnpm db:migrate   # 执行 Drizzle 迁移
pnpm db:seed      # 创建/修复演示 Workspace 与账号
pnpm db:down      # 停止本地 PostgreSQL
```

`pnpm db:migrate` 可安全重复执行。修改 schema 后可用 `pnpm db:generate` 生成新的 Drizzle 迁移。

`pnpm db:seed` 严格幂等：重复执行不会产生重复记录或报错，并会修复缺失或发生偏差的演示数据（**Workspace** 名称、**Member** **Role**、凭据账号以及演示密码）。它会初始化一个名为 `城东污水处理站` 的示例 **Workspace**，其中恰好包含三个演示 **Member**：

| Role     | Email                | Password       | 显示名称 |
| -------- | -------------------- | -------------- | -------- |
| `Owner`  | `owner@example.com`  | `DemoPass123!` | 周站长   |
| `Editor` | `editor@example.com` | `DemoPass123!` | 李工     |
| `Viewer` | `viewer@example.com` | `DemoPass123!` | 王工     |

演示 **User** 通过 Better Auth 真实邮箱/密码流程创建，因此这些凭据可以通过 `/api/auth/sign-in/email` 登录，并在 `城东污水处理站` 中拥有各自预期的 **Role**。登录时会确定性地激活该示例 **Workspace**。这些凭据仅用于本地开发与演示。

## 测试与检查

运行测试前请确保 PostgreSQL 已启动（`pnpm db:up`）；API 集成测试会连接真实 PostgreSQL 并自动执行迁移。在 `code/` 目录下执行：

```bash
pnpm lint          # ESLint 检查
pnpm format:check  # Prettier 格式校验
pnpm typecheck     # 所有包的严格 TypeScript 类型检查
pnpm test          # shared、API（真实 PostgreSQL）与 Web 测试
pnpm build         # 构建所有包的生产产物
```

使用 `pnpm format` 自动写入 Prettier 格式。

## API 概览（M1）

- `GET /api/health` — API 与数据库健康检查。
- `/api/auth/*` — Better Auth 邮箱密码与会话接口（`sign-up/email`、`sign-in/email`、`sign-out`、`get-session` 以及 organization 插件接口）。
- `GET /api/me`、`PATCH /api/me`、`POST /api/me/password` — 当前 **User**、活跃 **Workspace** 与 **Role**、资料更新与修改密码。
- `/api/workspaces` — 列出、创建、激活、重命名、转让所有权与删除 **Workspace**。
- `/api/workspaces/:id/members` — 查看与调整 **Role**、移除 **Member** 以及退出 **Workspace**。
- `/api/workspaces/:id/invitations`、`/api/invitations/:token` — 创建、列出、撤销、查看与接受 **Invitation**。

## 相关文档

- [code/README.zh.md](./code/README.zh.md) — Monorepo 包结构与命令说明。
- [GLOSSARY.zh.md](./GLOSSARY.zh.md) — 领域术语表。
- [docs/adr/0001-core-tech-stack.zh.md](./docs/adr/0001-core-tech-stack.zh.md) — 核心技术栈决策。
