import type { Dashboard, Panel } from '@iot-scada/shared';

const COL_WIDTH = 10;
const ROW_HEIGHT = 4;
const PADDING = 0.6;

interface DashboardThumbnailProps {
  dashboard: Dashboard;
}

/**
 * Miniature dark-theme layout preview of a Dashboard: one tile per Panel,
 * positioned from its 12-column grid coordinates.
 */
export function DashboardThumbnail({ dashboard }: DashboardThumbnailProps) {
  const rows = Math.max(8, ...dashboard.panels.map((panel) => panel.layout.y + panel.layout.h));
  const width = 12 * COL_WIDTH;
  const height = rows * ROW_HEIGHT;

  return (
    <svg
      role="img"
      aria-label={`${dashboard.name} 缩略图`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
      className="h-full w-full"
    >
      {dashboard.panels.map((panel) => (
        <ThumbnailPanel key={panel.id} panel={panel} />
      ))}
    </svg>
  );
}

function ThumbnailPanel({ panel }: { panel: Panel }) {
  const x = panel.layout.x * COL_WIDTH + PADDING;
  const y = panel.layout.y * ROW_HEIGHT + PADDING;
  const w = panel.layout.w * COL_WIDTH - PADDING * 2;
  const h = panel.layout.h * ROW_HEIGHT - PADDING * 2;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const chartPoints = Array.from({ length: 9 }, (_, index) => {
    const px = x + 0.8 + ((w - 1.6) * index) / 8;
    const wave = Math.sin(index * 1.4) * 0.32 + Math.cos(index * 0.7) * 0.18;
    const py = cy + wave * (h - 1.6);
    return `${px.toFixed(2)},${py.toFixed(2)}`;
  }).join(' ');

  return (
    <g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={1}
        strokeWidth={0.25}
        className="fill-slate-800 stroke-slate-700"
      />
      {panel.type === 'stat' ? (
        <g className="fill-sky-400">
          <rect
            x={x + 0.8}
            y={y + 0.9}
            width={w * 0.32}
            height={0.5}
            rx={0.25}
            className="fill-slate-500"
          />
          <rect x={x + 0.8} y={y + 1.9} width={w * 0.55} height={1.1} rx={0.4} />
        </g>
      ) : null}
      {panel.type === 'chart' ? (
        <g fill="none" strokeWidth={0.45} strokeLinecap="round" strokeLinejoin="round">
          <polyline points={chartPoints} className="stroke-sky-400" />
          <polyline
            points={chartPoints}
            transform="translate(0 1.6)"
            className="stroke-emerald-400"
          />
        </g>
      ) : null}
      {panel.type === 'gauge' ? (
        <circle
          cx={cx}
          cy={cy}
          r={Math.min(w, h) * 0.3}
          fill="none"
          strokeWidth={1.4}
          className="stroke-sky-400"
        />
      ) : null}
      {panel.type === 'table' ? (
        <g className="stroke-slate-500" strokeWidth={0.4} strokeLinecap="round">
          {[0.3, 0.55, 0.8].map((ratio) => (
            <line key={ratio} x1={x + 0.9} y1={y + h * ratio} x2={x + w - 0.9} y2={y + h * ratio} />
          ))}
        </g>
      ) : null}
      {panel.type === 'scada' ? (
        <g>
          <line
            x1={x + w * 0.12}
            y1={cy}
            x2={x + w * 0.88}
            y2={cy}
            strokeWidth={0.8}
            className="stroke-sky-500"
          />
          <rect
            x={x + w * 0.14}
            y={cy - 2.2}
            width={w * 0.16}
            height={4.4}
            rx={0.5}
            className="fill-sky-600"
          />
          <circle cx={cx} cy={cy} r={1.7} className="fill-emerald-500" />
          <rect
            x={x + w * 0.7}
            y={cy - 2.2}
            width={w * 0.16}
            height={4.4}
            rx={0.5}
            className="fill-slate-600"
          />
        </g>
      ) : null}
    </g>
  );
}
