import type { Address } from '../geometry-lab/geometry';

export const DEFAULT_SURFACE = { enabled: true, brightness: 11, saturation: 9, hue: 3, seed: 902479 };
export type SurfaceSettings = typeof DEFAULT_SURFACE;

function signedVariation(x: number) {
  x = Math.imul(x ^ x >>> 16, 0x7feb352d);
  x = Math.imul(x ^ x >>> 15, 0x846ca68b);
  return ((x ^ x >>> 16) >>> 0) / 0xffffffff * 2 - 1;
}

function variation({ i, j }: Address, seed: number, axis: number) {
  return signedVariation(seed + Math.imul(i, 0x9e3779b1) + Math.imul(j, 0x85ebca77) + axis);
}

export function shuffleColour(settings: SurfaceSettings, seed: number): SurfaceSettings {
  const pick = (current: number, min: number, max: number, salt: number) => {
    const exclude = current >= min && current <= max;
    const count = max - min + 1 - Number(exclude);
    const fraction = (signedVariation(seed + salt) + 1) / 2;
    const value = min + Math.min(count - 1, Math.floor(fraction * count));
    return exclude && value >= current ? value + 1 : value;
  };
  return {
    ...settings,
    brightness: pick(settings.brightness, 5, 22, 0x295a849e),
    saturation: pick(settings.saturation, 0, 18, 0x6eed0e9d),
    hue: pick(settings.hue, 0, 8, 0x350f1593),
  };
}

export function tileColour(address: Address, settings: SurfaceSettings) {
  return {
    brightness: settings.brightness && variation(address, settings.seed, 0x51ed270b) * settings.brightness,
    saturation: settings.saturation && variation(address, settings.seed, 0x1b873593) * settings.saturation,
    hue: settings.hue && variation(address, settings.seed, 0xc2b2ae35) * settings.hue,
  };
}

export function colourMatrix({ brightness, saturation, hue }: ReturnType<typeof tileColour>) {
  const b = 1 + brightness / 100, s = 1 + saturation / 100;
  const angle = hue * Math.PI / 180;
  const c = Math.cos(angle) * s, n = Math.sin(angle) * s;
  // CSS hue rotation and saturation share the same luma basis, so combine them before clamping.
  const r = .213 * (1 - c), g = .715 * (1 - c), k = .072 * (1 - c);
  return new Float32Array([
    (r + c - .213 * n) * b, (g - .715 * n) * b, (k + .928 * n) * b,
    (r + .143 * n) * b, (g + c + .140 * n) * b, (k - .283 * n) * b,
    (r - .787 * n) * b, (g + .715 * n) * b, (k + c + .072 * n) * b,
  ]);
}

export function colourSpans(owner: Int32Array, faceTiles: readonly number[]) {
  const spans: number[] = [];
  for (let start = 0, tile = -1, previousFace = -2, p = 0; p <= owner.length; p++) {
    const face = p < owner.length ? owner[p] : -2;
    if (face === previousFace && p < owner.length) continue;
    previousFace = face;
    const next = faceTiles[face] ?? -1;
    if (next === tile) continue;
    if (tile >= 0) spans.push(start * 4, p * 4, tile);
    start = p;
    tile = next;
  }
  return Uint32Array.from(spans);
}

export function modulatePixels(source: Uint8ClampedArray, dest: Uint8ClampedArray, spans: Uint32Array,
  matrices: readonly Float32Array[]) {
  dest.set(source);
  if (!matrices.length) return;
  for (let index = 0; index < spans.length; index += 3) {
    const [a, b, c, d, e, f, g, h, i] = matrices[spans[index + 2]];
    const end = spans[index + 1];
    for (let at = spans[index]; at < end; at += 4) {
      const r = source[at], green = source[at + 1], blue = source[at + 2];
      dest[at] = a * r + b * green + c * blue;
      dest[at + 1] = d * r + e * green + f * blue;
      dest[at + 2] = g * r + h * green + i * blue;
    }
  }
}
