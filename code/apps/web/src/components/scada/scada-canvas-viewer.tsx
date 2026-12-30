import { evaluateWidget, type Canvas, type TelemetryValue, type Widget } from '@iot-scada/shared';
import { AlertTriangle, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '@/components/theme-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import {
  DEMO_TAG_MAP,
  extractWidgetBoundTagIds,
  resolveWritableControls,
  useTelemetryReadings,
  type TelemetryDataSource,
  type TelemetryReadings,
} from '@/lib/visualization';
import {
  canMountLeaferCanvas,
  createScadaLeaferController,
  type ScadaLeaferController,
  type ScadaWidgetPointerEvent,
} from '@/lib/visualization/scada/scada-leafer-renderer';

export interface ScadaCanvasViewerProps {
  canvas: Canvas;
  dataSource: TelemetryDataSource;
  embedded?: boolean;
  showAlarmBanner?: boolean;
  fitSignal?: number;
  onNavigateTarget?: (targetType: 'canvas' | 'dashboard', targetId: string) => void;
  className?: string;
}

function formatTagValue(value: TelemetryValue | null | undefined, unit: string | null): string {
  if (value === null || value === undefined) {
    return '—';
  }
  if (typeof value === 'boolean') {
    return value ? '运行中' : '已停机';
  }
  if (typeof value === 'number') {
    const formatted = Math.abs(value) >= 1000 ? value.toFixed(0) : value.toFixed(1);
    return unit ? `${formatted} ${unit}` : formatted;
  }
  return value;
}

function toTagValues(readings: TelemetryReadings): Record<string, TelemetryValue | null> {
  const out: Record<string, TelemetryValue | null> = {};
  for (const [id, reading] of Object.entries(readings)) {
    out[id] = reading.value;
  }
  return out;
}

