import type {
  Canvas,
  ChartPanel,
  GaugePanel,
  Panel,
  StatPanel,
  TablePanel,
  TelemetryRange,
  TelemetryValue,
} from '@iot-scada/shared';
import type { EChartsOption } from 'echarts';
import { Layers, Maximize2 } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { EchartsView } from '@/components/echarts-view';
import { ScadaCanvasViewer } from '@/components/scada/scada-canvas-viewer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/components/theme-context';
import { formatRelativeTime } from '@/lib/format';
import { readChartPalette, type ChartPalette } from '@/lib/theme-tokens';
import { cn } from '@/lib/utils';
import {
  DEMO_TAG_MAP,
  type TelemetryDataSource,
  type TelemetryReadings,
} from '@/lib/visualization';

function formatReadingValue(value: TelemetryValue | null, precision: number): string {
  if (value === null || value === undefined) {
    return '—';
  }
  if (typeof value === 'number') {
    return value.toFixed(precision);
  }
  if (typeof value === 'boolean') {
    return value ? '运行' : '停机';
  }
  return value;
}

interface StatStatus {
  label: string;
  tone: 'success' | 'danger' | 'muted';
}

function statStatus(panel: StatPanel, value: TelemetryValue | null): StatStatus {
  const threshold = panel.thresholds[0];
  if (typeof value === 'number') {
    if (!threshold) {
      return { label: '正常', tone: 'success' };
    }
    const exceeded = value >= threshold.value;
    return {
      label: exceeded ? `超限（≥${threshold.value}）` : `达标（≤${threshold.value}）`,
      tone: exceeded ? 'danger' : 'success',
    };
  }
  if (typeof value === 'boolean') {
    return { label: value ? '运行' : '停机', tone: value ? 'success' : 'muted' };
  }
  if (typeof value === 'string') {
    const fault = value === '故障' || value === '告警';
    return { label: fault ? '告警' : '正常', tone: fault ? 'danger' : 'success' };
  }
  return { label: '离线', tone: 'muted' };
}

const TONE_CLASSES: Record<StatStatus['tone'], string> = {
  success: 'bg-success-soft text-success-soft-foreground',
  danger: 'bg-danger-soft text-danger-soft-foreground',
  muted: 'bg-subtle text-ink-secondary',
};

interface PanelHeaderMetaProps {
  panel: Panel;
  readings: TelemetryReadings;
  canvasExists?: boolean;
}

/** Badge shown on the right side of a Panel header in view mode. */
export function PanelHeaderMeta({ panel, readings, canvasExists = true }: PanelHeaderMetaProps) {
  if (panel.type === 'stat') {
    const value = readings[panel.tagId]?.value ?? null;
    const status = statStatus(panel, value);
    return (
      <span
        className={cn(
          'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium',
          TONE_CLASSES[status.tone],
        )}
      >
        {status.label}
      </span>
    );
  }
  if (panel.type === 'scada') {
    return (
      <div className="flex items-center gap-1.5">
        <Badge variant="default" className="h-[22px] px-2 text-[11px]">
          可点击控制
        </Badge>
        {canvasExists ? (
          <Link
            to={`/canvases/${panel.canvasId}?mode=preview`}
            className="inline-flex h-[22px] items-center gap-1 rounded-md border border-line bg-surface px-2 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Maximize2 aria-hidden="true" className="size-3" />
            全屏查看
          </Link>
        ) : null}
      </div>
    );
  }
  return null;
}

function useChartPalette(): ChartPalette {
  const { resolvedTheme } = useTheme();
  return useMemo(() => {
    void resolvedTheme;
    return readChartPalette();
  }, [resolvedTheme]);
}

function StatBody({ panel, readings }: { panel: StatPanel; readings: TelemetryReadings }) {
  const value = readings[panel.tagId]?.value ?? null;
  const tag = DEMO_TAG_MAP.get(panel.tagId);
  const unit = panel.unit ?? tag?.unit ?? '';
  const status = statStatus(panel, value);

  return (
    <div className="flex h-full flex-col justify-center">
      <div className="flex items-baseline gap-2">
        <span
          className={cn(
            'text-[28px] font-bold leading-none tabular-nums',
            status.tone === 'danger' ? 'text-danger' : 'text-brand-soft-foreground',
          )}
        >
          {formatReadingValue(value, panel.precision)}
        </span>
        {unit ? <span className="text-xs text-ink-muted">{unit}</span> : null}
      </div>
    </div>
  );
}

