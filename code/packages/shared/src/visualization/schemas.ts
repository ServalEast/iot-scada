import { z } from 'zod';
import { telemetryValueSchema } from '../telemetry';

export const VISUALIZATION_SCHEMA_VERSION = 1;
export const VISUALIZATION_EXPORT_FORMAT = 'iot-scada.visualization';

export const CANVAS_NAME_MAX_LENGTH = 80;
export const DASHBOARD_NAME_MAX_LENGTH = 80;
export const PANEL_TITLE_MAX_LENGTH = 80;

const visualizationIdSchema = z.string().min(1);
const visualizationNameSchema = z.string().trim().min(1).max(CANVAS_NAME_MAX_LENGTH);

// ---------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------

export const pointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

export type Point = z.infer<typeof pointSchema>;

export const frameSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().positive(),
  height: z.number().positive(),
  rotation: z.number().finite().default(0),
});

export type WidgetFrame = z.infer<typeof frameSchema>;

/**
 * Partial visual overrides. The canonical default appearance lives in
 * `rules.ts` (`DEFAULT_APPEARANCE`); a resolved appearance is a full record.
 */
export const appearanceSchema = z.object({
  fill: z.string().optional(),
  stroke: z.string().optional(),
  strokeWidth: z.number().nonnegative().optional(),
  textColor: z.string().optional(),
  fontSize: z.number().positive().optional(),
  text: z.string().optional(),
  opacity: z.number().min(0).max(1).optional(),
  visible: z.boolean().optional(),
});

export type Appearance = z.infer<typeof appearanceSchema>;

export const comparisonOperators = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte'] as const;
export const comparisonOperatorSchema = z.enum(comparisonOperators);
export type ComparisonOperator = z.infer<typeof comparisonOperatorSchema>;

export const tagPredicateSchema = z.object({
  tagId: z.string().min(1),
  operator: comparisonOperatorSchema,
  value: telemetryValueSchema,
});

export type TagPredicate = z.infer<typeof tagPredicateSchema>;

/** A rule condition: every (`all`) or at least one (`any`) predicate must hold. */
export const conditionSchema = z.object({
  match: z.enum(['all', 'any']).default('all'),
  predicates: z.array(tagPredicateSchema).min(1),
});

export type Condition = z.infer<typeof conditionSchema>;

export const styleRuleSchema = z.object({
  id: z.string().min(1),
  label: z.string().optional(),
  condition: conditionSchema,
  style: appearanceSchema,
});

export type StyleRule = z.infer<typeof styleRuleSchema>;

// ---------------------------------------------------------------------------
// L0 common widget behaviour
// ---------------------------------------------------------------------------

export const alarmRuleSchema = z.object({
  /** Toggles the condition-based alarm rule below. A `true` industrial `fault` slot always alarms. */
  enabled: z.boolean().default(false),
  condition: conditionSchema.nullable().default(null),
  style: appearanceSchema.optional(),
  badgeText: z.string().optional(),
});

export type AlarmRule = z.infer<typeof alarmRuleSchema>;

export const animationTypes = [
  'spin',
  'flow',
  'blink',
  'pulse',
  'float',
  'shake',
  'level',
  'needle',
] as const;
export const animationTypeSchema = z.enum(animationTypes);
export type AnimationType = z.infer<typeof animationTypeSchema>;

export const animationSchema = z.object({
  id: z.string().min(1),
  type: animationTypeSchema,
  enabled: z.boolean().default(true),
  condition: conditionSchema.nullable().optional(),
  /** Optional Tag that scales animation speed (e.g. blower frequency, flow). */
  speedTagId: z.string().min(1).nullable().optional(),
  durationMs: z.number().positive().optional(),
});

export type WidgetAnimation = z.infer<typeof animationSchema>;

export const widgetActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({ type: z.literal('toggleTag'), tagId: z.string().min(1) }),
  z.object({ type: z.literal('writeTag'), tagId: z.string().min(1), value: telemetryValueSchema }),
  z.object({ type: z.literal('detail') }),
  z.object({
    type: z.literal('navigate'),
    targetType: z.enum(['canvas', 'dashboard']),
    targetId: z.string().min(1),
  }),
  z.object({
    type: z.literal('controlPopover'),
    tagId: z.string().min(1),
    setpointTagId: z.string().min(1).nullable().optional(),
  }),
]);

