import type { ConnectedLandform } from '../core/landform-connections';
import { connectedHeightAt } from '../core/landform-connections';
import type { LandPoint, LandTriangle, LandVertex } from '../core/landform-study';
import type { LandPalette, LandRenderOptions } from './landform-study';

function hash(x: number, y: number): number {
  let value = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

function field(x: number, y: number, size: number): number {
  x /= size;
  y /= size;
  const ix = Math.floor(x), iy = Math.floor(y);
  const sx = (x - ix) ** 2 * (3 - 2 * (x - ix));
  const sy = (y - iy) ** 2 * (3 - 2 * (y - iy));
  const a = hash(ix, iy) * (1 - sx) + hash(ix + 1, iy) * sx;
  const b = hash(ix, iy + 1) * (1 - sx) + hash(ix + 1, iy + 1) * sx;
  return a * (1 - sy) + b * sy;
}

function mix(a: readonly number[], b: readonly number[], weight: number): readonly number[] {
  return a.map((value, i) => Math.round(value * (1 - weight) + b[i] * weight));
}

function segmentDistance(point: LandPoint, a: LandPoint, b: LandPoint): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
}

export function terrainMaterialOptions(terrain: ConnectedLandform, palette: LandPalette): LandRenderOptions {
  const grass = [
    mix(palette.top, palette.levels[2], 0.42),
    palette.top,
    mix(palette.top, palette.light, 0.16),
    mix(palette.top, palette.dark, 0.36),
  ];
  const trail = mix(palette.light, palette.top, 0.25);
  const soil = mix(palette.middle, palette.light, 0.35);
  const routeSegments = terrain.route.slice(1).map((b, i) => [terrain.route[i], b] as const);
  const rampLighting = new Map<LandTriangle, number>();
  for (const triangle of terrain.triangles) {
    if (triangle.plane !== 'top') continue;
    const [a, b, c] = triangle.vertices;
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (Math.abs(nx) + Math.abs(ny) > 0.001) {
      rampLighting.set(triangle, (-nx * 0.6 - ny * 0.8) / Math.hypot(nx, ny, nz));
    }
  }

  function shade(triangle: LandTriangle, p: LandVertex): readonly number[] {
    const cluster = field(p.x + 19, p.y - 7, 11);
    if (triangle.plane === 'top') {
      let color = grass[cluster < 0.36 ? 0 : cluster > 0.67 ? 2 : 1];
      const routeDistance = Math.min(...routeSegments.filter(([a, b]) =>
        p.z >= Math.min(a.z, b.z) - 0.4 && p.z <= Math.max(a.z, b.z) + 0.4,
      ).map(([a, b]) => segmentDistance(p, a, b)));
      const pathWidth = 2.4 + (field(p.x, p.y, 6) - 0.5) * 1.5;
      if (routeDistance < pathWidth) {
        color = field(p.x - 20, p.y, 3) < 0.35 ? mix(trail, palette.top, 0.25) : trail;
      } else {
        const tuftX = Math.floor(p.x / 5), tuftY = Math.floor(p.y / 5);
        const tuft = hash(tuftX + 71, tuftY - 13);
        const localX = p.x - tuftX * 5, localY = p.y - tuftY * 5;
        if (tuft > 0.76 && cluster < 0.55 && localX > 1 && localX < 3.5 && localY > 1 && localY < 2.3) {
          color = grass[3];
        }
      }
      const lighting = rampLighting.get(triangle);
      if (lighting !== undefined) color = mix(color, lighting < 0 ? palette.dark : palette.light, 0.16);
      const neighbor = connectedHeightAt({ x: p.x - 2, y: p.y - 2 }, terrain);
      if (neighbor !== undefined && neighbor > p.z + 3) return mix(color, palette.dark, 0.26);
      return color;
    }

    const base = palette[triangle.plane];
    const capHeight = connectedHeightAt(p, terrain) ?? terrain.masses[triangle.level].height;
    const capDepth = capHeight - p.z;
    const lip = 1.1 + (field(p.x, p.y, 4) > 0.55 ? 0.9 : 0);
    if (capDepth >= -0.01 && capDepth < lip) return grass[0];
    if (capDepth >= lip && capDepth < lip + 1.6) return soil;
    const along = p.x * 0.77 + p.y * 0.63;
    const stratum = p.z + Math.floor(field(p.x, p.y, 16) * 3);
    const band = ((stratum % 7) + 7) % 7;
    const block = hash(Math.floor(along / 7) + Math.floor(p.z / 7) % 2, Math.floor(p.z / 7));
    if (band < 0.85 && block > 0.25) return mix(base, palette.dark, 0.32);
    if (band > 5.7 && block > 0.42) return mix(base, palette.light, 0.25);
    if (block < 0.22) return mix(base, palette.dark, 0.13);
    return base;
  }
  return { triangles: terrain.triangles, shade };
}

export function routePositionAt(route: readonly LandVertex[], progress: number): LandVertex {
  if (route.length < 2 || !Number.isFinite(progress) || progress < 0 || progress > 1) {
    throw new Error('Route preview requires at least two points and progress from zero to one.');
  }
  const lengths = route.slice(1).map((b, i) => {
    const a = route[i];
    return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  });
  let remaining = progress * lengths.reduce((sum, length) => sum + length, 0);
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i] || i === lengths.length - 1) {
      const t = lengths[i] === 0 ? 0 : remaining / lengths[i];
      const a = route[i], b = route[i + 1];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
    }
    remaining -= lengths[i];
  }
  throw new Error('Route preview could not locate its position.');
}
