import {
  evaluateWidget,
  isAnimationActive,
  type Canvas,
  type Widget,
  type WidgetFrame,
} from '@iot-scada/shared';
import type {
  Box,
  Ellipse,
  Group,
  Line,
  Path,
  PointerEvent as LeaferPointerEvent,
  Rect,
  Text,
} from 'leafer-ui';
import type { TelemetryReadings } from '../telemetry-data-source';
import {
  DEFAULT_GRID_SIZE,
  PIPE_CORE_WIDTH,
  PIPE_MID_WIDTH,
  PIPE_OUTER_WIDTH,
  PIPE_SHEEN_WIDTH,
  buildPipeGeometry,
  buildPolylinePath,
  computeAlignmentGuides,
  samplePipeTrack,
  snapToGrid,
  type PipeKind,
} from './pipe-geometry';
import { readScadaPalette, type ScadaPalette } from '@/lib/theme-tokens';
import { DEMO_TAG_MAP } from '../demo-tags';

export const LOD_SCALE_THRESHOLD = 0.45;
export const VIEWPORT_CULL_MARGIN = 160;

function isPipeKind(kind: string): kind is PipeKind {
  return (
    kind === 'pipe_straight' || kind === 'pipe_elbow' || kind === 'pipe_tee' || kind === 'pipe_poly'
  );
}

function isDynamicWidget(widget: Widget): boolean {
  if (widget.category === 'industrial') {
    return true;
  }
  if (widget.valueTagId) {
    return true;
  }
  if (widget.styleRules.length > 0) {
    return true;
  }
  if (widget.common.animations.length > 0) {
    return true;
  }
  if (widget.common.alarmRule.enabled || widget.common.visibleRule !== null) {
    return true;
  }
  return widget.common.interaction.action.type !== 'none';
}

function toTagValues(
  readings: TelemetryReadings,
): Record<string, string | number | boolean | null> {
  const values: Record<string, string | number | boolean | null> = {};
  for (const [id, reading] of Object.entries(readings)) {
    values[id] = reading.value;
  }
  return values;
}

