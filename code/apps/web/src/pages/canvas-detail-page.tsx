import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Widget, WidgetFrame } from '@iot-scada/shared';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Grid,
  LayoutGrid,
  Maximize2,
  Redo2,
  Save,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ScadaCanvasStage } from '@/components/scada/scada-canvas-stage';
import { ScadaCanvasViewer } from '@/components/scada/scada-canvas-viewer';
import { ScadaEmbedDialog } from '@/components/scada/scada-embed-dialog';
import { ScadaInspector } from '@/components/scada/scada-inspector';
import { ScadaPalette } from '@/components/scada/scada-palette';
import { Button } from '@/components/ui/button';
import { fetchMe, meQueryKey } from '@/lib/api';
import { downloadTextFile, safeFileName } from '@/lib/download';
import { cn } from '@/lib/utils';
import {
  addWidgetToHistory,
  alignSelectedWidgets,
  createEditorHistory,
  createVisualizationId,
  createWidgetFromCatalog,
  deleteSelectedWidgets,
  duplicateSelectedWidgets,
  getSharedTelemetryDataSource,
  getSharedVisualizationRepository,
  markHistorySaved,
  PLANT_SCENARIOS,
  redoHistory,
  reorderSelectedWidgets,
  selectWidgets,
  undoHistory,
  updateCanvasMetaInHistory,
  updateWidgetInHistory,
  updateWidgetsInHistory,
  useTelemetryReadings,
  visualizationQueryKeys,
  type CatalogWidgetKind,
  type EditorHistoryState,
  type PlantScenarioId,
} from '@/lib/visualization';

