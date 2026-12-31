import { beforeEach, describe, expect, it } from 'vitest';
import {
  exportCanvasJson,
  exportDashboardJson,
  type Canvas,
  type Dashboard,
} from '@iot-scada/shared';
import { DEMO_TAG_MAP } from './demo-tags';
import { createLocalVisualizationRepository } from './visualization-repository';

const NOW = new Date('2026-12-30T08:00:00.000Z');
const WORKSPACE_A = 'workspace-a';
const WORKSPACE_B = 'workspace-b';

beforeEach(() => {
  window.localStorage.clear();
});

describe('Local VisualizationRepository seeding', () => {
  it('seeds one demo Canvas and one demo Dashboard bound to the demo Tags', () => {
    const repository = createLocalVisualizationRepository();

    const canvases = repository.listCanvases(WORKSPACE_A);
    const dashboards = repository.listDashboards(WORKSPACE_A);

    expect(canvases).toHaveLength(1);
    expect(dashboards).toHaveLength(1);

    const demoCanvas = canvases[0]!;
    const demoDashboard = dashboards[0]!;
    expect(demoCanvas.name).toBe('城东污水处理站工艺流程图');
    expect(demoDashboard.name).toBe('城东污水处理站综合监控大屏');
    expect(demoCanvas.artboard).toEqual({ width: 1920, height: 1080 });

    // Every bound demo Tag id exists in the shared data-source catalog.
    const canvasTagIds = JSON.stringify(demoCanvas).match(/tag_cd_[a-z0-9_]+/g) ?? [];
    expect(canvasTagIds.length).toBeGreaterThan(0);
    for (const tagId of canvasTagIds) {
      expect(DEMO_TAG_MAP.has(tagId)).toBe(true);
    }

    const dashboardTagIds = JSON.stringify(demoDashboard).match(/tag_cd_[a-z0-9_]+/g) ?? [];
    expect(dashboardTagIds.length).toBeGreaterThan(0);
    for (const tagId of dashboardTagIds) {
      expect(DEMO_TAG_MAP.has(tagId)).toBe(true);
    }

    // The embedded SCADA Panel references the demo Canvas and the dashboard covers all panel types.
    const scadaPanel = demoDashboard.panels.find((panel) => panel.type === 'scada');
    expect(scadaPanel).toMatchObject({ canvasId: demoCanvas.id });
    expect(new Set(demoDashboard.panels.map((panel) => panel.type))).toEqual(
      new Set(['scada', 'chart', 'stat', 'gauge', 'table']),
    );
  });

  it('is idempotent and never resurrects a demo the user deleted', () => {
    const repository = createLocalVisualizationRepository();

    const demoCanvas = repository.listCanvases(WORKSPACE_A)[0]!;
    const demoDashboard = repository.listDashboards(WORKSPACE_A)[0]!;

    expect(repository.listCanvases(WORKSPACE_A)).toHaveLength(1);
    expect(repository.listDashboards(WORKSPACE_A)).toHaveLength(1);

    repository.deleteCanvas(WORKSPACE_A, demoCanvas.id);
    repository.deleteDashboard(WORKSPACE_A, demoDashboard.id);

    // A fresh repository instance over the same storage must not re-seed.
    const reopened = createLocalVisualizationRepository();
    expect(reopened.listCanvases(WORKSPACE_A)).toEqual([]);
    expect(reopened.listDashboards(WORKSPACE_A)).toEqual([]);
  });

  it('persists across repository instances and isolates data per Workspace', () => {
    const repository = createLocalVisualizationRepository();
    const canvas = makeCanvas('canvas-a', 'A 画布');
    repository.saveCanvas(WORKSPACE_A, canvas);

    const reopened = createLocalVisualizationRepository();
    expect(reopened.getCanvas(WORKSPACE_A, 'canvas-a')).toMatchObject({ name: 'A 画布' });

    // Workspace B is seeded independently and never sees Workspace A's Canvas.
    expect(reopened.getCanvas(WORKSPACE_B, 'canvas-a')).toBeNull();
    expect(reopened.listCanvases(WORKSPACE_B)).toHaveLength(1);
    expect(reopened.listCanvases(WORKSPACE_B)[0]?.id).not.toBe('canvas-a');
  });
});