function formatNumber(value: number): string {
  if (Math.abs(value) >= 1000) {
    return value.toFixed(0);
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

interface PipeArrowRef {
  el: Path;
  phase: number;
  trackIndex: number;
}

interface WidgetNodeRefs {
  widget: Widget;
  root: Box;
  animGroup: Group;
  alarmBox?: Rect;
  alarmBadge?: Group;
  alarmBadgeText?: Text;
  primaryShape?: Rect | Ellipse | Path;
  ledDot?: Ellipse;
  spinTarget?: Group;
  valveWings?: Path[];
  liquidRect?: Rect;
  liquidLine?: Line;
  liquidPctText?: Text;
  gaugeNeedle?: Group;
  pipeWavePaths?: Path[];
  pipeArrows?: PipeArrowRef[];
  titleText?: Text;
  valueText?: Text;
  statusPillBg?: Rect;
  statusPillText?: Text;
  spinAngle: number;
  isAlarmed: boolean;
  flowSpeed: number;
  flowActive: boolean;
  flowReverse: boolean;
  spinActive: boolean;
  spinSpeed: number;
  blinkActive: boolean;
  pulseActive: boolean;
  floatActive: boolean;
  shakeActive: boolean;
}

export interface ScadaWidgetPointerEvent {
  widgetId: string;
  clientX: number;
  clientY: number;
}

export interface ScadaRendererCallbacks {
  onSelect?: (ids: string[]) => void;
  onGeometryChange?: (updates: ReadonlyMap<string, WidgetFrame>) => void;
  onZoomChange?: (zoom: number) => void;
  onWidgetHover?: (event: ScadaWidgetPointerEvent | null) => void;
  onWidgetClick?: (event: ScadaWidgetPointerEvent) => void;
  onLodChange?: (lodLow: boolean) => void;
}

export interface ScadaRendererOptions {
  editable: boolean;
  gridSnap: boolean;
  embedded?: boolean;
  animateInEdit?: boolean;
  callbacks?: ScadaRendererCallbacks;
}

export interface ScadaLeaferController {
  syncCanvas(canvas: Canvas, selectedIds?: readonly string[]): void;
  applyTelemetrySnapshot(readings: TelemetryReadings): void;
  setEditable(editable: boolean): void;
  setGridSnap(enabled: boolean): void;
  setAnimateInEdit(enabled: boolean): void;
  setSelected(ids: readonly string[]): void;
  refreshTheme(): void;
  fitToArtboard(padding?: number): number;
  setZoom(zoom: number): void;
  getZoom(): number;
  clientToWorld(clientX: number, clientY: number): { x: number; y: number };
  destroy(): void;
}

export function canMountLeaferCanvas(): boolean {
  if (typeof document === 'undefined' || typeof CanvasRenderingContext2D === 'undefined') {
    return false;
  }
  try {
    const probe = document.createElement('canvas');
    return typeof probe.getContext === 'function' && probe.getContext('2d') !== null;
  } catch {
    return false;
  }
}

type LeaferRuntime = {
  App: typeof import('leafer-ui').App;
  Box: typeof import('leafer-ui').Box;
  Ellipse: typeof import('leafer-ui').Ellipse;
  Group: typeof import('leafer-ui').Group;
  Line: typeof import('leafer-ui').Line;
  Path: typeof import('leafer-ui').Path;
  PointerEvent: typeof import('leafer-ui').PointerEvent;
  Rect: typeof import('leafer-ui').Rect;
  Text: typeof import('leafer-ui').Text;
  EditorEvent: typeof import('@leafer-in/editor').EditorEvent;
  EditorMoveEvent: typeof import('@leafer-in/editor').EditorMoveEvent;
  EditorRotateEvent: typeof import('@leafer-in/editor').EditorRotateEvent;
  EditorScaleEvent: typeof import('@leafer-in/editor').EditorScaleEvent;
};

let leaferRuntimePromise: Promise<LeaferRuntime> | null = null;

function loadLeaferRuntime(): Promise<LeaferRuntime> {
  if (!leaferRuntimePromise) {
    leaferRuntimePromise = Promise.all([
      import('leafer-ui'),
      import('@leafer-in/editor'),
      import('@leafer-in/viewport'),
    ]).then(([leafer, editor]) => ({
      App: leafer.App,
      Box: leafer.Box,
      Ellipse: leafer.Ellipse,
      Group: leafer.Group,
      Line: leafer.Line,
      Path: leafer.Path,
      PointerEvent: leafer.PointerEvent,
      Rect: leafer.Rect,
      Text: leafer.Text,
      EditorEvent: editor.EditorEvent,
      EditorMoveEvent: editor.EditorMoveEvent,
      EditorRotateEvent: editor.EditorRotateEvent,
      EditorScaleEvent: editor.EditorScaleEvent,
    }));
  }
  return leaferRuntimePromise;
}

function buildWidgetVisual(
  rt: LeaferRuntime,
  widget: Widget,
  editable: boolean,
  theme: ScadaPalette,
): WidgetNodeRefs {
  const { Box, Ellipse, Group, Line, Path, Rect, Text } = rt;
  const { x, y, width, height, rotation } = widget.frame;
  const hw = width / 2;
  const hh = height / 2;

  // Outer Box owns @leafer-in/editor handles; inner animGroup owns runtime animations.
  // `widget.frame.{x,y}` is always top-left, while Leafer Box uses `around: 'center'`.
  const root = new Box({
    id: widget.id,
    x: x + hw,
    y: y + hh,
    width,
    height,
    rotation,
    opacity: widget.appearance.opacity ?? 1,
    around: 'center',
    editable,
    draggable: editable,
    overflow: 'show',
  });

  const animGroup = new Group({
    x: hw,
    y: hh,
    around: 'center',
  });
  root.add(animGroup);

  const refs: WidgetNodeRefs = {
    widget,
    root,
    animGroup,
    spinAngle: 0,
    isAlarmed: false,
    flowSpeed: 1,
    flowActive: false,
    flowReverse: false,
    spinActive: false,
    spinSpeed: 1,
    blinkActive: false,
    pulseActive: false,
    floatActive: false,
    shakeActive: false,
  };

  if (widget.kind === 'rect') {
    const shape = new Rect({
      x: -hw,
      y: -hh,
      width,
      height,
      cornerRadius: 8,
      fill: widget.appearance.fill ?? theme.surface,
      stroke: widget.appearance.stroke ?? theme.border,
      strokeWidth: widget.appearance.strokeWidth ?? 2,
    });
    animGroup.add(shape);
    refs.primaryShape = shape;
    if (widget.appearance.text) {
      const label = new Text({
        x: -hw + 8,
        y: -10,
        width: Math.max(16, width - 16),
        textAlign: 'center',
        text: widget.appearance.text,
        fontSize: widget.appearance.fontSize ?? 14,
        fontWeight: 'bold',
        fill: widget.appearance.textColor ?? theme.text,
      });
      animGroup.add(label);
      refs.valueText = label;
    }
  } else if (widget.kind === 'circle') {
    const shape = new Ellipse({
      x: -hw,
      y: -hh,
      width,
      height,
      fill: widget.appearance.fill ?? theme.brandSoft,
      stroke: widget.appearance.stroke ?? theme.brand,
      strokeWidth: widget.appearance.strokeWidth ?? 2,
    });
    animGroup.add(shape);
    refs.primaryShape = shape;
  } else if (widget.kind === 'text') {
    const text = new Text({
      x: -hw,
      y: -hh,
      width,
      height,
      verticalAlign: 'middle',
      textAlign: 'left',
      text: widget.appearance.text ?? widget.name,
      fontSize: widget.appearance.fontSize ?? 18,
      fontWeight: 'bold',
      fill: widget.appearance.textColor ?? theme.text,
    });
    animGroup.add(text);
    refs.valueText = text;
  } else if (widget.kind === 'indicator') {
    const r = Math.min(hw, hh);
    const pillMode = width >= height * 1.6;
    if (pillMode) {
      const bg = new Rect({
        x: -hw,
        y: -hh,
        width,
        height,
        cornerRadius: height / 2,
        fill: theme.surfaceMuted,
        stroke: widget.appearance.fill ?? theme.success,
        strokeWidth: 2,
      });
      const dot = new Ellipse({
        x: -hw + 12,
        y: -6,
        width: 12,
        height: 12,
        fill: widget.appearance.fill ?? theme.success,
      });
      const label = new Text({
        x: -hw + 30,
        y: -hh,
        width: Math.max(24, width - 38),
        height,
        verticalAlign: 'middle',
        textAlign: 'left',
        text: widget.appearance.text ?? '运行',
        fontSize: 13,
        fontWeight: 'bold',
        fill: theme.text,
      });
      animGroup.add(bg);
      animGroup.add(dot);
      animGroup.add(label);
      refs.primaryShape = bg;
      refs.ledDot = dot;
      refs.valueText = label;
    } else {
      const outer = new Ellipse({
        x: -r,
        y: -r,
        width: r * 2,
        height: r * 2,
        fill: widget.appearance.fill ?? theme.success,
        fillOpacity: 0.22,
        stroke: widget.appearance.stroke ?? theme.success,
        strokeWidth: 2,
      });
      const core = new Ellipse({
        x: -r * 0.45,
        y: -r * 0.45,
        width: r * 0.9,
        height: r * 0.9,
        fill: widget.appearance.fill ?? theme.success,
      });
      animGroup.add(outer);
      animGroup.add(core);
      refs.primaryShape = outer;
      refs.ledDot = core;
    }
  } else if (widget.kind === 'polyline') {
    const { path, end } = buildPolylinePath(width, height, widget.points);
    const strokeColor = widget.appearance.stroke ?? theme.brand;
    const strokeWidth = widget.appearance.strokeWidth ?? 3;
    const line = new Path({
      path,
      stroke: strokeColor,
      strokeWidth,
      strokeCap: 'round',
      strokeJoin: 'round',
    });
    const arrow = new Path({
      path: 'M -8 -5 L 4 0 L -8 5 Z',
      fill: strokeColor,
      x: end.x,
      y: end.y,
      rotation: end.deg,
    });
    animGroup.add(line);
    animGroup.add(arrow);
    refs.primaryShape = line;
  } else if (widget.kind === 'button') {
    const bg = new Rect({
      x: -hw,
      y: -hh,
      width,
      height,
      cornerRadius: 8,
      fill: widget.appearance.fill ?? theme.brand,
      stroke: widget.appearance.stroke ?? theme.brand,
      strokeWidth: 1.5,
    });
    const label = new Text({
      x: -hw + 8,
      y: -hh,
      width: Math.max(16, width - 16),
      height,
      verticalAlign: 'middle',
      textAlign: 'center',
      text: widget.appearance.text ?? widget.name,
      fontSize: widget.appearance.fontSize ?? 14,
      fontWeight: 'bold',
      fill: widget.appearance.textColor ?? '#ffffff',
    });
    animGroup.add(bg);
    animGroup.add(label);
    refs.primaryShape = bg;
    refs.valueText = label;
  } else if (isPipeKind(widget.kind)) {
    const geometry = buildPipeGeometry(
      widget.kind,
      width,
      height,
      widget.kind === 'pipe_poly' ? widget.points : undefined,
    );
    const paths = geometry.branchPath
      ? [geometry.mainPath, geometry.branchPath]
      : [geometry.mainPath];
    const wavePaths: Path[] = [];

    for (const d of paths) {
      animGroup.add(
        new Path({
          path: d,
          stroke: theme.pipeOuter,
          strokeWidth: PIPE_OUTER_WIDTH,
          strokeJoin: 'round',
          strokeCap: 'butt',
        }),
      );
      animGroup.add(
        new Path({
          path: d,
          stroke: theme.pipeMid,
          strokeWidth: PIPE_MID_WIDTH,
          strokeJoin: 'round',
          strokeCap: 'butt',
        }),
      );
      animGroup.add(
        new Path({
          path: d,
          stroke: theme.pipeSheen,
          strokeWidth: PIPE_SHEEN_WIDTH,
          strokeJoin: 'round',
          strokeCap: 'butt',
        }),
      );
      animGroup.add(
        new Path({
          path: d,
          stroke: theme.pipeCore,
          strokeWidth: PIPE_CORE_WIDTH,
          strokeJoin: 'round',
          strokeCap: 'butt',
        }),
      );
      const wave = new Path({
        path: d,
        stroke: widget.appearance.fill ?? theme.brand,
        opacity: 0.42,
        strokeWidth: 11,
        dashPattern: [16, 12],
        strokeJoin: 'round',
      });
      animGroup.add(wave);
      wavePaths.push(wave);
    }

    for (const flange of geometry.flanges) {
      animGroup.add(
        new Rect({
          x: flange.x,
          y: flange.y,
          width: flange.width,
          height: flange.height,
          cornerRadius: 2,
          fill: theme.flangeFill,
          stroke: theme.flangeStroke,
          strokeWidth: 1.5,
        }),
      );
    }

    const arrows: PipeArrowRef[] = [];
    for (let trackIndex = 0; trackIndex < geometry.tracks; trackIndex += 1) {
      const count = trackIndex === 0 ? 3 : 2;
      for (let i = 0; i < count; i += 1) {
        const arrow = new Path({
          path: 'M -6 -4.5 L 5 0 L -6 4.5 L -2.5 0 Z',
          fill: '#ffffff',
          stroke: widget.appearance.fill ?? theme.brand,
          strokeWidth: 0.9,
        });
        const pt = samplePipeTrack(
          widget.kind,
          width,
          height,
          widget.kind === 'pipe_poly' ? widget.points : undefined,
          i / count,
          trackIndex,
        );
        arrow.x = pt.x;
        arrow.y = pt.y;
        arrow.rotation = pt.deg;
        animGroup.add(arrow);
        arrows.push({ el: arrow, phase: i / count, trackIndex });
      }
    }

    refs.pipeWavePaths = wavePaths;
    refs.pipeArrows = arrows;
  } else if (widget.kind === 'pump') {
    const r = Math.min(hw, hh) * 0.88;
    const body = new Ellipse({
      x: -r,
      y: -r,
      width: r * 2,
      height: r * 2,
      fill: theme.surface,
      stroke: widget.appearance.stroke ?? theme.success,
      strokeWidth: 4,
    });
    const innerRing = new Ellipse({
      x: -r * 0.72,
      y: -r * 0.72,
      width: r * 1.44,
      height: r * 1.44,
      fill: theme.surfaceMuted,
      opacity: 0.7,
    });
    const impeller = new Group({ x: 0, y: 0, around: 'center' });
    impeller.add(
      new Line({
        points: [-r * 0.6, 0, r * 0.6, 0],
        stroke: widget.appearance.stroke ?? theme.success,
        strokeWidth: 6,
        strokeCap: 'round',
      }),
    );
    impeller.add(
      new Line({
        points: [0, -r * 0.6, 0, r * 0.6],
        stroke: widget.appearance.stroke ?? theme.success,
        strokeWidth: 6,
        strokeCap: 'round',
      }),
    );
    const hub = new Ellipse({
      x: -7,
      y: -7,
      width: 14,
      height: 14,
      fill: widget.appearance.stroke ?? theme.success,
    });
    impeller.add(hub);

    const title = new Text({
      x: -hw - 20,
      y: -hh - 26,
      width: width + 40,
      textAlign: 'center',
      text: widget.name,
      fontSize: 15,
      fontWeight: 'bold',
      fill: theme.text,
    });
    const pillBg = new Rect({
      x: -52,
      y: r + 10,
      width: 104,
      height: 24,
      cornerRadius: 12,
      fill: theme.successSoft,
      stroke: theme.success,
      strokeWidth: 1,
    });
    const pillText = new Text({
      x: -52,
      y: r + 10,
      width: 104,
      height: 24,
      verticalAlign: 'middle',
      textAlign: 'center',
      text: '运行中',
      fontSize: 12,
      fontWeight: 'bold',
      fill: theme.success,
    });

    animGroup.add(body);
    animGroup.add(innerRing);
    animGroup.add(impeller);
    animGroup.add(title);
    animGroup.add(pillBg);
    animGroup.add(pillText);
    refs.primaryShape = body;
    refs.spinTarget = impeller;
    refs.ledDot = hub;
    refs.titleText = title;
    refs.statusPillBg = pillBg;
    refs.statusPillText = pillText;
  } else if (widget.kind === 'blower') {
    const shell = new Rect({
      x: -hw,
      y: -hh,
      width,
      height,
      cornerRadius: 16,
      fill: theme.surface,
      stroke: widget.appearance.stroke ?? theme.brand,
      strokeWidth: 2.5,
    });
    const r = Math.min(hw, hh) * 0.66;
    const ring = new Ellipse({
      x: -r,
      y: -r,
      width: r * 2,
      height: r * 2,
      fill: theme.surfaceMuted,
      stroke: widget.appearance.stroke ?? theme.brand,
      strokeWidth: 3,
    });
    const blades = new Group({ x: 0, y: 0, around: 'center' });
    blades.add(
      new Path({
        path: 'M 0 0 C -11 -13, -9 -26, 0 -26 C 9 -26, 11 -13, 0 0 M 0 0 C 13 -11, 26 -9, 26 0 C 26 9, 13 11, 0 0 M 0 0 C 11 13, 9 26, 0 26 C -9 26, -11 13, 0 0 M 0 0 C -13 11, -26 9, -26 0 C -26 -9, -13 -11, 0 0',
        fill: widget.appearance.fill ?? theme.brand,
        opacity: 0.9,
      }),
    );
    blades.add(
      new Ellipse({
        x: -6,
        y: -6,
        width: 12,
        height: 12,
        fill: theme.surface,
        stroke: widget.appearance.stroke ?? theme.brand,
        strokeWidth: 2,
      }),
    );
    const led = new Ellipse({
      x: hw - 18,
      y: -hh + 10,
      width: 10,
      height: 10,
      fill: theme.success,
    });
    const label = new Text({
      x: -hw - 24,
      y: hh + 10,
      width: width + 48,
      textAlign: 'center',
      text: widget.name,
      fontSize: 14,
      fontWeight: 'bold',
      fill: theme.text,
    });

    animGroup.add(shell);
    animGroup.add(ring);
    animGroup.add(blades);
    animGroup.add(led);
    animGroup.add(label);
    refs.primaryShape = ring;
    refs.spinTarget = blades;
    refs.ledDot = led;
    refs.valueText = label;
    refs.titleText = label;
  } else if (widget.kind === 'valve') {
    const w1 = new Path({
      path: `M ${-hw + 6} ${-hh + 18} L 0 4 L ${-hw + 6} ${hh - 8} Z`,
      fill: widget.appearance.fill ?? theme.success,
      fillOpacity: 0.25,
      stroke: widget.appearance.stroke ?? theme.success,
      strokeWidth: 3,
    });
    const w2 = new Path({
      path: `M ${hw - 6} ${-hh + 18} L 0 4 L ${hw - 6} ${hh - 8} Z`,
      fill: widget.appearance.fill ?? theme.success,
      fillOpacity: 0.25,
      stroke: widget.appearance.stroke ?? theme.success,
      strokeWidth: 3,
    });
    const stem = new Line({
      points: [0, 4, 0, -hh + 12],
      stroke: widget.appearance.stroke ?? theme.success,
      strokeWidth: 3,
    });
    const cap = new Rect({
      x: -16,
      y: -hh + 2,
      width: 32,
      height: 10,
      cornerRadius: 3,
      fill: theme.surface,
      stroke: widget.appearance.stroke ?? theme.success,
      strokeWidth: 2,
    });
    const title = new Text({
      x: -hw - 20,
      y: -hh - 24,
      width: width + 40,
      textAlign: 'center',
      text: widget.name,
      fontSize: 13,
      fontWeight: 'bold',
      fill: theme.text,
    });
    animGroup.add(w1);
    animGroup.add(w2);
    animGroup.add(stem);
    animGroup.add(cap);
    animGroup.add(title);
    refs.valveWings = [w1, w2];
    refs.primaryShape = cap;
    refs.titleText = title;
  } else if (widget.kind === 'tank') {
    const body = new Rect({
      x: -hw,
      y: -hh,
      width,
      height,
      cornerRadius: 14,
      fill: theme.surfaceMuted,
      stroke: widget.appearance.stroke ?? theme.border,
      strokeWidth: 3,
    });
    const liqRect = new Rect({
      x: -hw + 5,
      y: 0,
      width: Math.max(12, width - 10),
      height: Math.max(12, hh - 5),
      cornerRadius: 8,
      fill: widget.appearance.fill ?? '#0ea5e9',
      opacity: 0.55,
    });
    const liqLine = new Line({
      points: [-hw + 5, 0, hw - 5, 0],
      stroke: '#38bdf8',
      strokeWidth: 3,
    });
    const alarmLine = new Line({
      points: [-hw + 4, -hh + Math.round(height * 0.17), hw - 4, -hh + Math.round(height * 0.17)],
      stroke: theme.alarm,
      strokeWidth: 1.5,
      dashPattern: [6, 4],
    });
    const title = new Text({
      x: -hw - 10,
      y: -hh - 28,
      width: width + 20,
      textAlign: 'center',
      text: widget.name,
      fontSize: 18,
      fontWeight: 'bold',
      fill: theme.text,
    });
    const pctText = new Text({
      x: -hw,
      y: -14,
      width,
      textAlign: 'center',
      text: '50%',
      fontSize: 28,
      fontWeight: 'bold',
      fill: '#ffffff',
    });
    const readout = new Text({
      x: -hw,
      y: hh + 10,
      width,
      textAlign: 'center',
      text: '—',
      fontSize: 14,
      fontWeight: 'normal',
      fill: theme.muted,
    });
    animGroup.add(body);
    animGroup.add(liqRect);
    animGroup.add(liqLine);
    animGroup.add(alarmLine);
    animGroup.add(title);
    animGroup.add(pctText);
    animGroup.add(readout);
    refs.primaryShape = body;
    refs.liquidRect = liqRect;
    refs.liquidLine = liqLine;
    refs.liquidPctText = pctText;
    refs.valueText = readout;
    refs.titleText = title;
  } else if (widget.kind === 'gauge') {
    const r = Math.min(hw, hh) * 0.92;
    const face = new Ellipse({
      x: -r,
      y: -r,
      width: r * 2,
      height: r * 2,
      fill: theme.surface,
      stroke: theme.border,
      strokeWidth: 3.5,
    });
    const innerArc = new Ellipse({
      x: -r * 0.78,
      y: -r * 0.78,
      width: r * 1.56,
      height: r * 1.56,
      fill: 'transparent',
      stroke: theme.brand,
      strokeWidth: 7,
      opacity: 0.28,
    });
    // Rotate strictly around local (0, 0) — the dial center — not the needle bbox center.
    const needle = new Group({ x: 0, y: 0, rotation: -45 });
    needle.add(
      new Line({
        points: [0, 12, 0, -r * 0.66],
        stroke: theme.alarm,
        strokeWidth: 4,
        strokeCap: 'round',
      }),
    );
    const pivot = new Ellipse({
      x: -7,
      y: -7,
      width: 14,
      height: 14,
      fill: theme.text,
    });
    const title = new Text({
      x: -hw - 16,
      y: -hh - 34,
      width: width + 32,
      textAlign: 'center',
      text: widget.name,
      fontSize: 14,
      fontWeight: 'bold',
      fill: theme.text,
    });
    const readout = new Text({
      x: -hw - 12,
      y: r * 0.4,
      width: width + 24,
      textAlign: 'center',
      text: '—',
      fontSize: 15,
      fontWeight: 'bold',
      fill: theme.text,
    });
    animGroup.add(face);
    animGroup.add(innerArc);
    animGroup.add(needle);
    animGroup.add(pivot);
    animGroup.add(title);
    animGroup.add(readout);
    refs.primaryShape = face;
    refs.gaugeNeedle = needle;
    refs.valueText = readout;
    refs.titleText = title;
  }

  // L0 alarm overlay border + corner badge (hidden until alarm is active)
  const alarmBox = new Rect({
    x: -hw - 5,
    y: -hh - 5,
    width: width + 10,
    height: height + 10,
    cornerRadius: 10,
    fill: 'transparent',
    stroke: theme.alarm,
    strokeWidth: 3,
    visible: false,
    hittable: false,
  });
  const alarmBadge = new Group({
    x: hw - 52,
    y: -hh - 14,
    visible: false,
    hittable: false,
  });
  alarmBadge.add(
    new Rect({
      x: 0,
      y: 0,
      width: 68,
      height: 22,
      cornerRadius: 11,
      fill: theme.alarm,
    }),
  );
  const badgeText = new Text({
    x: 0,
    y: 0,
    width: 68,
    height: 22,
    verticalAlign: 'middle',
    textAlign: 'center',
    text: '告警',
    fontSize: 11,
    fontWeight: 'bold',
    fill: '#ffffff',
  });
  alarmBadge.add(badgeText);
  animGroup.add(alarmBox);
  animGroup.add(alarmBadge);
  refs.alarmBox = alarmBox;
  refs.alarmBadge = alarmBadge;
  refs.alarmBadgeText = badgeText;

  return refs;
}

export async function createScadaLeaferController(
  host: HTMLElement,
  options: ScadaRendererOptions,
): Promise<ScadaLeaferController> {
  const rt = await loadLeaferRuntime();
  const {
    App,
    Group,
    Line,
    PointerEvent: LeaferPointerEvent,
    Rect,
    EditorEvent,
    EditorMoveEvent,
    EditorRotateEvent,
    EditorScaleEvent,
  } = rt;
  let theme = readScadaPalette();
  let editable = options.editable;
  const embedded = options.embedded ?? false;
  let gridSnap = options.gridSnap;
  let animateInEdit = options.animateInEdit ?? true;
  let currentCanvas: Canvas | null = null;
  let currentReadings: TelemetryReadings = {};
  let hasFittedOnce = false;
  let suppressSelectEvent = false;
  let lastLodLow: boolean | null = null;
  let lastZoomBroadcast = -1;
  let pendingGeometryUpdates: ReadonlyMap<string, WidgetFrame> | null = null;

  const app = new App({
    view: host,
    fill: embedded ? theme.artboardBg : theme.stageBg,
    // Keep pan/zoom viewport interaction only in edit mode; preview & embedded
    // views stay strictly fit-to-container with no wheel scrolling or panning.
    tree: editable ? { type: 'viewport' } : {},
    sky: {},
    editor: {
      pointSize: 8,
      lockRatio: 'corner',
      around: 'center',
      rotateAround: 'center',
      stroke: theme.brand,
      visible: editable,
      hittable: editable,
    },
  });

  const artboardLayer = new Group({ id: '__artboard__', hittable: false });
  const staticLayer = new Group({ id: '__static__' });
  const dynamicLayer = new Group({ id: '__dynamic__' });
  const guideLayer = new Group({ id: '__guides__', hittable: false });

  app.tree.add(artboardLayer);
  app.tree.add(staticLayer);
  app.tree.add(dynamicLayer);
  app.tree.add(guideLayer);

  const refsMap = new Map<string, WidgetNodeRefs>();

  const renderArtboard = (canvas: Canvas) => {
    artboardLayer.clear();
    if (embedded) {
      // Embedded Dashboard panels sit directly on the panel surface with no inner frame.
      return;
    }
    const { width, height } = canvas.artboard;
    artboardLayer.add(
      new Rect({
        x: 0,
        y: 0,
        width,
        height,
        cornerRadius: 12,
        fill: canvas.background ?? theme.artboardBg,
        stroke: theme.artboardBorder,
        strokeWidth: 2,
        hittable: false,
      }),
    );

    // Subtle dot grid only in edit mode for visual snapping reference.
    if (editable) {
      const step = 32;
      for (let x = step; x < width; x += step) {
        artboardLayer.add(
          new Line({
            points: [x, 0, x, height],
            stroke: theme.gridDot,
            strokeWidth: 1,
            hittable: false,
          }),
        );
      }
      for (let y = step; y < height; y += step) {
        artboardLayer.add(
          new Line({
            points: [0, y, width, y],
            stroke: theme.gridDot,
            strokeWidth: 1,
            hittable: false,
          }),
        );
      }
    }
  };

  const clearGuides = () => {
    guideLayer.clear();
  };

  const drawGuides = (guides: ReturnType<typeof computeAlignmentGuides>['guides']) => {
    guideLayer.clear();
    for (const guide of guides) {
      const points =
        guide.orientation === 'vertical'
          ? [guide.position, guide.start, guide.position, guide.end]
          : [guide.start, guide.position, guide.end, guide.position];
      guideLayer.add(
        new Line({
          points,
          stroke: theme.guide,
          strokeWidth: 1.5,
          dashPattern: [5, 4],
          hittable: false,
        }),
      );
    }
  };

  const readGeometryUpdates = (commitGuides: boolean): ReadonlyMap<string, WidgetFrame> => {
    const list = app.editor?.list ?? [];
    const updates = new Map<string, WidgetFrame>();
    if (!currentCanvas || list.length === 0) {
      clearGuides();
      return updates;
    }

    const movingIds = new Set(list.map((item) => String(item.id ?? '')));
    const neighborFrames = currentCanvas.widgets
      .filter((widget) => !movingIds.has(widget.id))
      .map((widget) => widget.frame);

    let lastGuides: ReturnType<typeof computeAlignmentGuides>['guides'] = [];

    for (const item of list) {
      const id = String(item.id ?? '');
      if (!id) {
        continue;
      }
      const width = Math.max(16, Math.round((item.width ?? 60) * Math.abs(item.scaleX ?? 1)));
      const height = Math.max(16, Math.round((item.height ?? 60) * Math.abs(item.scaleY ?? 1)));
      let left = Math.round((item.x ?? 0) - width / 2);
      let top = Math.round((item.y ?? 0) - height / 2);

      if (gridSnap) {
        left = snapToGrid(left, DEFAULT_GRID_SIZE);
        top = snapToGrid(top, DEFAULT_GRID_SIZE);
      }

      if (list.length === 1 && commitGuides) {
        const align = computeAlignmentGuides({ x: left, y: top, width, height }, neighborFrames, 6);
        left = Math.round(align.x);
        top = Math.round(align.y);
        lastGuides = align.guides;
      }

      updates.set(id, {
        x: left,
        y: top,
        width,
        height,
        rotation: Math.round(item.rotation ?? 0),
      });
    }

    if (commitGuides) {
      drawGuides(lastGuides);
    } else {
      clearGuides();
    }
    return updates;
  };

  app.editor.on(EditorEvent.SELECT, () => {
    if (suppressSelectEvent) {
      return;
    }
    const ids = (app.editor.list ?? [])
      .map((item) => (item.id ? String(item.id) : ''))
      .filter((id) => id.length > 0);
    options.callbacks?.onSelect?.(ids);
  });

  app.editor.on(EditorMoveEvent.MOVE, () => {
    if (!editable) {
      return;
    }
    const updates = readGeometryUpdates(true);
    if (updates.size > 0) {
      // Snap the live Leafer nodes in-place without triggering a React rebuild mid-drag.
      for (const item of app.editor.list ?? []) {
        const id = String(item.id ?? '');
        const nextFrame = updates.get(id);
        if (nextFrame) {
          item.x = nextFrame.x + nextFrame.width / 2;
          item.y = nextFrame.y + nextFrame.height / 2;
        }
      }
      pendingGeometryUpdates = updates;
    }
  });

  app.on(LeaferPointerEvent.UP, () => {
    clearGuides();
    if (pendingGeometryUpdates && pendingGeometryUpdates.size > 0) {
      const committed = pendingGeometryUpdates;
      pendingGeometryUpdates = null;
      options.callbacks?.onGeometryChange?.(committed);
    }
  });

  app.editor.on(EditorScaleEvent.SCALE, () => {
    if (!editable) {
      return;
    }
    const updates = readGeometryUpdates(false);
    if (updates.size > 0) {
      pendingGeometryUpdates = updates;
    }
  });

  app.editor.on(EditorRotateEvent.ROTATE, () => {
    if (!editable) {
      return;
    }
    const updates = readGeometryUpdates(false);
    if (updates.size > 0) {
      pendingGeometryUpdates = updates;
    }
  });

  const applyWidgetTelemetry = (refs: WidgetNodeRefs, readings: TelemetryReadings) => {
    const widget = refs.widget;
    const values = toTagValues(readings);
    const evaluated = evaluateWidget(widget, values);

    refs.root.visible = editable ? true : evaluated.visible;
    refs.isAlarmed = evaluated.alarm;

    if (refs.alarmBox) {
      refs.alarmBox.visible = evaluated.alarm;
      refs.alarmBox.stroke = evaluated.appearance.stroke;
    }
    if (refs.alarmBadge && refs.alarmBadgeText) {
      refs.alarmBadge.visible = evaluated.alarm;
      refs.alarmBadgeText.text = evaluated.badgeText ?? '告警';
    }

    // Animation defaults derived from semantic bindings + explicit L0 animation entries.
    let spinActive = false;
    let spinSpeed = 1;
    let flowActive = false;
    let flowSpeed = 1;
    let flowReverse = false;
    let blinkActive = evaluated.alarm;
    let pulseActive = false;
    let floatActive = false;
    let shakeActive = false;

    for (const anim of widget.common.animations) {
      const active = isAnimationActive(anim, values);
      if (!active) {
        continue;
      }
      const speedRaw = anim.speedTagId ? values[anim.speedTagId] : null;
      const speedVal = typeof speedRaw === 'number' ? speedRaw : null;
      if (anim.type === 'spin') {
        spinActive = true;
        spinSpeed = speedVal !== null ? Math.max(0, speedVal / 25) : 1.2;
      } else if (anim.type === 'flow') {
        flowActive = true;
        if (speedVal !== null) {
          flowSpeed = Math.max(0, Math.abs(speedVal) / 80);
          flowReverse = speedVal < 0;
        }
      } else if (anim.type === 'blink') {
        blinkActive = true;
      } else if (anim.type === 'pulse') {
        pulseActive = true;
      } else if (anim.type === 'float') {
        floatActive = true;
      } else if (anim.type === 'shake') {
        shakeActive = true;
      }
    }

    // Widget-specific live visuals
    if (widget.kind === 'pump' && widget.category === 'industrial') {
      const runVal = evaluated.semantic.run;
      const freqVal = evaluated.semantic.freq;
      const isRunning = runVal === true || (typeof freqVal === 'number' && freqVal > 0);
      const color = evaluated.alarm ? theme.alarm : isRunning ? theme.success : theme.muted;

      if (runVal !== null && runVal !== undefined) {
        spinActive = isRunning;
        spinSpeed = typeof freqVal === 'number' ? Math.max(0.2, freqVal / 25) : isRunning ? 1.4 : 0;
      }

      if (refs.primaryShape) refs.primaryShape.stroke = color;
      if (refs.spinTarget) {
        for (const child of refs.spinTarget.children) {
          if ('stroke' in child) child.stroke = color;
          if (child === refs.ledDot && 'fill' in child) child.fill = color;
        }
      }
      if (refs.statusPillBg && refs.statusPillText) {
        refs.statusPillBg.fill = evaluated.alarm
          ? theme.alarmBg
          : isRunning
            ? theme.successSoft
            : theme.surfaceMuted;
        refs.statusPillBg.stroke = color;
        refs.statusPillText.fill = color;
        refs.statusPillText.text = evaluated.alarm
          ? (evaluated.badgeText ?? '故障')
          : typeof freqVal === 'number'
            ? `${isRunning ? '运行' : '停机'} · ${formatNumber(freqVal)}Hz`
            : isRunning
              ? '运行中'
              : '已停机';
      }
    } else if (widget.kind === 'blower' && widget.category === 'industrial') {
      const runVal = evaluated.semantic.run;
      const freqVal = evaluated.semantic.freq;
      const isRunning = runVal === true || (typeof freqVal === 'number' && freqVal > 0);
      const color = evaluated.alarm ? theme.alarm : isRunning ? theme.brand : theme.muted;

      if (runVal !== null || freqVal !== null) {
        spinActive = isRunning;
        spinSpeed = typeof freqVal === 'number' ? Math.max(0, freqVal / 20) : isRunning ? 1.2 : 0;
      }

      if (refs.primaryShape) refs.primaryShape.stroke = color;
      if (refs.ledDot)
        refs.ledDot.fill = evaluated.alarm ? theme.alarm : isRunning ? theme.success : theme.muted;
      if (refs.valueText) {
        refs.valueText.text =
          typeof freqVal === 'number'
            ? `${widget.name} · ${formatNumber(freqVal)}Hz`
            : `${widget.name} · ${isRunning ? '运行' : '停机'}`;
      }
    } else if (widget.kind === 'valve' && widget.category === 'industrial') {
      const openVal = evaluated.semantic.open;
      const isOpen = openVal !== false;
      const color = evaluated.alarm
        ? theme.alarm
        : openVal === null
          ? theme.muted
          : isOpen
            ? theme.success
            : theme.muted;
      if (refs.valveWings) {
        for (const wing of refs.valveWings) {
          wing.fill = color;
          wing.stroke = color;
        }
      }
      if (refs.primaryShape) refs.primaryShape.stroke = color;
      if (refs.titleText) {
        refs.titleText.text =
          openVal === null ? widget.name : `${widget.name} · ${isOpen ? '开' : '关'}`;
      }
    } else if (widget.kind === 'tank' && widget.category === 'industrial') {
      const levelVal = evaluated.semantic.level;
      const levelTagId = widget.semantic.level;
      const tagMeta = levelTagId ? DEMO_TAG_MAP.get(levelTagId) : undefined;
      const min = tagMeta?.min ?? 0;
      const max = tagMeta?.max ?? 10;
      const numVal = typeof levelVal === 'number' ? levelVal : null;
      const ratio =
        numVal !== null
          ? Math.max(0.06, Math.min(1, (numVal - min) / Math.max(0.1, max - min)))
          : 0.45;

      const { width, height } = widget.frame;
      const innerH = Math.max(16, height - 10);
      const liqH = innerH * ratio;
      const liqY = height / 2 - 5 - liqH;
      const fillColor = evaluated.alarm ? theme.alarm : (widget.appearance.fill ?? '#0ea5e9');

      if (refs.liquidRect && refs.liquidLine) {
        refs.liquidRect.y = liqY;
        refs.liquidRect.height = liqH;
        refs.liquidRect.fill = fillColor;
        refs.liquidLine.points = [-width / 2 + 5, liqY, width / 2 - 5, liqY];
        refs.liquidLine.stroke = evaluated.alarm ? '#fca5a5' : '#7dd3fc';
      }
      if (refs.liquidPctText) {
        refs.liquidPctText.text = `${Math.round(ratio * 100)}%`;
        refs.liquidPctText.fill = ratio >= 0.55 || theme.isDark ? '#ffffff' : theme.text;
      }
      if (refs.valueText) {
        refs.valueText.text =
          numVal !== null
            ? `${tagMeta?.name ?? '当前值'} ${formatNumber(numVal)}${tagMeta?.unit ? ` ${tagMeta.unit}` : ''}`
            : '未绑定数据';
      }
      if (refs.primaryShape) {
        refs.primaryShape.stroke = evaluated.alarm
          ? theme.alarm
          : (widget.appearance.stroke ?? theme.border);
      }
    } else if (widget.kind === 'gauge' && widget.category === 'industrial') {
      const raw = evaluated.semantic.value;
      const numVal = typeof raw === 'number' ? raw : null;
      const min = widget.range.min;
      const max = Math.max(min + 0.001, widget.range.max);
      const ratio = numVal !== null ? Math.max(0, Math.min(1, (numVal - min) / (max - min))) : 0;
      const deg = -135 + ratio * 270;
      if (refs.gaugeNeedle) {
        refs.gaugeNeedle.rotation = deg;
      }
      if (refs.primaryShape) {
        refs.primaryShape.stroke = evaluated.alarm ? theme.alarm : theme.border;
      }
      if (refs.valueText) {
        const unit = widget.unit ?? '';
        refs.valueText.fill = evaluated.alarm ? theme.alarm : theme.text;
        refs.valueText.text =
          numVal !== null ? `${formatNumber(numVal)}${unit ? ` ${unit}` : ''}` : '—';
      }
    } else if (isPipeKind(widget.kind) && widget.category === 'industrial') {
      const rawFlow = evaluated.semantic.flow;
      const isFlowing =
        typeof rawFlow === 'number'
          ? rawFlow !== 0
          : typeof rawFlow === 'boolean'
            ? rawFlow
            : flowActive;
      flowActive = isFlowing && (rawFlow === null ? flowActive : true);
      if (typeof rawFlow === 'number') {
        flowSpeed = Math.max(0.25, Math.min(2.6, Math.abs(rawFlow) / 90));
        flowReverse = rawFlow < 0;
      }
      const fluidColor = evaluated.alarm
        ? theme.alarm
        : flowActive
          ? (widget.appearance.fill ?? theme.brand)
          : theme.muted;
      if (refs.pipeWavePaths) {
        for (const wave of refs.pipeWavePaths) {
          wave.stroke = fluidColor;
          wave.opacity = flowActive ? 0.45 : 0.14;
        }
      }
      if (refs.pipeArrows) {
        for (const arrow of refs.pipeArrows) {
          arrow.el.stroke = fluidColor;
          arrow.el.fill = flowActive ? '#ffffff' : theme.muted;
        }
      }
    } else if (widget.category === 'primitive') {
      if (widget.kind === 'rect' || widget.kind === 'circle') {
        if (refs.primaryShape) {
          refs.primaryShape.fill = evaluated.appearance.fill;
          refs.primaryShape.stroke = evaluated.appearance.stroke;
          refs.primaryShape.strokeWidth = evaluated.appearance.strokeWidth;
        }
        if (refs.valueText && evaluated.appearance.text !== null) {
          refs.valueText.text = evaluated.appearance.text;
        }
      } else if (widget.kind === 'button') {
        if (refs.primaryShape) {
          refs.primaryShape.fill = evaluated.appearance.fill;
          refs.primaryShape.stroke = evaluated.appearance.stroke;
        }
        if (refs.valueText) {
          refs.valueText.text = evaluated.appearance.text ?? widget.name;
          refs.valueText.fill = evaluated.appearance.textColor;
        }
      } else if (widget.kind === 'indicator') {
        if (refs.ledDot) {
          refs.ledDot.fill = evaluated.appearance.fill;
        }
        if (refs.primaryShape) {
          refs.primaryShape.stroke = evaluated.appearance.fill;
          if (!('cornerRadius' in refs.primaryShape)) {
            refs.primaryShape.fill = evaluated.appearance.fill;
          }
        }
        if (refs.valueText) {
          const val = widget.valueTagId ? values[widget.valueTagId] : null;
          refs.valueText.text =
            evaluated.appearance.text ??
            (typeof val === 'string'
              ? val
              : typeof val === 'boolean'
                ? val
                  ? '运行'
                  : '停机'
                : widget.name);
        }
      } else if (widget.kind === 'text' && refs.valueText) {
        const tagMeta = widget.valueTagId ? DEMO_TAG_MAP.get(widget.valueTagId) : undefined;
        const val = widget.valueTagId ? values[widget.valueTagId] : null;
        if (val !== null && val !== undefined) {
          const formatted = typeof val === 'number' ? formatNumber(val) : String(val);
          const prefix = widget.appearance.text ?? widget.name;
          refs.valueText.text = `${prefix}：${formatted}${tagMeta?.unit ? ` ${tagMeta.unit}` : ''}`;
        } else {
          refs.valueText.text = evaluated.appearance.text ?? widget.name;
        }
        const defaultDarkText =
          evaluated.appearance.textColor.toLowerCase() === '#0f172a' ||
          evaluated.appearance.textColor.toLowerCase() === '#000000';
        const resolvedTextColor =
          theme.isDark && defaultDarkText ? theme.text : evaluated.appearance.textColor;
        refs.valueText.fill = evaluated.alarm ? theme.alarm : resolvedTextColor;
      }
    }

    refs.spinActive = spinActive;
    refs.spinSpeed = spinSpeed;
    refs.flowActive = flowActive;
    refs.flowSpeed = flowSpeed;
    refs.flowReverse = flowReverse;
    refs.blinkActive = blinkActive;
    refs.pulseActive = pulseActive;
    refs.floatActive = floatActive;
    refs.shakeActive = shakeActive;
  };

  const setSelected = (ids: readonly string[]) => {
    if (!app.editor) {
      return;
    }
    suppressSelectEvent = true;
    try {
      if (!editable || ids.length === 0) {
        app.editor.cancel();
        return;
      }
      const targets = ids
        .map((id) => refsMap.get(id)?.root)
        .filter((node): node is Box => node !== undefined);
      if (targets.length === 0) {
        app.editor.cancel();
      } else {
        app.editor.select(targets.length === 1 ? targets[0]! : targets);
      }
    } finally {
      suppressSelectEvent = false;
    }
  };

  const fitToArtboard = (padding: number = 32): number => {
    if (!currentCanvas) {
      return 1;
    }
    const hostW = host.clientWidth || 960;
    const hostH = host.clientHeight || 540;

    let minX = 0;
    let minY = 0;
    let boxW = currentCanvas.artboard.width;
    let boxH = currentCanvas.artboard.height;

    if (!editable && currentCanvas.widgets.length > 0) {
      // Fit tightly around the actual process widgets in preview/embedded mode
      // (ignoring full-width decorative header banners so equipment fills the frame).
      const contentWidgets = currentCanvas.widgets.filter(
        (widget) =>
          !(
            widget.category === 'primitive' &&
            (widget.kind === 'rect' || widget.kind === 'text') &&
            widget.frame.y < 120 &&
            (widget.frame.width >= currentCanvas!.artboard.width * 0.8 ||
              widget.id.includes('title'))
          ),
      );
      const targets = contentWidgets.length > 0 ? contentWidgets : currentCanvas.widgets;
      const topPad = 48;
      const sidePad = 36;
      const bottomPad = 44;
      minX = Math.min(...targets.map((w) => w.frame.x)) - sidePad;
      minY = Math.min(...targets.map((w) => w.frame.y)) - topPad;
      const maxX = Math.max(...targets.map((w) => w.frame.x + w.frame.width)) + sidePad;
      const maxY = Math.max(...targets.map((w) => w.frame.y + w.frame.height)) + bottomPad;
      boxW = Math.max(200, maxX - minX);
      boxH = Math.max(150, maxY - minY);
    }

    const scaleX = Math.max(0.1, hostW - padding * 2) / boxW;
    const scaleY = Math.max(0.1, hostH - padding * 2) / boxH;
    const nextScale = Math.max(0.1, Math.min(2, Math.min(scaleX, scaleY)));
    app.tree.scale = nextScale;
    app.tree.x = (hostW - boxW * nextScale) / 2 - minX * nextScale;
    app.tree.y = (hostH - boxH * nextScale) / 2 - minY * nextScale;
    if (Math.abs(nextScale - lastZoomBroadcast) > 0.005) {
      lastZoomBroadcast = nextScale;
      options.callbacks?.onZoomChange?.(nextScale);
    }
    return nextScale;
  };

  const syncCanvas = (canvas: Canvas, selectedIds?: readonly string[]) => {
    currentCanvas = canvas;
    app.fill = embedded ? (canvas.background ?? theme.artboardBg) : theme.stageBg;
    renderArtboard(canvas);

    staticLayer.clear();
    dynamicLayer.clear();
    refsMap.clear();

    for (const widget of canvas.widgets) {
      const refs = buildWidgetVisual(rt, widget, editable, theme);
      refs.root.on(LeaferPointerEvent.ENTER, (event: LeaferPointerEvent) => {
        const origin = event.origin as { clientX?: number; clientY?: number } | undefined;
        options.callbacks?.onWidgetHover?.({
          widgetId: widget.id,
          clientX: origin?.clientX ?? 0,
          clientY: origin?.clientY ?? 0,
        });
      });
      refs.root.on(LeaferPointerEvent.LEAVE, () => {
        options.callbacks?.onWidgetHover?.(null);
      });
      refs.root.on(LeaferPointerEvent.TAP, (event: LeaferPointerEvent) => {
        if (editable) {
          return;
        }
        const origin = event.origin as { clientX?: number; clientY?: number } | undefined;
        options.callbacks?.onWidgetClick?.({
          widgetId: widget.id,
          clientX: origin?.clientX ?? 0,
          clientY: origin?.clientY ?? 0,
        });
      });

      if (isDynamicWidget(widget)) {
        dynamicLayer.add(refs.root);
      } else {
        staticLayer.add(refs.root);
      }
      refsMap.set(widget.id, refs);
      applyWidgetTelemetry(refs, currentReadings);
    }

    app.editor.visible = editable;
    app.editor.hittable = editable;
    if (selectedIds) {
      setSelected(selectedIds);
    }
    if (!hasFittedOnce) {
      hasFittedOnce = true;
      fitToArtboard(editable ? 36 : 20);
    }
  };

  // rAF loop with viewport culling + LOD (`scale < 0.45`)
  let rafId = 0;
  let lastNow = performance.now();

  const tick = (now: number) => {
    const dt = Math.min(0.1, (now - lastNow) / 1000);
    lastNow = now;
    const tSec = now / 1000;

    const scale = Math.max(0.05, Number(app.tree.scale ?? 1));
    if (Math.abs(scale - lastZoomBroadcast) > 0.01) {
      lastZoomBroadcast = scale;
      options.callbacks?.onZoomChange?.(scale);
    }

    const tx = Number(app.tree.x ?? 0);
    const ty = Number(app.tree.y ?? 0);
    const viewMinX = -tx / scale - VIEWPORT_CULL_MARGIN;
    const viewMinY = -ty / scale - VIEWPORT_CULL_MARGIN;
    const viewMaxX = ((host.clientWidth || 1200) - tx) / scale + VIEWPORT_CULL_MARGIN;
    const viewMaxY = ((host.clientHeight || 800) - ty) / scale + VIEWPORT_CULL_MARGIN;

    const widgetCount = currentCanvas?.widgets.length ?? 0;
    const lodLow = scale < 0.25 || (widgetCount >= 60 && scale < LOD_SCALE_THRESHOLD);
    if (lodLow !== lastLodLow) {
      lastLodLow = lodLow;
      options.callbacks?.onLodChange?.(lodLow);
      for (const refs of refsMap.values()) {
        if (refs.pipeArrows) {
          for (const arrow of refs.pipeArrows) {
            arrow.el.visible = !lodLow;
          }
        }
        if (refs.titleText && refs.widget.kind !== 'text') {
          refs.titleText.visible = !lodLow;
        }
      }
    }

    const allowAnim = !editable || animateInEdit;

    for (const refs of refsMap.values()) {
      const { frame } = refs.widget;
      if (
        frame.x + frame.width < viewMinX ||
        frame.x > viewMaxX ||
        frame.y + frame.height < viewMinY ||
        frame.y > viewMaxY
      ) {
        continue;
      }

      if (!allowAnim) {
        continue;
      }

      if (refs.spinActive && refs.spinTarget && refs.spinSpeed > 0) {
        refs.spinAngle = (refs.spinAngle + 140 * refs.spinSpeed * dt) % 360;
        refs.spinTarget.rotation = refs.spinAngle;
      }

      if (refs.alarmBox && refs.isAlarmed) {
        refs.alarmBox.opacity = 0.4 + 0.6 * Math.abs(Math.sin(tSec * 4.5));
      } else if (refs.blinkActive) {
        refs.animGroup.opacity = 0.45 + 0.55 * Math.abs(Math.sin(tSec * 3.5));
      } else {
        refs.animGroup.opacity = 1;
      }

      if (!lodLow) {
        if (refs.pulseActive) {
          const factor = 1 + 0.06 * Math.sin(tSec * 3.2);
          refs.animGroup.scaleX = factor;
          refs.animGroup.scaleY = factor;
        } else {
          refs.animGroup.scaleX = 1;
          refs.animGroup.scaleY = 1;
        }

        if (refs.floatActive) {
          refs.animGroup.y = frame.height / 2 + Math.sin(tSec * 2.5) * 5;
        } else {
          refs.animGroup.y = frame.height / 2;
        }

        if (refs.shakeActive) {
          refs.animGroup.x = frame.width / 2 + Math.sin(tSec * 28) * 2.5;
        } else {
          refs.animGroup.x = frame.width / 2;
        }

        if (refs.flowActive && refs.pipeArrows && isPipeKind(refs.widget.kind)) {
          const delta = 0.34 * refs.flowSpeed * dt;
          const points = refs.widget.kind === 'pipe_poly' ? refs.widget.points : undefined;
          for (const arrow of refs.pipeArrows) {
            arrow.phase = (arrow.phase + delta) % 1;
            const t = refs.flowReverse ? 1 - arrow.phase : arrow.phase;
            const pt = samplePipeTrack(
              refs.widget.kind,
              frame.width,
              frame.height,
              points,
              t,
              arrow.trackIndex,
            );
            arrow.el.x = pt.x;
            arrow.el.y = pt.y;
            arrow.el.rotation = refs.flowReverse ? pt.deg + 180 : pt.deg;
          }
        }
      }
    }

    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  return {
    syncCanvas,

    applyTelemetrySnapshot(readings) {
      currentReadings = readings;
      for (const refs of refsMap.values()) {
        applyWidgetTelemetry(refs, readings);
      }
    },

    setEditable(nextEditable) {
      editable = nextEditable;
      app.editor.visible = nextEditable;
      app.editor.hittable = nextEditable;
      if (currentCanvas) {
        syncCanvas(currentCanvas);
      }
    },

    setGridSnap(enabled) {
      gridSnap = enabled;
    },

    setAnimateInEdit(enabled) {
      animateInEdit = enabled;
    },

    setSelected,

    refreshTheme() {
      theme = readScadaPalette();
      app.fill = embedded ? (currentCanvas?.background ?? theme.artboardBg) : theme.stageBg;
      app.editor.stroke = theme.brand;
      if (currentCanvas) {
        syncCanvas(currentCanvas);
      }
    },

    fitToArtboard,

    setZoom(zoom) {
      const clamped = Math.max(0.1, Math.min(3, zoom));
      const hostW = host.clientWidth || 960;
      const hostH = host.clientHeight || 540;
      const currentScale = Math.max(0.05, Number(app.tree.scale ?? 1));
      const cx = (hostW / 2 - Number(app.tree.x ?? 0)) / currentScale;
      const cy = (hostH / 2 - Number(app.tree.y ?? 0)) / currentScale;
      app.tree.scale = clamped;
      app.tree.x = hostW / 2 - cx * clamped;
      app.tree.y = hostH / 2 - cy * clamped;
      lastZoomBroadcast = clamped;
      options.callbacks?.onZoomChange?.(clamped);
    },

    getZoom: () => Math.max(0.05, Number(app.tree.scale ?? 1)),

    clientToWorld(clientX, clientY) {
      const rect = host.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      const scale = Math.max(0.05, Number(app.tree.scale ?? 1));
      const tx = Number(app.tree.x ?? 0);
      const ty = Number(app.tree.y ?? 0);
      return {
        x: (localX - tx) / scale,
        y: (localY - ty) / scale,
      };
    },

    destroy() {
      cancelAnimationFrame(rafId);
      clearGuides();
      app.destroy();
    },
  };
}