export function CanvasDetailPage() {
  const { canvasId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const repository = getSharedVisualizationRepository();
  const dataSource = getSharedTelemetryDataSource();
  const readings = useTelemetryReadings(dataSource);

  const [historyState, setHistoryState] = useState<{
    canvasId: string;
    history: EditorHistoryState;
  } | null>(null);
  const [gridSnap, setGridSnap] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [fitSignal, setFitSignal] = useState(0);
  const [scenario, setScenario] = useState<PlantScenarioId>(dataSource.getScenario());
  const [jitter, setJitter] = useState(dataSource.isJitterEnabled());
  const [embedOpen, setEmbedOpen] = useState(false);

  const meQuery = useQuery({ queryKey: meQueryKey, queryFn: fetchMe });
  const workspaceId = meQuery.data?.workspace.id ?? '';
  const role = meQuery.data?.workspace.role;
  const canManage = role === 'Owner' || role === 'Editor';

  const canvasesQuery = useQuery({
    queryKey: visualizationQueryKeys.canvases(workspaceId),
    queryFn: () => repository.listCanvases(workspaceId),
    enabled: workspaceId.length > 0,
  });
  const dashboardsQuery = useQuery({
    queryKey: visualizationQueryKeys.dashboards(workspaceId),
    queryFn: () => repository.listDashboards(workspaceId),
    enabled: workspaceId.length > 0,
  });

  const savedCanvas = canvasesQuery.data?.find((item) => item.id === canvasId) ?? null;
  const history =
    historyState?.canvasId === canvasId
      ? historyState.history
      : savedCanvas
        ? createEditorHistory(savedCanvas)
        : null;
  const canvas = history?.present ?? null;

  const requestedMode = searchParams.get('mode') === 'preview' ? 'preview' : 'edit';
  const mode: 'edit' | 'preview' = canManage ? requestedMode : 'preview';

  const setMode = (nextMode: 'edit' | 'preview') => {
    const next = new URLSearchParams(searchParams);
    if (nextMode === 'preview') {
      next.set('mode', 'preview');
    } else {
      next.delete('mode');
    }
    setSearchParams(next, { replace: true });
  };

  const applyHistory = useCallback(
    (updater: (current: EditorHistoryState) => EditorHistoryState) => {
      if (!savedCanvas) {
        return;
      }
      setHistoryState((prev) => {
        const base = prev?.canvasId === canvasId ? prev.history : createEditorHistory(savedCanvas);
        return { canvasId, history: updater(base) };
      });
    },
    [canvasId, savedCanvas],
  );

  // Keyboard shortcuts in edit mode
  useEffect(() => {
    if (mode !== 'edit' || !savedCanvas) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName;
      if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
        return;
      }
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'z' && !event.shiftKey) {
        event.preventDefault();
        applyHistory(undoHistory);
      } else if (
        (mod && event.key.toLowerCase() === 'z' && event.shiftKey) ||
        (mod && event.key.toLowerCase() === 'y')
      ) {
        event.preventDefault();
        applyHistory(redoHistory);
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        applyHistory(deleteSelectedWidgets);
      } else if (event.key === 'Escape') {
        applyHistory((current) => selectWidgets(current, []));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [applyHistory, mode, savedCanvas]);

  if (meQuery.isLoading || canvasesQuery.isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-canvas text-sm text-ink-muted">
        正在加载组态画布…
      </div>
    );
  }

  if (!canvas || !history) {
    return (
      <div className="flex h-screen items-center justify-center bg-canvas p-6">
        <div className="max-w-[440px] rounded-xl border border-line bg-surface px-6 py-10 text-center">
          <p className="text-sm font-medium text-ink">画布不存在或已被删除</p>
          <Link
            to="/canvases"
            className="mt-4 inline-flex h-9 items-center rounded-md bg-brand-soft px-4 text-sm font-medium text-brand-soft-foreground transition-colors hover:bg-brand-soft/80"
          >
            返回组态画布
          </Link>
        </div>
      </div>
    );
  }

  const allCanvases = canvasesQuery.data ?? [];
  const allDashboards = dashboardsQuery.data ?? [];

  const handleAddWidget = (kind: CatalogWidgetKind, worldX?: number, worldY?: number) => {
    const offset = (canvas.widgets.length % 6) * 24;
    const x = worldX ?? canvas.artboard.width / 2 + offset;
    const y = worldY ?? canvas.artboard.height / 2 + offset;
    const widget = createWidgetFromCatalog(kind, { x, y, snap: gridSnap });
    applyHistory((current) => addWidgetToHistory(current, widget));
  };

  const handleGeometryChange = (updates: ReadonlyMap<string, WidgetFrame>) => {
    const patches = new Map<string, (widget: Widget) => Widget>();
    for (const [id, frame] of updates.entries()) {
      patches.set(id, (widget) => ({ ...widget, frame }));
    }
    applyHistory((current) => updateWidgetsInHistory(current, patches));
  };

  const handleScenarioChange = (nextScenario: PlantScenarioId) => {
    dataSource.setScenario(nextScenario);
    setScenario(nextScenario);
  };

  const toggleJitter = () => {
    const next = !jitter;
    dataSource.setJitterEnabled(next);
    setJitter(next);
  };

  const linkedDashboard =
    allDashboards.find((dashboard) =>
      dashboard.panels.some((panel) => panel.type === 'scada' && panel.canvasId === canvas.id),
    ) ?? null;

  const handleExport = () => {
    const json = repository.exportCanvas(canvas);
    downloadTextFile(safeFileName(canvas.name, '.json'), json, 'application/json');
  };

  const handleSave = () => {
    const saved = repository.saveCanvas(workspaceId, {
      ...canvas,
      updatedAt: new Date().toISOString(),
    });
    setHistoryState({ canvasId, history: markHistorySaved(history, saved) });
    void queryClient.invalidateQueries({ queryKey: visualizationQueryKeys.all(workspaceId) });
  };

  const handleEmbedConfirm = (dashboardId: string) => {
    const target = allDashboards.find((item) => item.id === dashboardId);
    if (!target) {
      return;
    }
    const alreadyExists = target.panels.some(
      (panel) => panel.type === 'scada' && panel.canvasId === canvas.id,
    );
    if (!alreadyExists) {
      const bottom = target.panels.reduce(
        (max, item) => Math.max(max, item.layout.y + item.layout.h),
        0,
      );
      repository.saveDashboard(workspaceId, {
        ...target,
        updatedAt: new Date().toISOString(),
        panels: [
          ...target.panels,
          {
            id: createVisualizationId('panel'),
            type: 'scada',
            title: canvas.name,
            layout: { x: 0, y: bottom, w: 8, h: 12, minW: 4, minH: 6 },
            canvasId: canvas.id,
          },
        ],
      });
      void queryClient.invalidateQueries({ queryKey: visualizationQueryKeys.all(workspaceId) });
    }
    setEmbedOpen(false);
    navigate(`/dashboards/${dashboardId}`);
  };

  const isAlarmScenario = scenario === 'effluent_alarm' || scenario === 'pump_fault';

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-canvas text-ink">
      {/* Top toolbar */}
      {mode === 'preview' ? (
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-4">
          <div className="flex min-w-0 items-center gap-3">
            {canManage ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 shrink-0 text-xs"
                onClick={() => setMode('edit')}
              >
                返回编辑
              </Button>
            ) : (
              <Button asChild variant="outline" size="sm" className="h-8 shrink-0 text-xs">
                <Link to="/canvases">返回画布列表</Link>
              </Button>
            )}
            <nav aria-label="面包屑" className="flex min-w-0 items-center gap-1.5 text-sm">
              <span className="truncate font-semibold text-ink">{canvas.name} · 运行预览</span>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="relative">
              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute left-2.5 top-1/2 size-2 -translate-y-1/2 rounded-full',
                  isAlarmScenario ? 'bg-danger' : 'bg-success',
                )}
              />
              <select
                aria-label="工况情景"
                value={scenario}
                onChange={(event) => handleScenarioChange(event.target.value as PlantScenarioId)}
                className={cn(
                  'h-8 appearance-none rounded-md border bg-surface pl-6 pr-7 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-brand/30',
                  isAlarmScenario
                    ? 'border-danger/60 bg-danger-soft text-danger-soft-foreground'
                    : 'border-line text-ink',
                )}
              >
                {PLANT_SCENARIOS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
              />
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={jitter}
              aria-label="2s 微波动"
              onClick={toggleJitter}
              className="inline-flex h-8 items-center gap-2 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'relative h-4 w-7 rounded-full transition-colors',
                  jitter ? 'bg-success' : 'bg-subtle',
                )}
              >
                <span
                  className={cn(
                    'absolute top-0.5 size-3 rounded-full bg-white transition-transform',
                    jitter ? 'translate-x-3.5' : 'translate-x-0.5',
                  )}
                />
              </span>
              2s 微波动
            </button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1 text-xs"
              onClick={() => setFitSignal((tick) => tick + 1)}
            >
              <Maximize2 aria-hidden="true" className="size-3.5" />
              适配窗口
            </Button>

            <Button asChild size="sm" className="h-8 gap-1 text-xs">
              <Link to={linkedDashboard ? `/dashboards/${linkedDashboard.id}` : '/dashboards'}>
                进入大屏视图
              </Link>
            </Button>
          </div>
        </header>
      ) : (
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-4">
          <div className="flex min-w-0 items-center gap-3">
            <nav aria-label="面包屑" className="flex min-w-0 items-center gap-1.5 text-sm">
              <Link
                to="/canvases"
                className="shrink-0 text-ink-secondary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                组态画布
              </Link>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
              <span className="truncate font-semibold text-ink">{canvas.name}</span>
            </nav>
            {history.dirty && mode === 'edit' ? (
              <span className="shrink-0 rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning-soft-foreground">
                未保存
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {canManage ? (
              <div
                role="group"
                aria-label="编辑器模式"
                className="flex items-center gap-0.5 rounded-lg border border-line bg-subtle p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={true}
                  onClick={() => setMode('edit')}
                  className="h-7 rounded-md bg-surface px-3 text-xs font-medium text-ink shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  编辑
                </button>
                <button
                  type="button"
                  aria-pressed={false}
                  onClick={() => setMode('preview')}
                  className="h-7 rounded-md px-3 text-xs font-medium text-ink-secondary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  运行预览
                </button>
              </div>
            ) : null}

            <div className="relative">
              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute left-2.5 top-1/2 size-2 -translate-y-1/2 rounded-full',
                  isAlarmScenario ? 'bg-danger' : 'bg-success',
                )}
              />
              <select
                aria-label="工况情景"
                value={scenario}
                onChange={(event) => handleScenarioChange(event.target.value as PlantScenarioId)}
                className={cn(
                  'h-8 appearance-none rounded-md border bg-surface pl-6 pr-7 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-brand/30',
                  isAlarmScenario
                    ? 'border-danger/60 bg-danger-soft text-danger-soft-foreground'
                    : 'border-line text-ink',
                )}
              >
                {PLANT_SCENARIOS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
              />
            </div>

            {mode === 'edit' ? (
              <>
                <div className="mx-0.5 h-5 w-px bg-line" aria-hidden="true" />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="撤销"
                  disabled={history.past.length === 0}
                  className="size-8"
                  onClick={() => applyHistory(undoHistory)}
                >
                  <Undo2 aria-hidden="true" className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="重做"
                  disabled={history.future.length === 0}
                  className="size-8"
                  onClick={() => applyHistory(redoHistory)}
                >
                  <Redo2 aria-hidden="true" className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant={gridSnap ? 'default' : 'outline'}
                  size="icon"
                  aria-label="网格吸附"
                  aria-pressed={gridSnap}
                  className="size-8"
                  onClick={() => setGridSnap((enabled) => !enabled)}
                >
                  <Grid aria-hidden="true" className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="适配窗口"
                  className="h-8 gap-1 px-2.5 text-xs tabular-nums"
                  onClick={() => setFitSignal((tick) => tick + 1)}
                >
                  <Maximize2 aria-hidden="true" className="size-3" />
                  {Math.round(zoom * 100)}%
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={handleExport}
                >
                  <Download aria-hidden="true" className="size-3.5" />
                  导出 JSON
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => setEmbedOpen(true)}
                >
                  <LayoutGrid aria-hidden="true" className="size-3.5" />
                  嵌入大屏
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!history.dirty}
                  className="h-8 gap-1.5 text-xs"
                  onClick={handleSave}
                >
                  <Save aria-hidden="true" className="size-3.5" />
                  保存
                </Button>
              </>
            ) : null}
          </div>
        </header>
      )}

      {/* Main workspace */}
      {mode === 'edit' ? (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <ScadaPalette onAddWidget={(kind) => handleAddWidget(kind)} />
          <ScadaCanvasStage
            canvas={canvas}
            selectedIds={history.selectedIds}
            gridSnap={gridSnap}
            readings={readings}
            zoom={zoom}
            fitSignal={fitSignal}
            onSelect={(ids) => applyHistory((current) => selectWidgets(current, ids))}
            onGeometryChange={handleGeometryChange}
            onZoomChange={setZoom}
            onDropWidget={(kind, x, y) => handleAddWidget(kind, x, y)}
          />
          <ScadaInspector
            canvas={canvas}
            allCanvases={allCanvases}
            allDashboards={allDashboards}
            selectedIds={history.selectedIds}
            onUpdateCanvasMeta={(meta) =>
              applyHistory((current) => updateCanvasMetaInHistory(current, meta))
            }
            onUpdateWidget={(widgetId, updater) =>
              applyHistory((current) => updateWidgetInHistory(current, widgetId, updater))
            }
            onDuplicateSelected={() => applyHistory(duplicateSelectedWidgets)}
            onDeleteSelected={() => applyHistory(deleteSelectedWidgets)}
            onReorderSelected={(dir) =>
              applyHistory((current) => reorderSelectedWidgets(current, dir))
            }
            onAlignSelected={(align) =>
              applyHistory((current) => alignSelectedWidgets(current, align))
            }
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden">
          <ScadaCanvasViewer
            canvas={canvas}
            dataSource={dataSource}
            fitSignal={fitSignal}
            onNavigateTarget={(targetType, targetId) => {
              navigate(
                targetType === 'dashboard'
                  ? `/dashboards/${targetId}`
                  : `/canvases/${targetId}?mode=preview`,
              );
            }}
          />
        </div>
      )}

      {embedOpen ? (
        <ScadaEmbedDialog
          canvas={canvas}
          dashboards={allDashboards}
          onClose={() => setEmbedOpen(false)}
          onConfirm={handleEmbedConfirm}
        />
      ) : null}
    </div>
  );
}
