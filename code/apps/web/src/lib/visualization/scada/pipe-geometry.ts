import type { Point, WidgetFrame } from '@iot-scada/shared';

export const DEFAULT_GRID_SIZE = 8;
export const DEFAULT_ALIGN_THRESHOLD = 6;
export const PIPE_OUTER_WIDTH = 24;
export const PIPE_MID_WIDTH = 20;
export const PIPE_SHEEN_WIDTH = 12;
export const PIPE_CORE_WIDTH = 4;

export type PipeKind = 'pipe_straight' | 'pipe_elbow' | 'pipe_tee' | 'pipe_poly';

export interface PipeTrackPoint {
  x: number;
  y: number;
  deg: number;
}

export interface PipeFlange {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PipeGeometry {
  /** Primary SVG path string in local coordinates centered at `(0, 0)`. */
  mainPath: string;
  /** Optional branch SVG path string (used by `pipe_tee`). */
  branchPath: string | null;
  flanges: PipeFlange[];
  /** Number of independent tracks sampled by arrows (`pipe_tee` has 2). */
  tracks: number;
}

interface PolySegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  length: number;
  deg: number;
}

export function snapToGrid(value: number, gridSize: number = DEFAULT_GRID_SIZE): number {
  if (gridSize <= 0) {
    return value;
  }
  return Math.round(value / gridSize) * gridSize;
}

export interface AlignmentGuide {
  orientation: 'horizontal' | 'vertical';
  /** Coordinate in logical artboard space. */
  position: number;
  /** Span start/end along the perpendicular axis. */
  start: number;
  end: number;
}

export interface AlignmentResult {
  x: number;
  y: number;
  guides: AlignmentGuide[];
}

/**
 * Snaps a moving widget frame's left/center/right and top/middle/bottom edges
 * against neighboring frames within `threshold` logical pixels.
 */
export function computeAlignmentGuides(
  moving: Pick<WidgetFrame, 'x' | 'y' | 'width' | 'height'>,
  others: readonly Pick<WidgetFrame, 'x' | 'y' | 'width' | 'height'>[],
  threshold: number = DEFAULT_ALIGN_THRESHOLD,
): AlignmentResult {
  const movingX = [moving.x, moving.x + moving.width / 2, moving.x + moving.width] as const;
  const movingY = [moving.y, moving.y + moving.height / 2, moving.y + moving.height] as const;

  let bestDx: number | null = null;
  let bestAbsDx = threshold + 1;
  let bestXPos = 0;

  let bestDy: number | null = null;
  let bestAbsDy = threshold + 1;
  let bestYPos = 0;

  for (const other of others) {
    const otherX = [other.x, other.x + other.width / 2, other.x + other.width] as const;
    const otherY = [other.y, other.y + other.height / 2, other.y + other.height] as const;

    for (const mx of movingX) {
      for (const ox of otherX) {
        const diff = ox - mx;
        const abs = Math.abs(diff);
        if (abs <= threshold && abs < bestAbsDx) {
          bestAbsDx = abs;
          bestDx = diff;
          bestXPos = ox;
        }
      }
    }

    for (const my of movingY) {
      for (const oy of otherY) {
        const diff = oy - my;
        const abs = Math.abs(diff);
        if (abs <= threshold && abs < bestAbsDy) {
          bestAbsDy = abs;
          bestDy = diff;
          bestYPos = oy;
        }
      }
    }
  }

  const snappedX = bestDx !== null ? moving.x + bestDx : moving.x;
  const snappedY = bestDy !== null ? moving.y + bestDy : moving.y;
  const guides: AlignmentGuide[] = [];

  if (bestDx !== null) {
    let minY = snappedY;
    let maxY = snappedY + moving.height;
    for (const other of others) {
      const matchesX =
        Math.abs(other.x - bestXPos) <= 0.5 ||
        Math.abs(other.x + other.width / 2 - bestXPos) <= 0.5 ||
        Math.abs(other.x + other.width - bestXPos) <= 0.5;
      if (matchesX) {
        minY = Math.min(minY, other.y);
        maxY = Math.max(maxY, other.y + other.height);
      }
    }
    guides.push({ orientation: 'vertical', position: bestXPos, start: minY - 12, end: maxY + 12 });
  }

  if (bestDy !== null) {
    let minX = snappedX;
    let maxX = snappedX + moving.width;
    for (const other of others) {
      const matchesY =
        Math.abs(other.y - bestYPos) <= 0.5 ||
        Math.abs(other.y + other.height / 2 - bestYPos) <= 0.5 ||
        Math.abs(other.y + other.height - bestYPos) <= 0.5;
      if (matchesY) {
        minX = Math.min(minX, other.x);
        maxX = Math.max(maxX, other.x + other.width);
      }
    }
    guides.push({
      orientation: 'horizontal',
      position: bestYPos,
      start: minX - 12,
      end: maxX + 12,
    });
  }

  return { x: snappedX, y: snappedY, guides };
}

