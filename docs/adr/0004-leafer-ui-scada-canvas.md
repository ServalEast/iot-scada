# 0004. leafer-ui (Canvas 2D) for the SCADA Canvas Engine

[中文](./0004-leafer-ui-scada-canvas.zh.md)

The SCADA **Canvas** editor and read-only runtime viewer use **`leafer-ui`** (Canvas 2D, MIT license) paired with `@leafer-in/editor` for interactive selection, multi-select, resizing, rotation, and snapping. The application owns the canonical `Canvas` / `Widget` JSON schema in `packages/shared`, keeping rendering decoupled from persistence and live data ingestion.

## Context & Benchmark

We prototyped and benchmarked two MIT candidates in the same React 19.3 environment with concentric 24px cylindrical industrial pipes, spinning pump/fan impellers, and moving flow arrows (branch `prototype/scada-x6`):

| Scale | `@antv/x6` v3 (SVG + `rAF` `getPointAtLength`) | `@antv/x6` v3 (SVG + CSS `offset-path`) | `leafer-ui` v2 (Canvas 2D) |
| :--- | :--- | :--- | :--- |
| 150 nodes | 5 FPS (211 ms) | 90 FPS (11.1 ms) | **120 FPS (8.3 ms)** |
| 300 nodes | 1 FPS (976–1076 ms) | 34–40 FPS (25–29 ms) | **98–118 FPS (8.5–10.2 ms)** |
| 600 nodes | — | — | **55 FPS (18.2 ms)** |

A hard requirement for the platform is smooth rendering at 300+ nodes, including fixed-angle 2.5D (isometric) industrial assets and animated pipelines.

## Considered Options

- **`@antv/x6` v3 (SVG DOM)**: Strong out-of-the-box orthogonal routing (`manhattan`) and native SVG DOM styling, but drops to 34–40 FPS at 300 animated nodes even with zero-`rAF` CSS `offset-path`.
- **`PixiJS` v8 (WebGPU/WebGL2)**: Highest raw rendering ceiling, but ships no editor/transform box primitives; building multi-select, resize/rotate handles, and snapping from scratch adds significant scope.
- **`Three.js` (`WebGPURenderer`)**: Overkill for fixed-angle 2D/2.5D process screens; can be introduced later as a dedicated 3D digital-twin view consuming the same domain model.
- **`@meta2d/core`**: Built for SCADA, but its advanced industrial symbol library and full editor UI rely on commercial licensing and tie the data model tightly to its `Pen` format.

## Consequences

- Fixed-angle 2.5D/2D **Canvas** scenes remain smooth past 300 animated nodes with an MIT-licensed, framework-agnostic engine compatible with React 19.3.
- Orthogonal pipe segments and path-following flow arrows between **Widgets** are implemented as a small, self-contained geometry helper instead of relying on an SVG graph router.
- Built-in industrial **Widgets** are parameterized Canvas vector shapes/groups (supporting dynamic level fill, rotation speed, fluid color, and flow direction); uploaded SVG assets are sanitized before rendering, and advanced partial DOM styling of arbitrary uploaded SVGs is constrained compared to raw SVG DOM.
