import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { canvasSchema, type Canvas } from '@iot-scada/shared';
import { Layers, Plus, Search, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import {
  CreateCanvasModal,
  DeleteCanvasDialog,
  RenameCanvasModal,
  type CreateCanvasInput,
} from '@/components/canvas-dialogs';
import { CanvasCard } from '@/components/canvas-card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fetchMe, meQueryKey } from '@/lib/api';
import { downloadTextFile, safeFileName } from '@/lib/download';
import {
  canvasStatus,
  countBoundTags,
  createVisualizationId,
  duplicateCanvasName,
  getSharedVisualizationRepository,
  visualizationQueryKeys,
} from '@/lib/visualization';

export function CanvasesPage() {
  const queryClient = useQueryClient();
  const repository = getSharedVisualizationRepository();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [searchInput, setSearchInput] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [renamingCanvas, setRenamingCanvas] = useState<Canvas | null>(null);
  const [deletingCanvas, setDeletingCanvas] = useState<Canvas | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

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

  const invalidateAll = () =>
    queryClient.invalidateQueries({ queryKey: visualizationQueryKeys.all(workspaceId) });

  const createMutation = useMutation({
    mutationFn: async (input: CreateCanvasInput) => {
      const ts = new Date().toISOString();
      const canvas = canvasSchema.parse({
        id: createVisualizationId('canvas'),
        name: input.name,
        description: null,
        artboard: { width: input.width, height: input.height },
        background: null,
        widgets: [],
        createdAt: ts,
        updatedAt: ts,
      });
      return repository.saveCanvas(workspaceId, canvas);
    },
    onSuccess: () => {
      setCreateOpen(false);
      void invalidateAll();
    },
  });

  const renameMutation = useMutation({
    mutationFn: async ({ canvasId, name }: { canvasId: string; name: string }) => {
      const current = repository.getCanvas(workspaceId, canvasId);
      if (!current) {
        throw new Error('画布不存在或已被删除');
      }
      return repository.saveCanvas(workspaceId, {
        ...current,
        name,
        updatedAt: new Date().toISOString(),
      });
    },
    onSuccess: () => {
      setRenamingCanvas(null);
      void invalidateAll();
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: async (canvas: Canvas) => {
      const existingNames = (canvasesQuery.data ?? []).map((item) => item.name);
      const ts = new Date().toISOString();
      return repository.saveCanvas(workspaceId, {
        ...canvas,
        id: createVisualizationId('canvas'),
        name: duplicateCanvasName(canvas.name, existingNames),
        createdAt: ts,
        updatedAt: ts,
      });
    },
    onSuccess: () => {
      void invalidateAll();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (canvasId: string) => {
      repository.deleteCanvas(workspaceId, canvasId);
    },
    onSuccess: () => {
      setDeletingCanvas(null);
      void invalidateAll();
    },
  });

  const canvases = canvasesQuery.data ?? [];
  const dashboards = dashboardsQuery.data ?? [];
  const trimmedSearch = searchInput.trim().toLowerCase();
  const filteredCanvases = trimmedSearch
    ? canvases.filter((canvas) => canvas.name.toLowerCase().includes(trimmedSearch))
    : canvases;

  const handleExport = (canvas: Canvas) => {
    const json = repository.exportCanvas(canvas);
    downloadTextFile(safeFileName(canvas.name, '.json'), json, 'application/json');
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      repository.importCanvas(workspaceId, text);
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
          <h1 className="text-[22px] font-bold leading-tight text-ink">组态画布</h1>
          <p className="mt-1.5 text-[13px] text-ink-secondary">
            管理当前工作空间的 SCADA 工艺流程图，可独立查看或嵌入大屏
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-[260px]">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
            />
            <Input
              aria-label="搜索画布名称"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="搜索画布名称..."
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
                新建画布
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

      {meQuery.isLoading || canvasesQuery.isLoading ? (
        <p className="py-12 text-center text-sm text-ink-muted">正在加载组态画布…</p>
      ) : filteredCanvases.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-surface px-5 py-14 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl bg-subtle text-ink-muted">
            <Layers aria-hidden="true" className="size-6" />
          </div>
          <p className="mt-3 text-sm font-medium text-ink">
            {trimmedSearch ? '未找到匹配的画布' : '暂无画布'}
          </p>
          <p className="mt-1 text-xs text-ink-secondary">
            {trimmedSearch ? '请调整搜索关键词。' : '新建画布后即可开始绘制工艺流程图。'}
          </p>
          {canManage && !trimmedSearch ? (
            <Button type="button" size="sm" className="mt-4 gap-1.5" onClick={openCreateModal}>
              <Plus aria-hidden="true" className="size-4" />
              新建画布
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filteredCanvases.map((canvas) => (
            <CanvasCard
              key={canvas.id}
              canvas={canvas}
              status={canvasStatus(canvas, dashboards)}
              boundTagCount={countBoundTags(canvas)}
              canManage={canManage}
              onRename={() => {
                renameMutation.reset();
                setRenamingCanvas(canvas);
              }}
              onDuplicate={() => duplicateMutation.mutate(canvas)}
              onExport={() => handleExport(canvas)}
              onDelete={() => {
                deleteMutation.reset();
                setDeletingCanvas(canvas);
              }}
            />
          ))}
        </div>
      )}

      {createOpen ? (
        <CreateCanvasModal
          isPending={createMutation.isPending}
          error={createMutation.error?.message ?? null}
          onClose={() => setCreateOpen(false)}
          onSubmit={(input) => createMutation.mutate(input)}
        />
      ) : null}

      {renamingCanvas ? (
        <RenameCanvasModal
          canvas={renamingCanvas}
          isPending={renameMutation.isPending}
          error={renameMutation.error?.message ?? null}
          onClose={() => setRenamingCanvas(null)}
          onSubmit={(name) => renameMutation.mutate({ canvasId: renamingCanvas.id, name })}
        />
      ) : null}

      {deletingCanvas ? (
        <DeleteCanvasDialog
          canvas={deletingCanvas}
          isPending={deleteMutation.isPending}
          error={deleteMutation.error?.message ?? null}
          onClose={() => setDeletingCanvas(null)}
          onConfirm={() => deleteMutation.mutate(deletingCanvas.id)}
        />
      ) : null}
    </div>
  );
}
