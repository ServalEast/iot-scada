import {
  canvasSchema,
  dashboardSchema,
  type Canvas,
  type ComparisonOperator,
  type Condition,
  type Dashboard,
  type TelemetryValue,
} from '@iot-scada/shared';

export const DEMO_SEED_VERSION = 2;
export const DEMO_CANVAS_ID = 'canvas_demo_chengdong';
export const DEMO_DASHBOARD_ID = 'dashboard_demo_chengdong';
export const DEMO_CANVAS_NAME = '城东污水处理站工艺流程图';
export const DEMO_DASHBOARD_NAME = '城东污水处理站综合监控大屏';

function when(tagId: string, operator: ComparisonOperator, value: TelemetryValue): Condition {
  return { match: 'all', predicates: [{ tagId, operator, value }] };
}

/**
 * Demo Canvas seeded into every fresh Workspace so operators can explore a
 * complete process diagram wired to the 12 demo `Tags` immediately.
 */
export function buildDemoCanvas(now: Date = new Date()): Canvas {
  const ts = now.toISOString();
  return canvasSchema.parse({
    id: DEMO_CANVAS_ID,
    name: DEMO_CANVAS_NAME,
    description: '城东污水处理站 M3a 演示组态，覆盖进水提升泵房、生化曝气池与出水监测口',
    createdAt: ts,
    updatedAt: ts,
    widgets: [
      {
        id: 'widget_demo_title_bg',
        category: 'primitive',
        kind: 'rect',
        name: '标题栏背景',
        frame: { x: 40, y: 32, width: 1840, height: 72 },
        appearance: { fill: '#0f172a', stroke: '#0f172a', strokeWidth: 0 },
        common: { interaction: { tooltip: false } },
      },
      {
        id: 'widget_demo_title',
        category: 'primitive',
        kind: 'text',
        name: '标题',
        frame: { x: 72, y: 48, width: 900, height: 40 },
        appearance: { text: '城东污水处理站工艺流程图', textColor: '#f8fafc', fontSize: 28 },
      },
      {
        id: 'widget_demo_sump_tank',
        category: 'industrial',
        kind: 'tank',
        name: '集水井',
        frame: { x: 120, y: 420, width: 220, height: 280 },
        appearance: { fill: '#0ea5e9', stroke: '#0369a1', strokeWidth: 2 },
        semantic: { level: 'tag_cd_sump_level' },
        common: {
          alarmRule: {
            enabled: true,
            condition: when('tag_cd_sump_level', 'gte', 5),
            badgeText: '高液位',
          },
        },
      },
      {
        id: 'widget_demo_pipe_inlet',
        category: 'industrial',
        kind: 'pipe_straight',
        name: '进水管道',
        frame: { x: 340, y: 548, width: 140, height: 24 },
        semantic: { flow: 'tag_cd_inlet_flow' },
        common: {
          animations: [{ id: 'anim_flow_inlet', type: 'flow', speedTagId: 'tag_cd_inlet_flow' }],
        },
      },
      {
        id: 'widget_demo_inlet_pump',
        category: 'industrial',
        kind: 'pump',
        name: '进水泵 P-01',
        frame: { x: 480, y: 500, width: 120, height: 120 },
        appearance: { fill: '#2563eb', stroke: '#1e3a8a' },
        semantic: { run: 'tag_cd_inlet_pump_run' },
        common: {
          animations: [
            {
              id: 'anim_pump_spin',
              type: 'spin',
              condition: when('tag_cd_inlet_pump_run', 'eq', true),
            },
          ],
          alarmRule: {
            enabled: true,
            condition: when('tag_cd_inlet_pump_status', 'eq', '故障'),
            badgeText: '水泵故障',
          },
          interaction: { action: { type: 'toggleTag', tagId: 'tag_cd_inlet_pump_run' } },
        },
      },
      {
        id: 'widget_demo_pump_status',
        category: 'primitive',
        kind: 'indicator',
        name: '泵房运行状态',
        frame: { x: 480, y: 380, width: 120, height: 48 },
        valueTagId: 'tag_cd_inlet_pump_status',
        appearance: { fill: '#16a34a', text: '运行' },
        styleRules: [
          {
            id: 'rule_pump_status_fault',
            label: '故障红灯',
            condition: when('tag_cd_inlet_pump_status', 'eq', '故障'),
            style: { fill: '#dc2626', text: '故障' },
          },
        ],
      },
      {
        id: 'widget_demo_pump_button',
        category: 'primitive',
        kind: 'button',
        name: '启停进水泵',
        frame: { x: 470, y: 700, width: 140, height: 48 },
        appearance: { text: '运行中', fill: '#16a34a', textColor: '#ffffff' },
        styleRules: [
          {
            id: 'rule_pump_button_run',
            condition: when('tag_cd_inlet_pump_run', 'eq', true),
            style: { text: '运行中', fill: '#16a34a' },
          },
          {
            id: 'rule_pump_button_stopped',
            condition: when('tag_cd_inlet_pump_run', 'eq', false),
            style: { text: '已停机', fill: '#64748b' },
          },
        ],
        common: {
          interaction: { action: { type: 'toggleTag', tagId: 'tag_cd_inlet_pump_run' } },
        },
      },
      {
        id: 'widget_demo_pipe_mid',
        category: 'industrial',
        kind: 'pipe_straight',
        name: '曝气池进水管道',
        frame: { x: 600, y: 548, width: 160, height: 24 },
        semantic: { flow: 'tag_cd_inlet_flow' },
        common: {
          animations: [{ id: 'anim_flow_mid', type: 'flow', speedTagId: 'tag_cd_inlet_flow' }],
        },
      },
      {
        id: 'widget_demo_pipe_elbow',
        category: 'industrial',
        kind: 'pipe_elbow',
        name: '进入曝气池弯管',
        frame: { x: 756, y: 495, width: 128, height: 130 },
        semantic: { flow: 'tag_cd_inlet_flow' },
        common: {
          animations: [{ id: 'anim_flow_elbow', type: 'flow', speedTagId: 'tag_cd_inlet_flow' }],
        },
      },
      {
        id: 'widget_demo_aeration_tank',
        category: 'industrial',
        kind: 'tank',
        name: '生化曝气池',
        frame: { x: 880, y: 420, width: 340, height: 300 },
        appearance: { fill: '#0ea5e9', stroke: '#0369a1', strokeWidth: 2 },
        semantic: { level: 'tag_cd_do_level' },
      },
      {
        id: 'widget_demo_blower',
        category: 'industrial',
        kind: 'blower',
        name: '鼓风机 B-01',
        frame: { x: 980, y: 780, width: 120, height: 120 },
        appearance: { fill: '#7c3aed', stroke: '#4c1d95' },
        semantic: { run: 'tag_cd_blower_run', freq: 'tag_cd_blower_freq' },
        common: {
          animations: [
            {
              id: 'anim_blower_spin',
              type: 'spin',
              condition: when('tag_cd_blower_run', 'eq', true),
              speedTagId: 'tag_cd_blower_freq',
            },
          ],
          interaction: { action: { type: 'toggleTag', tagId: 'tag_cd_blower_run' } },
        },
      },
      {
        id: 'widget_demo_pipe_effluent',
        category: 'industrial',
        kind: 'pipe_straight',
        name: '出水管道',
        frame: { x: 1220, y: 558, width: 180, height: 24 },
        semantic: { flow: 'tag_cd_inlet_flow' },
        common: {
          animations: [{ id: 'anim_flow_effluent', type: 'flow', speedTagId: 'tag_cd_inlet_flow' }],
        },
      },
      {
        id: 'widget_demo_valve',
        category: 'industrial',
        kind: 'valve',
        name: '出水阀 V-01',
        frame: { x: 1400, y: 520, width: 96, height: 96 },
        appearance: { fill: '#64748b', stroke: '#334155' },
        semantic: {},
      },
      {
        id: 'widget_demo_do_gauge',
        category: 'industrial',
        kind: 'gauge',
        name: '溶解氧仪表',
        frame: { x: 880, y: 160, width: 180, height: 180 },
        semantic: { value: 'tag_cd_do_level' },
        range: { min: 0, max: 10 },
        unit: 'mg/L',
      },
      {
        id: 'widget_demo_cod_gauge',
        category: 'industrial',
        kind: 'gauge',
        name: '出水 COD 仪表',
        frame: { x: 1120, y: 160, width: 180, height: 180 },
        semantic: { value: 'tag_cd_cod_mg_l' },
        range: { min: 0, max: 100 },
        unit: 'mg/L',
        common: {
          alarmRule: {
            enabled: true,
            condition: when('tag_cd_cod_mg_l', 'gte', 50),
            badgeText: '出水超标',
            style: { fill: '#dc2626', stroke: '#b91c1c' },
          },
        },
      },
      {
        id: 'widget_demo_flow_readout',
        category: 'primitive',
        kind: 'text',
        name: '进水流量实时值',
        frame: { x: 160, y: 780, width: 300, height: 44 },
        valueTagId: 'tag_cd_inlet_flow',
        appearance: { text: '进水流量', textColor: '#0f172a', fontSize: 18 },
      },
    ],
  });
}

