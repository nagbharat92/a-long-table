import type { Point, World } from './contracts';
import { generateIslandWorld } from './world';
import type { LandPlane, LandTriangle, LandVertex } from './landform-study';

export const ISLAND_LEVEL_HEIGHTS = [0, 20, 48] as const;
export interface IslandLandform {
  world: World;
  triangles: LandTriangle[];
  placements: LandVertex[];
}

export function islandSurfaceHeight(world: World, cell: Point, point: Point): number {
  const index = cell.y * world.width + cell.x;
  const level = world.elevations?.[index];
  if (level === undefined || level > 2 || !world.cells[index]) {
    throw new Error('Island surface queries require a generated land cell with elevations.');
  }
  const rampId = world.rampIds?.[index] ?? -1;
  if (rampId < 0) return ISLAND_LEVEL_HEIGHTS[level];
  const ramp = world.ramps?.[rampId];
  if (!ramp) throw new Error('Island ramp geometry is missing its source connection.');
  const high = {
    x: (ramp.highCell.x + 0.5) * world.tileSize,
    y: (ramp.highCell.y + 0.5) * world.tileSize,
  };
  const length = (Math.abs(ramp.lowCell.x - ramp.highCell.x)
    + Math.abs(ramp.lowCell.y - ramp.highCell.y)) * world.tileSize;
  if (!length) throw new Error('Island ramp has no horizontal run.');
  const progress = Math.max(0, Math.min(1,
    ((point.x - high.x) * ramp.direction.x + (point.y - high.y) * ramp.direction.y) / length));
  return ISLAND_LEVEL_HEIGHTS[ramp.upperLevel]
    + (ISLAND_LEVEL_HEIGHTS[ramp.lowerLevel] - ISLAND_LEVEL_HEIGHTS[ramp.upperLevel]) * progress;
}

export function buildIslandLandform(world: World): IslandLandform {
  if (!world.elevations || !world.ramps || !world.rampIds) {
    throw new Error('Full-island geometry requires the existing connected island generator.');
  }
  const triangles: LandTriangle[] = [];
  const placements: LandVertex[] = [];
  const placementScores: number[] = [];
  const size = world.tileSize;
  function triangle(a: LandVertex, b: LandVertex, c: LandVertex, plane: LandPlane, level: number): void {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > 1e-8) {
      triangles.push({ vertices: [a, b, c], plane, level });
    }
  }
  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      const index = y * world.width + x;
      if (!world.cells[index]) continue;
      const cell = { x, y }, level = world.elevations[index];
      const vertices = [
        { x: x * size, y: y * size }, { x: (x + 1) * size, y: y * size },
        { x: (x + 1) * size, y: (y + 1) * size }, { x: x * size, y: (y + 1) * size },
      ].map(p => ({ ...p, z: islandSurfaceHeight(world, cell, p) }));
      const divisions = world.rampIds[index] >= 0 ? 2 : 1;
      for (let sy = 0; sy < divisions; sy++) {
        for (let sx = 0; sx < divisions; sx++) {
          const corners = [[sx, sy], [sx + 1, sy], [sx + 1, sy + 1], [sx, sy + 1]].map(([px, py]) => {
            const point = { x: (x + px / divisions) * size, y: (y + py / divisions) * size };
            return { ...point, z: islandSurfaceHeight(world, cell, point) };
          });
          triangle(corners[0], corners[1], corners[2], 'top', level);
          triangle(corners[0], corners[2], corners[3], 'top', level);
        }
      }
      const center = { x: (x + 0.5) * size, y: (y + 0.5) * size };
      if (!world.cliffCells?.[index] && world.rampIds[index] < 0) {
        const supported = [-2, 0, 2].every(dy => [-2, 0, 2].every(dx => {
          const nx = x + dx, ny = y + dy, next = ny * world.width + nx;
          return nx >= 0 && ny >= 0 && nx < world.width && ny < world.height
            && world.cells[next] && world.elevations![next] === level && world.rampIds![next] < 0;
        }));
        const score = (supported ? 10000 : 0) - Math.hypot(x - world.width / 2, y - world.height * 0.65);
        if (score > (placementScores[level] ?? -Infinity)) {
          placementScores[level] = score;
          placements[level] = { ...center, z: islandSurfaceHeight(world, cell, center) };
        }
      }
      for (const [edge, dx, dy] of [[0, 0, -1], [1, 1, 0], [2, 0, 1], [3, -1, 0]]) {
        const neighbor = { x: x + dx, y: y + dy };
        const land = neighbor.x >= 0 && neighbor.y >= 0 && neighbor.x < world.width && neighbor.y < world.height
          && world.cells[neighbor.y * world.width + neighbor.x];
        const start = vertices[edge], end = vertices[(edge + 1) % 4];
        for (let half = 0; half < 2; half++) {
          const pointAt = (t: number): LandVertex => {
            const p = { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
            return { ...p, z: islandSurfaceHeight(world, cell, p) };
          };
          const a = pointAt(half / 2), b = pointAt((half + 1) / 2);
          const lowerA = { ...a, z: land ? islandSurfaceHeight(world, neighbor, a) : -4 };
          const lowerB = { ...b, z: land ? islandSurfaceHeight(world, neighbor, b) : -4 };
          const da = a.z - lowerA.z, db = b.z - lowerB.z;
          if (da <= 1e-8 && db <= 1e-8) continue;
          let upperA = a, upperB = b;
          // Split a crossing profile so only the higher cell owns each exposed wall.
          if (da < 0 || db < 0) {
            const t = da / (da - db);
            const join = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
            if (da < 0) { upperA = join; Object.assign(lowerA, join); }
            else { upperB = join; Object.assign(lowerB, join); }
          }
          const light = dy * 0.8 + dx * 0.6;
          const plane = light < -0.25 ? 'light' : light > 0.25 ? 'dark' : 'middle';
          triangle(upperA, lowerA, lowerB, plane, level);
          triangle(upperA, lowerB, upperB, plane, level);
        }
      }
    }
  }
  return { world, triangles, placements: placements.filter(Boolean) };
}

export function generateIslandLandform(seed: number): IslandLandform {
  return buildIslandLandform(generateIslandWorld(seed));
}
