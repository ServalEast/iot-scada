# iot-scada Monorepo

[English](./README.md)

iot-scada 应用工作区。所有应用源码、包清单与构建配置均位于此目录。

## 包结构

- `apps/web` — React + Vite + Tailwind CSS + shadcn/ui 单页应用。
- `apps/api` — Hono Node.js API，使用 Drizzle ORM、PostgreSQL 与 Zod 校验。
- `packages/shared` — 共享 Zod Schema 与 TypeScript 类型。

## 环境要求

- Node.js >= 22.12
- pnpm 12.28.0
- Docker（用于通过 Docker Compose 启动本地 PostgreSQL）

## 本地开发

```bash
cd code
cp .env.example .env
pnpm install
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

- Web 应用：http://localhost:5173
- API 健康检查：http://localhost:3000/api/health（开发模式下由 Vite 将 `/api` 代理到 API）
- 认证接口：`/api/auth/*`（Better Auth 邮箱密码 + organization 插件）；`GET /api/me` 返回当前登录 User 与活跃 Workspace 摘要，未登录返回 `401`。

`.env.example` 包含 `BETTER_AUTH_URL`（用于 Cookie 与受信任来源的 API 基础地址）与 `BETTER_AUTH_SECRET`。示例密钥仅用于本地开发；在共享、预发布或生产环境中必须设置足够长的随机 `BETTER_AUTH_SECRET`（`NODE_ENV=production` 时必填）。

## 演示数据 seed

`pnpm db:seed` 幂等执行，初始化 `城东污水处理站` 示例 Workspace 及三个可通过 Better Auth 登录的演示 Member：

| Role     | Email                | Password       | 显示名称 |
| -------- | -------------------- | -------------- | -------- |
| `Owner`  | `owner@example.com`  | `DemoPass123!` | 周站长   |
| `Editor` | `editor@example.com` | `DemoPass123!` | 李工     |
| `Viewer` | `viewer@example.com` | `DemoPass123!` | 王工     |

完整快速开始、环境变量与演示账号说明见[根目录 README](../README.zh.md)。

## 常用命令

在 `code/` 目录下执行：

| 命令                                | 说明                                           |
| ----------------------------------- | ---------------------------------------------- |
| `pnpm dev`                          | 同时启动 API 与 Web 开发服务器                 |
| `pnpm build`                        | 构建所有包的生产产物                           |
| `pnpm lint`                         | ESLint 检查                                    |
| `pnpm format` / `pnpm format:check` | 写入 / 校验 Prettier 格式                      |
| `pnpm typecheck`                    | 所有包的严格 TypeScript 类型检查               |
| `pnpm test`                         | 运行 shared、API（真实 PostgreSQL）与 Web 测试 |
| `pnpm db:up` / `pnpm db:down`       | 启动 / 停止本地 PostgreSQL                     |
| `pnpm db:generate`                  | 根据 schema 变更生成 Drizzle 迁移              |
| `pnpm db:migrate`                   | 对数据库执行 Drizzle 迁移                      |
| `pnpm db:seed`                      | 幂等初始化演示 Workspace 与演示 User           |

需要覆盖默认配置时，将 `.env.example` 复制为 `.env`。切勿提交真实凭据。
