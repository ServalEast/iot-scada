import type { Canvas, WidgetFrame } from '@iot-scada/shared';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { useTheme } from '@/components/theme-context';
import { SCADA_DRAG_MIME } from '@/components/scada/scada-palette';
import {
  canMountLeaferCanvas,
  createScadaLeaferController,
  type ScadaLeaferController,
} from '@/lib/visualization/scada/scada-leafer-renderer';
import {
  snapToGrid,
  type CatalogWidgetKind,
  type TelemetryReadings,
} from '@/lib/visualization';

export interface ScadaCanvasStageProps {
  canvas: Canvas;
  selectedIds: readonly string[];
  gridSnap: boolean;
  readings: TelemetryReadings;
  zoom: number;
  fitSignal: number;
  onSelect: (ids: string[]) => void;
  onGeometryChange: (updates: ReadonlyMap<string, WidgetFrame>) => void;
  onZoomChange: (zoom: number) => void;
  onDropWidget: (kind: CatalogWidgetKind, worldX: number, worldY: number) => void;
}

export function ScadaCanvasStage({
  canvas,
  selectedIds,
  gridSnap,
  readings,
  zoom,
  fitSignal,
  onSelect,
  onGeometryChange,
  onZoomChange,
  onDropWidget,
}: ScadaCanvasStageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<ScadaLeaferController | null>(null);
  const { resolvedTheme } = useTheme();
  const [lodLow, setLodLow] = useState(false);

  const callbacksRef = useRef({ onSelect, onGeometryChange, onZoomChange });
  useEffect(() => {
    callbacksRef.current = { onSelect, onGeometryChange, onZoomChange };
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !canMountLeaferCanvas()) {
      return;
    }

    let disposed = false;
    let observer: ResizeObserver | null = null;

    void createScadaLeaferController(host, {
      editable: true,
      gridSnap,
      animateInEdit: true,
      callbacks: {
        onSelect: (ids) => callbacksRef.current.onSelect(ids),
        onGeometryChange: (updates) => callbacksRef.current.onGeometryChange(updates),
        onZoomChange: (nextZoom) => callbacksRef.current.onZoomChange(nextZoom),
        onLodChange: (nextLod) => setLodLow(nextLod),
      },
    }).then((controller) => {
      if (disposed) {
        controller.destroy();
        return;
      }
      controllerRef.current = controller;
      controller.syncCanvas(canvas, selectedIds);
      controller.applyTelemetrySnapshot(readings);
      observer =
        typeof ResizeObserver !== 'undefined'
          ? new ResizeObserver(() => {
              controller.fitToArtboard(36);
            })
          : null;
      observer?.observe(host);
    });

    return () => {
      disposed = true;
      observer?.disconnect();
      controllerRef.current?.destroy();
      controllerRef.current = null;
    };
    // Mount once; subsequent updates flow through imperative methods below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    controllerRef.current?.setGridSnap(gridSnap);
  }, [gridSnap]);

  useEffect(() => {
    controllerRef.current?.refreshTheme();
  }, [resolvedTheme]);

  useEffect(() => {
    controllerRef.current?.syncCanvas(canvas, selectedIds);
  }, [canvas, selectedIds]);

  useEffect(() => {
    controllerRef.current?.applyTelemetrySnapshot(readings);
  }, [readings]);

  useEffect(() => {
    if (fitSignal > 0) {
      controllerRef.current?.fitToArtboard(36);
    }
  }, [fitSignal]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (controller && Math.abs(controller.getZoom() - zoom) > 0.02) {
      controller.setZoom(zoom);
    }
  }, [zoom]);

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.types.includes(SCADA_DRAG_MIME)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    const kind = event.dataTransfer.getData(SCADA_DRAG_MIME) as CatalogWidgetKind;
    if (!kind) {
      return;
    }
    event.preventDefault();
    const controller = controllerRef.current;
    const world = controller
      ? controller.clientToWorld(event.clientX, event.clientY)
      : { x: canvas.artboard.width / 2, y: canvas.artboard.height / 2 };
    const x = gridSnap ? snapToGrid(world.x) : Math.round(world.x);
    const y = gridSnap ? snapToGrid(world.y) : Math.round(world.y);
    onDropWidget(kind, x, y);
  };

  const selectedLabel =
    selectedIds.length === 0
      ? '未选中元件'
      : selectedIds.length === 1
        ? (canvas.widgets.find((w) => w.id === selectedIds[0])?.name ?? '1 个元件')
        : `已选中 ${selectedIds.length} 个元件`;

  return (
    <div
      className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-subtle"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <div className="pointer-events-none absolute left-4 top-3 z-10 flex items-center gap-2 text-xs font-medium text-ink-secondary">
        <span>
          逻辑画幅 · {canvas.artboard.width} × {canvas.artboard.height}
        </span>
        {lodLow ? (
          <span className="rounded bg-surface/90 px-1.5 py-0.5 text-[10px] text-ink-muted shadow-sm">
            LOD 简化视图
          </span>
        ) : null}
      </div>

      <div ref={hostRef} className="h-full w-full flex-1" />

      {/* Accessible widget quick-select list for keyboard & non-canvas environments */}
      <div className="pointer-events-auto absolute bottom-3 left-4 z-10 flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-2">
        <div className="rounded-full border border-line bg-surface/95 px-3.5 py-1.5 text-xs text-ink-secondary shadow-sm backdrop-blur">
          已选中：<strong className="font-medium text-ink">{selectedLabel}</strong>
          <span className="mx-2 text-line">|</span>
          网格吸附 {gridSnap ? '8px' : '关'}
          <span className="mx-2 text-line">|</span>
          {canvas.widgets.length} 元件
        </div>

        <details className="rounded-lg border border-line bg-surface/95 text-xs shadow-sm backdrop-blur">
          <summary className="cursor-pointer select-none px-2.5 py-1.5 font-medium text-ink-secondary hover:text-ink">
            图层列表
          </summary>
          <ul
            aria-label="画布元件图层"
            className="max-h-52 w-48 space-y-0.5 overflow-y-auto border-t border-line p-1.5"
          >
            {canvas.widgets.map((widget) => {
              const active = selectedIds.includes(widget.id);
              return (
                <li key={widget.id}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSelect([widget.id])}
                    className={
                      active
                        ? 'flex w-full items-center justify-between rounded px-2 py-1 text-left font-medium bg-brand-soft text-brand-soft-foreground'
                        : 'flex w-full items-center justify-between rounded px-2 py-1 text-left text-ink-secondary hover:bg-subtle hover:text-ink'
                    }
                  >
                    <span className="truncate">{widget.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      </div>
    </div>
  );
}