export function ScadaCanvasViewer({
  canvas,
  dataSource,
  embedded = false,
  showAlarmBanner = true,
  fitSignal = 0,
  onNavigateTarget,
  className,
}: ScadaCanvasViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const controlMenuRef = useRef<HTMLDetailsElement>(null);
  const controllerRef = useRef<ScadaLeaferController | null>(null);
  const { resolvedTheme } = useTheme();
  const readings = useTelemetryReadings(dataSource);

  const [hoverInfo, setHoverInfo] = useState<{
    widgetId: string;
    left: number;
    top: number;
  } | null>(null);
  const [activeControlWidgetId, setActiveControlWidgetId] = useState<string | null>(null);
  const [activeDetailWidgetId, setActiveDetailWidgetId] = useState<string | null>(null);
  const [setpointDraft, setSetpointDraft] = useState('');

  const handleWidgetClickRef = useRef<(event: ScadaWidgetPointerEvent) => void>(() => {});

  const triggerWidgetInteraction = (widget: Widget) => {
    const action = widget.common.interaction.action;

    if (action.type === 'navigate') {
      onNavigateTarget?.(action.targetType, action.targetId);
      return;
    }

    if (action.type === 'detail') {
      setActiveControlWidgetId(null);
      setActiveDetailWidgetId(widget.id);
      return;
    }

    if (widget.category === 'primitive' && action.type === 'toggleTag') {
      const current = dataSource.getReading(action.tagId)?.value;
      dataSource.writeTag(action.tagId, current !== true);
      return;
    }

    if (widget.category === 'primitive' && action.type === 'writeTag') {
      dataSource.writeTag(action.tagId, action.value);
      return;
    }

    const controls = resolveWritableControls(widget, DEMO_TAG_MAP);
    if (controls.toggleTag || controls.setpointTag) {
      setActiveDetailWidgetId(null);
      setActiveControlWidgetId(widget.id);
      const currentSetpoint = controls.setpointTag
        ? dataSource.getReading(controls.setpointTag.id)?.value
        : null;
      setSetpointDraft(typeof currentSetpoint === 'number' ? String(currentSetpoint) : '');
      return;
    }

    if (extractWidgetBoundTagIds(widget).length > 0) {
      setActiveControlWidgetId(null);
      setActiveDetailWidgetId(widget.id);
    }
  };

  useEffect(() => {
    handleWidgetClickRef.current = (event) => {
      const widget = canvas.widgets.find((item) => item.id === event.widgetId);
      if (widget) {
        triggerWidgetInteraction(widget);
      }
    };
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !canMountLeaferCanvas()) {
      return;
    }

    let disposed = false;
    let observer: ResizeObserver | null = null;

    void createScadaLeaferController(host, {
      editable: false,
      gridSnap: false,
      callbacks: {
        onWidgetHover: (event) => {
          if (!event || !containerRef.current) {
            setHoverInfo(null);
            return;
          }
          const rect = containerRef.current.getBoundingClientRect();
          const relX = event.clientX - rect.left;
          const relY = event.clientY - rect.top;
          setHoverInfo({
            widgetId: event.widgetId,
            left: Math.min(Math.max(12, relX + 14), Math.max(12, rect.width - 248)),
            top: Math.min(Math.max(12, relY - 12), Math.max(12, rect.height - 130)),
          });
        },
        onWidgetClick: (event) => handleWidgetClickRef.current(event),
      },
    }).then((controller) => {
      if (disposed) {
        controller.destroy();
        return;
      }
      controllerRef.current = controller;
      controller.syncCanvas(canvas);
      controller.applyTelemetrySnapshot(readings);
      observer =
        typeof ResizeObserver !== 'undefined'
          ? new ResizeObserver(() => {
              controller.fitToArtboard(embedded ? 12 : 24);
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
    // Mount once per viewer instance; updates flow imperatively below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    controllerRef.current?.refreshTheme();
  }, [resolvedTheme]);

  useEffect(() => {
    controllerRef.current?.syncCanvas(canvas);
  }, [canvas]);

  useEffect(() => {
    controllerRef.current?.applyTelemetrySnapshot(readings);
  }, [readings]);

  useEffect(() => {
    if (fitSignal > 0) {
      controllerRef.current?.fitToArtboard(embedded ? 12 : 24);
    }
  }, [fitSignal, embedded]);

  const tagValues = useMemo(() => toTagValues(readings), [readings]);

  const activeAlarms = useMemo(() => {
    const items: Array<{ widgetId: string; name: string; badgeText: string }> = [];
    for (const widget of canvas.widgets) {
      const evaluated = evaluateWidget(widget, tagValues);
      if (evaluated.alarm) {
        items.push({
          widgetId: widget.id,
          name: widget.name,
          badgeText: evaluated.badgeText ?? '告警',
        });
      }
    }
    return items;
  }, [canvas.widgets, tagValues]);

  const interactiveWidgets = useMemo(
    () =>
      canvas.widgets.filter((widget) => {
        const controls = resolveWritableControls(widget, DEMO_TAG_MAP);
        const action = widget.common.interaction.action;
        return (
          controls.toggleTag !== null ||
          controls.setpointTag !== null ||
          action.type === 'detail' ||
          action.type === 'navigate'
        );
      }),
    [canvas.widgets],
  );

  const hoverWidget = hoverInfo
    ? (canvas.widgets.find((item) => item.id === hoverInfo.widgetId) ?? null)
    : null;
  const hoverTags =
    hoverWidget && hoverWidget.common.interaction.tooltip
      ? extractWidgetBoundTagIds(hoverWidget)
      : [];
  const hoverAlarm = hoverWidget ? evaluateWidget(hoverWidget, tagValues).alarm : false;

  const controlWidget = activeControlWidgetId
    ? (canvas.widgets.find((item) => item.id === activeControlWidgetId) ?? null)
    : null;
  const controlMeta = controlWidget ? resolveWritableControls(controlWidget, DEMO_TAG_MAP) : null;

  const detailWidget = activeDetailWidgetId
    ? (canvas.widgets.find((item) => item.id === activeDetailWidgetId) ?? null)
    : null;

  const handleToggleWritable = () => {
    if (!controlMeta?.toggleTag) {
      return;
    }
    const current = readings[controlMeta.toggleTag.id]?.value;
    dataSource.writeTag(controlMeta.toggleTag.id, current !== true);
  };

  const handleApplySetpoint = () => {
    if (!controlMeta?.setpointTag) {
      return;
    }
    const value = Number(setpointDraft);
    if (!Number.isFinite(value)) {
      return;
    }
    const { min, max } = controlMeta.setpointTag;
    const clamped = Math.max(min ?? value, Math.min(max ?? value, value));
    dataSource.writeTag(controlMeta.setpointTag.id, clamped);
    setSetpointDraft(String(clamped));
  };

  const tooltipLeft = hoverInfo?.left ?? 12;
  const tooltipTop = hoverInfo?.top ?? 12;

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative flex h-full w-full flex-col overflow-hidden bg-canvas',
        embedded && 'rounded-md border border-line/60',
        className,
      )}
    >
      <div ref={hostRef} className="min-h-0 w-full flex-1" />

      {/* Hover Tooltip */}
      {hoverWidget && hoverInfo && hoverTags.length > 0 ? (
        <div
          role="tooltip"
          style={{ left: tooltipLeft, top: tooltipTop }}
          className={cn(
            'pointer-events-none absolute z-20 w-[236px] rounded-lg border bg-surface/95 p-3 text-xs shadow-lg backdrop-blur',
            hoverAlarm ? 'border-danger/70' : 'border-line',
          )}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="truncate font-semibold text-ink">{hoverWidget.name}</span>
            {hoverAlarm ? (
              <Badge variant="destructive" className="h-4 px-1.5 text-[10px]">
                告警
              </Badge>
            ) : null}
          </div>
          <ul className="space-y-1">
            {hoverTags.map((tagId) => {
              const tag = DEMO_TAG_MAP.get(tagId);
              const val = readings[tagId]?.value;
              return (
                <li key={tagId} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate text-ink-secondary">{tag?.name ?? tagId}</span>
                  <span className="shrink-0 font-medium tabular-nums text-ink">
                    {formatTagValue(val, tag?.unit ?? null)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {/* Compact active alarm summary bar */}
      {showAlarmBanner && activeAlarms.length > 0 ? (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            'pointer-events-auto absolute z-20 flex items-center gap-2 rounded-lg border border-danger/50 bg-danger-soft/95 px-3 py-1.5 text-xs text-danger-soft-foreground shadow-sm backdrop-blur',
            embedded ? 'bottom-2 left-2 max-w-[calc(100%-1rem)]' : 'bottom-4 left-4 max-w-[460px]',
          )}
        >
          <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate font-medium">
            当前告警：{activeAlarms.map((item) => `${item.name}（${item.badgeText}）`).join('、')}
          </span>
        </div>
      ) : null}

      {/* Simulated write-back control popover docked bottom-center to avoid covering gauges */}
      {controlWidget && controlMeta ? (
        <div
          role="dialog"
          aria-label={`${controlWidget.name} · 写点控制`}
          className={cn(
            'pointer-events-auto absolute left-1/2 z-30 w-[264px] -translate-x-1/2 rounded-xl border border-line bg-surface/95 p-3.5 shadow-xl backdrop-blur',
            embedded ? 'bottom-2' : 'bottom-4',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-ink">
                {controlWidget.name} · 写点控制
              </span>
              <Badge variant="default" className="h-4 shrink-0 px-1.5 text-[10px]">
                模拟写
              </Badge>
            </div>
            <button
              type="button"
              aria-label="关闭控制浮层"
              onClick={() => setActiveControlWidgetId(null)}
              className="rounded p-0.5 text-ink-muted hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>

          <div className="mt-3 space-y-2.5">
            {controlMeta.toggleTag ? (
              <>
                <div className="flex items-center justify-between rounded-md bg-subtle px-2.5 py-1.5 text-xs">
                  <span className="text-ink-secondary">{controlMeta.toggleTag.name}</span>
                  <span
                    className={cn(
                      'font-semibold',
                      readings[controlMeta.toggleTag.id]?.value === true
                        ? 'text-success-soft-foreground'
                        : 'text-ink-muted',
                    )}
                  >
                    {readings[controlMeta.toggleTag.id]?.value === true ? '运行中' : '已停机'}
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={
                    readings[controlMeta.toggleTag.id]?.value === true ? 'destructive' : 'default'
                  }
                  className="h-8 w-full text-xs"
                  onClick={handleToggleWritable}
                >
                  {readings[controlMeta.toggleTag.id]?.value === true ? '停机' : '启动'}
                </Button>
              </>
            ) : null}

            {controlMeta.setpointTag ? (
              <div className="space-y-1.5 border-t border-line pt-2.5">
                <Label htmlFor="control-setpoint" className="text-[11px] text-ink-secondary">
                  {controlMeta.setpointTag.name}
                  {controlMeta.setpointTag.unit ? `（${controlMeta.setpointTag.unit}）` : ''}
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="control-setpoint"
                    type="number"
                    min={controlMeta.setpointTag.min ?? undefined}
                    max={controlMeta.setpointTag.max ?? undefined}
                    step={1}
                    value={setpointDraft}
                    onChange={(event) => setSetpointDraft(event.target.value)}
                    className="h-8 flex-1 bg-canvas text-xs tabular-nums"
                  />
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 px-3 text-xs"
                    onClick={handleApplySetpoint}
                  >
                    设定频率
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Detail popover for read-only widgets */}
      {detailWidget ? (
        <div
          role="dialog"
          aria-label={`${detailWidget.name} · 详情`}
          className={cn(
            'pointer-events-auto absolute right-3 top-3 z-30 w-[248px] rounded-xl border border-line bg-surface/95 p-3 shadow-xl backdrop-blur',
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold text-ink">{detailWidget.name}</span>
            <button
              type="button"
              aria-label="关闭详情"
              onClick={() => setActiveDetailWidgetId(null)}
              className="rounded p-0.5 text-ink-muted hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>
          <ul className="mt-2.5 space-y-1.5 text-xs">
            {extractWidgetBoundTagIds(detailWidget).map((tagId) => {
              const tag = DEMO_TAG_MAP.get(tagId);
              return (
                <li key={tagId} className="flex items-center justify-between gap-2">
                  <span className="truncate text-ink-secondary">{tag?.name ?? tagId}</span>
                  <span className="shrink-0 font-medium tabular-nums text-ink">
                    {formatTagValue(readings[tagId]?.value, tag?.unit ?? null)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {/* Compact accessible quick-control bar for keyboard navigation & headless tests */}
      {interactiveWidgets.length > 0 ? (
        <div
          className={cn(
            'pointer-events-auto absolute z-10 flex items-center gap-1',
            embedded ? 'right-2 top-2' : 'bottom-4 right-4',
          )}
        >
          <details
            ref={controlMenuRef}
            className="rounded-lg border border-line bg-surface/90 text-xs shadow-sm backdrop-blur"
          >
            <summary className="flex cursor-pointer list-none items-center gap-1 px-2.5 py-1.5 font-medium text-ink-secondary hover:text-ink">
              <SlidersHorizontal aria-hidden="true" className="size-3" />
              <span>设备控制</span>
            </summary>
            <div
              role="menu"
              aria-label="可交互元件"
              className="mt-1 max-h-48 w-44 space-y-0.5 overflow-y-auto border-t border-line p-1.5"
            >
              {interactiveWidgets.map((widget) => (
                <button
                  key={widget.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (controlMenuRef.current) {
                      controlMenuRef.current.open = false;
                    }
                    triggerWidgetInteraction(widget);
                  }}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] font-medium text-ink-secondary hover:bg-brand-soft hover:text-brand-soft-foreground"
                >
                  <span className="truncate">{widget.name}</span>
                </button>
              ))}
            </div>
          </details>
        </div>
      ) : null}
    </div>
  );
}
