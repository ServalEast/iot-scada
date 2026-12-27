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
- 若 MCP 返回未检测到活跃画布会话，请提示用户在浏览器打开目标 Penpot 文件并确认页面内 MCP 已连接。

## Penpot 画布组织规范

- 按里程碑划分页面（如 `M1 — Identity & Workspace`、`M2 — Telemetry Ingestion`）。
- 维护独立的 `Design Tokens` 页面或画板，沉淀共享配色、字号、间距与侧边栏外框，确保跨里程碑视觉一致。
- 页面、画板与图层命名统一使用 `GLOSSARY.md` 中的规范术语。

## 下游环节消费规则

### 执行 `/to-spec` 时

在规格书的 **Implementation Decisions** 中补充 **UI Design References**，记录 Penpot 文件名、里程碑页面名，以及每个定稿画板的名称与精确 `shapeId`（并注明哪些常规细节状态交由组件默认实现）。

### 执行 `/to-tickets` 时

在每张涉及前端界面的垂直任务单中附上对应的 Penpot 页面名、画板名与 `shapeId`，保证任务单自包含、可直接开工。

### 执行前端 `/implement` 时

通过 `penpot` MCP 读取任务单引用的画板（用 `execute_code` 查精确布局与令牌，用 `export_shape` 对照视觉），并用项目前端技术栈（`Tailwind CSS` + `shadcn/ui`）还原。保持布局层级、间距节奏和色彩令牌一致；未单独画稿的边角状态按既有组件风格补齐。
