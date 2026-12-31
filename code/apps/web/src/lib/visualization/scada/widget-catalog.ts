import {
  widgetSchema,
  type Condition,
  type IndustrialKind,
  type PrimitiveKind,
  type Widget,
} from '@iot-scada/shared';
import type { DemoTag } from '../demo-tags';
import { createVisualizationId } from '../visualization-repository';
import { snapToGrid } from './pipe-geometry';

export type CatalogWidgetKind = PrimitiveKind | IndustrialKind;

export interface PaletteGroupEntry {
  id: string;
  label: string;
  defaultKind: CatalogWidgetKind;
  category: 'primitive' | 'industrial';
  width: number;
  height: number;
  /** Optional pipe fitting sub-kinds shown when expanding the pipe entry. */
  subKinds?: readonly { kind: IndustrialKind; label: string; width: number; height: number }[];
}

export const PRIMITIVE_PALETTE: readonly PaletteGroupEntry[] = [
  { id: 'rect', label: '矩形', defaultKind: 'rect', category: 'primitive', width: 160, height: 96 },
  {
    id: 'circle',
    label: '圆形',
    defaultKind: 'circle',
    category: 'primitive',
    width: 96,
    height: 96,
  },
  {
    id: 'text',
    label: '文本/数值',
    defaultKind: 'text',
    category: 'primitive',
    width: 220,
    height: 44,
  },
  {
    id: 'indicator',
    label: '指示灯',
    defaultKind: 'indicator',
    category: 'primitive',
    width: 56,
    height: 56,
  },
  {
    id: 'polyline',
    label: '折线/箭头',
    defaultKind: 'polyline',
    category: 'primitive',
    width: 160,
    height: 40,
  },
  {
    id: 'button',
    label: '控制按钮',
    defaultKind: 'button',
    category: 'primitive',
    width: 140,
    height: 48,
  },
];

export const PIPE_FITTING_SUBKINDS: readonly {
  kind: IndustrialKind;
  label: string;
  width: number;
  height: number;
}[] = [
  { kind: 'pipe_straight', label: '直管', width: 160, height: 32 },
  { kind: 'pipe_elbow', label: '90° 弯管', width: 120, height: 120 },
  { kind: 'pipe_tee', label: 'T 型三通', width: 144, height: 104 },
  { kind: 'pipe_poly', label: '折线管', width: 192, height: 120 },
];

export const INDUSTRIAL_PALETTE: readonly PaletteGroupEntry[] = [
  {
    id: 'pipe',
    label: '工艺管道',
    defaultKind: 'pipe_straight',
    category: 'industrial',
    width: 160,
    height: 32,
    subKinds: PIPE_FITTING_SUBKINDS,
  },
  {
    id: 'pump',
    label: '水泵',
    defaultKind: 'pump',
    category: 'industrial',
    width: 112,
    height: 112,
  },
  {
    id: 'blower',
    label: '风机',
    defaultKind: 'blower',
    category: 'industrial',
    width: 112,
    height: 112,
  },
  {
    id: 'valve',
    label: '阀门',
    defaultKind: 'valve',
    category: 'industrial',
    width: 96,
    height: 96,
  },
  {
    id: 'tank',
    label: '液位罐',
    defaultKind: 'tank',
    category: 'industrial',
    width: 180,
    height: 220,
  },
  {
    id: 'gauge',
    label: '指针仪表',
    defaultKind: 'gauge',
    category: 'industrial',
    width: 160,
    height: 160,
  },
];

export interface SemanticSlotMeta {
  slot: string;
  label: string;
  required?: boolean;
  hint?: string;
}

export const INDUSTRIAL_SEMANTIC_SLOTS: Record<IndustrialKind, readonly SemanticSlotMeta[]> = {
  pump: [
    { slot: 'run', label: '运行状态 Tag', required: true, hint: '布尔' },
    { slot: 'freq', label: '频率/转速 Tag', hint: 'Hz' },
    { slot: 'fault', label: '故障告警 Tag', hint: '布尔' },
  ],
  blower: [
    { slot: 'run', label: '运行状态 Tag', required: true, hint: '布尔' },
    { slot: 'freq', label: '频率/转速 Tag', hint: 'Hz' },
    { slot: 'fault', label: '故障告警 Tag', hint: '布尔' },
  ],
  valve: [
    { slot: 'open', label: '开关状态 Tag', required: true, hint: '布尔' },
    { slot: 'fault', label: '故障告警 Tag', hint: '布尔' },
  ],
  tank: [
    { slot: 'level', label: '液位 Tag', required: true, hint: '数值' },
    { slot: 'lowAlarm', label: '低液位告警 Tag', hint: '布尔' },
    { slot: 'highAlarm', label: '高液位告警 Tag', hint: '布尔' },
  ],
  gauge: [
    { slot: 'value', label: '测量值 Tag', required: true, hint: '数值' },
    { slot: 'fault', label: '故障告警 Tag', hint: '布尔' },
  ],
  pipe_straight: [{ slot: 'flow', label: '流量/启停 Tag', required: true, hint: '数值或布尔' }],
  pipe_elbow: [{ slot: 'flow', label: '流量/启停 Tag', required: true, hint: '数值或布尔' }],
  pipe_tee: [{ slot: 'flow', label: '流量/启停 Tag', required: true, hint: '数值或布尔' }],
  pipe_poly: [{ slot: 'flow', label: '流量/启停 Tag', required: true, hint: '数值或布尔' }],
};

