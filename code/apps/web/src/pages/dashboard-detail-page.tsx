import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  telemetryRanges,
  type Canvas,
  type Dashboard,
  type Panel,
  type TelemetryRange,
} from '@iot-scada/shared';
import { ChevronDown, ChevronRight, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import ReactGridLayout, { useContainerWidth, type Layout } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import { PanelBody, PanelHeaderMeta } from '@/components/dashboard-panel-content';
import { PanelDialog } from '@/components/panel-dialog';
import { Button } from '@/components/ui/button';
import { fetchMe, meQueryKey } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  getSharedTelemetryDataSource,
  getSharedVisualizationRepository,
  PLANT_SCENARIOS,
  useTelemetryReadings,
  visualizationQueryKeys,
  type PlantScenarioId,
} from '@/lib/visualization';

type PanelDialogState =
  | { dashboardId: string; mode: 'create' }
  | { dashboardId: string; mode: 'edit'; panel: Panel }
  | null;

export function DashboardDetailPage() {
  const { dashboardId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const mode: 'edit' | 'view' = searchParams.get('mode') === 'edit' ? 'edit' : 'view';
  const queryClient = useQueryClient();
  const repository = getSharedVisualizationRepository();
  const dataSource = getSharedTelemetryDataSource();
  const readings = useTelemetryReadings(dataSource);
  const { width: containerWidth, containerRef } = useContainerWidth({ initialWidth: 1200 });

  const [draftState, setDraftState] = useState<{
    dashboardId: string;
    dashboard: Dashboard;
  } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [range, setRange] = useState<TelemetryRange>('1h');
  const [scenario, setScenarioState] = useState<PlantScenarioId>(dataSource.getScenario());
  const [jitter, setJitterState] = useState(dataSource.isJitterEnabled());
  const [panelDialog, setPanelDialog] = useState<PanelDialogState>(null);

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

  const saved = dashboardsQuery.data?.find((item) => item.id === dashboardId) ?? null;
  const dashboard = draftState?.dashboardId === dashboardId ? draftState.dashboard : saved;
  const activePanelDialog = panelDialog?.dashboardId === dashboardId ? panelDialog : null;

  if (meQuery.isLoading || dashboardsQuery.isLoading) {
    return <p className="py-12 text-center text-sm text-ink-muted">正在加载大屏…</p>;
  }

  if (!dashboard) {
    return (
      <div className="mx-auto max-w-[480px] rounded-xl border border-line bg-surface px-6 py-12 text-center">
        <p className="text-sm font-medium text-ink">大屏不存在或已被删除</p>
        <Link
          to="/dashboards"
          className="mt-4 inline-flex h-9 items-center rounded-md bg-brand-soft px-3.5 text-sm font-medium text-brand-soft-foreground transition-colors hover:bg-brand-soft/80"
        >
          返回图表大屏
        </Link>
      </div>
    );
  }

  const canvases = canvasesQuery.data ?? [];
  const editable = mode === 'edit' && canManage;

  const markDirty = (next: Dashboard) => {
    setDraftState({ dashboardId, dashboard: next });
    setDirty(true);
  };

  const toggleMode = () => {
    const next = new URLSearchParams(searchParams);
    if (mode === 'edit') {
      next.delete('mode');
    } else {
      next.set('mode', 'edit');
    }
    setSearchParams(next, { replace: true });
  };

  const toggleJitter = () => {
    const next = !jitter;
    dataSource.setJitterEnabled(next);
    setJitterState(next);
  };

  const handleScenarioChange = (next: PlantScenarioId) => {
    dataSource.setScenario(next);
    setScenarioState(next);
  };

  const handleSave = () => {
    const savedDashboard = repository.saveDashboard(workspaceId, {
      ...dashboard,
      updatedAt: new Date().toISOString(),
    });
    setDraftState({ dashboardId, dashboard: savedDashboard });
    setDirty(false);
    void queryClient.invalidateQueries({ queryKey: visualizationQueryKeys.all(workspaceId) });
  };

  const handlePanelSubmit = (panel: Panel) => {
    const exists = dashboard.panels.some((item) => item.id === panel.id);
    const panels = exists
      ? dashboard.panels.map((item) => (item.id === panel.id ? panel : item))
      : [...dashboard.panels, panel];
    markDirty({ ...dashboard, panels });
    setPanelDialog(null);
  };

  const handlePanelDelete = (panelId: string) => {
    markDirty({ ...dashboard, panels: dashboard.panels.filter((item) => item.id !== panelId) });
  };

  const layout: Layout = dashboard.panels.map((panel) => ({
    i: panel.id,
    x: panel.layout.x,
    y: panel.layout.y,
    w: panel.layout.w,
    h: panel.layout.h,
    ...(panel.layout.minW !== undefined ? { minW: panel.layout.minW } : {}),
    ...(panel.layout.minH !== undefined ? { minH: panel.layout.minH } : {}),
  }));

  const handleLayoutChange = (nextLayout: Layout) => {
    if (!editable) {
      return;
    }
    const changed = nextLayout.some((item) => {
      const panel = dashboard.panels.find((candidate) => candidate.id === item.i);
      return (
        panel !== undefined &&
        (panel.layout.x !== item.x ||
          panel.layout.y !== item.y ||
          panel.layout.w !== item.w ||
          panel.layout.h !== item.h)
      );
    });
    if (!changed) {
      return;
    }
    const panels = dashboard.panels.map((panel) => {
      const item = nextLayout.find((candidate) => candidate.i === panel.id);
      if (!item) {
        return panel;
      }
      return {
        ...panel,
        layout: { ...panel.layout, x: item.x, y: item.y, w: item.w, h: item.h },
      };
    });
    markDirty({ ...dashboard, panels });
  };

  const canvasFor = (panel: Panel): Canvas | null => {
    if (panel.type !== 'scada') {
      return null;
    }
    return canvases.find((canvas) => canvas.id === panel.canvasId) ?? null;
  };

  const isAlarmScenario = scenario === 'effluent_alarm' || scenario === 'pump_fault';

  const gridWidth = containerWidth > 0 ? containerWidth : 1200;

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <nav aria-label="面包屑" className="flex min-w-0 items-center gap-1.5 text-sm">
          <Link
            to="/dashboards"
            className="shrink-0 text-ink-secondary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            图表大屏
          </Link>
          <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
          <span className="truncate font-semibold text-ink">{dashboard.name}</span>
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="时间窗"
            className="flex items-center gap-0.5 rounded-lg border border-line bg-surface p-0.5"
          >
            {telemetryRanges.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={range === option}
                onClick={() => setRange(option)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  range === option
                    ? 'bg-brand-soft text-brand-soft-foreground'
                    : 'text-ink-secondary hover:bg-subtle',
                )}
              >
                {option}
              </button>
            ))}
          </div>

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
                'h-8 appearance-none rounded-md border bg-surface pl-6 pr-7 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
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
                jitter ? 'bg-brand-solid' : 'bg-subtle',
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

          {canManage ? (
            <Button type="button" variant="outline" className="h-8 text-xs" onClick={toggleMode}>
              {mode === 'edit' ? '查看模式' : '编辑模式'}
            </Button>
          ) : null}

          {editable ? (
            <>
              <Button
                type="button"
                variant="outline"
                className="h-8 gap-1 text-xs"
                onClick={() => setPanelDialog({ dashboardId, mode: 'create' })}
              >
                <Plus aria-hidden="true" className="size-3.5" />
                添加面板
              </Button>
              <Button
                type="button"
                className="h-8 gap-1 text-xs"
                disabled={!dirty}
                onClick={handleSave}
              >
                <Save aria-hidden="true" className="size-3.5" />
                保存
              </Button>
            </>
          ) : null}
        </div>
      </header>

      <div ref={containerRef} className="min-h-[240px] w-full">
        {dashboard.panels.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-surface px-5 py-14 text-center">
            <p className="text-sm font-medium text-ink">暂无面板</p>
            <p className="mt-1 text-xs text-ink-secondary">
              {editable
                ? '点击「添加面板」添加指标卡、趋势图、仪表盘或状态表。'
                : '切换到编辑模式后即可添加面板。'}
            </p>
          </div>
        ) : (
          <ReactGridLayout
            width={gridWidth}
            layout={layout}
            gridConfig={{ cols: 12, rowHeight: 34, margin: [12, 12], containerPadding: [0, 0] }}
            dragConfig={{
              enabled: editable,
              handle: '.panel-drag-handle',
              cancel: 'button, a, input, select, textarea',
            }}
            resizeConfig={{ enabled: editable }}
            onLayoutChange={handleLayoutChange}
          >
            {dashboard.panels.map((panel) => (
              <div key={panel.id} data-panel-id={panel.id} className="overflow-hidden">
                <section
                  aria-label={`面板：${panel.title}`}
                  className="flex h-full flex-col overflow-hidden rounded-lg border border-line bg-surface"
                >
                  <header
                    className={cn(
                      'flex items-center justify-between gap-2 border-b border-line px-3.5 py-2',
                      editable && 'panel-drag-handle cursor-move',
                    )}
                  >
                    <h3 className="truncate text-[13px] font-semibold text-ink">{panel.title}</h3>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {editable ? (
                        <>
                          <button
                            type="button"
                            aria-label={`编辑面板：${panel.title}`}
                            onClick={() => setPanelDialog({ dashboardId, mode: 'edit', panel })}
                            className="inline-flex size-6 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Pencil aria-hidden="true" className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`删除面板：${panel.title}`}
                            onClick={() => handlePanelDelete(panel.id)}
                            className="inline-flex size-6 items-center justify-center rounded-md text-danger transition-colors hover:bg-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Trash2 aria-hidden="true" className="size-3.5" />
                          </button>
                        </>
                      ) : (
                        <PanelHeaderMeta
                          panel={panel}
                          readings={readings}
                          canvasExists={panel.type !== 'scada' || canvasFor(panel) !== null}
                        />
                      )}
                    </div>
                  </header>

                  <div className="min-h-0 flex-1 p-2.5">
                    <PanelBody
                      panel={panel}
                      readings={readings}
                      dataSource={dataSource}
                      range={range}
                      canvas={canvasFor(panel)}
                      canManage={canManage}
                      onNavigateTarget={(targetType, targetId) => {
                        navigate(
                          targetType === 'dashboard'
                            ? `/dashboards/${targetId}`
                            : `/canvases/${targetId}?mode=preview`,
                        );
                      }}
                      onRebindCanvas={() => setPanelDialog({ dashboardId, mode: 'edit', panel })}
                    />
                  </div>
                </section>
              </div>
            ))}
          </ReactGridLayout>
        )}
      </div>

      {activePanelDialog ? (
        <PanelDialog
          mode={activePanelDialog.mode}
          dashboard={dashboard}
          panel={activePanelDialog.mode === 'edit' ? activePanelDialog.panel : undefined}
          canvases={canvases}
          onClose={() => setPanelDialog(null)}
          onSubmit={handlePanelSubmit}
        />
      ) : null}
    </div>
  );
}