function buildChartOption(
  panel: ChartPanel,
  dataSource: TelemetryDataSource,
  range: TelemetryRange,
  palette: ChartPalette,
): EChartsOption {
  const threshold = panel.thresholds[0];
  const series = panel.series.map((entry, index) => {
    const tag = DEMO_TAG_MAP.get(entry.tagId);
    const color = entry.color ?? palette.series[index % palette.series.length];
    const data = dataSource
      .getHistory(entry.tagId, range)
      .map((sample) => [sample.ts, typeof sample.value === 'number' ? sample.value : null]);
    return {
      name: entry.label ?? tag?.name ?? entry.tagId,
      type: 'line' as const,
      showSymbol: false,
      smooth: true,
      lineStyle: { width: 2, color },
      itemStyle: { color },
      areaStyle: panel.chartType === 'area' ? { opacity: 0.15, color } : undefined,
      data,
      ...(index === 0 && threshold
        ? {
            markLine: {
              silent: true,
              symbol: 'none',
              lineStyle: { color: palette.danger, type: 'dashed' as const },
              data: [{ yAxis: threshold.value }],
            },
          }
        : {}),
    };
  });

  return {
    animation: false,
    grid: { left: 44, right: 14, top: 14, bottom: 48 },
    tooltip: { trigger: 'axis' },
    legend: {
      bottom: 0,
      icon: 'circle',
      itemWidth: 8,
      itemHeight: 8,
      textStyle: { color: palette.text, fontSize: 11 },
    },
    xAxis: {
      type: 'time',
      splitNumber: 4,
      axisLabel: { color: palette.muted, fontSize: 10, hideOverlap: true },
      axisLine: { lineStyle: { color: palette.grid } },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      axisLabel: { color: palette.muted, fontSize: 10 },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    series,
  };
}

function ChartBody({
  panel,
  dataSource,
  range,
  readings,
}: {
  panel: ChartPanel;
  dataSource: TelemetryDataSource;
  range: TelemetryRange;
  readings: TelemetryReadings;
}) {
  const palette = useChartPalette();
  const seriesKey = panel.series
    .map((entry) => String(readings[entry.tagId]?.value ?? ''))
    .join('|');
  const scenario = dataSource.getScenario();
  const option = useMemo(() => {
    void seriesKey;
    void scenario;
    return buildChartOption(panel, dataSource, range, palette);
  }, [panel, dataSource, range, palette, seriesKey, scenario]);
  return <EchartsView option={option} className="h-full min-h-[120px] w-full" />;
}

function buildGaugeOption(
  panel: GaugePanel,
  value: number | null,
  palette: ChartPalette,
): EChartsOption {
  const threshold = panel.thresholds[0];
  const exceeded = threshold !== undefined && value !== null && value >= threshold.value;
  const color = exceeded ? palette.danger : palette.brand;
  return {
    animation: false,
    series: [
      {
        type: 'gauge',
        startAngle: 90,
        endAngle: -270,
        radius: '92%',
        min: panel.min,
        max: panel.max,
        progress: { show: true, width: 6, roundCap: true, itemStyle: { color } },
        axisLine: { roundCap: true, lineStyle: { width: 6, color: [[1, palette.grid]] } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        pointer: { show: false },
        anchor: { show: false },
        title: { show: false },
        detail: {
          valueAnimation: false,
          offsetCenter: [0, 0],
          formatter: (raw: number) =>
            panel.unit
              ? `{val|${raw.toFixed(1)}}\n{unit|${panel.unit}}`
              : `{val|${raw.toFixed(1)}}`,
          rich: {
            val: {
              fontSize: 13,
              fontWeight: 700,
              lineHeight: 15,
              color: palette.ink,
            },
            unit: {
              fontSize: 9,
              lineHeight: 11,
              color: palette.muted,
            },
          },
        },
        data: [{ value: value ?? 0 }],
      },
    ],
  };
}

function GaugeBody({ panel, readings }: { panel: GaugePanel; readings: TelemetryReadings }) {
  const palette = useChartPalette();
  const raw = readings[panel.tagId]?.value;
  const value = typeof raw === 'number' ? raw : null;
  const option = useMemo(() => buildGaugeOption(panel, value, palette), [panel, value, palette]);
  return <EchartsView option={option} className="h-full min-h-[64px] w-full" />;
}

function tagRowStatus(value: TelemetryValue | null): StatStatus {
  if (value === null || value === undefined) {
    return { label: '离线', tone: 'muted' };
  }
  if (typeof value === 'boolean') {
    return { label: value ? '运行' : '停机', tone: value ? 'success' : 'muted' };
  }
  if (typeof value === 'string') {
    const fault = value === '故障' || value === '告警';
    return { label: fault ? '告警' : '正常', tone: fault ? 'danger' : 'success' };
  }
  return { label: '正常', tone: 'success' };
}

function TableBody({ panel, readings }: { panel: TablePanel; readings: TelemetryReadings }) {
  return (
    <div className="h-full overflow-auto">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-line text-[11px] text-ink-muted">
            <th className="py-1.5 pr-2 font-medium">所属设备</th>
            <th className="py-1.5 pr-2 font-medium">点位名称 / Tag Key</th>
            <th className="py-1.5 pr-2 font-medium">当前值</th>
            <th className="py-1.5 pr-2 font-medium">单位 / 阈值</th>
            <th className="py-1.5 pr-2 font-medium">状态</th>
            <th className="py-1.5 font-medium">最后更新</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {panel.tagIds.map((tagId) => {
            const tag = DEMO_TAG_MAP.get(tagId);
            const reading = readings[tagId];
            const value = reading?.value ?? null;
            const status = tagRowStatus(value);
            const bounds =
              tag && tag.min !== null && tag.max !== null ? `（${tag.min}–${tag.max}）` : '';
            return (
              <tr key={tagId}>
                <td className="py-1.5 pr-2 text-ink-secondary">{tag?.deviceName ?? '—'}</td>
                <td className="py-1.5 pr-2 text-ink">{tag ? `${tag.name} · ${tag.key}` : tagId}</td>
                <td className="py-1.5 pr-2 font-medium tabular-nums text-ink">
                  {formatReadingValue(value, 1)}
                </td>
                <td className="py-1.5 pr-2 text-ink-muted">
                  {tag?.unit ?? '—'}
                  {bounds}
                </td>
                <td className="py-1.5 pr-2">
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium',
                      TONE_CLASSES[status.tone],
                    )}
                  >
                    {status.label}
                  </span>
                </td>
                <td className="py-1.5 text-ink-muted">
                  {reading?.ts ? formatRelativeTime(reading.ts) : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ScadaBody({
  canvas,
  dataSource,
  canManage,
  onNavigateTarget,
  onRebindCanvas,
}: {
  canvas: Canvas | null;
  dataSource: TelemetryDataSource;
  canManage?: boolean;
  onNavigateTarget?: (targetType: 'canvas' | 'dashboard', targetId: string) => void;
  onRebindCanvas?: () => void;
}) {
  if (!canvas) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line bg-subtle/40 p-4 text-center">
        <Layers aria-hidden="true" className="size-6 text-ink-muted" />
        <p className="text-sm font-medium text-ink">关联画布不存在或已被删除</p>
        <p className="text-xs text-ink-secondary">该面板引用的 SCADA 画布已失效，请重新选择。</p>
        {canManage && onRebindCanvas ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-1 h-8 text-xs"
            onClick={onRebindCanvas}
          >
            重新选择画布
          </Button>
        ) : null}
      </div>
    );
  }
  return (
    <ScadaCanvasViewer
      canvas={canvas}
      dataSource={dataSource}
      embedded
      showAlarmBanner
      onNavigateTarget={onNavigateTarget}
    />
  );
}

interface PanelBodyProps {
  panel: Panel;
  readings: TelemetryReadings;
  dataSource: TelemetryDataSource;
  range: TelemetryRange;
  canvas: Canvas | null;
  canManage?: boolean;
  onNavigateTarget?: (targetType: 'canvas' | 'dashboard', targetId: string) => void;
  onRebindCanvas?: () => void;
}

export function PanelBody({
  panel,
  readings,
  dataSource,
  range,
  canvas,
  canManage,
  onNavigateTarget,
  onRebindCanvas,
}: PanelBodyProps) {
  switch (panel.type) {
    case 'stat':
      return <StatBody panel={panel} readings={readings} />;
    case 'chart':
      return <ChartBody panel={panel} dataSource={dataSource} range={range} readings={readings} />;
    case 'gauge':
      return <GaugeBody panel={panel} readings={readings} />;
    case 'table':
      return <TableBody panel={panel} readings={readings} />;
    case 'scada':
      return (
        <ScadaBody
          canvas={canvas}
          dataSource={dataSource}
          canManage={canManage}
          onNavigateTarget={onNavigateTarget}
          onRebindCanvas={onRebindCanvas}
        />
      );
  }
}
