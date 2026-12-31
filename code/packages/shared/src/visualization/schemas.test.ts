import { describe, expect, it } from 'vitest';
import {
  canvasSchema,
  dashboardSchema,
  exportCanvasJson,
  exportDashboardJson,
  parseCanvasExportJson,
  parseDashboardExportJson,
  widgetSchema,
  type Canvas,
  type Dashboard,
} from './index';

const NOW = '2026-12-30T08:00:00.000Z';

function minimalCanvas(overrides: Record<string, unknown> = {}) {
  return {
    id: 'canvas-1',
    name: '城东污水处理站工艺流程图',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function rectWidget(overrides: Record<string, unknown> = {}) {
  return {
    id: 'widget-rect',
    category: 'primitive',
    kind: 'rect',
    name: '矩形',
    frame: { x: 10, y: 20, width: 120, height: 80 },
    ...overrides,
  };
}

describe('Canvas and Widget schemas', () => {
  it('applies default artboard, frame rotation, and L0 common rules', () => {
    const canvas = canvasSchema.parse(minimalCanvas({ widgets: [rectWidget()] }));

    expect(canvas.artboard).toEqual({ width: 1920, height: 1080 });
    expect(canvas.description).toBeNull();

    const widget = canvas.widgets[0];
    expect(widget).toMatchObject({
      category: 'primitive',
      kind: 'rect',
      frame: { rotation: 0 },
      valueTagId: null,
      common: {
        visibleRule: null,
        animations: [],
        alarmRule: { enabled: false, condition: null },
        interaction: { tooltip: true, action: { type: 'none' } },
      },
    });
  });

  it('rejects an unknown widget category or kind', () => {
    expect(() =>
      canvasSchema.parse(
        minimalCanvas({ widgets: [rectWidget({ category: 'hologram', kind: 'rect' })] }),
      ),
    ).toThrow();

    expect(() =>
      canvasSchema.parse(minimalCanvas({ widgets: [rectWidget({ kind: 'spaceship' })] })),
    ).toThrow();
  });

  it('rejects frames with non-positive size', () => {
    expect(() =>
      widgetSchema.parse(rectWidget({ frame: { x: 0, y: 0, width: 0, height: 10 } })),
    ).toThrow();
  });

  it('defaults industrial semantic tag slots to null and keeps bound slots', () => {
    const pump = widgetSchema.parse({
      id: 'widget-pump',
      category: 'industrial',
      kind: 'pump',
      name: '进水泵',
      frame: { x: 0, y: 0, width: 96, height: 96 },
      semantic: { run: 'tag_cd_inlet_pump_run' },
    });

    expect(pump).toMatchObject({
      category: 'industrial',
      kind: 'pump',
      semantic: { run: 'tag_cd_inlet_pump_run', freq: null, fault: null },
    });
  });

  it('supports extended float/shake animations and detail/navigate/controlPopover actions', () => {
    const canvas = canvasSchema.parse(
      minimalCanvas({
        widgets: [
          rectWidget({
            id: 'w-float',
            common: {
              animations: [{ id: 'a1', type: 'float', enabled: true }],
              interaction: { action: { type: 'detail' } },
            },
          }),
          rectWidget({
            id: 'w-shake',
            common: {
              animations: [{ id: 'a2', type: 'shake', enabled: true }],
              interaction: {
                action: {
                  type: 'navigate',
                  targetType: 'dashboard',
                  targetId: 'dashboard_demo_chengdong',
                },
              },
            },
          }),
          {
            id: 'w-pump',
            category: 'industrial',
            kind: 'pump',
            name: '控制泵',
            frame: { x: 0, y: 0, width: 96, height: 96 },
            common: {
              interaction: {
                action: {
                  type: 'controlPopover',
                  tagId: 'tag_cd_blower_run',
                  setpointTagId: 'tag_cd_blower_freq',
                },
              },
            },
          },
        ],
      }),
    );

    const parsed = parseCanvasExportJson(exportCanvasJson(canvas, new Date(NOW)));
    expect(parsed).toEqual(canvas);
    expect(parsed.widgets[0]?.common.animations[0]?.type).toBe('float');
    expect(parsed.widgets[1]?.common.interaction.action).toEqual({
      type: 'navigate',
      targetType: 'dashboard',
      targetId: 'dashboard_demo_chengdong',
    });
    expect(parsed.widgets[2]?.common.interaction.action).toEqual({
      type: 'controlPopover',
      tagId: 'tag_cd_blower_run',
      setpointTagId: 'tag_cd_blower_freq',
    });
  });
});

describe('Dashboard and Panel schemas', () => {
  it('parses all five Panel types with a 12-column default grid', () => {
    const dashboard = dashboardSchema.parse({
      id: 'dashboard-1',
      name: '城东污水处理站综合监控大屏',
      createdAt: NOW,
      updatedAt: NOW,
      panels: [
        {
          id: 'panel-scada',
          type: 'scada',
          title: '工艺流程',
          layout: { x: 0, y: 0, w: 8, h: 12 },
          canvasId: 'canvas-1',
        },
        {
          id: 'panel-chart',
          type: 'chart',
          title: '出水水质趋势',
          layout: { x: 8, y: 0, w: 4, h: 6 },
          series: [{ tagId: 'tag_cd_cod_mg_l' }],
        },
        {
          id: 'panel-stat',
          type: 'stat',
          title: '进水流量',
          layout: { x: 8, y: 6, w: 2, h: 3 },
          tagId: 'tag_cd_inlet_flow',
        },
        {
          id: 'panel-gauge',
          type: 'gauge',
          title: '溶解氧',
          layout: { x: 10, y: 6, w: 2, h: 3 },
          tagId: 'tag_cd_do_level',
        },
        {
          id: 'panel-table',
          type: 'table',
          title: '点位状态',
          layout: { x: 0, y: 12, w: 12, h: 5 },
          tagIds: ['tag_cd_inlet_flow', 'tag_cd_do_level'],
        },
      ],
    });

    expect(dashboard.columns).toBe(12);
    expect(dashboard.panels).toHaveLength(5);
    expect(dashboard.panels[1]).toMatchObject({
      type: 'chart',
      chartType: 'line',
      series: [{ tagId: 'tag_cd_cod_mg_l', label: null, color: null }],
      unit: null,
    });
    expect(dashboard.panels[2]).toMatchObject({ type: 'stat', precision: 1, thresholds: [] });
    expect(dashboard.panels[3]).toMatchObject({ type: 'gauge', min: 0, max: 100, unit: null });
  });

  it('rejects a panel type outside the five known visualizations', () => {
    expect(() =>
      dashboardSchema.parse({
        id: 'dashboard-1',
        name: '大屏',
        createdAt: NOW,
        updatedAt: NOW,
        panels: [
          {
            id: 'panel-unknown',
            type: 'map',
            title: '地图',
            layout: { x: 0, y: 0, w: 4, h: 4 },
          },
        ],
      }),
    ).toThrow();
  });

  it('rejects a gauge whose max is not greater than its min', () => {
    expect(() =>
      dashboardSchema.parse({
        id: 'dashboard-1',
        name: '大屏',
        createdAt: NOW,
        updatedAt: NOW,
        panels: [
          {
            id: 'panel-gauge',
            type: 'gauge',
            title: '溶解氧',
            layout: { x: 0, y: 0, w: 2, h: 3 },
            tagId: 'tag_cd_do_level',
            min: 10,
            max: 10,
          },
        ],
      }),
    ).toThrow();
  });
});

describe('JSON import/export envelopes', () => {
  it('round-trips a Canvas export without losing data', () => {
    const canvas: Canvas = canvasSchema.parse(
      minimalCanvas({
        widgets: [
          rectWidget({
            appearance: { fill: '#22c55e' },
            styleRules: [
              {
                id: 'rule-1',
                condition: {
                  match: 'all',
                  predicates: [{ tagId: 'tag_cd_inlet_flow', operator: 'gt', value: 200 }],
                },
                style: { fill: '#ef4444' },
              },
            ],
          }),
        ],
      }),
    );

    const parsed = parseCanvasExportJson(exportCanvasJson(canvas, new Date(NOW)));

    expect(parsed).toEqual(canvas);
  });

  it('round-trips a Dashboard export without losing data', () => {
    const dashboard: Dashboard = dashboardSchema.parse({
      id: 'dashboard-1',
      name: '综合监控大屏',
      createdAt: NOW,
      updatedAt: NOW,
      panels: [
        {
          id: 'panel-stat',
          type: 'stat',
          title: '进水流量',
          layout: { x: 0, y: 0, w: 3, h: 3 },
          tagId: 'tag_cd_inlet_flow',
          unit: 'm³/h',
        },
      ],
    });

    const parsed = parseDashboardExportJson(exportDashboardJson(dashboard, new Date(NOW)));

    expect(parsed).toEqual(dashboard);
  });

  it('rejects malformed JSON and a dashboard envelope passed to the canvas importer', () => {
    const dashboard = dashboardSchema.parse({
      id: 'dashboard-1',
      name: '综合监控大屏',
      createdAt: NOW,
      updatedAt: NOW,
      panels: [],
    });
    const dashboardJson = exportDashboardJson(dashboard, new Date(NOW));

    expect(() => parseCanvasExportJson('not json')).toThrow();
    expect(() => parseCanvasExportJson(dashboardJson)).toThrow();
    expect(() => parseCanvasExportJson(JSON.stringify({ hello: 'world' }))).toThrow();
  });
});