export type WidgetAction = z.infer<typeof widgetActionSchema>;

export const interactionSchema = z.object({
  tooltip: z.boolean().default(true),
  action: widgetActionSchema.prefault({ type: 'none' }),
});

export type WidgetInteraction = z.infer<typeof interactionSchema>;

export const widgetCommonSchema = z.object({
  /** When set, the widget is only visible while the condition holds. */
  visibleRule: conditionSchema.nullable().default(null),
  animations: z.array(animationSchema).default([]),
  alarmRule: alarmRuleSchema.prefault({}),
  interaction: interactionSchema.prefault({}),
});

export type WidgetCommon = z.infer<typeof widgetCommonSchema>;

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------

export const widgetCategories = ['primitive', 'industrial'] as const;
export type WidgetCategory = (typeof widgetCategories)[number];

export const primitiveKinds = [
  'rect',
  'circle',
  'text',
  'indicator',
  'polyline',
  'button',
] as const;
export const primitiveKindSchema = z.enum(primitiveKinds);
export type PrimitiveKind = z.infer<typeof primitiveKindSchema>;

export const industrialKinds = [
  'pump',
  'blower',
  'valve',
  'tank',
  'gauge',
  'pipe_straight',
  'pipe_elbow',
  'pipe_tee',
  'pipe_poly',
] as const;
export const industrialKindSchema = z.enum(industrialKinds);
export type IndustrialKind = z.infer<typeof industrialKindSchema>;

const tagSlotSchema = z.string().min(1).nullable().default(null);

const widgetBaseShape = {
  id: z.string().min(1),
  name: visualizationNameSchema,
  frame: frameSchema,
  appearance: appearanceSchema.prefault({}),
  styleRules: z.array(styleRuleSchema).default([]),
  common: widgetCommonSchema.prefault({}),
};

/** Glyph geometry for `polyline`, `pipe_poly`, and similar path-backed kinds. */
const pointsShape = z.array(pointSchema).optional();

/**
 * `Widget` is discriminated by `category`. Future custom uploaded / AI-authored
 * asset categories extend this union with their own schema branch without
 * breaking the existing primitive and industrial renderers.
 */
export const primitiveWidgetSchema = z.object({
  ...widgetBaseShape,
  category: z.literal('primitive'),
  kind: primitiveKindSchema,
  /** Tag whose live value supplies the widget's text/readout (e.g. `text`, `indicator`). */
  valueTagId: tagSlotSchema,
  points: pointsShape,
});

export type PrimitiveWidget = z.infer<typeof primitiveWidgetSchema>;

const pumpLikeSemanticSchema = z.object({
  run: tagSlotSchema,
  freq: tagSlotSchema,
  fault: tagSlotSchema,
});

const valveSemanticSchema = z.object({
  open: tagSlotSchema,
  fault: tagSlotSchema,
});

const tankSemanticSchema = z.object({
  level: tagSlotSchema,
  lowAlarm: tagSlotSchema,
  highAlarm: tagSlotSchema,
});

const gaugeSemanticSchema = z.object({
  value: tagSlotSchema,
  fault: tagSlotSchema,
});

const pipeSemanticSchema = z.object({
  flow: tagSlotSchema,
});

const industrialBaseShape = {
  ...widgetBaseShape,
  category: z.literal('industrial'),
};

