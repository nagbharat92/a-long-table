import type { IslandMask } from './base-shape';
import { terrainNoise } from './lowland-relief';
import { interactiveFieldFactor, type Surface } from './topography';

export type PreErosionSettings = Readonly<{
  distanceDirections: number;
  distanceSkew: number;
  distanceAngle: number;
  distanceAngularJitter: number;
  distanceFalloff: number;
  distanceFalloffJitter: number;
  distanceSeed: number;
  apertureSize: number;
  apertureAntialiased: boolean;
  shearStrength: number;
  shearSeed: number;
}>;

export type DirectionalDistanceSettings = Omit<PreErosionSettings,
  'apertureSize' | 'apertureAntialiased' | 'shearStrength' | 'shearSeed'>;
type Stages = { distance: Surface; aperture: Surface; shear: Surface };
type Raster = Readonly<{ samples: Uint8Array; width: number; height: number; step: number }>;
const TAU = 2 * Math.PI;
const unit = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
const smooth = (value: number) => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

function random(seed: number, index: number) {
  let x = seed ^ Math.imul(index + 1, 0x9e3779b9);
  x = Math.imul(x ^ x >>> 16, 0x21f0aaad);
  x = Math.imul(x ^ x >>> 15, 0x735a2d97);
  return ((x ^ x >>> 15) >>> 0) / 0x100000000;
}

function coarseMask(mask: IslandMask): Raster {
  const factor = interactiveFieldFactor(mask.step);
  const width = Math.ceil(mask.width / factor), height = Math.ceil(mask.height / factor);
  const samples = new Uint8Array(width * height);
  // Keep the full field's grid origin and phase. A partial edge block includes outside-domain water.
  for (let y = 0; (y + 1) * factor <= mask.height; y++) {
    for (let x = 0; (x + 1) * factor <= mask.width; x++) {
      let land = true;
      for (let dy = 0; dy < factor && land; dy++) {
        const row = (y * factor + dy) * mask.width + x * factor;
        for (let dx = 0; dx < factor; dx++) if (!mask.samples[row + dx]) {
          land = false;
          break;
        }
      }
      samples[y * width + x] = Number(land);
    }
  }
  return { samples, width, height, step: mask.step * factor };
}

function shoreRoom({ samples, width, height }: Raster) {
  // Chessboard distance to a wet cell centre gives a conservative square of dry support.
  const room = new Uint32Array(samples.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (!samples[i]) continue;
    room[i] = x === 0 || x === width - 1 || y === 0 ? 1 :
      1 + Math.min(room[i - 1], room[i - width - 1], room[i - width], room[i - width + 1]);
  }
  let widest = 0;
  for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) {
    const i = y * width + x;
    if (!samples[i]) continue;
    room[i] = y === height - 1 ? 1 : Math.min(room[i],
      1 + Math.min(room[i + 1] ?? 0, room[i + width - 1] ?? 0, room[i + width], room[i + width + 1] ?? 0));
    widest = Math.max(widest, room[i]);
  }
  return { room, widest: Math.max(0, widest - 0.5) };
}

function distanceField({ width, height, samples }: Raster, directions: number, angle: number, skew: number,
  angularJitter: number, falloff: number, falloffJitter: number, seed: number) {
  const field = new Float32Array(samples.length);
  field.fill(Infinity);
  const spacing = TAU / directions;
  const run = new Uint32Array(Math.max(width, height));
  for (let ray = 0; ray < directions; ray++) {
    const a = angle + spacing * (ray + 0.45 * angularJitter * (2 * random(seed, 2 * ray) - 1));
    const vx = Math.cos(a), vy = Math.sin(a);
    const column = Math.abs(vx) >= Math.abs(vy);
    const major = column ? vx : vy, minor = column ? vy : vx;
    const advance = Math.sign(major), drift = minor / major;
    const length = column ? width : height, breadth = column ? height : width;
    const stride = column ? 1 : width, pitch = column ? width : 1;
    // A lower weight lets that shore influence the interior farther, making its flank shallower.
    const weight = (1 - 0.7 * skew * Math.cos(a - angle))
      * (1 + 0.4 * falloffJitter * (2 * random(seed, 2 * ray + 1) - 1)) / Math.abs(major);
    run.fill(0, 0, breadth);
    const first = advance > 0 ? length - 1 : 0;
    for (let line = first; line >= 0 && line < length; line -= advance) {
      // Parallel digital rays share the same minor-axis drift on a scanline. Each visit uses
      // only the previous scanline, so this is O(directions × cells), not a march per cell.
      const shift = Math.round((line + advance) * drift) - Math.round(line * drift);
      const start = shift < 0 ? breadth - 1 : 0, end = shift < 0 ? -1 : breadth;
      const increment = shift < 0 ? -1 : 1;
      for (let k = start, i = line * stride + start * pitch; k !== end; k += increment, i += increment * pitch) {
        if (!samples[i]) { run[k] = 0; continue; }
        const next = k + shift;
        // A diagonal step must not slip through a one-cell water cut.
        const continuous = shift === 0 || (next >= 0 && next < breadth
          && samples[i + shift * pitch] && samples[i + advance * stride]);
        const cells = (continuous ? run[next] : 0) + 1;
        run[k] = cells;
        field[i] = Math.min(field[i], (cells - 0.5) * weight);
      }
    }
  }
  const resolved = field.slice();
  // Filter digital-ray stair steps without averaging across the shoreline or smoothing the broad facets.
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x;
    if (samples[i] && samples[i - 1] && samples[i + 1] && samples[i - width] && samples[i + width]) {
      resolved[i] = (2 * field[i] + field[i - 1] + field[i + 1] + field[i - width] + field[i + width]) / 6;
    }
  }
  let peak = 0;
  for (let i = 0; i < field.length; i++) {
    if (!samples[i]) resolved[i] = 0;
    else peak = Math.max(peak, resolved[i]);
  }
  if (peak) {
    const power = 0.8 + 1.2 * falloff;
    for (let i = 0; i < field.length; i++) if (resolved[i]) resolved[i] = (resolved[i] / peak) ** power;
  }
  return resolved;
}

