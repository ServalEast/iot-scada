import {
  canvasSchema,
  dashboardSchema,
  exportCanvasJson,
  exportDashboardJson,
  parseCanvasExportJson,
  parseDashboardExportJson,
  type Canvas,
  type Dashboard,
} from '@iot-scada/shared';
import { z } from 'zod';
import {
  DEMO_CANVAS_ID,
  DEMO_DASHBOARD_ID,
  DEMO_SEED_VERSION,
  buildDemoCanvas,
  buildDemoDashboard,
} from './demo-seeds';

const STORAGE_KEY_PREFIX = 'iot-scada:visualizations:v1:';

const storedStateSchema = z.object({
  version: z.literal(1),
  seeded: z.boolean(),
  seedVersion: z.number().int().optional(),
  canvases: z.array(canvasSchema),
  dashboards: z.array(dashboardSchema),
});

type StoredState = z.infer<typeof storedStateSchema>;

export interface VisualizationRepository {
  ensureSeeded(workspaceId: string): void;

  listCanvases(workspaceId: string): Canvas[];
  getCanvas(workspaceId: string, canvasId: string): Canvas | null;
  saveCanvas(workspaceId: string, canvas: Canvas): Canvas;
  deleteCanvas(workspaceId: string, canvasId: string): void;
  importCanvas(workspaceId: string, json: string): Canvas;
  exportCanvas(canvas: Canvas): string;

  listDashboards(workspaceId: string): Dashboard[];
  getDashboard(workspaceId: string, dashboardId: string): Dashboard | null;
  saveDashboard(workspaceId: string, dashboard: Dashboard): Dashboard;
  deleteDashboard(workspaceId: string, dashboardId: string): void;
  importDashboard(workspaceId: string, json: string): Dashboard;
  exportDashboard(dashboard: Dashboard): string;
}

export interface LocalVisualizationRepositoryOptions {
  /** Storage backend; defaults to `window.localStorage` resolved lazily. */
  storage?: Storage;
  /** Injectable clock for tests. */
  now?: () => number;
}

function storageKey(workspaceId: string): string {
  return `${STORAGE_KEY_PREFIX}${workspaceId}`;
}

function upsertById<T extends { id: string }>(items: T[], item: T): T[] {
  return items.some((existing) => existing.id === item.id)
    ? items.map((existing) => (existing.id === item.id ? item : existing))
    : [...items, item];
}

function removeById<T extends { id: string }>(items: T[], id: string): T[] {
  return items.filter((item) => item.id !== id);
}

export function createVisualizationId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `${prefix}_${random}`;
}

/**
 * `Workspace`-scoped `localStorage` adapter for M3a. Every fresh Workspace is
 * seeded once with one demo Canvas and one demo Dashboard; M3b replaces this
 * adapter with API persistence behind the same interface.
 */
export function createLocalVisualizationRepository(
  options: LocalVisualizationRepositoryOptions = {},
): VisualizationRepository {
  const resolveStorage = (): Storage => options.storage ?? window.localStorage;
  const now = options.now ?? (() => Date.now());

  function buildSeedState(): StoredState {
    const nowDate = new Date(now());
    return {
      version: 1,
      seeded: true,
      seedVersion: DEMO_SEED_VERSION,
      canvases: [buildDemoCanvas(nowDate)],
      dashboards: [buildDemoDashboard(nowDate)],
    };
  }

  function writeState(workspaceId: string, state: StoredState): void {
    resolveStorage().setItem(storageKey(workspaceId), JSON.stringify(state));
  }

  function readState(workspaceId: string): StoredState | null {
    const raw = resolveStorage().getItem(storageKey(workspaceId));
    if (raw === null) {
      return null;
    }
    try {
      const parsed = storedStateSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  function loadState(workspaceId: string): StoredState {
    const existing = readState(workspaceId);
    if (existing) {
      if ((existing.seedVersion ?? 1) < DEMO_SEED_VERSION) {
        const nowDate = new Date(now());
        const nextCanvases = existing.canvases.map((canvas) =>
          canvas.id === DEMO_CANVAS_ID && canvas.createdAt === canvas.updatedAt
            ? buildDemoCanvas(nowDate)
            : canvas,
        );
        const nextDashboards = existing.dashboards.map((dashboard) =>
          dashboard.id === DEMO_DASHBOARD_ID && dashboard.createdAt === dashboard.updatedAt
            ? buildDemoDashboard(nowDate)
            : dashboard,
        );
        const migrated: StoredState = {
          ...existing,
          seedVersion: DEMO_SEED_VERSION,
          canvases: nextCanvases,
          dashboards: nextDashboards,
        };
        writeState(workspaceId, migrated);
        return migrated;
      }
      return existing;
    }
    const seeded = buildSeedState();
    writeState(workspaceId, seeded);
    return seeded;
  }

  function saveCanvas(workspaceId: string, canvas: Canvas): Canvas {
    const normalized = canvasSchema.parse(canvas);
    const state = loadState(workspaceId);
    writeState(workspaceId, { ...state, canvases: upsertById(state.canvases, normalized) });
    return normalized;
  }

  function saveDashboard(workspaceId: string, dashboard: Dashboard): Dashboard {
    const normalized = dashboardSchema.parse(dashboard);
    const state = loadState(workspaceId);
    writeState(workspaceId, { ...state, dashboards: upsertById(state.dashboards, normalized) });
    return normalized;
  }

  function reidentify<T extends { id: string; createdAt: string; updatedAt: string }>(
    parsed: T,
    prefix: string,
  ): T {
    const ts = new Date(now()).toISOString();
    return { ...parsed, id: createVisualizationId(prefix), createdAt: ts, updatedAt: ts };
  }

  return {
    ensureSeeded(workspaceId) {
      loadState(workspaceId);
    },

    listCanvases(workspaceId) {
      return loadState(workspaceId).canvases;
    },

    getCanvas(workspaceId, canvasId) {
      return loadState(workspaceId).canvases.find((canvas) => canvas.id === canvasId) ?? null;
    },

    saveCanvas,

    deleteCanvas(workspaceId, canvasId) {
      const state = loadState(workspaceId);
      writeState(workspaceId, { ...state, canvases: removeById(state.canvases, canvasId) });
    },

    importCanvas(workspaceId, json) {
      return saveCanvas(workspaceId, reidentify(parseCanvasExportJson(json), 'canvas'));
    },

    exportCanvas(canvas) {
      return exportCanvasJson(canvasSchema.parse(canvas), new Date(now()));
    },

    listDashboards(workspaceId) {
      return loadState(workspaceId).dashboards;
    },

    getDashboard(workspaceId, dashboardId) {
      return (
        loadState(workspaceId).dashboards.find((dashboard) => dashboard.id === dashboardId) ?? null
      );
    },

    saveDashboard,

    deleteDashboard(workspaceId, dashboardId) {
      const state = loadState(workspaceId);
      writeState(workspaceId, { ...state, dashboards: removeById(state.dashboards, dashboardId) });
    },

    importDashboard(workspaceId, json) {
      return saveDashboard(workspaceId, reidentify(parseDashboardExportJson(json), 'dashboard'));
    },

    exportDashboard(dashboard) {
      return exportDashboardJson(dashboardSchema.parse(dashboard), new Date(now()));
    },
  };
}

let sharedRepository: VisualizationRepository | null = null;

/** Process-wide repository instance shared by Canvas and Dashboard views. */
export function getSharedVisualizationRepository(): VisualizationRepository {
  if (!sharedRepository) {
    sharedRepository = createLocalVisualizationRepository();
  }
  return sharedRepository;
}