function defaultPipePolyPoints(width: number, height: number): Point[] {
  return [
    { x: 10, y: height / 2 },
    { x: width * 0.5, y: height / 2 },
    { x: width * 0.5, y: Math.max(12, height * 0.2) },
    { x: width - 10, y: Math.max(12, height * 0.2) },
  ];
}

export function resolveLocalPolylinePoints(
  width: number,
  height: number,
  points?: readonly Point[],
): Point[] {
  const source =
    points && points.length >= 2 ? points : defaultPipePolyPoints(width, height);
  const hw = width / 2;
  const hh = height / 2;
  return source.map((point) => ({ x: point.x - hw, y: point.y - hh }));
}

function buildSegments(points: readonly Point[]): PolySegment[] {
  const segments: PolySegment[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length > 0.001) {
      segments.push({
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        length,
        deg: (Math.atan2(dy, dx) * 180) / Math.PI,
      });
    }
  }
  return segments;
}

function sampleSegments(segments: readonly PolySegment[], rawT: number): PipeTrackPoint {
  if (segments.length === 0) {
    return { x: 0, y: 0, deg: 0 };
  }
  const t = Math.max(0, Math.min(1, rawT));
  const total = segments.reduce((sum, seg) => sum + seg.length, 0);
  let target = t * total;
  for (const seg of segments) {
    if (target <= seg.length) {
      const ratio = seg.length > 0 ? target / seg.length : 0;
      return {
        x: seg.x1 + (seg.x2 - seg.x1) * ratio,
        y: seg.y1 + (seg.y2 - seg.y1) * ratio,
        deg: seg.deg,
      };
    }
    target -= seg.length;
  }
  const last = segments[segments.length - 1]!;
  return { x: last.x2, y: last.y2, deg: last.deg };
}

function flangeAtEndpoint(point: Point, neighbor: Point): PipeFlange {
  const horizontal = Math.abs(point.x - neighbor.x) >= Math.abs(point.y - neighbor.y);
  return horizontal
    ? { x: point.x - 4.5, y: point.y - 16, width: 9, height: 32 }
    : { x: point.x - 16, y: point.y - 4.5, width: 32, height: 9 };
}

