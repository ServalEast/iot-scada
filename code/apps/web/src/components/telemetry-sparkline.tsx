import type { TelemetrySample } from '@iot-scada/shared';
import { useId } from 'react';
import { formatShortClock } from '@/lib/format';

export interface TelemetrySparklineProps {
  tagName: string;
  samples: readonly TelemetrySample[];
}

const CHART_WIDTH = 320;
const CHART_HEIGHT = 132;
const PAD_LEFT = 32;
const PAD_RIGHT = 10;
const PAD_TOP = 14;
const PAD_BOTTOM = 24;

function formatAxisNumber(value: number): string {
  if (Math.abs(value) >= 100) {
    return value.toFixed(0);
  }
  if (Math.abs(value) >= 10) {
    return value.toFixed(1);
  }
  return value.toFixed(1);
}

export function TelemetrySparkline({ tagName, samples }: TelemetrySparklineProps) {
  const gradientId = useId().replace(/:/g, '');

  const numericPoints = samples
    .filter(
      (sample): sample is TelemetrySample & { value: number } => typeof sample.value === 'number',
    )
    .slice()
    .sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime());

  if (numericPoints.length === 0) {
    return (
      <div className="flex h-[132px] items-center justify-center rounded-lg border border-line bg-canvas text-xs text-ink-muted">
        当前时间范围内暂无采样数据
      </div>
    );
  }

  const plotW = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const values = numericPoints.map((p) => p.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = rawMax - rawMin;
  const yPad = span === 0 ? Math.max(Math.abs(rawMin) * 0.1, 1) : span * 0.15;
  const yMin = rawMin - yPad;
  const yMax = rawMax + yPad;
  const yMid = (yMin + yMax) / 2;

  const minTs = new Date(numericPoints[0]!.ts).getTime();
  const maxTs = new Date(numericPoints[numericPoints.length - 1]!.ts).getTime();
  const tsSpan = maxTs - minTs;

  const coords = numericPoints.map((p, index) => {
    const t = new Date(p.ts).getTime();
    const xRatio =
      numericPoints.length === 1
        ? 0.5
        : tsSpan > 0
          ? (t - minTs) / tsSpan
          : index / (numericPoints.length - 1);
    const yRatio = yMax === yMin ? 0.5 : (p.value - yMin) / (yMax - yMin);
    return {
      x: PAD_LEFT + xRatio * plotW,
      y: PAD_TOP + (1 - yRatio) * plotH,
    };
  });

  const linePath = coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const baselineY = PAD_TOP + plotH;
  const areaPath =
    coords.length === 1
      ? ''
      : `${linePath} L ${coords[coords.length - 1]!.x.toFixed(1)} ${baselineY.toFixed(1)} L ${coords[0]!.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;

  const last = coords[coords.length - 1]!;
  const midTs = new Date(Math.round((minTs + maxTs) / 2));

  return (
    <div className="rounded-lg border border-line bg-canvas p-2.5">
      <svg
        role="img"
        aria-label={`${tagName} 历史趋势折线图`}
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        className="h-[132px] w-full overflow-visible"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--token-brand-primary)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--token-brand-primary)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0, 0.5, 1].map((ratio) => {
          const y = PAD_TOP + ratio * plotH;
          return (
            <line
              key={ratio}
              x1={PAD_LEFT}
              x2={CHART_WIDTH - PAD_RIGHT}
              y1={y}
              y2={y}
              stroke="var(--token-border-default)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
          );
        })}

        <text
          x={PAD_LEFT - 6}
          y={PAD_TOP + 3}
          textAnchor="end"
          fontSize="10"
          fill="var(--token-text-muted)"
        >
          {formatAxisNumber(yMax)}
        </text>
        <text
          x={PAD_LEFT - 6}
          y={PAD_TOP + plotH / 2 + 3}
          textAnchor="end"
          fontSize="10"
          fill="var(--token-text-muted)"
        >
          {formatAxisNumber(yMid)}
        </text>
        <text
          x={PAD_LEFT - 6}
          y={baselineY + 3}
          textAnchor="end"
          fontSize="10"
          fill="var(--token-text-muted)"
        >
          {formatAxisNumber(yMin)}
        </text>

        {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}
        <path
          d={linePath}
          fill="none"
          stroke="var(--token-brand-primary)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx={last.x}
          cy={last.y}
          r="3.5"
          fill="var(--token-brand-primary)"
          stroke="var(--token-bg-surface)"
          strokeWidth="1.5"
        />

        <text
          x={PAD_LEFT}
          y={CHART_HEIGHT - 5}
          textAnchor="start"
          fontSize="10"
          fill="var(--token-text-muted)"
        >
          {formatShortClock(numericPoints[0]!.ts)}
        </text>
        {numericPoints.length > 2 ? (
          <text
            x={PAD_LEFT + plotW / 2}
            y={CHART_HEIGHT - 5}
            textAnchor="middle"
            fontSize="10"
            fill="var(--token-text-muted)"
          >
            {formatShortClock(midTs)}
          </text>
        ) : null}
        <text
          x={CHART_WIDTH - PAD_RIGHT}
          y={CHART_HEIGHT - 5}
          textAnchor="end"
          fontSize="10"
          fill="var(--token-text-muted)"
        >
          {formatShortClock(numericPoints[numericPoints.length - 1]!.ts)}
        </text>
      </svg>
    </div>
  );
}
