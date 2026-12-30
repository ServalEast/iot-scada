# 0004. leafer-ui (Canvas 2D) for the SCADA Canvas Engine

[中文](./0004-leafer-ui-scada-canvas.zh.md)

The SCADA **Canvas** editor and read-only runtime viewer use **`leafer-ui`** (Canvas 2D, MIT license) paired with `@leafer-in/editor` (selection, multi-select, resizing, rotation, and snapping) and `@leafer-in/viewport` (infinite pan/zoom over a configurable logical artboard, defaulting to `1920×1080`). The application owns the canonical `Canvas` / `Widget` JSON schema in `packages/shared`, keeping rendering decoupled from persistence and live data ingestion.

## Context & Benchmark

We prototyped and benchmarked MIT candidates in the same React 19.3 environment with concentric 24px cylindrical industrial pipes, spinning pump/fan impellers, and moving flow arrows (`prototype/scada-x6` and `prototype/leafer-editor`):

| Scale | `@antv/x6` v3 (SVG + `rAF` `getPointAtLength`) | `@antv/x6` v3 (SVG + CSS `offset-path`) | `leafer-ui` v2 (unoptimized) | `leafer-ui` v2 (viewport culling + LOD `scale < 0.45`) |
| :--- | :--- | :--- | :--- | :--- |
| 150 nodes | 5 FPS (211 ms) | 90 FPS (11.1 ms) | 120 FPS (8.3 ms) | **120 FPS (8.3 ms)** |
| 300 nodes | 1 FPS (976–1076 ms) | 34–40 FPS (25–29 ms) | 98–120 FPS (8.3–10.2 ms) | **120 FPS (8.3 ms)** |
| 600 nodes | — | — | 55–61 FPS (16–18 ms) | **120 FPS (8.3 ms)** |
| 1200 nodes | — | — | 31–33 FPS (30–32 ms) | **46 FPS (21.5 ms)** |
| 3500 nodes | — | — | 13 FPS (75 ms) | **34 FPS (29.4 ms)** |

A hard requirement for the platform is smooth rendering at 300+ nodes, including fixed-angle 2.5D (isometric) industrial assets and animated pipelines.

## Considered Options

- **`@antv/x6` v3 (SVG DOM)**: Strong out-of-the-box orthogonal routing (`manhattan`) and native SVG DOM styling, but drops to 34–40 FPS at 300 animated nodes even with zero-`rAF` CSS `offset-path`.
- **`PixiJS` v8 (WebGPU/WebGL2)**: Highest raw rendering ceiling, but ships no editor/transform box primitives; building multi-select, resize/rotate handles, and snapping from scratch adds significant scope.
- **`Three.js` (`WebGPURenderer`)**: Overkill for fixed-angle 2D/2.5D process screens; can be introduced later as a dedicated 3D digital-twin view consuming the same domain model.
- **`@meta2d/core`**: Built for SCADA, but its advanced industrial symbol library and full editor UI rely on commercial licensing and tie the data model tightly to its `Pen` format.

## Consequences

- Fixed-angle 2.5D/2D **Canvas** scenes stay smooth well beyond 300 animated nodes with an MIT-licensed, framework-agnostic engine compatible with React 19.3.
- Each **Widget** separates its outer selection `Box` (owned by `@leafer-in/editor`) from an inner `animGroup` (owning animations), combined with static/dynamic layering, viewport culling, and LOD (`scale < 0.45`) so transform handles never conflict with runtime animations.
- Orthogonal pipe segments and path-following flow arrows between **Widgets** are implemented as a small, self-contained geometry helper rather than an SVG graph router.
- M3a ships built-in **Widgets** split into **Primitives** (shapes, text, indicators, polylines, control buttons) and **Industrial Widgets** (pipes, pumps, blowers, valves, level tanks, gauges) sharing a common binding/animation/interaction base.
- The `Widget` discriminated union reserves extension hooks for future user-uploaded assets and AI asset authoring without breaking the canvas renderer (validated separately via prototype: static poster + `4px`-padded sprite sheets driven by `leafer-ui` `mode: 'clip'` sustain 120 FPS at 1000 animated instances).