export const industrialWidgetSchema = z.discriminatedUnion('kind', [
  z.object({
    ...industrialBaseShape,
    kind: z.literal('pump'),
    semantic: pumpLikeSemanticSchema.prefault({}),
  }),
  z.object({
    ...industrialBaseShape,
    kind: z.literal('blower'),
    semantic: pumpLikeSemanticSchema.prefault({}),
  }),
  z.object({
    ...industrialBaseShape,
    kind: z.literal('valve'),
    semantic: valveSemanticSchema.prefault({}),
  }),
  z.object({
    ...industrialBaseShape,
    kind: z.literal('tank'),
    semantic: tankSemanticSchema.prefault({}),
  }),
  z.object({
    ...industrialBaseShape,
    kind: z.literal('gauge'),
    semantic: gaugeSemanticSchema.prefault({}),
    range: z.object({ min: z.number().finite(), max: z.number().finite() }).default({
      min: 0,
      max: 100,
    }),
    unit: z.string().nullable().default(null),
  }),
  z.object({
    ...industrialBaseShape,
    kind: z.literal('pipe_straight'),
    semantic: pipeSemanticSchema.prefault({}),
  }),
  z.object({
    ...industrialBaseShape,
    kind: z.literal('pipe_elbow'),
    semantic: pipeSemanticSchema.prefault({}),
  }),
  z.object({
    ...industrialBaseShape,
    kind: z.literal('pipe_tee'),
    semantic: pipeSemanticSchema.prefault({}),
  }),
  z.object({
    ...industrialBaseShape,
    kind: z.literal('pipe_poly'),
    semantic: pipeSemanticSchema.prefault({}),
    points: pointsShape,
  }),
]);

export type IndustrialWidget = z.infer<typeof industrialWidgetSchema>;

export const widgetSchema = z.union([primitiveWidgetSchema, industrialWidgetSchema]);
export type Widget = z.infer<typeof widgetSchema>;

// ---------------------------------------------------------------------------
// Canvas
// ---------------------------------------------------------------------------

export const DEFAULT_ARTBOARD = { width: 1920, height: 1080 } as const;

export const artboardSchema = z.object({
  width: z.number().positive().default(DEFAULT_ARTBOARD.width),
  height: z.number().positive().default(DEFAULT_ARTBOARD.height),
});

export type Artboard = z.infer<typeof artboardSchema>;

export const canvasSchema = z.object({
  id: visualizationIdSchema,
  name: visualizationNameSchema,
  description: z.string().nullable().default(null),
  artboard: artboardSchema.prefault({}),
  background: z.string().nullable().default(null),
  widgets: z.array(widgetSchema).default([]),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export type Canvas = z.infer<typeof canvasSchema>;

// ---------------------------------------------------------------------------
// Dashboard & Panel
// ---------------------------------------------------------------------------

export const DASHBOARD_COLUMNS = 12;

export const panelLayoutSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  w: z.number().int().positive(),
  h: z.number().int().positive(),
  minW: z.number().int().positive().optional(),
  minH: z.number().int().positive().optional(),
});

export type PanelLayout = z.infer<typeof panelLayoutSchema>;

export const panelThresholdSchema = z.object({
  value: z.number().finite(),
  color: z.string().min(1),
});

export type PanelThreshold = z.infer<typeof panelThresholdSchema>;

export const panelTypes = ['scada', 'chart', 'stat', 'gauge', 'table'] as const;
export type PanelType = (typeof panelTypes)[number];

const panelBaseShape = {
  id: z.string().min(1),
  title: z.string().trim().min(1).max(PANEL_TITLE_MAX_LENGTH),
  layout: panelLayoutSchema,
};

export const chartSeriesSchema = z.object({
  tagId: z.string().min(1),
  label: z.string().nullable().default(null),
  color: z.string().nullable().default(null),
});

export type ChartSeries = z.infer<typeof chartSeriesSchema>;

export const scadaPanelSchema = z.object({
  ...panelBaseShape,
  type: z.literal('scada'),
  canvasId: z.string().min(1),
});

export const chartPanelSchema = z.object({
  ...panelBaseShape,
  type: z.literal('chart'),
  chartType: z.enum(['line', 'area']).default('line'),
  series: z.array(chartSeriesSchema).min(1),
  unit: z.string().nullable().default(null),
  thresholds: z.array(panelThresholdSchema).default([]),
});

export const statPanelSchema = z.object({
  ...panelBaseShape,
  type: z.literal('stat'),
  tagId: z.string().min(1),
  unit: z.string().nullable().default(null),
  precision: z.number().int().min(0).max(6).default(1),
  thresholds: z.array(panelThresholdSchema).default([]),
});

