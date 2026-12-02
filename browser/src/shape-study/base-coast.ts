import type { Point, World } from '../world-family/core/contracts';
import { islandColumnTriangles, type IslandSurfacePolygon } from '../world-family/core/island-columns';
import { optimizeLandformMesh } from '../world-family/core/landform-mesh';
import { seededRandom } from '../world-family/core/random';
import { coastCharacter, coastDirections, footprintDistance, footprintRegions } from './coast-footprint';

export function carveBaseCoast(world: Pick<World, 'width' | 'height' | 'seed' | 'cells'>) {
  const { width, height, seed } = world;
  const land = Uint8Array.from(world.cells, cell => Number(Boolean(cell)));
  const indexAt = (x: number, y: number) => x >= 0 && x < width && y >= 0 && y < height ? y * width + x : -1;
  const isLand = (x: number, y: number) => Boolean(land[indexAt(x, y)]);
  const cells: number[] = [], edge: number[] = [], shore: Point[] = [];
  for (let i = 0; i < land.length; i++) {
    if (!land[i]) continue;
    cells.push(i);
    const x = i % width, y = Math.floor(i / width);
    if (coastDirections.some(d => !isLand(x + d.x, y + d.y))) {
      edge.push(i);
      shore.push({ x, y });
    }
  }
  const distance = footprintDistance(width, height, edge);
  const character = coastCharacter(width, height, cells, shore, distance, isLand);
  const inlets: { shore: Point; depth: number; halfWidth: number; removed: number }[] = [];
  if (character !== 'quiet') return { land, inlets, character };

  const random = seededRandom(seed ^ 0x6ba32cd);
  const scale = Math.sqrt(cells.length);
  const depth = Math.max(4, Math.round(scale * (0.13 + random() * 0.04)));
  const halfWidth = Math.max(5, Math.round(depth * (1.05 + random() * 0.6)));
  const bend = 0.22 * (random() < 0.5 ? -1 : 1);
  const candidates = shore.map(p => ({ p, order: random() })).sort((a, b) => a.order - b.order);
  const reach = 2 * (depth + halfWidth);
  const remainingCore = (i: number) => distance[i] >= 2;
  const originalCore = footprintRegions(width, cells, remainingCore);

  for (const { p } of candidates) {
    let nx = 0, ny = 0;
    const sample = Math.max(4, Math.round(depth * 0.7));
    for (let y = -sample; y <= sample; y++) for (let x = -sample; x <= sample; x++) {
      if (x * x + y * y <= sample * sample && isLand(p.x + x, p.y + y)) { nx += x; ny += y; }
    }
    const length = Math.hypot(nx, ny);
    if (length === 0) continue;
    nx /= length;
    ny /= length;
    const cut = new Set<number>();
    for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
      const i = indexAt(p.x + x, p.y + y);
      if (!land[i]) continue;
      const inward = (x * nx + y * ny) / depth;
      const across = (y * nx - x * ny) / halfWidth - bend * inward * inward;
      if (inward > -0.65 && across ** 2 + inward ** 2 < 1) cut.add(i);
    }
    if (cut.size < cells.length * 0.022 || cut.size > cells.length * 0.08
        || !cut.has(indexAt(p.x, p.y)) || footprintRegions(width, [...cut], i => cut.has(i)).length !== 1) continue;
    if (footprintRegions(width, cells, i => Boolean(land[i]) && !cut.has(i)).length !== 1) continue;
    // Recheck with the shore stripped away so a thin bridge cannot pass as a sound connection.
    const cutDistance = footprintDistance(width, height, [...cut]);
    const wide = footprintRegions(width, cells, i => remainingCore(i) && cutDistance[i] >= 2);
    if ((wide[1] ?? 0) > Math.max(originalCore[1] ?? 0, cells.length * 0.02)) continue;
    for (const i of cut) land[i] = 0;
    inlets.push({ shore: p, depth, halfWidth, removed: cut.size });
    break;
  }
  return { land, inlets, character: inlets.length ? 'carved-bay' : character };
}

export function proposedBaseCoast(world: World) {
  const { land, inlets } = carveBaseCoast(world);
  const cells: IslandSurfacePolygon[] = [];
  const size = world.tileSize;
  land.forEach((value, i) => {
    if (!value) return;
    const x = i % world.width * size, y = Math.floor(i / world.width) * size;
    cells.push({
      level: 0, layer: 'base',
      vertices: [{ x, y, z: 0 }, { x: x + size, y, z: 0 }, { x: x + size, y: y + size, z: 0 }, { x, y: y + size, z: 0 }],
    });
  });
  return { triangles: optimizeLandformMesh(islandColumnTriangles(cells, -4)), inlets };
}
