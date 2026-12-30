# 0005. react-grid-layout v3 and Direct Apache ECharts for Dashboards

[中文](./0005-dashboard-grid-echarts.zh.md)

The Grafana-style **Dashboard** uses **`react-grid-layout` (`^3.1`)** for its 12-column drag-and-resize **Panel** layout and **Apache ECharts** mounted via a thin React `useRef` + `ResizeObserver` wrapper (no third-party React wrapper package). A **Canvas** can be embedded directly inside any **Dashboard** as a `scada` **Panel** alongside time-series charts, stat cards, gauges, and tag tables.

## Considered Options

- **Older `react-grid-layout` v1/v2**: Relies on legacy React APIs incompatible with React 19.3.
- **Community React ECharts wrappers (e.g., `echarts-for-react`)**: Frequently lag behind React major upgrades and add unnecessary indirection over ECharts' imperative `init` / `setOption` / `resize` / `dispose` lifecycle.
- **Recharts / uPlot**: Recharts lacks industrial gauges and degrades on dense series; uPlot excels at line charts but lacks built-in gauges and multi-type dashboard visuals.

## Consequences

- Both grid layout and charting stay fully compatible with React 19.3 and cleanly follow light/dark theme tokens.
- Adding new **Panel** types only requires registering a typed renderer component against the shared `Panel` schema in `packages/shared`.
- In M3a (frontend-first phase), **Dashboard** and **Canvas** configurations persist to `localStorage` per `Workspace` with JSON import/export, backed by a shared in-memory simulation store (four preset plant scenarios, multi-range history curves, optional 2-second live jitter, and cross-widget/panel write-back on interactive controls); M3b swaps the repository and data-source adapters to API persistence, TimescaleDB downsampling, and SSE live updates without rewriting the editors.
