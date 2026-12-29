# 编码规范（`iot-scada`）

[English](./CODING_STANDARDS.md)

供 `/code-review`（`Standards` 轴）执行的判断类工程标准。格式、语法与静态类型已由 ESLint、Prettier、TypeScript 和 CI 强制检查，不在此重复。

## 前端（`code/apps/web`）

- **优先复用组件原语与设计令牌**：界面控件使用 `src/components/ui/*`（`Button`、`Label`、`Input`、`Card`、`Badge`）、`src/components/modal.tsx`、`lucide-react` 图标以及 `src/index.css` 语义变量。避免重复手写弹窗/输入框、漏加 `block` 导致标签与输入框同行挤压或使用 Unicode 字符箭头（`▾`、`▼`）。（Tailwind 硬编码十六进制色值已由 ESLint 强制拦截。）
- **自定义图标的原生 `<select>`**：凡叠加自定义 `ChevronDown` 图标的 `<select>`，必须使用 `appearance-none` 并依赖 `src/index.css` 中的 `select.appearance-none::picker-icon { display: none; }`，避免 Chromium 渲染双箭头。
- **集中管理 API 错误类与 Query Key**：共享 React Query Key 与 `ApiRequestError` 统一定义在 `src/lib/api.ts`（子模块按需重导出，不重复声明）。任何影响 `Workspace`、`Member`、`Invitation` 或会话状态的变更（退出空间、接受邀请、转让所有权、登出、切换账号），必须同步刷新或清理关联缓存。
- **真实浏览器视觉校验**：前端界面改动必须通过 `docs/agents/ui-design.zh.md` 规定的真实浏览器对照 Penpot 视觉验收卡点。

## 后端（`code/apps/api`）

- **路由唯一归属**：同一 HTTP `METHOD + 路径` 仅在一个路由模块注册，避免 `src/app.ts` 挂载顺序造成路由遮蔽。
- **鉴权先于请求体校验**：所有受保护接口将鉴权中间件放在 `validator('json', ...)` 之前，确保未登录发送非法 JSON 时返回 `401` 而非 `400`。
- **统一错误格式与数据不变量**：同类接口保持一致的错误信封与状态码；涉及核心不变量的写操作（如每空间唯一 `Owner`、拦截一切非 `pending` 的 `Invitation`）在事务内配合行锁（`FOR UPDATE`）与 PostgreSQL 约束共同兜底。
- **无损测试清理**：连接真实 PostgreSQL 的集成测试必须使用随机标识隔离数据，或采用无损快照/恢复机制，避免误删本地开发库已有数据。

## 里程碑与底座规范

- **底座票预置基础原语与 CI 门禁**：新里程碑引入新的 UI 组件库、图标库或基础设施依赖时，在底座票中一次性安装核心原语并接入真实服务 CI 验证，确保后续开发直接复用。
- **保持 `code/` 独立与文档双语客观**：应用源码、依赖与构建配置留在 `code/`；仓库文档保持中英成对同步（`<name>.md` ↔ `<name>.zh.md`）并只陈述客观技术事实。
