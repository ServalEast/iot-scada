# 0004. 使用 leafer-ui（Canvas 2D）作为 SCADA 组态画布引擎

[English](./0004-leafer-ui-scada-canvas.md)

SCADA **Canvas（组态画布）** 编辑器与只读运行态采用 **`leafer-ui`**（Canvas 2D，MIT 协议），搭配 `@leafer-in/editor`（框选、多选、缩放、旋转与吸附）与 `@leafer-in/viewport`（在可配置逻辑画幅上自由平移缩放，默认 `1920×1080`）。平台在 `packages/shared` 中自主维护 `Canvas` / `Widget` 的 JSON 数据契约，确保渲染层与持久化、实时数据接入解耦。

## 背景与实测对比

我们在相同的 React 19.3 环境下，用统一的 24px 同心立体圆柱工业管道、旋转水泵/风扇叶轮与动态流动箭头对 MIT 候选引擎做了阶梯压测（留档于 `prototype/scada-x6` 与 `prototype/leafer-editor` 分支）：

| 规模 | `@antv/x6` v3（SVG + `rAF` `getPointAtLength`） | `@antv/x6` v3（SVG + CSS `offset-path`） | `leafer-ui` v2（未优化） | `leafer-ui` v2（视口裁剪 + LOD `scale < 0.45`） |
| :--- | :--- | :--- | :--- | :--- |
| 150 节点 | 5 FPS（211 ms） | 90 FPS（11.1 ms） | 120 FPS（8.3 ms） | **120 FPS（8.3 ms）** |
| 300 节点 | 1 FPS（976–1076 ms） | 34–40 FPS（25–29 ms） | 98–120 FPS（8.3–10.2 ms） | **120 FPS（8.3 ms）** |
| 600 节点 | — | — | 55–61 FPS（16–18 ms） | **120 FPS（8.3 ms）** |
| 1200 节点 | — | — | 31–33 FPS（30–32 ms） | **46 FPS（21.5 ms）** |
| 3500 节点 | — | — | 13 FPS（75 ms） | **34 FPS（29.4 ms）** |

平台要求 300+ 节点（含固定视角 2.5D 等轴测工业图元与动态水流管道）仍保持流畅运行。

## 备选方案

- **`@antv/x6` v3（SVG DOM）**：开箱自带正交管道路由（`manhattan`）且原生 SVG DOM 改色最直接，但即便改用零 `rAF` 的 CSS `offset-path`，在 300 节点全开动画下仍降至 34–40 FPS。
- **`PixiJS` v8（WebGPU/WebGL2）**：原始渲染上限最高，但不提供编辑框/变换手柄，自研多选、缩放旋转与吸附成本显著偏高。
- **`Three.js`（`WebGPURenderer`）**：对固定视角 2D/2.5D 组态属于过度设计；未来若需可旋转的真 3D 数字孪生，可在同一领域模型上单独新增 3D 视图。
- **`@meta2d/core`**：定位贴近组态，但高级工业图库与完整编辑器涉及商业授权，且数据模型强绑定其 `Pen` 格式。

## 影响与权衡

- 在纯 MIT、框架无关且兼容 React 19.3 的前提下，300+ 乃至千级动态节点 2D/2.5D 组态画面可流畅运行。
- 每个 **Widget** 采用外层 `Box`（归 `@leafer-in/editor` 选框）与内层 `animGroup`（承接动效）分离结构，叠加动静分层、视口裁剪与 LOD（`scale < 0.45`），确保缩放旋转手柄与运行态动效零冲突。
- **Widget** 间的正交管道与沿路径流动箭头通过轻量几何工具函数自行实现，而非依赖 SVG 图引擎路由。
- M3a 聚焦内置图形先跑通主闭环，将 **Widget** 分为 **基础元素**（矩形、圆形、文本、指示灯、折线、按钮）与 **特定工业元素**（管道、水泵、风机、阀门、液位罐、指针仪表），共享通用绑定、动效与点击交互底座。
- `Widget` 判别联合 Schema 为后续自定义上传素材与 AI 素材工坊预留扩展槽（已通过独立原型验证：静态首帧 + `4px` 透明留白网格精灵图配合 `leafer-ui` `mode: 'clip'`，1000 同屏动态实例稳跑 120 FPS），未来演进无需重写画布引擎。
