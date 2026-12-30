# 0005. 图表大屏采用 react-grid-layout v3 与原生封装 Apache ECharts

[English](./0005-dashboard-grid-echarts.md)

类 Grafana **Dashboard（图表大屏）** 采用 **`react-grid-layout`（`^3.1`）** 实现 12 列可拖拽缩放的 **Panel（图表面板）** 布局，并通过极薄的 React `useRef` + `ResizeObserver` 钩子直接封装 **Apache ECharts**（不引入第三方 React 包装器）。**Canvas（组态画布）** 可作为 `scada` 类型 **Panel** 直接嵌入任意 **Dashboard**，与时序折线图、指标卡、仪表盘和点位表混排。

## 备选方案

- **旧版 `react-grid-layout` v1/v2**：依赖已废弃的 React API，与 React 19.3 存在兼容问题。
- **第三方 ECharts React 包装器（如 `echarts-for-react`）**：往往滞后于 React 大版本升级，且在 `init` / `setOption` / `resize` / `dispose` 生命周期上增加无谓抽象层。
- **Recharts / uPlot**：Recharts 缺少工业仪表盘且大点量性能较弱；uPlot 折线性能极佳，但缺少仪表盘等多样化大屏面板。

## 影响与权衡

- 栅格布局与图表渲染均原生兼容 React 19.3，并能直接跟随应用浅/深色主题令牌切换。
- 后续扩展新 **Panel** 类型只需基于 `packages/shared` 的 `Panel` 契约注册新的渲染器组件。
- 在 M3a（纯前端优先阶段），**Dashboard** 与 **Canvas** 配置按 `Workspace` 存入 `localStorage` 并支持 JSON 导入导出，业务数据由前端共享模拟数据源驱动（内置 4 套情景切换、多时间窗历史曲线、可选 2 秒数值微波动，以及运行态点击泵/阀同步联动组态与图表）；M3b 只需替换存储与数据源适配层为后端 API、TimescaleDB 降采样与 SSE 实时推送，编辑器代码无需重写。
