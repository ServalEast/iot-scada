# 0004. 使用 leafer-ui（Canvas 2D）作为 SCADA 组态画布引擎

[English](./0004-leafer-ui-scada-canvas.md)

SCADA **Canvas（组态画布）** 编辑器与只读运行态采用 **`leafer-ui`**（Canvas 2D，MIT 协议）搭配 `@leafer-in/editor` 提供框选、多选、缩放、旋转与吸附交互。平台在 `packages/shared` 中自主维护 `Canvas` / `Widget` 的 JSON 数据契约，确保渲染层与持久化、实时数据接入解耦。

## 背景与实测对比

我们在相同的 React 19.3 环境下，用统一的 24px 同心立体圆柱工业管道、旋转水泵/风扇叶轮与动态流动箭头对两套 MIT 候选做了阶梯压测（留档于 `prototype/scada-x6` 分支）：

| 规模 | `@antv/x6` v3（SVG + `rAF` `getPointAtLength`） | `@antv/x6` v3（SVG + CSS `offset-path`） | `leafer-ui` v2（Canvas 2D） |
| :--- | :--- | :--- | :--- |
| 150 节点 | 5 FPS（211 ms） | 90 FPS（11.1 ms） | **120 FPS（8.3 ms）** |
| 300 节点 | 1 FPS（976–1076 ms） | 34–40 FPS（25–29 ms） | **98–118 FPS（8.5–10.2 ms）** |
| 600 节点 | — | — | **55 FPS（18.2 ms）** |

平台要求 300+ 节点（含固定视角 2.5D 等轴测工业图元与动态水流管道）仍保持流畅运行。

## 备选方案

- **`@antv/x6` v3（SVG DOM）**：开箱自带正交管道路由（`manhattan`）且原生 SVG DOM 改色最直接，但即便改用零 `rAF` 的 CSS `offset-path`，在 300 节点全开动画下仍降至 34–40 FPS。
- **`PixiJS` v8（WebGPU/WebGL2）**：原始渲染上限最高，但不提供编辑框/变换手柄，自研多选、缩放旋转与吸附成本显著偏高。
- **`Three.js`（`WebGPURenderer`）**：对固定视角 2D/2.5D 组态属于过度设计；未来若需可旋转的真 3D 数字孪生，可在同一领域模型上单独新增 3D 视图。
- **`@meta2d/core`**：定位贴近组态，但高级工业图库与完整编辑器涉及商业授权，且数据模型强绑定其 `Pen` 格式。

## 影响与权衡

- 在纯 MIT、框架无关且兼容 React 19.3 的前提下，300+ 动态节点 2D/2.5D 组态画面可流畅运行。
- **Widget** 间的正交管道与沿路径流动箭头需通过轻量几何工具函数自行实现，而非依赖 SVG 图引擎路由。
- 内置工业 **Widget** 采用参数化 Canvas 矢量图形/分组（支持动态液位、旋转调速、流体着色与正反向流向）；上传的外部 SVG 需先做安全清洗，对任意复杂外部 SVG 的局部 DOM 级改色/动画能力弱于原生 SVG DOM。
