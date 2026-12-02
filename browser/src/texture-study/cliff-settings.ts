import { CLIFF_PALETTE } from './palettes';

interface CliffLayers {
  readonly baseColor: string;
  readonly count: number;
  readonly seed: number;
  readonly contrast: number;
  readonly bandNoise: number;
  readonly darkeningHeight: number;
  readonly darkeningOpacity: number;
}

export const MAX_CLIFF_BANDS = 8;
export const CLIFF_MULTIPLY_COLOR = '#4D382A';
export const CLIFF_LAYER_RANGES = {
  count: [0, MAX_CLIFF_BANDS, 1],
  seed: [0, 65535, 1],
  contrast: [0, 100, 1],
  bandNoise: [0, 100, 1],
  // The Lowlands wall spans -4 to at most 8 relative to beach level (z = 0).
  darkeningHeight: [-5, 12, 0.1],
  darkeningOpacity: [0, 100, 1],
} as const;

const DEFAULT_CLIFF_LAYERS: CliffLayers = Object.freeze({
  baseColor: '#C8C2BC',
  count: 2, seed: 74, contrast: 39, bandNoise: 0,
  darkeningHeight: 1.1, darkeningOpacity: 16,
});

export interface CliffSettings {
  mode: 'layers' | 'volume' | 'tile';
  layers: CliffLayers;
  patternSeed: number;
  scale: number;
  stretch: number;
  warp: number;
  height: number;
  fractures: number;
  crackWidth: number;
  erosion: number;
  detail: number;
  dirt: number;
  capDepth: number;
  capOpacity: number;
  stain: number;
  waterlineHeight: number;
  waterlineDistortion: number;
  waterlineOpacity: number;
  colorVariation: number;
  warmth: number;
  pixelSize: number;
  tileSize: number;
  blendSharpness: number;
  rotation: number;
  offsetX: number;
  offsetY: number;
  rimReach: number;
  rimNoise: number;
}

type NumericKey = Exclude<keyof CliffSettings, 'mode' | 'layers'>;
type Group = 'Cliff rim' | 'Structure' | 'Weathering' | 'Waterline' | 'Surface' | 'Wrapping';
/** Bounds are also the public URL contract; scale, cap and pixels use world units. */
export const CLIFF_FIELDS = [
  ['rimReach', 'Rim reach (units)', 0, 12, 0.25, 'Cliff rim'],
  ['rimNoise', 'Rim noise (%)', 0, 100, 1, 'Cliff rim'],
  ['patternSeed', 'Pattern seed', 0, 65535, 1, 'Structure'],
  ['scale', 'Block size', 1, 32, 0.25, 'Structure'],
  ['stretch', 'Vertical stretch', 0.2, 4, 0.05, 'Structure'],
  ['warp', 'Domain warp', 0, 1, 0.01, 'Structure'],
  ['height', 'Relief height', 0, 3, 0.02, 'Structure'],
  ['fractures', 'Fracture strength', 0, 1, 0.01, 'Structure'],
  ['crackWidth', 'Crack width', 0.01, 0.3, 0.005, 'Structure'],
  ['erosion', 'Edge erosion', 0, 1, 0.01, 'Weathering'],
  ['detail', 'Fine grain', 0, 1, 0.01, 'Surface'],
  ['dirt', 'Crevice dirt', 0, 1, 0.01, 'Weathering'],
  ['capDepth', 'Soil cap depth', 0, 6, 0.1, 'Weathering'],
  ['capOpacity', 'Soil cap opacity (%)', 0, 100, 1, 'Weathering'],
  ['stain', 'Runoff staining', 0, 1, 0.01, 'Weathering'],
  ['waterlineHeight', 'Darkening height', ...CLIFF_LAYER_RANGES.darkeningHeight, 'Waterline'],
  ['waterlineDistortion', 'Waterline distortion (%)', 0, 100, 1, 'Waterline'],
  ['waterlineOpacity', 'Darkening opacity (%)', ...CLIFF_LAYER_RANGES.darkeningOpacity, 'Waterline'],
  ['colorVariation', 'Stone variation', 0, 1, 0.01, 'Surface'],
  ['warmth', 'Stone warmth', -1, 1, 0.02, 'Surface'],
  ['pixelSize', 'World pixel size', 0, 2, 0.05, 'Surface'],
  ['tileSize', 'Tile repeat size', 4, 128, 1, 'Wrapping'],
  ['blendSharpness', 'Projection sharpness', 1, 16, 0.25, 'Wrapping'],
  ['rotation', 'Pattern rotation', -180, 180, 1, 'Wrapping'],
  ['offsetX', 'Pattern offset X', -128, 128, 0.5, 'Wrapping'],
  ['offsetY', 'Pattern offset Y', -128, 128, 0.5, 'Wrapping'],
] as const satisfies readonly (readonly [NumericKey, string, number, number, number, Group])[];

