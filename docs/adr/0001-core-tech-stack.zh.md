# 0001. 核心 TypeScript Monorepo 与应用技术栈选型

[English](./0001-core-tech-stack.md)

所有应用源码统一置于 `code/` 下的 `pnpm workspaces` Monorepo 中（`apps/web`、`apps/api`、`packages/shared`）：Web 端采用 **React + Vite + Tailwind CSS + shadcn/ui**，后端 API 采用 Node.js 上的 **Hono + Zod**（含 Hono RPC 与 OpenAPI），数据层采用 **PostgreSQL + Drizzle ORM**，认证与空间权限采用 **Better Auth**（启用 `organization` 插件）。M1 阶段暂不引入 Turborepo，因为当前仅 3 个子包，原生 `pnpm -r` 已足够清晰轻量，后续包数量增长时可无痛叠加。

## 备选方案对比（Considered Options）

- **Next.js（Web）**：未采用。组态编辑器与实时监控大屏属于强客户端交互应用，不依赖 SSR；Vite SPA 构建出的纯静态产物部署更轻、可移植性更好。
- **NestJS / Express（API）**：NestJS 装饰器与样板代码偏重；Express 缺乏原生 TypeScript 契约推导。Hono 运行时开销低，并提供端到端强类型 RPC（`hc`）与基于 Zod 的 OpenAPI 生成。
- **Prisma（ORM）**：未采用。Drizzle ORM 语法贴近原生 SQL、无额外重型二进制查询引擎，更适合后续接入时序聚合查询与 PostgreSQL 原生分区表。
- **Auth.js / 自研认证**：Better Auth 维护活跃，原生提供基于 Drizzle 的多空间（`organization`）、邀请、RBAC 及 Expo 移动端插件，避免重复手写高风险认证逻辑。
- **Ant Design（UI）**：重型企业表单/表格开箱即用，但 `shadcn/ui` 将组件源码直接置于仓库内，基于 Tailwind CSS 更易深度定制暗黑工业风大屏界面。

## 影响与权衡（Consequences）

- Web 端与后续移动端（`apps/mobile` / Expo）可通过 `packages/shared` 复用 Zod 校验规则与 Hono RPC 强类型接口客户端。
- `shadcn/ui` 核心组件集不包含复杂树形组件；后续里程碑涉及站点/设备层级树时，将按需引入无样式树形组件库并以 Tailwind 统一风格。
- 每个 `Workspace` 在固定三档角色（`Owner` / `Editor` / `Viewer`）基础上强制执行单 `Owner` 约束，避免多拥有者并发管理冲突。
