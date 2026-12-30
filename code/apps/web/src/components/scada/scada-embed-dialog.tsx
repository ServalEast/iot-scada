import type { Canvas, Dashboard } from '@iot-scada/shared';
import { Check, LayoutGrid, X } from 'lucide-react';
import { useState } from 'react';
import { Modal } from '@/components/modal';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

export interface ScadaEmbedDialogProps {
  canvas: Canvas;
  dashboards: readonly Dashboard[];
  onClose: () => void;
  onConfirm: (dashboardId: string) => void;
}

export function ScadaEmbedDialog({
  canvas,
  dashboards,
  onClose,
  onConfirm,
}: ScadaEmbedDialogProps) {
  const [selectedDashboardId, setSelectedDashboardId] = useState(dashboards[0]?.id ?? '');
  const titleId = 'scada-embed-dialog-title';

  return (
    <Modal titleId={titleId} onClose={onClose} className="max-w-[460px]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id={titleId} className="text-base font-semibold text-ink">
            嵌入图表大屏
          </h2>
          <p className="mt-1 text-xs text-ink-secondary">
            将画布「{canvas.name}」添加为目标大屏的内嵌 SCADA 面板并打开大屏。
          </p>
        </div>
        <button
          type="button"
          aria-label="关闭"
          onClick={onClose}
          className="rounded-md p-1 text-ink-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      <div className="mt-4 space-y-2">
        <Label className="text-xs">选择目标大屏</Label>
        {dashboards.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line p-4 text-center text-xs text-ink-muted">
            当前工作空间暂无大屏，请先在「图表大屏」创建。
          </p>
        ) : (
          <div role="radiogroup" aria-label="目标大屏" className="space-y-2">
            {dashboards.map((dashboard) => {
              const alreadyEmbedded = dashboard.panels.some(
                (panel) => panel.type === 'scada' && panel.canvasId === canvas.id,
              );
              const selected = selectedDashboardId === dashboard.id;
              return (
                <button
                  key={dashboard.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setSelectedDashboardId(dashboard.id)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    selected
                      ? 'border-brand bg-brand-soft text-brand-soft-foreground'
                      : 'border-line bg-surface text-ink hover:bg-subtle',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <LayoutGrid aria-hidden="true" className="size-4 shrink-0" />
                    <span className="truncate text-sm font-medium">{dashboard.name}</span>
                  </span>
                  {alreadyEmbedded ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-medium text-success-soft-foreground">
                      <Check aria-hidden="true" className="size-3" />
                      已嵌入
                    </span>
                  ) : (
                    <span className="shrink-0 text-[11px] text-ink-muted">
                      {dashboard.panels.length} 个面板
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-5 flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button
          type="button"
          disabled={!selectedDashboardId}
          onClick={() => onConfirm(selectedDashboardId)}
        >
          确认并打开大屏
        </Button>
      </div>
    </Modal>
  );
}
