import { describe, expect, it } from 'vitest';
import {
  PIPE_OUTER_WIDTH,
  buildPipeGeometry,
  buildPolylinePath,
  computeAlignmentGuides,
  samplePipeTrack,
  snapToGrid,
} from './pipe-geometry';

describe('pipe-geometry', () => {
  it('uses a unified 24px outer cylinder width and expected flanges per fitting', () => {
    expect(PIPE_OUTER_WIDTH).toBe(24);
    expect(buildPipeGeometry('pipe_straight', 160, 32).flanges).toHaveLength(2);
    expect(buildPipeGeometry('pipe_elbow', 120, 120).flanges).toHaveLength(2);
    expect(buildPipeGeometry('pipe_tee', 144, 104)).toMatchObject({ tracks: 2 });
    expect(buildPipeGeometry('pipe_tee', 144, 104).flanges).toHaveLength(3);
    expect(buildPipeGeometry('pipe_poly', 180, 120).flanges).toHaveLength(2);
  });

  it('samples pipe tracks with tangent angles across straight, elbow, tee, and poly fittings', () => {
    const straightStart = samplePipeTrack('pipe_straight', 160, 32, undefined, 0);
    const straightEnd = samplePipeTrack('pipe_straight', 160, 32, undefined, 1);
    expect(straightStart.x).toBeLessThan(straightEnd.x);
    expect(straightStart.deg).toBe(0);

    const elbowStart = samplePipeTrack('pipe_elbow', 120, 120, undefined, 0);
    const elbowMid = samplePipeTrack('pipe_elbow', 120, 120, undefined, 0.5);
    const elbowEnd = samplePipeTrack('pipe_elbow', 120, 120, undefined, 1);
    expect(elbowStart.deg).toBe(0);
    expect(elbowMid.deg).toBeGreaterThan(0);
    expect(elbowMid.deg).toBeLessThan(90);
    expect(elbowEnd.deg).toBe(90);

    const teeBranch = samplePipeTrack('pipe_tee', 144, 104, undefined, 0.5, 1);
    expect(teeBranch.x).toBe(0);
    expect(teeBranch.deg).toBe(90);

    const polyEnd = samplePipeTrack(
      'pipe_poly',
      100,
      100,
      [
        { x: 0, y: 50 },
        { x: 50, y: 50 },
        { x: 50, y: 100 },
      ],
      1,
    );
    expect(polyEnd.deg).toBe(90);

    const line = buildPolylinePath(100, 40, [
      { x: 10, y: 20 },
      { x: 90, y: 20 },
    ]);
    expect(line.path).toContain('M -40 0 L 40 0');
    expect(line.end.deg).toBe(0);
  });

  it('snaps coordinates to 8px grid and computes neighbor alignment guides', () => {
    expect(snapToGrid(13)).toBe(16);
    expect(snapToGrid(11)).toBe(8);
    expect(snapToGrid(13, 0)).toBe(13);

    const aligned = computeAlignmentGuides(
      { x: 103, y: 204, width: 80, height: 40 },
      [{ x: 100, y: 50, width: 120, height: 60 }],
      6,
    );
    expect(aligned.x).toBe(100);
    expect(aligned.y).toBe(204);
    expect(aligned.guides).toHaveLength(1);
    expect(aligned.guides[0]?.orientation).toBe('vertical');
  });
});
