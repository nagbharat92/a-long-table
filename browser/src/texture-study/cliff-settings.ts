export interface CliffSettings {
  mode: 'volume' | 'tile';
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
  stain: number;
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

type NumericKey = Exclude<keyof CliffSettings, 'mode'>;
type Group = 'Cliff rim' | 'Structure' | 'Weathering' | 'Surface' | 'Wrapping';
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
  ['stain', 'Runoff staining', 0, 1, 0.01, 'Weathering'],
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
  mode: 'volume', patternSeed: 52788, scale: 10.25, stretch: 1.6, warp: 0,
  height: 0.189076834862385, fractures: 0.26, crackWidth: 0.105, erosion: 0.34,
  detail: 0, dirt: 0.58, capDepth: 2.1, stain: 0.92,
  colorVariation: 1, warmth: -0.171492737003058, pixelSize: 0,
  tileSize: 32, blendSharpness: 4, rotation: -8, offsetX: 0, offsetY: 0,
  rimReach: 5, rimNoise: 0,
});

export function validateCliffSettings(input: Readonly<CliffSettings>): CliffSettings {
  if (!input || !['volume', 'tile'].includes(input.mode)) throw new Error('Invalid rockMode.');
  const result = { mode: input.mode } as CliffSettings;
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

export function cliffSettingsFromParameters(params: URLSearchParams): CliffSettings {
  const settings = { ...DEFAULT_CLIFF_SETTINGS };
  for (const name of ['rockMode', ...CLIFF_FIELDS.map(([key]) => parameter(key))]) {
    if (params.getAll(name).length > 1) throw new Error(`Duplicate ${name}.`);
  }
  const mode = params.get('rockMode');
  if (mode !== null) settings.mode = mode as CliffSettings['mode'];
  for (const [key] of CLIFF_FIELDS) {
    const name = parameter(key), value = params.get(name);
    if (value !== null) {
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) throw new Error(`Invalid ${name}.`);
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
  return params;
}
