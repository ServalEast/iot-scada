import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dashboardSchema, type Dashboard } from '@iot-scada/shared';
import { BarChart3, Plus, Search, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import {
  CreateDashboardModal,
  DeleteDashboardDialog,
  RenameDashboardModal,
} from '@/components/dashboard-dialogs';
import { DashboardCard } from '@/components/dashboard-card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fetchMe, meQueryKey } from '@/lib/api';
import { downloadTextFile, safeFileName } from '@/lib/download';
import {
  countDashboardBoundTags,
  createVisualizationId,
  dashboardStatus,
  duplicateName,
  getSharedVisualizationRepository,
  visualizationQueryKeys,
} from '@/lib/visualization';

export function DashboardsPage() {
  const queryClient = useQueryClient();
  const repository = getSharedVisualizationRepository();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [searchInput, setSearchInput] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [renamingDashboard, setRenamingDashboard] = useState<Dashboard | null>(null);
  const [deletingDashboard, setDeletingDashboard] = useState<Dashboard | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const meQuery = useQuery({ queryKey: meQueryKey, queryFn: fetchMe });
  const workspaceId = meQuery.data?.workspace.id ?? '';
  const role = meQuery.data?.workspace.role;
  const canManage = role === 'Owner' || role === 'Editor';

  const dashboardsQuery = useQuery({
    queryKey: visualizationQueryKeys.dashboards(workspaceId),
    queryFn: () => repository.listDashboards(workspaceId),
    enabled: workspaceId.length > 0,
  });

  const invalidateAll = () =>
    queryClient.invalidateQueries({ queryKey: visualizationQueryKeys.all(workspaceId) });

  const createMutation = useMutation({
    mutationFn: async (name: string) => {
      const ts = new Date().toISOString();
      const dashboard = dashboardSchema.parse({
        id: createVisualizationId('dashboard'),
        name,
        description: null,
        panels: [],
        createdAt: ts,
        updatedAt: ts,
      });
      return repository.saveDashboard(workspaceId, dashboard);
    },
    onSuccess: () => {
      setCreateOpen(false);
      void invalidateAll();
    },
  });

  const renameMutation = useMutation({
    mutationFn: async ({ dashboardId, name }: { dashboardId: string; name: string }) => {
      const current = repository.getDashboard(workspaceId, dashboardId);
      if (!current) {
        throw new Error('大屏不存在或已被删除');
      }
      return repository.saveDashboard(workspaceId, {
        ...current,
        name,
        updatedAt: new Date().toISOString(),
      });
    },
    onSuccess: () => {
      setRenamingDashboard(null);
      void invalidateAll();
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: async (dashboard: Dashboard) => {
      const existingNames = (dashboardsQuery.data ?? []).map((item) => item.name);
      const ts = new Date().toISOString();
      return repository.saveDashboard(workspaceId, {
        ...dashboard,
        id: createVisualizationId('dashboard'),
        name: duplicateName(dashboard.name, existingNames),
        createdAt: ts,
        updatedAt: ts,
      });
    },
    onSuccess: () => {
      void invalidateAll();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (dashboardId: string) => {
      repository.deleteDashboard(workspaceId, dashboardId);
    },
    onSuccess: () => {
      setDeletingDashboard(null);
      void invalidateAll();
    },
  });

  const dashboards = dashboardsQuery.data ?? [];
  const trimmedSearch = searchInput.trim().toLowerCase();
  const filteredDashboards = trimmedSearch
    ? dashboards.filter((dashboard) => dashboard.name.toLowerCase().includes(trimmedSearch))
    : dashboards;

  const handleExport = (dashboard: Dashboard) => {
    const json = repository.exportDashboard(dashboard);
    downloadTextFile(safeFileName(dashboard.name, '.json'), json, 'application/json');
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      repository.importDashboard(workspaceId, text);
      setImportError(null);
      await invalidateAll();
    } catch (error) {
      setImportError(`导入失败：${error instanceof Error ? error.message : '文件内容无法解析'}`);
    }
  };

  const openCreateModal = () => {
    createMutation.reset();
    setCreateOpen(true);
  };

  return (
    <div className="mx-auto max-w-[1200px] space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div>
          <h1 className="text-[22px] font-bold leading-tight text-ink">图表大屏</h1>
          <p className="mt-1.5 text-[13px] text-ink-secondary">
            自由组合组态画布、时序曲线、指标卡、仪表盘与点位状态表
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-[260px]">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
            />
            <Input
              aria-label="搜索大屏名称"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="搜索大屏名称..."
              className="h-9 pl-8 text-[13px]"
            />
          </div>
          {canManage ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                aria-label="选择要导入的 JSON 文件"
                className="sr-only"
                onChange={(event) => void handleImportFile(event)}
              />
              <Button
                type="button"
                variant="outline"
                className="h-9 gap-1.5"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload aria-hidden="true" className="size-4" />
                导入 JSON
              </Button>
              <Button type="button" className="h-9 gap-1.5" onClick={openCreateModal}>
                <Plus aria-hidden="true" className="size-4" />
                新建大屏
              </Button>
            </>
          ) : null}
        </div>
      </header>

      {importError ? (
        <p role="alert" className="text-xs text-danger">
          {importError}
        </p>
      ) : null}

      {meQuery.isLoading || dashboardsQuery.isLoading ? (
        <p className="py-12 text-center text-sm text-ink-muted">正在加载图表大屏…</p>
      ) : filteredDashboards.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-surface px-5 py-14 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl bg-subtle text-ink-muted">
            <BarChart3 aria-hidden="true" className="size-6" />
          </div>
          <p className="mt-3 text-sm font-medium text-ink">
            {trimmedSearch ? '未找到匹配的大屏' : '暂无大屏'}
          </p>
          <p className="mt-1 text-xs text-ink-secondary">
            {trimmedSearch ? '请调整搜索关键词。' : '新建大屏后即可添加指标卡、趋势图与仪表盘。'}
          </p>
          {canManage && !trimmedSearch ? (
            <Button type="button" size="sm" className="mt-4 gap-1.5" onClick={openCreateModal}>
              <Plus aria-hidden="true" className="size-4" />
              新建大屏
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filteredDashboards.map((dashboard) => (
            <DashboardCard
              key={dashboard.id}
              dashboard={dashboard}
              status={dashboardStatus(dashboard)}
              boundTagCount={countDashboardBoundTags(dashboard)}
              canManage={canManage}
              onRename={() => {
                renameMutation.reset();
                setRenamingDashboard(dashboard);
              }}
              onDuplicate={() => duplicateMutation.mutate(dashboard)}
              onExport={() => handleExport(dashboard)}
              onDelete={() => {
                deleteMutation.reset();
                setDeletingDashboard(dashboard);
              }}
            />
          ))}
        </div>
      )}

      {createOpen ? (
        <CreateDashboardModal
          isPending={createMutation.isPending}
          error={createMutation.error?.message ?? null}
          onClose={() => setCreateOpen(false)}
          onSubmit={(name) => createMutation.mutate(name)}
        />
      ) : null}

      {renamingDashboard ? (
        <RenameDashboardModal
          dashboard={renamingDashboard}
          isPending={renameMutation.isPending}
          error={renameMutation.error?.message ?? null}
          onClose={() => setRenamingDashboard(null)}
          onSubmit={(name) => renameMutation.mutate({ dashboardId: renamingDashboard.id, name })}
        />
      ) : null}

      {deletingDashboard ? (
        <DeleteDashboardDialog
          dashboard={deletingDashboard}
          isPending={deleteMutation.isPending}
          error={deleteMutation.error?.message ?? null}
          onClose={() => setDeletingDashboard(null)}
          onConfirm={() => deleteMutation.mutate(deletingDashboard.id)}
        />
      ) : null}
    </div>
  );
}