describe('Local VisualizationRepository CRUD and JSON import/export', () => {
  it('creates, updates, lists, and deletes Canvases', () => {
    const repository = createLocalVisualizationRepository();

    const created = repository.saveCanvas(WORKSPACE_A, makeCanvas('canvas-new', '新画布'));
    expect(created.name).toBe('新画布');
    expect(repository.getCanvas(WORKSPACE_A, 'canvas-new')?.name).toBe('新画布');

    const updated = repository.saveCanvas(WORKSPACE_A, {
      ...created,
      name: '重命名画布',
      updatedAt: NOW.toISOString(),
    });
    expect(updated.name).toBe('重命名画布');
    expect(repository.listCanvases(WORKSPACE_A)).toHaveLength(2);

    repository.deleteCanvas(WORKSPACE_A, 'canvas-new');
    expect(repository.getCanvas(WORKSPACE_A, 'canvas-new')).toBeNull();
    expect(repository.listCanvases(WORKSPACE_A)).toHaveLength(1);
  });

  it('creates, updates, lists, and deletes Dashboards', () => {
    const repository = createLocalVisualizationRepository();

    repository.saveDashboard(WORKSPACE_A, makeDashboard('dashboard-new', '新大屏'));
    expect(repository.getDashboard(WORKSPACE_A, 'dashboard-new')?.name).toBe('新大屏');

    repository.saveDashboard(WORKSPACE_A, makeDashboard('dashboard-new', '重命名大屏'));
    expect(repository.listDashboards(WORKSPACE_A)).toHaveLength(2);
    expect(repository.getDashboard(WORKSPACE_A, 'dashboard-new')?.name).toBe('重命名大屏');

    repository.deleteDashboard(WORKSPACE_A, 'dashboard-new');
    expect(repository.getDashboard(WORKSPACE_A, 'dashboard-new')).toBeNull();
  });

  it('round-trips a Canvas through export and import with a fresh id', () => {
    const repository = createLocalVisualizationRepository();
    const canvas = repository.saveCanvas(WORKSPACE_A, makeCanvas('canvas-export', '待导出画布'));

    const json = repository.exportCanvas(canvas);
    expect(json).toBe(exportCanvasJson(canvas, new Date(JSON.parse(json).exportedAt)));

    const before = repository.listCanvases(WORKSPACE_A).length;
    const imported = repository.importCanvas(WORKSPACE_A, json);

    expect(imported.id).not.toBe(canvas.id);
    expect(imported.widgets).toEqual(canvas.widgets);
    expect(imported.name).toBe(canvas.name);
    expect(repository.listCanvases(WORKSPACE_A)).toHaveLength(before + 1);
    expect(repository.getCanvas(WORKSPACE_A, imported.id)).not.toBeNull();
  });

  it('round-trips a Dashboard through export and import and rejects the wrong kind', () => {
    const repository = createLocalVisualizationRepository();
    const dashboard = repository.saveDashboard(
      WORKSPACE_A,
      makeDashboard('dashboard-export', '待导出大屏'),
    );

    const json = repository.exportDashboard(dashboard);
    expect(JSON.parse(json)).toMatchObject({
      format: 'iot-scada.visualization',
      kind: 'dashboard',
      dashboard: { id: dashboard.id },
    });
    expect(json).toBe(exportDashboardJson(dashboard, new Date(JSON.parse(json).exportedAt)));

    const imported = repository.importDashboard(WORKSPACE_A, json);
    expect(imported.id).not.toBe(dashboard.id);
    expect(imported.panels).toEqual(dashboard.panels);

    const canvasJson = repository.exportCanvas(makeCanvas('canvas-x', '画布'));
    expect(() => repository.importDashboard(WORKSPACE_A, canvasJson)).toThrow();
    expect(() => repository.importCanvas(WORKSPACE_A, json)).toThrow();
  });

  it('rejects invalid JSON import without touching stored data', () => {
    const repository = createLocalVisualizationRepository();
    const before = repository.listCanvases(WORKSPACE_A);

    expect(() => repository.importCanvas(WORKSPACE_A, '{oops')).toThrow();
    expect(() =>
      repository.importCanvas(WORKSPACE_A, JSON.stringify({ kind: 'canvas' })),
    ).toThrow();

    expect(repository.listCanvases(WORKSPACE_A)).toEqual(before);
  });
});

function makeCanvas(id: string, name: string): Canvas {
  return {
    id,
    name,
    description: null,
    artboard: { width: 1920, height: 1080 },
    background: null,
    widgets: [
      {
        id: 'widget-1',
        category: 'primitive',
        kind: 'rect',
        name: '矩形',
        valueTagId: null,
        frame: { x: 0, y: 0, width: 100, height: 60, rotation: 0 },
        appearance: { fill: '#22c55e' },
        styleRules: [],
        common: {
          visibleRule: null,
          animations: [],
          alarmRule: { enabled: false, condition: null },
          interaction: { tooltip: true, action: { type: 'none' } },
        },
      },
    ],
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  };
}

function makeDashboard(id: string, name: string): Dashboard {
  return {
    id,
    name,
    description: null,
    columns: 12,
    panels: [
      {
        id: 'panel-1',
        type: 'stat',
        title: '进水流量',
        layout: { x: 0, y: 0, w: 3, h: 3 },
        tagId: 'tag_cd_inlet_flow',
        unit: 'm³/h',
        precision: 1,
        thresholds: [],
      },
    ],
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  };
}