export const WIDGET_KIND_LABELS: Record<CatalogWidgetKind, string> = {
  rect: '矩形',
  circle: '圆形',
  text: '文本/数值',
  indicator: '指示灯',
  polyline: '折线/箭头',
  button: '控制按钮',
  pipe_straight: '直管',
  pipe_elbow: '90° 弯管',
  pipe_tee: 'T 型三通',
  pipe_poly: '折线管',
  pump: '水泵',
  blower: '风机',
  valve: '阀门',
  tank: '液位罐',
  gauge: '指针仪表',
};

export interface CreateWidgetPosition {
  x: number;
  y: number;
  snap?: boolean;
}

const DEFAULT_SIZE: Record<CatalogWidgetKind, { width: number; height: number }> = {
  rect: { width: 160, height: 96 },
  circle: { width: 96, height: 96 },
  text: { width: 220, height: 44 },
  indicator: { width: 56, height: 56 },
  polyline: { width: 160, height: 40 },
  button: { width: 140, height: 48 },
  pipe_straight: { width: 160, height: 32 },
  pipe_elbow: { width: 120, height: 120 },
  pipe_tee: { width: 144, height: 104 },
  pipe_poly: { width: 192, height: 120 },
  pump: { width: 112, height: 112 },
  blower: { width: 112, height: 112 },
  valve: { width: 96, height: 96 },
  tank: { width: 180, height: 220 },
  gauge: { width: 160, height: 160 },
};

/**
 * Instantiates a schema-valid default `Widget` centered on `(position.x, position.y)`,
 * storing top-left coordinates in `frame.x` / `frame.y` with optional 8px snapping.
 */
export function createWidgetFromCatalog(
  kind: CatalogWidgetKind,
  position: CreateWidgetPosition,
): Widget {
  const { width, height } = DEFAULT_SIZE[kind];
  const rawX = position.x - width / 2;
  const rawY = position.y - height / 2;
  const x = position.snap === false ? Math.round(rawX) : snapToGrid(rawX);
  const y = position.snap === false ? Math.round(rawY) : snapToGrid(rawY);
  const id = createVisualizationId('widget');
  const frame = { x, y, width, height, rotation: 0 };

  switch (kind) {
    case 'rect':
      return widgetSchema.parse({
        id,
        category: 'primitive',
        kind,
        name: '矩形',
        frame,
        appearance: { fill: '#e0f2fe', stroke: '#0284c7', strokeWidth: 2, text: '模块' },
      });
    case 'circle':
      return widgetSchema.parse({
        id,
        category: 'primitive',
        kind,
        name: '圆形',
        frame,
        appearance: { fill: '#e0f2fe', stroke: '#0284c7', strokeWidth: 2 },
      });
    case 'text':
      return widgetSchema.parse({
        id,
        category: 'primitive',
        kind,
        name: '文本/数值',
        frame,
        appearance: { text: '工艺说明文本', textColor: '#0f172a', fontSize: 18 },
      });
    case 'indicator':
      return widgetSchema.parse({
        id,
        category: 'primitive',
        kind,
        name: '指示灯',
        frame,
        appearance: { fill: '#16a34a', stroke: '#15803d', strokeWidth: 2 },
      });
    case 'polyline':
      return widgetSchema.parse({
        id,
        category: 'primitive',
        kind,
        name: '折线/箭头',
        frame,
        appearance: { stroke: '#0284c7', strokeWidth: 3 },
        points: [
          { x: 8, y: height / 2 },
          { x: width - 8, y: height / 2 },
        ],
      });
    case 'button':
      return widgetSchema.parse({
        id,
        category: 'primitive',
        kind,
        name: '控制按钮',
        frame,
        appearance: { fill: '#0284c7', stroke: '#0369a1', text: '启停控制', textColor: '#ffffff' },
      });
    case 'pump':
    case 'blower':
      return widgetSchema.parse({
        id,
        category: 'industrial',
        kind,
        name: kind === 'pump' ? '水泵' : '风机',
        frame,
        appearance: { fill: '#0284c7', stroke: '#0284c7', strokeWidth: 3 },
        common: {
          animations: [{ id: createVisualizationId('anim'), type: 'spin', enabled: true }],
        },
      });
    case 'valve':
      return widgetSchema.parse({
        id,
        category: 'industrial',
        kind,
        name: '阀门',
        frame,
        appearance: { fill: '#16a34a', stroke: '#16a34a', strokeWidth: 2 },
      });
    case 'tank':
      return widgetSchema.parse({
        id,
        category: 'industrial',
        kind,
        name: '液位罐',
        frame,
        appearance: { fill: '#0ea5e9', stroke: '#0369a1', strokeWidth: 2 },
      });
    case 'gauge':
      return widgetSchema.parse({
        id,
        category: 'industrial',
        kind,
        name: '指针仪表',
        frame,
        appearance: { fill: '#0284c7', stroke: '#0284c7', strokeWidth: 2 },
        range: { min: 0, max: 100 },
        unit: '',
      });
    case 'pipe_straight':
    case 'pipe_elbow':
    case 'pipe_tee':
    case 'pipe_poly':
      return widgetSchema.parse({
        id,
        category: 'industrial',
        kind,
        name: WIDGET_KIND_LABELS[kind],
        frame,
        appearance: { fill: '#0ea5e9', stroke: '#475569' },
        ...(kind === 'pipe_poly'
          ? {
              points: [
                { x: 10, y: height / 2 },
                { x: Math.round(width * 0.45), y: height / 2 },
                { x: Math.round(width * 0.45), y: 24 },
                { x: width - 10, y: 24 },
              ],
            }
          : {}),
        common: {
          animations: [{ id: createVisualizationId('anim'), type: 'flow', enabled: true }],
        },
      });
  }
}

