import type { LandVertex } from '../core/landform-study';
import type { SurfaceNormal } from './surface-projection';
import type { TextureColor } from './island-textures';

export interface CliffMaterialSample {
  color: TextureColor;
  normal: SurfaceNormal;
  rockId: number;
  crevice: number;
  fracture: number;
  dirt: number;
  /** Virtual relief in world units; never displaces terrain or shadow geometry. */
  relief: number;
}

const HORIZONTAL = 6.5;
const VERTICAL = 30;
const JITTER = 0.24;
const CLEARANCE_LIMIT = 0.16;
const PIXEL_CACHE_LIMIT = 4096;
const CELL_CACHE_LIMIT = 128;
const MAX_COORDINATE = 1e9;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (a: number, b: number, n: number) => {
  const t = clamp((n - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const derivative = (a: number, b: number, n: number) => {
  const t = clamp((n - a) / (b - a));
  return 6 * t * (1 - t) / (b - a);
};
const unit = (n: number) => n / 4294967296;

function hash(x: number, y: number, z: number, seed: number): number {
  let h = seed ^ Math.imul(x, 0x632be5ab) ^ Math.imul(y, 0x85157af5) ^ Math.imul(z, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

function noise(x: number, y: number, z: number, seed: number, gradient?: SurfaceNormal): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const sx = smooth(0, 1, x - ix), sy = smooth(0, 1, y - iy), sz = smooth(0, 1, z - iz);
  const gx = derivative(0, 1, x - ix), gy = derivative(0, 1, y - iy), gz = derivative(0, 1, z - iz);
  let value = 0;
  for (let dz = 0; dz <= 1; dz++) for (let dy = 0; dy <= 1; dy++) for (let dx = 0; dx <= 1; dx++) {
    const h = unit(hash(ix + dx, iy + dy, iz + dz, seed));
    const wx = dx ? sx : 1 - sx, wy = dy ? sy : 1 - sy, wz = dz ? sz : 1 - sz;
    value += h * wx * wy * wz;
    if (gradient) {
      gradient.x += h * (dx ? gx : -gx) * wy * wz;
      gradient.y += h * wx * (dy ? gy : -gy) * wz;
      gradient.z += h * wx * wy * (dz ? gz : -gz);
    }
  }
  return value;
}

function boundedPut<T>(cache: Map<string, T>, key: string, value: T, limit: number): T {
  if (cache.size >= limit) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
  return value;
}

interface Structure {
  rockId: number;
  crevice: number;
  fracture: number;
  mineral: number;
  relief: number;
  gx: number;
  gy: number;
  gz: number;
  capDepth: number;
  sheltered: number;
}

/**
 * Shared 3D, z-up chalk field, sampled at one-world-unit voxel centers. No UVs,
 * triangle IDs, camera state, repeating tile, or normal-dependent color.
 *
 * Sites occupy jittered 6.5 x 6.5 x 30 cells, not uniform vertical pillars.
 * The 125-site search computes clipped bisector clearance in the WARPED,
 * ANISOTROPIC domain, NOT world-space distance or the F2-F1 approximation.
 * A central-cell site is at most sqrt(3)*.74 away. Any omitted site is at
 * least 2.26 away, hence its bisector clearance is >= (2.26-sqrt(3)*.74)/2
 * > .489. It cannot change the nearest site or clearance clipped at .16.
 * This guarantee requires JITTER <= .24 and CLEARANCE_LIMIT <= .16.
 *
 * Two structure scales only: major cells and coherent, joint-local fragments.
 * Each uncached voxel visits 125 sites twice; neighborhoods retain at most 128
 * typed arrays and the FIFO structure cache retains at most 4096 voxels.
 * Neither cache contains context, colors, output objects, or geometric normals.
 * Seeds follow the existing unsigned-32-bit texture convention. Coordinates
 * outside +/-1e9 are rejected to keep integer hashing/voxel precision bounded.
 */
export function createIslandCliffMaterial(seed: number): {
  sample(point: LandVertex, normal: SurfaceNormal, context: { top: number; bottom: number }): CliffMaterialSample;
} {
  if (!Number.isFinite(seed)) throw new RangeError('Cliff material seed must be finite');
  const salt = seed >>> 0;
  const pixels = new Map<string, Structure>();
  const cells = new Map<string, Float64Array>();
  const phase = unit(hash(0, 0, 0, salt)) * Math.PI * 2;

  function neighborhood(x: number, y: number, z: number): Float64Array {
    const key = `${x},${y},${z}`;
    const cached = cells.get(key);
    if (cached) return cached;
    const sites = new Float64Array(125 * 4);
    let i = 0;
    for (let dz = -2; dz <= 2; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const cx = x + dx, cy = y + dy, cz = z + dz;
      const id = hash(cx, cy, cz, salt);
      sites[i++] = cx + 0.5 + (unit(hash(cx, cy, cz, salt ^ 0x1234)) * 2 - 1) * JITTER;
      sites[i++] = cy + 0.5 + (unit(hash(cx, cy, cz, salt ^ 0x5678)) * 2 - 1) * JITTER;
      sites[i++] = cz + 0.5 + (unit(hash(cx, cy, cz, salt ^ 0x9abc)) * 2 - 1) * JITTER;
      sites[i++] = id;
    }
    return boundedPut(cells, key, sites, CELL_CACHE_LIMIT);
  }

  function structure(x: number, y: number, z: number): Structure {
    const key = `${x},${y},${z}`;
    const cached = pixels.get(key);
    if (cached) return cached;
    // Weak shared low-frequency warp, in domain units, avoids straight grids.
    const qx = x / HORIZONTAL + z * 0.012 + 0.055 * Math.sin(y / 23 + z / 47 + phase);
    const qy = y / HORIZONTAL - z * 0.008 + 0.055 * Math.sin(x / 29 - z / 53 + phase * 1.7);
    const qz = z / VERTICAL + 0.025 * Math.sin(x / 31 + y / 37 + phase);
    const sites = neighborhood(Math.floor(qx), Math.floor(qy), Math.floor(qz));
    let best = Infinity, nearest = 0;
    for (let i = 0; i < sites.length; i += 4) {
      const d = (qx - sites[i]) ** 2 + (qy - sites[i + 1]) ** 2 + (qz - sites[i + 2]) ** 2;
      if (d < best) { best = d; nearest = i; }
    }
    let clearance = CLEARANCE_LIMIT, cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < sites.length; i += 4) {
      if (i === nearest) continue;
      const dx = sites[i] - sites[nearest], dy = sites[i + 1] - sites[nearest + 1], dz = sites[i + 2] - sites[nearest + 2];
      const d = (qx - sites[i]) ** 2 + (qy - sites[i + 1]) ** 2 + (qz - sites[i + 2]) ** 2;
      const length = Math.hypot(dx, dy, dz);
      const candidate = Math.max(0, (d - best) / (2 * length));
      if (candidate < clearance) {
        clearance = candidate;
        cx = -dx / length; cy = -dy / length; cz = -dz / length;
      }
    }
    // Chain the active bisector derivative through the complete warp Jacobian.
    const ax = 0.055 * Math.cos(y / 23 + z / 47 + phase);
    const ay = 0.055 * Math.cos(x / 29 - z / 53 + phase * 1.7);
    const az = 0.025 * Math.cos(x / 31 + y / 37 + phase);
    const dc = { x: cx / HORIZONTAL + cy * ay / 29 + cz * az / 31,
      y: cx * ax / 23 + cy / HORIZONTAL + cz * az / 37,
      z: cx * (0.012 + ax / 47) + cy * (-0.008 - ay / 53) + cz / VERTICAL };
    const rockId = sites[nearest + 3];
    const random = (channel: number) => unit(hash(rockId, channel, 0, salt));
    const rx = x - sites[nearest] * HORIZONTAL, ry = y - sites[nearest + 1] * HORIZONTAL;
    const rz = z - sites[nearest + 2] * VERTICAL;
    const joint = 1 - smooth(0.012, 0.064, clearance);
    const df = { x: 0, y: 0, z: 0 };
    const fragmentNoise = clearance < 0.14 ? noise(x / 1.8, y / 1.8, z / 3.5, salt ^ 0xfade, df) : 0;
    const fragmentFace = smooth(0.52, 0.73, fragmentNoise), fragmentGate = 1 - smooth(0.06, 0.14, clearance);
    const fragment = fragmentFace * fragmentGate;
    // Shared activation along a boundary, not a dark outline around every cell.
    const da = { x: 0, y: 0, z: 0 };
    const activationNoise = noise(x / 18, y / 18, z / 38, salt ^ 0xbee, da);
    const activation = smooth(0.30, 0.62, activationNoise);
    const crevice = joint * (0.12 + 0.88 * activation);
    const angle = random(1) * Math.PI * 2;
    const along = rx * Math.cos(angle) + ry * Math.sin(angle);
    const across = -rx * Math.sin(angle) + ry * Math.cos(angle);
    const slope = (random(3) - 0.5) * 0.32;
    const crackZ = rz - (random(2) - 0.5) * 17 - along * slope;
    // One finite cross-fracture on selected rocks; no global horizontal strata.
    const verticalCut = random(4) < 0.32 ? 1 - smooth(0.12, 0.90, Math.abs(crackZ)) : 0;
    const alongCut = 1 - smooth(1.2, 3.8, Math.abs(along)), acrossCut = 1 - smooth(1.8, 4.5, Math.abs(across));
    const fracture = verticalCut * alongCut * acrossCut;
    const dzCut = random(4) < 0.32 ? -derivative(0.12, 0.90, Math.abs(crackZ)) * Math.sign(crackZ) * alongCut * acrossCut : 0;
    const alongSlope = -verticalCut * derivative(1.2, 3.8, Math.abs(along)) * Math.sign(along) * acrossCut;
    const acrossSlope = -verticalCut * alongCut * derivative(1.8, 4.5, Math.abs(across)) * Math.sign(across);
    const lx = (random(5) - 0.5) * 0.44, ly = (random(6) - 0.5) * 0.44;
    const lz = (random(7) - 0.5) * 0.09;
    const wave = x / 19 + y / 27 + z / 43 + phase;
    // Analytic derivatives of a continuous face-height field BEFORE voxel
    // sampling, not finite differences of snapped coordinates / palette masks.
    const jointSlope = -derivative(0.012, 0.064, clearance) * (0.12 + 0.88 * activation);
    const activationSlope = joint * 0.88 * derivative(0.30, 0.62, activationNoise);
    const fragmentSlope = derivative(0.52, 0.73, fragmentNoise) * fragmentGate;
    const gateSlope = -fragmentFace * derivative(0.06, 0.14, clearance);
    const bevel = (c: number, a: number, f: number, scaleA: number, scaleF: number) =>
      -0.46 * (jointSlope * c + activationSlope * a / scaleA) - 0.10 * (fragmentSlope * f / scaleF + gateSlope * c);
    const gx = lx + 0.22 / 19 * Math.cos(wave) + bevel(dc.x, da.x, df.x, 18, 1.8)
      - 0.14 * ((alongSlope - dzCut * slope) * Math.cos(angle) - acrossSlope * Math.sin(angle));
    const gy = ly + 0.22 / 27 * Math.cos(wave) + bevel(dc.y, da.y, df.y, 18, 1.8)
      - 0.14 * ((alongSlope - dzCut * slope) * Math.sin(angle) + acrossSlope * Math.cos(angle));
    const gz = lz + 0.22 / 43 * Math.cos(wave) + bevel(dc.z, da.z, df.z, 38, 3.5) - 0.14 * dzCut;
    return boundedPut(pixels, key, {
      rockId, crevice, fracture,
      mineral: (random(8) - 0.5) * 9 - fragment * 8,
      relief: lx * rx + ly * ry + lz * rz + 0.22 * Math.sin(wave) - crevice * 0.46 - fracture * 0.14 - fragment * 0.10,
      gx, gy, gz,
      capDepth: 0.55 + 0.35 * noise(x / 8, y / 8, 0, salt ^ 0xca9),
      sheltered: smooth(0.48, 0.72, noise(x / 9, y / 9, z / 7, salt ^ 0xd17)),
    }, PIXEL_CACHE_LIMIT);
  }

  return {
    sample(point, normal, context) {
      if (![point.x, point.y, point.z].every(n => Number.isFinite(n) && Math.abs(n) <= MAX_COORDINATE)) {
        throw new RangeError('Cliff coordinates must be finite and within +/-1e9');
      }
      if (![context.top, context.bottom].every(n => Number.isFinite(n) && Math.abs(n) <= MAX_COORDINATE)
        || context.top < context.bottom) throw new RangeError('Cliff context requires finite top >= bottom within +/-1e9');
      if (![normal.x, normal.y, normal.z].every(Number.isFinite)) throw new RangeError('Cliff normal must be finite and nonzero');
      const scale = Math.max(Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z));
      if (scale === 0) throw new RangeError('Cliff normal must be finite and nonzero');
      const length = Math.hypot(normal.x / scale, normal.y / scale, normal.z / scale);
      const nx = normal.x / scale / length, ny = normal.y / scale / length, nz = normal.z / scale / length;
      const pixel = (n: number) => {
        const integer = Math.round(n);
        return Math.floor(Math.abs(n - integer) <= 1e-8 ? integer : n) + 0.5;
      };
      const s = structure(pixel(point.x), pixel(point.y), pixel(point.z));
      const belowCap = context.top - point.z;
      const cap = 1 - smooth(s.capDepth * 0.55, s.capDepth + 0.35, Math.max(0, belowCap));
      const capSeep = (1 - smooth(0.6, 3.5, belowCap)) * s.crevice * 0.35;
      const base = (1 - smooth(0.3, 1.6, point.z - context.bottom)) * s.crevice * 0.12;
      const dirt = clamp(Math.max(cap, capSeep, s.fracture * s.sheltered * 0.22, base));
      // Permanent mineral staining only; the renderer supplies crevice lighting.
      // Including fragment/mineral variation, undirtied chalk darkens <=29.5.
      const shade = s.mineral - s.crevice * 12 - s.fracture * 5;
      const rock = [232 + shade, 224 + shade, 204 + shade] as const;
      const color: TextureColor = [
        Math.round(rock[0] + (132 - rock[0]) * dirt),
        Math.round(rock[1] + (108 - rock[1]) * dirt),
        Math.round(rock[2] + (76 - rock[2]) * dirt),
      ];
      const dot = s.gx * nx + s.gy * ny + s.gz * nz;
      const tx = s.gx - dot * nx, ty = s.gy - dot * ny, tz = s.gz - dot * nz;
      // Cap the tangent slope at .65: <=33.1 degrees, dot >= .8384.
      const strength = Math.min(1, 0.65 / Math.max(1e-12, Math.hypot(tx, ty, tz)));
      const bx = nx - tx * strength, by = ny - ty * strength, bz = nz - tz * strength;
      const bumpLength = Math.hypot(bx, by, bz);
      return {
        color, normal: { x: bx / bumpLength, y: by / bumpLength, z: bz / bumpLength },
        rockId: s.rockId, crevice: s.crevice, fracture: s.fracture, dirt, relief: s.relief,
      };
    },
  };
}