export const DEFAULT_CLIFF_SETTINGS: Readonly<CliffSettings> = Object.freeze({
  mode: 'volume', layers: DEFAULT_CLIFF_LAYERS, patternSeed: 52788, scale: 8.75, stretch: 1.5, warp: 0,
  height: 0.189076834862385, fractures: 0, crackWidth: 0.01, erosion: 0,
  detail: 0, dirt: 0, capDepth: 3.6, capOpacity: 40, stain: 0.27,
  waterlineHeight: 0.4, waterlineDistortion: 99, waterlineOpacity: 14,
  colorVariation: 0.57, warmth: 0.38, pixelSize: 0,
  tileSize: 32, blendSharpness: 4, rotation: -8, offsetX: 0, offsetY: 0,
  rimReach: 1, rimNoise: 0,
});

export function validateCliffSettings(input: Readonly<CliffSettings>): CliffSettings {
  if (!input || !['layers', 'volume', 'tile'].includes(input.mode)) throw new Error('Invalid rockMode.');
  const result = { ...input, layers: mapCliffLayers(input.layers, checkedLayerValue) };
  for (const [key, , min, max] of CLIFF_FIELDS) {
    const value = input[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new Error(`Rock ${key} must be finite and between ${min} and ${max}.`);
    }
    result[key] = value;
  }
  if (!Number.isInteger(result.patternSeed)) throw new Error('Rock patternSeed must be an integer.');
  return result;
}

const parameter = (key: NumericKey): string => `rock${key[0].toUpperCase()}${key.slice(1)}`;
const numberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
type LayerRange = (typeof CLIFF_LAYER_RANGES)[keyof typeof CLIFF_LAYER_RANGES];
interface LayerMapper {
  (name: string, value: string): string;
  (name: string, value: number, range: LayerRange): number;
}

function mapCliffLayers(layers: CliffLayers, map: LayerMapper): CliffLayers {
  const { count, seed, contrast, bandNoise, darkeningHeight, darkeningOpacity } = CLIFF_LAYER_RANGES;
  return {
    baseColor: map('rockBaseColor', layers.baseColor),
    count: map('rockBandCount', layers.count, count),
    seed: map('rockBandSeed', layers.seed, seed),
    contrast: map('rockBandContrast', layers.contrast, contrast),
    bandNoise: map('rockBandNoise', layers.bandNoise, bandNoise),
    darkeningHeight: map('rockDarkeningHeight', layers.darkeningHeight, darkeningHeight),
    darkeningOpacity: map('rockDarkeningOpacity', layers.darkeningOpacity, darkeningOpacity),
  };
}

function checkedLayerValue(name: string, value: string): string;
function checkedLayerValue(name: string, value: number, range: LayerRange): number;
function checkedLayerValue(name: string, value: string | number, range?: LayerRange): string | number {
  if (range) {
    const [min, max, step] = range;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max
      || (step === 1 && !Number.isInteger(value))) throw new Error(`Invalid ${name}.`);
    return value;
  }
  if (typeof value !== 'string' || !/^#[a-f\d]{6}$/i.test(value)) throw new Error(`Invalid ${name}.`);
  return value.toUpperCase();
}

function cliffLayersFromParameters(params: URLSearchParams): CliffLayers {
  function read(name: string, fallback: string): string;
  function read(name: string, fallback: number, range: LayerRange): number;
  function read(name: string, fallback: string | number, range?: LayerRange): string | number {
    const alias = name === 'rockDarkeningOpacity' ? 'rockUnderwaterDarkening'
      : name === 'rockDarkeningHeight' ? 'rockDarkeningOffset' : name;
    const key = params.has(name) ? name : alias;
    const [value, ...duplicates] = params.getAll(key);
    if (duplicates.length) throw new Error(`Duplicate ${name}.`);
    if (value === undefined) return fallback;
    if (!range) return checkedLayerValue(name, value);
    if (!numberPattern.test(value)) throw new Error(`Invalid ${name}.`);
    const number = Number(value);
    if (key === 'rockDarkeningOffset') {
      if (number < -6 || number > 6) throw new Error(`Invalid ${key}.`);
      return Math.max(range[0], number);
    }
    return checkedLayerValue(name, number, range);
  }
  return mapCliffLayers(DEFAULT_CLIFF_LAYERS, read);
}

