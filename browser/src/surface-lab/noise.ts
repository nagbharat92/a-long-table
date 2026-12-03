import FastNoiseLite from 'fastnoise-lite';
import { SQUARE_SIDE, type Address } from '../geometry-lab/geometry';

export const noiseTypes = {
  perlin: 'Perlin', simplex: 'OpenSimplex', value: 'Value noise',
  fractal: 'Fractal (fBm)', cellular: 'Cellular', warp: 'Domain-warped',
} as const;
export type NoiseType = keyof typeof noiseTypes;
export type NoiseSpace = 'tile' | 'world';
export type NoiseSettings = {
  seed: number; type: NoiseType; frequency: number; octaves: number; contrast: number; bias: number; invert: boolean; warp: number;
};
export const usesOctaves = (type: NoiseType) => type === 'fractal' || type === 'warp';
export const noiseDefaults = (space: NoiseSpace): NoiseSettings => ({
  seed: 902479, type: 'fractal', frequency: space === 'tile' ? .45 : .16,
  octaves: 3, contrast: 1.5, bias: 0, invert: false, warp: .5,
});
const clamp = (value: number) => Math.min(1, Math.max(0, value));

export function noiseMask(settings: NoiseSettings) {
  const { seed, type, frequency, octaves, contrast, bias, invert, warp } = settings;
  const field = new FastNoiseLite(seed | 0);
  const types = FastNoiseLite.NoiseType;
  field.SetNoiseType(type === 'perlin' ? types.Perlin : type === 'value' ? 'Value' :
    type === 'cellular' ? 'Cellular' : types.OpenSimplex2S);
  field.SetFrequency(frequency);
  if (type === 'cellular') {
    if (!('SetCellularReturnType' in field) || typeof field.SetCellularReturnType !== 'function')
      throw new Error('Surface Lab requires the FastNoise Lite cellular distance sampler.');
    field.SetCellularReturnType('Distance');
  }
  if (usesOctaves(type)) {
    if (!('SetFractalOctaves' in field) || typeof field.SetFractalOctaves !== 'function')
      throw new Error('Surface Lab requires the FastNoise Lite octave control.');
    field.SetFractalType('FBm');
    field.SetFractalOctaves(octaves);
  }
  // Two decorrelated OpenSimplex fields displace the domain before sampling fBm.
  const displacement = type === 'warp' && warp > 0 ? [0x415913eb, 0x79a27a81].map(salt => {
    const channel = new FastNoiseLite((seed ^ salt) | 0);
    channel.SetNoiseType(types.OpenSimplex2S);
    channel.SetFrequency(frequency * .7);
    return channel;
  }) : undefined;
  const amplitude = warp / frequency;
  return (x: number, y: number) => {
    const raw = displacement
      ? field.GetNoise(x + displacement[0].GetNoise(x, y) * amplitude, y + displacement[1].GetNoise(x, y) * amplitude)
      : field.GetNoise(x, y);
    const normal = type === 'cellular' ? (raw + 1) * 1.25 : .5 + raw * .5;
    const shaped = clamp((normal - .5) * contrast + .5 + bias);
    return invert ? 1 - shaped : shaped;
  };
}

function hash(value: number) {
  value = Math.imul(value ^ value >>> 16, 0x7feb352d);
  value = Math.imul(value ^ value >>> 15, 0x846ca68b);
  return (value ^ value >>> 16) >>> 0;
}

export function tileNoiseOffsets({ i, j }: Address, { frequency, seed }: NoiseSettings) {
  const address = Math.imul(i, 0x9e3779b1) + Math.imul(j, 0x85ebca77) + seed;
  const scale = 256 / 0x100000000 / frequency;
  return { x: hash(address ^ 0x7d74d9c1) * scale, y: hash(address ^ 0x65ceba37) * scale };
}

export function shuffleNoise(settings: NoiseSettings, roll: number): NoiseSettings {
  const next = (salt: number) => hash((roll + Math.imul(salt, 0x9e3779b1)) | 0) / 0x100000000;
  const types = (Object.keys(noiseTypes) as NoiseType[]).filter(type => type !== settings.type);
  return { ...settings, type: types[Math.floor(next(1) * types.length)],
    frequency: Math.round(.08 * 40 ** next(2) * 100) / 100, octaves: 2 + Math.floor(next(3) * 4),
    contrast: Math.round((.8 + next(4) * 4.2) * 10) / 10, bias: Math.round((next(5) - .5) * 30) / 100,
    invert: next(6) > .75, warp: Math.round((.2 + next(7) * 1.6) * 20) / 20 };
}

export type NoiseAtlas = {
  samples: Uint8Array<ArrayBuffer>; size: number; steps: number; span: number;
  minX: number; minY: number; space: NoiseSpace;
};

/** Separate one-tile images, or one continuous image over the same world extent. */
export function buildNoiseAtlas(space: NoiseSpace, settings: NoiseSettings, addresses: readonly Address[], steps: number): NoiseAtlas {
  const minI = Math.min(...addresses.map(({ i }) => i)), minJ = Math.min(...addresses.map(({ j }) => j));
  const span = space === 'tile' ? 1 : Math.max(
    Math.max(...addresses.map(({ i }) => i)) - minI + 1, Math.max(...addresses.map(({ j }) => j)) - minJ + 1,
  );
  const size = span * steps + 1;
  const samples = new Uint8Array(size * size * (space === 'tile' ? addresses.length : 1));
  const spacing = SQUARE_SIDE / steps;
  const sample = noiseMask(settings);
  const minX = (minI - .5) * SQUARE_SIDE, minY = (minJ - .5) * SQUARE_SIDE;
  const origins = space === 'tile' ? addresses.map(address => tileNoiseOffsets(address, settings)) : [{ x: minX, y: minY }];
  for (const [layer, origin] of origins.entries()) {
    let p = layer * size * size;
    for (let j = 0; j < size; j++) {
      const y = origin.y + j * spacing;
      for (let i = 0; i < size; i++) samples[p++] = Math.round(255 * sample(origin.x + i * spacing, y));
    }
  }
  return { samples, size, steps, span, minX, minY, space };
}
