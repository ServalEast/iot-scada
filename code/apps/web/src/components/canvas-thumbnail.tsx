import type { Canvas, Point, Widget } from '@iot-scada/shared';

interface CanvasThumbnailProps {
  canvas: Canvas;
}

function layerOrder(widget: Widget): number {
  if (widget.kind.startsWith('pipe_')) {
    return 0;
  }
  if (widget.category === 'primitive') {
    return widget.kind === 'rect' || widget.kind === 'circle' ? 1 : 2;
  }
  return 2;
}

function toPolylinePoints(points: readonly Point[], offsetX: number, offsetY: number): string {
  return points.map((point) => `${offsetX + point.x},${offsetY + point.y}`).join(' ');
}

/**
 * Lightweight schematic SVG preview of a Canvas for list cards. Colours use
 * semantic tokens so the thumbnail follows Light and Dark themes.
 */
export function CanvasThumbnail({ canvas }: CanvasThumbnailProps) {
  const { width, height } = canvas.artboard;
  const widgets = [...canvas.widgets].sort((a, b) => layerOrder(a) - layerOrder(b));

  return (
    <svg
      role="img"
      aria-label={`${canvas.name} 缩略图`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
      className="h-full w-full"
    >
      {widgets.map((widget) => (
        <ThumbnailShape key={widget.id} widget={widget} />
      ))}
    </svg>
  );
}

function ThumbnailShape({ widget }: { widget: Widget }) {
  const { x, y, width, height } = widget.frame;
  const cx = x + width / 2;
  const cy = y + height / 2;
  const radius = Math.min(width, height) / 2;
  const points =
    widget.kind === 'polyline' || widget.kind === 'pipe_poly' ? widget.points : undefined;

  switch (widget.kind) {
    case 'rect':
      return (
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          rx={16}
          strokeWidth={8}
          className="fill-brand-soft stroke-brand"
        />
      );
    case 'circle':
      return (
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          strokeWidth={8}
          className="fill-brand-soft stroke-brand"
        />
      );
    case 'indicator':
      return <circle cx={cx} cy={cy} r={radius} className="fill-success stroke-success" />;
    case 'button':
      return (
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          rx={16}
          className="fill-brand stroke-brand"
        />
      );
    case 'text':
      return (
        <text
          x={x}
          y={y + height * 0.72}
          fontSize={Math.max(widget.appearance.fontSize ?? 28, 18)}
          className="fill-ink"
        >
          {widget.appearance.text ?? widget.name}
        </text>
      );
    case 'polyline':
      return (
        <polyline
          points={toPolylinePoints(points ?? [], x, y)}
          fill="none"
          strokeWidth={10}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-brand"
        />
      );
    case 'tank':
      return (
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          rx={28}
          strokeWidth={10}
          className="fill-brand-soft stroke-brand"
        />
      );
    case 'pump':
    case 'blower':
      return (
        <g>
          <circle
            cx={cx}
            cy={cy}
            r={radius - 6}
            strokeWidth={10}
            className="fill-brand-soft stroke-brand"
          />
          <circle cx={cx} cy={cy} r={radius / 3.2} className="fill-brand" />
        </g>
      );
    case 'valve':
      return (
        <polygon
          points={`${cx},${y} ${x + width},${cy} ${cx},${y + height} ${x},${cy}`}
          strokeWidth={8}
          strokeLinejoin="round"
          className="fill-ink-muted stroke-ink-secondary"
        />
      );
    case 'gauge':
      return (
        <g>
          <circle
            cx={cx}
            cy={cy}
            r={radius - 6}
            strokeWidth={10}
            className="fill-brand-soft stroke-brand"
          />
          <line
            x1={cx}
            y1={cy}
            x2={cx + radius * 0.5}
            y2={cy - radius * 0.5}
            strokeWidth={10}
            strokeLinecap="round"
            className="stroke-ink-secondary"
          />
        </g>
      );
    case 'pipe_straight':
      return (
        <line
          x1={x}
          y1={cy}
          x2={x + width}
          y2={cy}
          strokeWidth={24}
          strokeLinecap="round"
          className="stroke-brand"
        />
      );
    case 'pipe_elbow':
      return (
        <path
          d={`M ${cx} ${y} L ${cx} ${cy} L ${x} ${cy}`}
          fill="none"
          strokeWidth={24}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-brand"
        />
      );
    case 'pipe_tee':
      return (
        <g fill="none" strokeWidth={24} strokeLinecap="round" className="stroke-brand">
          <line x1={x} y1={cy} x2={x + width} y2={cy} />
          <line x1={cx} y1={cy} x2={cx} y2={y + height} />
        </g>
      );
    case 'pipe_poly':
      return (
        <polyline
          points={toPolylinePoints(
            points ?? [
              { x: 0, y: height / 2 },
              { x: width, y: height / 2 },
            ],
            x,
            y,
          )}
          fill="none"
          strokeWidth={24}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-brand"
        />
      );
    default:
      return (
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          rx={12}
          strokeWidth={8}
          className="fill-brand-soft stroke-brand"
        />
      );
  }
}