function diskDilation(raster: Raster, input: Float32Array, room: Uint32Array, radius: number, aa: boolean) {
  const { width, height } = raster;
  const support = radius + (aa ? 0.5 : 0);
  const band = Math.max(1, radius * 0.25);
  const first = new Int32Array(height).fill(width), last = new Int32Array(height).fill(-1);
  let fits = false;
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
    if (room[i] - 0.5 <= support) continue;
    first[y] = Math.min(first[y], x);
    last[y] = x;
    fits = true;
  }
  if (!fits) return input;
  const out = input.slice(), window = new Int32Array(width);
  const solid = aa ? Math.max(0, radius - 0.5) : radius;
  const reach = Math.min(height - 1, Math.floor(support));
  for (let dy = -reach; dy <= reach; dy++) {
    const xs = Math.floor(Math.sqrt(Math.max(0, solid * solid - dy * dy)));
    const xe = Math.min(width - 1, Math.floor(Math.sqrt(support * support - dy * dy)));
    const from = Math.max(0, -dy), to = Math.min(height, height - dy);
    for (let y = from; y < to; y++) {
      if (first[y] > last[y]) continue;
      const dest = y * width, source = (y + dy) * width;
      // Each disk row is one max filter across its chord, using a monotone deque.
      if (Math.abs(dy) <= solid) {
        let head = 0, tail = 0, read = Math.max(0, first[y] - xs);
        for (let x = first[y]; x <= last[y]; x++) {
          while (tail > head && window[head] < x - xs) head++;
          for (; read <= Math.min(width - 1, x + xs); read++) {
            while (tail > head && input[source + window[tail - 1]] <= input[source + read]) tail--;
            window[tail++] = read;
          }
          out[dest + x] = Math.max(out[dest + x], input[source + window[head]]);
        }
      }
      // Only the one-pixel rim has fractional coverage; it weights a candidate lift, not a blur.
      if (aa) for (let dx = Math.abs(dy) > solid ? 0 : xs + 1; dx <= xe; dx++) {
        const coverage = support - Math.hypot(dx, dy);
        for (let x = first[y]; x <= last[y]; x++) {
          const i = dest + x;
          const candidate = Math.max(x >= dx ? input[source + x - dx] : 0,
            x + dx < width ? input[source + x + dx] : 0);
          out[i] = Math.max(out[i], input[i] + coverage * (candidate - input[i]));
        }
      }
    }
  }
  for (let i = 0; i < out.length; i++) {
    // Only lift where the disk fits in the same dry support; feather *lift* just inside that limit.
    // This prevents a tall opposing bank (even on the same island) from reaching across a cut.
    out[i] = input[i] + (out[i] - input[i]) * smooth((room[i] - 0.5 - support) / band);
  }
  return out;
}

function shearField({ width, height, step }: Raster, input: Float32Array, room: Uint32Array,
  extent: number, strength: number, seed: number) {
  if (strength === 0 || extent === 0) return input;
  const out = input.slice();
  const angle = TAU * random(seed, 0), phase = TAU * random(seed, 1);
  const ux = Math.cos(angle), uy = Math.sin(angle);
  const cycle = 5.5 + 2 * random(seed, 2);
  const amplitude = strength * extent * 0.22 / step;
  const scale = step / extent;
  for (let y = 1; y < height - 1; y++) for (let x = 1, i = y * width + 1; x < width - 1; x++, i++) {
    const z = input[i];
    if (z <= 0.18 || z >= 0.97 || room[i] < 2) continue;
    const dx = (input[i + 1] - input[i - 1]) / (2 * scale);
    const dy = (input[i + width] - input[i - width]) / (2 * scale);
    const face = smooth((Math.hypot(dx, dy) - 0.1) / 0.7);
    if (!face) continue;
    const along = ((x + 0.5) * ux + (y + 0.5) * uy) * scale;
    const across = ((y + 0.5) * ux - (x + 0.5) * uy) * scale;
    // Height bands keep the deformation on the same face; slow spatial phase changes bend the strata.
    const joints = terrainNoise(along, across, seed + 18, 0.19);
    const chips = terrainNoise(along, across, seed + 73, 0.065);
    const layer = TAU * cycle * z + phase + 5.2 * across + 0.48 * joints + 0.7 * Math.sin(along + phase);
    const bands = 0.8 * Math.sin(layer) + 0.2 * Math.sin(2 * layer + phase);
    const slip = 0.52 * bands + 0.33 * joints + 0.15 * chips;
    const taper = smooth((z - 0.18) / 0.29) * smooth((0.97 - z) / 0.17);
    const reach = Math.min(amplitude, room[i] - 1);
    const displacement = slip * reach * face * taper;
    const crossSlip = chips * reach * face * taper * 0.30;
    const sx = x + displacement * ux - crossSlip * uy, sy = y + displacement * uy + crossSlip * ux;
    const left = Math.min(width - 2, Math.floor(sx)), top = Math.min(height - 2, Math.floor(sy));
    const u = sx - left, v = sy - top, j = top * width + left;
    out[i] = (input[j] * (1 - u) + input[j + 1] * u) * (1 - v)
      + (input[j + width] * (1 - u) + input[j + width + 1] * u) * v;
  }
  return out;
}

