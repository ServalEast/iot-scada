# UI 设计规范（Penpot）

[English](./ui-design.md)

`iot-scada` 项目的 UI 设计绑定事实与下游协作规则。

## 流程位置

```text
/grill-with-docs → UI 设计（Penpot）→ /to-spec → /to-tickets → /implement / /implement-spec → /code-review
                                     └─（单会话小改动，免 Spec/拆票）→ /implement → /code-review
```

每个里程碑的设计聚焦于：公共外壳、设计令牌、核心页面主状态与关键弹窗。常规微状态（加载骨架屏、标准表单校验提示、常规 Toast）默认交由组件库规范实现，仅对非直观交互单独画稿。

## 项目绑定

- **前端目录**：`code/apps/web`
- **UI 组件库**：`shadcn/ui` 原语（`code/apps/web/src/components/ui/`、`modal.tsx`、`src/index.css` 语义令牌）
- **图标库**：`lucide-react`
- **主题与文案**：浅色 / 深色双主题（`base` / `light` / `dark` 令牌），简体中文界面文案 + `GLOSSARY.md` 规范领域词
- **本地开发服**：`pnpm --dir code dev`（`http://localhost:5173`）
- **Penpot 文件**：`新建文件 1`（File ID：`58b84795-65ba-805d-8009-297dd27cdcbb`），已关联共享库 `@shadcn/ui - Design System (Community)` 与 `Lucide-icons`
- **共享外壳（`AppShell`）**：
  - 左侧边栏自上而下为：**Workspace** 切换器（内置新建入口，且为除重命名输入框外唯一显示空间名之处）、业务菜单（`设备接入`，及已接通路由的 `组态画布`（`/canvases`）、`图表大屏`（`/dashboards`），与保持禁用的 `告警通知 · M4`）、左下角 **User** 下拉菜单（收纳 `成员与邀请`、`空间设置`、`个人资料`、`系统 | 浅色 | 深色`、`退出登录`）。
  - 一级页面直接呈现主体内容；二/三级详情页在顶栏展示层级面包屑且不重复放置 `← 返回`。

## UI 变更流程

- **视觉 / 局部布局微调**（间距、字号、配色、对齐、图标、文案）：同步修改前端代码与对应 Penpot 画板，验证热更新与测试构建后直接提交到当前分支。新增画布/图表专属领域语义色时，先补入 Penpot `light`/`dark` TokenSet，再 1:1 映射至 `src/index.css` 与 `src/lib/theme-tokens.ts`。
- **结构 / 功能级变更**（新增页面、新字段、权限规则或后端接口改动）：先改 Penpot 画板并在 Issue 追踪器记录变更，再进入实现。

## 下游环节消费规则

- **执行 `/to-spec` 时**：在规格书中补充 **UI Design References**，记录 Penpot 文件名、里程碑页面名、每张定稿画板的名称与精确 `shapeId`（及交由组件默认实现的微状态）。
- **执行 `/to-tickets` 时**：在每张涉及前端的垂直任务单中附上对应 Penpot 页面名、画板名与 `shapeId`，并在底座票中预装核心 UI 原语与图标库。
- **执行前端 `/implement` 与 `/implement-spec` 时**：
  - 使用真实的 `shadcn/ui` 组件、`lucide-react` 图标与 `src/index.css` 语义令牌实现。
  - 当实现子代理缺少浏览器或 Penpot MCP 访问能力时，由父调度者在派发前直接传入对应画板的导出 PNG 路径作为素材，并在前端改动合入集成分支后由父调度者执行**真实浏览器视觉验收卡点**。
- **执行 UI `/code-review` 时**：在真实浏览器中对受影响核心页面运行浅色与深色模式走查（对接 `pnpm --dir code dev`），逐页比对引用 Penpot 画板，兜住单元测试（jsdom）检不出的合并后重叠、裁切、图标对齐与对比度回归。除静态首屏外，须抽检展开态下拉菜单、开启态开关滑块、内嵌画布防滚轮劫持、长页固定侧栏与紧凑卡片防撞环；若涉及 `localStorage` 种子默认布局变更，配 `seedVersion` 幂等迁移或使用全新无缓存会话复验，避免旧缓存掩盖新布局。
