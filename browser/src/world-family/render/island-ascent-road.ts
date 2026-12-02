import type { Point } from '../core/contracts';
import {
  ascentSectionCoordinates, ascentSectionHeightAt, ascentSectionPosition, type IslandAscent,
} from '../core/island-ascents';
import type { LandVertex } from '../core/landform-study';
import type { LandRaster } from './landform-study';
import { crossesItself, roundRoadCorners } from './island-road-layout';

export interface IslandAscentRoad {
  ascentId: number;
  status: 'ready' | 'partial' | 'unsupported';
  message: string;
  points: readonly LandVertex[];
  summitEntrance: LandVertex;
  arrival: LandVertex | undefined;
  length: number;
  coverage(x: number, y: number, z: number): number;
}

export function createIslandAscentRoad(
  ascent: IslandAscent, approach: Point, width: number, height: number,
  raster: Pick<LandRaster, 'depth' | 'levels'>, isGrass: (x: number, y: number) => boolean,
  roadWidth: number,
): IslandAscentRoad {
  const first = ascent.sections[0], last = ascent.sections.at(-1)!;
  const summit = ascentSectionPosition(ascent, first, first.from);
  const summitEntrance = { ...summit, z: ascent.upperHeight };
  const direction = first.axis?.direction ?? ascent.direction;
  const radius = roadWidth / 2;
  const indexAt = (point: Point) => point.x < 0 || point.y < 0 || point.x >= width || point.y >= height
    ? -1 : Math.floor(point.y) * width + Math.floor(point.x);
  function heightAt(point: Point): number | undefined {
    const index = indexAt(point);
    if (index < 0 || !Number.isFinite(raster.depth[index])) return undefined;
    for (const section of ascent.sections) {
      const local = ascentSectionCoordinates(ascent, section, point);
      if (local.x < section.from - 1e-7 || local.x > section.to + 1e-7) continue;
      const t = (local.x - section.from) / (section.to - section.from);
      const half = (section.fromWidth + (section.toWidth - section.fromWidth) * t) / 2;
      if (Math.abs(local.y) > half + 1e-7) continue;
      const z = ascentSectionHeightAt(ascent, section, point);
      // The visible mesh, not a buried section or a gully bank, owns the surface.
      if (Math.abs(raster.depth[index] - z) <= 0.4) return z;
    }
    if (!isGrass(point.x, point.y)) return undefined;
    for (const [level, z] of [[ascent.upperLevel, ascent.upperHeight], [ascent.lowerLevel, ascent.lowerHeight]]) {
      if (raster.levels[index] === level && Math.abs(raster.depth[index] - z) < 1e-7) return z;
    }
    return undefined;
  }
  function footprintFits(point: Point): boolean {
    const z = heightAt(point);
    if (z === undefined) return false;
    const margin = radius + 0.5;
    for (let y = -margin; y <= margin; y += 0.5) for (let x = -margin; x <= margin; x += 0.5) {
      if (Math.hypot(x, y) > margin) continue;
      const next = heightAt({ x: point.x + x, y: point.y + y });
      if (next === undefined || Math.abs(next - z) > margin / 3 + 0.4) return false;
    }
    return true;
  }
  function segmentFits(a: Point, b: Point): boolean {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
    for (let step = 0; step <= steps; step++) {
      if (!footprintFits({ x: a.x + (b.x - a.x) * step / steps, y: a.y + (b.y - a.y) * step / steps })) return false;
    }
    return true;
  }
  const downhill: Point[] = [summit];
  for (const section of ascent.sections) {
    if (section.role === 'pocket') {
      downhill.push(ascentSectionPosition(ascent, section, (section.from + section.to) / 2));
    } else {
      downhill.push(ascentSectionPosition(ascent, section, section.from),
        ascentSectionPosition(ascent, section, section.to));
    }
  }
  downhill.push(ascentSectionPosition(ascent, last, last.to), approach);
  const distinct = downhill.reverse().filter((point, i, all) =>
    !i || Math.hypot(point.x - all[i - 1].x, point.y - all[i - 1].y) > 1e-7);
  const raw = distinct.filter((b, i) => {
    if (!i || i === distinct.length - 1) return true;
    const a = distinct[i - 1], c = distinct[i + 1];
    return Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) > 1e-7
      || (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) <= 0;
  });
  let arrival: LandVertex | undefined;
  for (let length = roadWidth * 3; length >= roadWidth * 2; length--) {
    const candidate = { x: summit.x - direction.x * length, y: summit.y - direction.y * length, z: ascent.upperHeight };
    if (segmentFits(summit, candidate)) { arrival = candidate; break; }
  }
  if (arrival) raw.push(arrival);
  const shaped = roundRoadCorners(raw, roadWidth, segmentFits);
  const sharp = shaped.slice(1, -1).some((b, i) => {
    const a = shaped[i], c = shaped[i + 2];
    return ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y))
      / (Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y)) <= 0.5;
  });
  const supported = !sharp && !crossesItself(shaped)
    && shaped.slice(1).every((point, i) => segmentFits(shaped[i], point));
  const points: LandVertex[] = [];
  if (supported) {
    points.push({ ...shaped[0], z: ascent.lowerHeight });
    for (let i = 1; i < shaped.length; i++) {
      const a = shaped[i - 1], b = shaped[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
      for (let step = 1; step <= steps; step++) {
        const point = { x: a.x + (b.x - a.x) * step / steps, y: a.y + (b.y - a.y) * step / steps };
        const z = heightAt(point);
        if (z === undefined) throw new Error('A fitted gully road lost its supporting surface.');
        points.push({ ...point, z });
      }
    }
  }
  const mask = new Uint8Array(width * height);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = b.x - a.x, dy = b.y - a.y, squared = dx * dx + dy * dy;
    for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - radius)); y <= Math.min(height - 1, Math.ceil(Math.max(a.y, b.y) + radius)); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - radius)); x <= Math.min(width - 1, Math.ceil(Math.max(a.x, b.x) + radius)); x++) {
        const t = squared ? Math.max(0, Math.min(1, ((x + 0.5 - a.x) * dx + (y + 0.5 - a.y) * dy) / squared)) : 0;
        const distance = Math.hypot(x + 0.5 - a.x - dx * t, y + 0.5 - a.y - dy * t);
        if (distance >= radius || heightAt({ x: x + 0.5, y: y + 0.5 }) === undefined) continue;
        const index = y * width + x;
        mask[index] = Math.max(mask[index], Math.round(Math.min(1, (radius - distance) / 0.75) * 255));
      }
    }
  }
  return {
    ascentId: ascent.id,
    status: !supported ? 'unsupported' : arrival ? 'ready' : 'partial',
    message: !supported ? 'The gully road could not fit with full-width clearance; terrain is unchanged.'
      : arrival ? 'The shared road climbs the gully to a short upland arrival. Castle placement remains open.'
        : 'The road reaches the gully summit, but no full-width upland arrival fits. Castle placement remains open.',
    points, summitEntrance, arrival: supported ? arrival : undefined,
    length: points.slice(1).reduce((sum, point, i) =>
      sum + Math.hypot(point.x - points[i].x, point.y - points[i].y, point.z - points[i].z), 0),
    coverage(x, y, z) {
      if (![x, y, z].every(Number.isFinite)) throw new RangeError('Gully-road coordinates must be finite.');
      const index = indexAt({ x, y });
      if (index < 0 || !mask[index]) return 0;
      const surfaceHeight = heightAt({ x, y });
      return surfaceHeight !== undefined && Math.abs(surfaceHeight - z) < 1e-6 ? mask[index] / 255 : 0;
    },
  };
}