type Stage = { key: string; field: Float32Array; peak?: number; surface?: Surface };
type Resolution = { raster: Raster; room: Uint32Array; distance?: Stage; aperture?: Stage; shear?: Stage };

/** Surfaces use mask-local coordinates. Treat the mask and cached surfaces as immutable. */
export function createPreErosion(): (mask: IslandMask, settings: DirectionalDistanceSettings & Partial<PreErosionSettings>, peakHeight: number,
  interactive?: boolean) => Stages {
  const cache = new WeakMap<IslandMask, { extent: number; full: Resolution; preview?: Resolution }>();
  return (mask, settings, peakHeight, interactive = false) => {
    let entry = cache.get(mask);
    if (!entry) {
      const { room, widest } = shoreRoom(mask);
      entry = { extent: widest * mask.step, full: { raster: mask, room } };
      cache.set(mask, entry);
    }
    if (interactive && !entry.preview) {
      const raster = coarseMask(mask);
      entry.preview = { raster, room: shoreRoom(raster).room };
    }
    const state = interactive ? entry.preview! : entry.full;
    const { raster, room } = state;
    const directions = Math.max(1, Math.min(32, Math.round(settings.distanceDirections) || 1));
    const angle = (Number.isFinite(settings.distanceAngle) ? (settings.distanceAngle % 360 + 360) % 360 : 0) * TAU / 360;
    const skew = unit(settings.distanceSkew), angularJitter = unit(settings.distanceAngularJitter);
    const falloff = unit(settings.distanceFalloff), falloffJitter = unit(settings.distanceFalloffJitter);
    const seed = angularJitter || falloffJitter ? settings.distanceSeed | 0 : 0;
    const distanceKey = `${directions}/${angle}/${skew}/${angularJitter}/${falloff}/${falloffJitter}/${seed}`;
    if (state.distance?.key !== distanceKey) {
      state.distance = { key: distanceKey, field: distanceField(raster, directions, angle, skew, angularJitter, falloff, falloffJitter, seed) };
      state.aperture = state.shear = undefined;
    }
    // Use the full mask's largest dry square's half-width in world units, for both resolutions.
    // The ease-out makes small values useful; 100% is a disk radius of 82% of that half-width.
    const radius = entry.extent * 0.82 * (1 - (1 - unit(settings.apertureSize ?? 0)) ** 4) / raster.step;
    const aa = settings.apertureAntialiased;
    const enabled = aa ? radius > 0.5 : radius >= 1;
    const apertureKey = enabled ? `${radius}/${aa}` : '';
    if (state.aperture?.key !== apertureKey) {
      const field = enabled ? diskDilation(raster, state.distance.field, room, radius, aa === true) : state.distance.field;
      if (state.aperture?.field !== field) state.shear = undefined;
      state.aperture = { key: apertureKey, field };
    }
    const strength = unit(settings.shearStrength ?? 0), shearSeed = strength ? (settings.shearSeed ?? 0) | 0 : 0;
    const shearKey = `${strength}/${shearSeed}`;
    if (state.shear?.key !== shearKey) state.shear = { key: shearKey,
      field: shearField(raster, state.aperture.field, room, entry.extent, strength, shearSeed) };
    const peak = Number.isFinite(peakHeight) ? Math.max(0, peakHeight) : 0;
    const surface = (stage: Stage): Surface => {
      if (!stage.surface || stage.peak !== peak) {
        stage.peak = peak;
        stage.surface = { heights: Float32Array.from(stage.field, z => z * peak),
          width: raster.width, step: raster.step, origin: { x: 0, y: 0 } };
      }
      return stage.surface;
    };
    const distance = surface(state.distance);
    const aperture = state.aperture.field === state.distance.field ? distance : surface(state.aperture);
    const shear = state.shear.field === state.aperture.field ? aperture : surface(state.shear);
    return { distance, aperture, shear };
  };
}