/**
 * Demo Dashboard seeded alongside the demo Canvas, covering all five Panel
 * types including an embedded SCADA Canvas.
 */
export function buildDemoDashboard(now: Date = new Date()): Dashboard {
  const ts = now.toISOString();
  return dashboardSchema.parse({
    id: DEMO_DASHBOARD_ID,
    name: DEMO_DASHBOARD_NAME,
    description: '城东污水处理站 M3a 演示大屏，展示进水、曝气与出水关键指标',
    createdAt: ts,
    updatedAt: ts,
    panels: [
      {
        id: 'panel_demo_stat_flow',
        type: 'stat',
        title: '进水流量',
        layout: { x: 0, y: 0, w: 3, h: 3 },
        tagId: 'tag_cd_inlet_flow',
        unit: 'm³/h',
        precision: 1,
      },
      {
        id: 'panel_demo_stat_cod',
        type: 'stat',
        title: '出水 COD',
        layout: { x: 3, y: 0, w: 3, h: 3 },
        tagId: 'tag_cd_cod_mg_l',
        unit: 'mg/L',
        precision: 1,
        thresholds: [{ value: 50, color: '#dc2626' }],
      },
      {
        id: 'panel_demo_gauge_do',
        type: 'gauge',
        title: '溶解氧',
        layout: { x: 6, y: 0, w: 3, h: 3 },
        tagId: 'tag_cd_do_level',
        min: 0,
        max: 10,
        unit: 'mg/L',
      },
      {
        id: 'panel_demo_stat_blower',
        type: 'stat',
        title: '鼓风机频率',
        layout: { x: 9, y: 0, w: 3, h: 3 },
        tagId: 'tag_cd_blower_freq',
        unit: 'Hz',
        precision: 0,
      },
      {
        id: 'panel_demo_scada',
        type: 'scada',
        title: '工艺流程总览',
        layout: { x: 0, y: 3, w: 8, h: 12, minW: 4, minH: 8 },
        canvasId: DEMO_CANVAS_ID,
      },
      {
        id: 'panel_demo_chart_effluent',
        type: 'chart',
        title: '出水水质趋势',
        layout: { x: 8, y: 3, w: 4, h: 12 },
        chartType: 'line',
        series: [
          { tagId: 'tag_cd_cod_mg_l', label: '出水 COD' },
          { tagId: 'tag_cd_nh3_n_mg_l', label: '出水氨氮' },
        ],
        unit: 'mg/L',
      },
      {
        id: 'panel_demo_table_tags',
        type: 'table',
        title: '关键点位状态',
        layout: { x: 0, y: 15, w: 12, h: 6 },
        tagIds: [
          'tag_cd_inlet_flow',
          'tag_cd_sump_level',
          'tag_cd_do_level',
          'tag_cd_cod_mg_l',
          'tag_cd_nh3_n_mg_l',
        ],
      },
    ],
  });
}
