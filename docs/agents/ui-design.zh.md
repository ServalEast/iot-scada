# UI 设计规范（Penpot）

[English](./ui-design.md)

工程类 skills 通过 `penpot` MCP 服务与 Penpot UI 设计稿协作的规则。

## 流程位置

UI 设计环节位于需求访谈与规格书编写之间：

```text
/grill-with-docs → /design-penpot → /to-spec → /to-tickets → /implement
```

每个里程碑的 Penpot 设计聚焦于：公共页面框架、设计令牌（Design Tokens）、核心页面主状态与关键弹窗。常规细节状态（如加载骨架屏、标准表单校验提示文案）默认交由组件库规范实现，仅对非直观交互单独画稿。

## Penpot MCP 调用约定

- 每个会话首次调用 `execute_code` 或 `penpot_api_info` 前，先调用一次 `high_level_overview`。
- 使用 `execute_code` 读取图层结构、布局约束、字体与颜色令牌。
- 使用 `export_shape`（`format: "png"`）导出画板图像做视觉校验。
- 通过 `execute_code` 修改图层（尤其是 `remove()` 或 `createShapeFromSvg`）后，再次读取受影响节点以确认修改已持久化且最终画布坐标正确。
- 若 MCP 返回未检测到活跃画布会话（或画布明显打开但选区异常为空），在具备浏览器控制权限时，先主动在已打开的 Penpot 标签页中重连 MCP 插件，再视情况提示用户。

## Penpot 画布组织规范

- 按里程碑划分页面（如 `M1 — Identity & Workspace`、`M2 — Telemetry Ingestion`）。
- 维护独立的 `Design Tokens` 页面或画板，沉淀共享配色、字号、间距与侧边栏外框，确保跨里程碑视觉一致。
- 页面、画板与图层命名统一使用 `GLOSSARY.md` 中的规范术语。
- 优先复用与前端技术栈对应的 Penpot 共享库（`shadcn/ui` UI Kit 与 `Lucide` 矢量图标库），避免使用基础矩形或 Unicode 字符（如 `▾`、`▸`）充当控件与图标。
- **组件库版本核对与同步（每次执行 `/design-penpot` 画稿前）：**
  1. 先检查项目实际使用的 UI 组件库、图标库及对应版本（`code/apps/web/package.json`、`components.json`、`docs/adr/`），导入匹配的 `.penpot` 共享库并**实际关联到当前文件**——必须通过 `penpot.library.connected` 校验每个库已连接且组件数大于 0。
  2. 若某个已选用的组件库/图标库没有官方或社区现成 `.penpot` 素材库，先在 Penpot 中自建可复用的基础组件库页面/文件（覆盖本里程碑核心原语与图标），再开始画具体业务画板。
- **本项目外壳（`iot-scada`）**：
  - Penpot 文件：`新建文件 1`（File ID：`58b84795-65ba-805d-8009-297dd27cdcbb`）。
  - 左侧边栏自上而下为：**Workspace** 切换器（内置新建入口，且为除重命名输入框外唯一显示空间名之处）、业务菜单（`设备接入`，及 `组态画布 · M3`、`图表大屏 · M3`、`告警通知 · M4`）、左下角 **User** 下拉菜单（收纳 `成员与邀请`、`空间设置`、`个人资料`、`系统 | 浅色 | 深色`、`退出登录`）。
  - 一级页面直接呈现主体内容；二/三级详情页在顶栏展示层级面包屑。

## UI 变更流程

进入代码实现阶段后，无需为每次视觉调整重跑 `/to-spec` 或 `/to-tickets`：

- **视觉 / 局部布局微调**（间距、字号、配色、对齐、图标、文案）：通过浏览器元素拾取、局部小截图或 `penpot.selection` 定位元素 → 同步修改前端代码与对应的 Penpot 画板（使用 `shadcn/ui` + `lucide-react` / 矢量 SVG）→ 验证热更新与测试构建 → 直接提交到当前分支。
- **结构 / 功能级变更**（新增页面、新字段、权限规则或后端接口改动）：先修改 Penpot 画板 → 在 GitHub Spec/Issue 记录变更（或新开小票）→ 再走 `/implement`。

## 下游环节消费规则

### 执行 `/to-spec` 时

在规格书的 **Implementation Decisions** 中补充 **UI Design References**，记录 Penpot 文件名、里程碑页面名，以及每个定稿画板的名称与精确 `shapeId`（并注明哪些常规细节状态交由组件默认实现）。

### 执行 `/to-tickets` 时

在每张涉及前端界面的垂直任务单中附上对应的 Penpot 页面名、画板名与 `shapeId`，保证任务单自包含、可直接开工。

### 执行前端 `/implement` 时

通过 `penpot` MCP 读取任务单引用的画板（用 `execute_code` 查精确布局与令牌，用 `export_shape` 对照视觉），并使用真实的 `shadcn/ui` 组件、`lucide-react` 图标与 `index.css` 设计令牌实现——组件库已有现成元素时，不要手写简陋弹窗/下拉框、硬编码色值或使用字符箭头替代。

**视觉验收卡点（前端单测通过后、报完成前）：**在真实浏览器（内置 `browser` 子代理或 `chrome-devtools` `take_screenshot`）打开 `pnpm dev` 中本次改动的每个路由或弹窗，截取浅色与深色画面并对照 Penpot 画板 PNG（`export_shape`，画板未变时复用已有导出），修清所有换行错位、重叠裁切、图标对称清晰度与对比度问题后再报完成。

### 执行 UI `/code-review` 时

审核包含前端界面改动的集成分支或 PR 时，用真实浏览器把受影响的核心页面（浅色与深色）逐一对照引用的 Penpot 画板过一遍，兜住单元测试（jsdom）检测不到的合并后排版回归。