export const gaugePanelSchema = z
  .object({
    ...panelBaseShape,
    type: z.literal('gauge'),
    tagId: z.string().min(1),
    min: z.number().finite().default(0),
    max: z.number().finite().default(100),
    unit: z.string().nullable().default(null),
    thresholds: z.array(panelThresholdSchema).default([]),
  })
  .superRefine((panel, ctx) => {
    if (panel.max <= panel.min) {
      ctx.addIssue({
        code: 'custom',
        path: ['max'],
        message: '仪表上限必须大于下限',
      });
    }
  });

export const tablePanelSchema = z.object({
  ...panelBaseShape,
  type: z.literal('table'),
  tagIds: z.array(z.string().min(1)).min(1),
});

export const panelSchema = z.discriminatedUnion('type', [
  scadaPanelSchema,
  chartPanelSchema,
  statPanelSchema,
  gaugePanelSchema,
  tablePanelSchema,
]);

export type ScadaPanel = z.infer<typeof scadaPanelSchema>;
export type ChartPanel = z.infer<typeof chartPanelSchema>;
export type StatPanel = z.infer<typeof statPanelSchema>;
export type GaugePanel = z.infer<typeof gaugePanelSchema>;
export type TablePanel = z.infer<typeof tablePanelSchema>;
export type Panel = z.infer<typeof panelSchema>;

export const dashboardSchema = z.object({
  id: visualizationIdSchema,
  name: z.string().trim().min(1).max(DASHBOARD_NAME_MAX_LENGTH),
  description: z.string().nullable().default(null),
  columns: z.number().int().positive().default(DASHBOARD_COLUMNS),
  panels: z.array(panelSchema).default([]),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export type Dashboard = z.infer<typeof dashboardSchema>;

// ---------------------------------------------------------------------------
// JSON import / export envelopes
// ---------------------------------------------------------------------------

export const canvasExportEnvelopeSchema = z.object({
  format: z.literal(VISUALIZATION_EXPORT_FORMAT),
  version: z.literal(VISUALIZATION_SCHEMA_VERSION),
  kind: z.literal('canvas'),
  exportedAt: z.string().min(1),
  canvas: canvasSchema,
});

export const dashboardExportEnvelopeSchema = z.object({
  format: z.literal(VISUALIZATION_EXPORT_FORMAT),
  version: z.literal(VISUALIZATION_SCHEMA_VERSION),
  kind: z.literal('dashboard'),
  exportedAt: z.string().min(1),
  dashboard: dashboardSchema,
});

export type CanvasExportEnvelope = z.infer<typeof canvasExportEnvelopeSchema>;
export type DashboardExportEnvelope = z.infer<typeof dashboardExportEnvelopeSchema>;

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('导入文件不是有效的 JSON');
  }
}

export function exportCanvasJson(canvas: Canvas, now: Date = new Date()): string {
  const envelope: CanvasExportEnvelope = {
    format: VISUALIZATION_EXPORT_FORMAT,
    version: VISUALIZATION_SCHEMA_VERSION,
    kind: 'canvas',
    exportedAt: now.toISOString(),
    canvas,
  };
  return JSON.stringify(envelope, null, 2);
}

export function exportDashboardJson(dashboard: Dashboard, now: Date = new Date()): string {
  const envelope: DashboardExportEnvelope = {
    format: VISUALIZATION_EXPORT_FORMAT,
    version: VISUALIZATION_SCHEMA_VERSION,
    kind: 'dashboard',
    exportedAt: now.toISOString(),
    dashboard,
  };
  return JSON.stringify(envelope, null, 2);
}

export function parseCanvasExportJson(text: string): Canvas {
  const parsed = canvasExportEnvelopeSchema.safeParse(readJson(text));
  if (!parsed.success) {
    throw new Error('导入文件不是有效的 Canvas 导出数据');
  }
  return parsed.data.canvas;
}

export function parseDashboardExportJson(text: string): Dashboard {
  const parsed = dashboardExportEnvelopeSchema.safeParse(readJson(text));
  if (!parsed.success) {
    throw new Error('导入文件不是有效的 Dashboard 导出数据');
  }
  return parsed.data.dashboard;
}