export function buildPipeGeometry(
  kind: PipeKind,
  width: number,
  height: number,
  points?: readonly Point[],
): PipeGeometry {
  const hw = width / 2;
  const hh = height / 2;

  if (kind === 'pipe_straight') {
    const x1 = -hw + 5;
    const x2 = hw - 5;
    return {
      mainPath: `M ${x1} 0 L ${x2} 0`,
      branchPath: null,
      flanges: [
        { x: x1 - 4.5, y: -16, width: 9, height: 32 },
        { x: x2 - 4.5, y: -16, width: 9, height: 32 },
      ],
      tracks: 1,
    };
  }

  if (kind === 'pipe_elbow') {
    const inset = 6;
    const startX = -hw + inset;
    const startY = 0;
    const endX = 0;
    const endY = hh - inset;
    const radius = Math.max(8, Math.min(hw - inset, hh - inset) * 0.52);
    const mainPath = `M ${startX} ${startY} L ${endX - radius} ${startY} A ${radius} ${radius} 0 0 1 ${endX} ${startY + radius} L ${endX} ${endY}`;
    return {
      mainPath,
      branchPath: null,
      flanges: [
        { x: startX - 4.5, y: startY - 16, width: 9, height: 32 },
        { x: endX - 16, y: endY - 4.5, width: 32, height: 9 },
      ],
      tracks: 1,
    };
  }

  if (kind === 'pipe_tee') {
    const x1 = -hw + 5;
    const x2 = hw - 5;
    const branchY = hh - 5;
    return {
      mainPath: `M ${x1} 0 L ${x2} 0`,
      branchPath: `M 0 0 L 0 ${branchY}`,
      flanges: [
        { x: x1 - 4.5, y: -16, width: 9, height: 32 },
        { x: x2 - 4.5, y: -16, width: 9, height: 32 },
        { x: -16, y: branchY - 4.5, width: 32, height: 9 },
      ],
      tracks: 2,
    };
  }

  const localPoints = resolveLocalPolylinePoints(width, height, points);
  const mainPath = localPoints
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ');
  const flanges: PipeFlange[] = [];
  if (localPoints.length >= 2) {
    flanges.push(flangeAtEndpoint(localPoints[0]!, localPoints[1]!));
    flanges.push(
      flangeAtEndpoint(localPoints[localPoints.length - 1]!, localPoints[localPoints.length - 2]!),
    );
  }
  return {
    mainPath,
    branchPath: null,
    flanges,
    tracks: 1,
  };
}

/**
 * Samples a point and tangent angle (`deg`) along a pipe track for `t ∈ [0, 1]`.
 * For `pipe_tee`, `trackIndex === 0` samples the horizontal run and `1` samples
 * the vertical branch downward from the junction.
 */
export function samplePipeTrack(
  kind: PipeKind,
  width: number,
  height: number,
  points: readonly Point[] | undefined,
  rawT: number,
  trackIndex: number = 0,
): PipeTrackPoint {
  const hw = width / 2;
  const hh = height / 2;
  const t = Math.max(0, Math.min(1, rawT));

  if (kind === 'pipe_straight') {
    const x1 = -hw + 14;
    const x2 = hw - 14;
    return { x: x1 + (x2 - x1) * t, y: 0, deg: 0 };
  }

  if (kind === 'pipe_elbow') {
    const inset = 6;
    const startX = -hw + inset;
    const endY = hh - inset;
    const radius = Math.max(8, Math.min(hw - inset, hh - inset) * 0.52);
    const s1 = Math.max(0, -radius - startX);
    const s2 = (Math.PI / 2) * radius;
    const s3 = Math.max(0, endY - radius);
    const total = Math.max(0.001, s1 + s2 + s3);
    const dist = t * total;

    if (dist <= s1) {
      return { x: startX + dist, y: 0, deg: 0 };
    }
    if (dist <= s1 + s2) {
      const ratio = s2 > 0 ? (dist - s1) / s2 : 0;
      const rad = -Math.PI / 2 + ratio * (Math.PI / 2);
      return {
        x: -radius + Math.cos(rad) * radius,
        y: radius + Math.sin(rad) * radius,
        deg: ratio * 90,
      };
    }
    const d3 = dist - s1 - s2;
    return { x: 0, y: radius + d3, deg: 90 };
  }

  if (kind === 'pipe_tee') {
    if (trackIndex === 1) {
      const yEnd = hh - 14;
      return { x: 0, y: 8 + Math.max(0, yEnd - 8) * t, deg: 90 };
    }
    const x1 = -hw + 14;
    const x2 = hw - 14;
    return { x: x1 + (x2 - x1) * t, y: 0, deg: 0 };
  }

  const localPoints = resolveLocalPolylinePoints(width, height, points);
  return sampleSegments(buildSegments(localPoints), t);
}

/** Builds an SVG path string for a primitive polyline and returns endpoint tangent info. */
export function buildPolylinePath(
  width: number,
  height: number,
  points?: readonly Point[],
): { path: string; end: PipeTrackPoint } {
  const local =
    points && points.length >= 2
      ? points.map((point) => ({ x: point.x - width / 2, y: point.y - height / 2 }))
      : [
          { x: -width / 2 + 6, y: 0 },
          { x: width / 2 - 6, y: 0 },
        ];
  const path = local.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
  const segments = buildSegments(local);
  const end = sampleSegments(segments, 1);
  return { path, end };
}