function collectConditionTagIds(condition: Condition | null | undefined, out: Set<string>): void {
  if (!condition) {
    return;
  }
  for (const predicate of condition.predicates) {
    out.add(predicate.tagId);
  }
}

/** Collects every distinct Tag id referenced by a Widget (slots, rules, animations, actions). */
export function extractWidgetBoundTagIds(widget: Widget): string[] {
  const tags = new Set<string>();
  if (widget.category === 'primitive' && widget.valueTagId) {
    tags.add(widget.valueTagId);
  }
  if (widget.category === 'industrial') {
    for (const tagId of Object.values(widget.semantic)) {
      if (tagId) {
        tags.add(tagId);
      }
    }
  }
  for (const rule of widget.styleRules) {
    collectConditionTagIds(rule.condition, tags);
  }
  collectConditionTagIds(widget.common.visibleRule, tags);
  collectConditionTagIds(widget.common.alarmRule.condition, tags);
  for (const animation of widget.common.animations) {
    collectConditionTagIds(animation.condition, tags);
    if (animation.speedTagId) {
      tags.add(animation.speedTagId);
    }
  }
  const action = widget.common.interaction.action;
  if (action.type === 'toggleTag' || action.type === 'writeTag') {
    tags.add(action.tagId);
  } else if (action.type === 'controlPopover') {
    tags.add(action.tagId);
    if (action.setpointTagId) {
      tags.add(action.setpointTagId);
    }
  }
  return [...tags];
}

export interface WritableControls {
  toggleTag: DemoTag | null;
  setpointTag: DemoTag | null;
}

/**
 * Resolves writable boolean toggle and numeric setpoint Tags bound to a Widget
 * so runtime click interactions can offer instant simulated write-back controls.
 */
export function resolveWritableControls(
  widget: Widget,
  tagMap: ReadonlyMap<string, DemoTag>,
): WritableControls {
  let toggleTag: DemoTag | null = null;
  let setpointTag: DemoTag | null = null;

  const tryTag = (tagId: string | null | undefined) => {
    if (!tagId) {
      return;
    }
    const tag = tagMap.get(tagId);
    if (!tag || tag.accessMode !== 'rw') {
      return;
    }
    if (!toggleTag && tag.dataType === 'boolean') {
      toggleTag = tag;
    } else if (!setpointTag && tag.dataType === 'number') {
      setpointTag = tag;
    }
  };

  const action = widget.common.interaction.action;
  if (action.type === 'controlPopover') {
    tryTag(action.tagId);
    tryTag(action.setpointTagId);
  } else if (action.type === 'toggleTag' || action.type === 'writeTag') {
    tryTag(action.tagId);
  }

  if (widget.category === 'industrial') {
    if ('run' in widget.semantic) {
      tryTag(widget.semantic.run);
    }
    if ('open' in widget.semantic) {
      tryTag(widget.semantic.open);
    }
    if ('freq' in widget.semantic) {
      tryTag(widget.semantic.freq);
    }
  }

  return { toggleTag, setpointTag };
}