export function cliffBands(layers: CliffLayers): { bounds: [number, number]; color: string }[] {
  const { count, seed } = layers;
  const weight = (index: number) => {
    let value = seed ^ Math.imul(index + 1, 0x9e3779b9);
    value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
    value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
    return ((value ^ (value >>> 15)) >>> 0) / 0x100000000;
  };
  if (count === 1) {
    const halfWidth = 2 + weight(0) * 1.5;
    return [{ bounds: [2 - halfWidth, 2 + halfWidth], color: CLIFF_PALETTE[4] }];
  }
  // Fit every recipe into the same height range so changing count adds bands, not height.
  const widths = Array.from({ length: count }, (_, i) => 0.85 + weight(i * 2) * 1.2);
  const gaps = widths.map((_, i) => i === 0 ? 0 : 0.5 + weight(i * 2 + 1) * 0.85);
  const total = widths.reduce((sum, width, i) => sum + width + gaps[i], 0);
  const stones = [CLIFF_PALETTE[1], CLIFF_PALETTE[4], CLIFF_PALETTE[2], CLIFF_PALETTE[4]];
  let end = -3.2;
  return widths.map((width, i) => {
    const start = end + 14 * gaps[i] / total;
    end = start + 14 * width / total;
    const color = i === count - 1 ? CLIFF_PALETTE[4]
      : i === Math.floor((count - 1) / 2) ? '#9E8A7F' : stones[i % stones.length];
    return { bounds: [start, end], color };
  });
}

export function cliffEdgeAccentsFromParameters(params: URLSearchParams): boolean {
  const [value = '0', ...duplicates] = params.getAll('rockEdgeAccents');
  if (duplicates.length) throw new Error('Duplicate rockEdgeAccents.');
  if (value !== '0' && value !== '1') throw new Error('Invalid rockEdgeAccents.');
  return value === '1';
}

export function implicitCliffMode(params: URLSearchParams): CliffSettings['mode'] {
  if (params.get('rockEdgeAccents') === '1') return 'volume';
  // Saved layer recipes once omitted rockMode because layers was the default.
  return ['rockBaseColor', 'rockBandCount', 'rockBandSeed', 'rockBandContrast', 'rockBandNoise',
    'rockDarkeningHeight', 'rockDarkeningOpacity', 'rockDarkeningOffset', 'rockUnderwaterDarkening']
    .some(key => params.has(key)) ? 'layers' : DEFAULT_CLIFF_SETTINGS.mode;
}

export function cliffSettingsFromParameters(params: URLSearchParams): CliffSettings {
  const settings = { ...DEFAULT_CLIFF_SETTINGS, layers: cliffLayersFromParameters(params) };
  for (const name of ['rockMode', ...CLIFF_FIELDS.map(([key]) => parameter(key))]) {
    if (params.getAll(name).length > 1) throw new Error(`Duplicate ${name}.`);
  }
  settings.mode = (params.get('rockMode') ?? implicitCliffMode(params)) as CliffSettings['mode'];
  for (const [key] of CLIFF_FIELDS) {
    const name = parameter(key), value = params.get(name);
    if (value !== null) {
      if (!numberPattern.test(value)) throw new Error(`Invalid ${name}.`);
      settings[key] = Number(value);
    }
  }
  if (!params.has('rockRimNoise') && params.get('rockRimCoverage') === '0') {
    validateCliffSettings(settings);
    settings.rimReach = 0;
  }
  return validateCliffSettings(settings);
}

export function cliffParameters(settings: Readonly<CliffSettings>): URLSearchParams {
  const valid = validateCliffSettings(settings), params = new URLSearchParams();
  params.set('rockMode', valid.mode);
  for (const [key] of CLIFF_FIELDS) params.set(parameter(key), String(valid[key]));
  function write<T extends string | number>(name: string, value: T): T {
    params.set(name, String(value));
    return value;
  }
  mapCliffLayers(valid.layers, write);
  return params;
}
