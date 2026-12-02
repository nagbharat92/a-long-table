export interface WaterTransitionSettings {
  seed: number;
  reach: number;
  shelfScale: number;
  shelfVariation: number;
  warpScale: number;
  warpStrength: number;
  channelScale: number;
  channelStrength: number;
  channelVariation: number;
  channelStretch: number;
  detailScale: number;
  detailStrength: number;
  detailVariation: number;
  edgeSoftness: number;
  coastSmoothing: number;
  contourSmoothing: number;
}

export const DEFAULT_WATER_TRANSITION_SETTINGS: Readonly<WaterTransitionSettings> = Object.freeze({
  seed: 0, reach: 67, shelfScale: 210, shelfVariation: 42,
  warpScale: 78, warpStrength: 12,
  channelScale: 24, channelStrength: 24, channelVariation: 16, channelStretch: 0.8,
  detailScale: 14, detailStrength: 6, detailVariation: 7,
  edgeSoftness: 6, coastSmoothing: 12, contourSmoothing: 3,
});

export const WATER_TRANSITION_FIELDS = [
  ['seed', 'Noise seed', 0, 999999, 1, 'Shelf'],
  ['reach', 'Shelf width', 0, 104, 1, 'Shelf'],
  ['shelfScale', 'Shelf variation size', 16, 500, 1, 'Shelf'],
  ['shelfVariation', 'Shelf width variation', 0, 160, 1, 'Shelf'],
  ['channelScale', 'Contour size', 8, 100, 1, 'Distortion'],
  ['channelStrength', 'Contour strength', 0, 100, 1, 'Distortion'],
  ['channelVariation', 'Contour strength variation', 0, 80, 1, 'Distortion'],
  ['channelStretch', 'Contour aspect ratio', 0.25, 2, 0.05, 'Distortion'],
  ['warpScale', 'Distortion size', 16, 240, 1, 'Distortion'],
  ['warpStrength', 'Distortion amount', 0, 96, 1, 'Distortion'],
  ['detailScale', 'Fine detail size', 6, 60, 1, 'Detail and softness'],
  ['detailStrength', 'Fine detail strength', 0, 48, 1, 'Detail and softness'],
  ['detailVariation', 'Fine detail variation', 0, 48, 1, 'Detail and softness'],
  ['edgeSoftness', 'Edge blend softness', 0, 32, 0.5, 'Detail and softness'],
  ['coastSmoothing', 'Coast smoothing', 0, 48, 1, 'Detail and softness'],
  ['contourSmoothing', 'Contour rounding', 0, 16, 0.5, 'Detail and softness'],
] as const;

export function validateWaterTransitionSettings(input: Readonly<WaterTransitionSettings>): WaterTransitionSettings {
  if (!input || typeof input !== 'object') throw new Error('Shelf shape settings must be an object.');
  for (const [key, label, min, max] of WATER_TRANSITION_FIELDS) {
    const value = input[key];
    if (!Number.isFinite(value) || value < min || value > max || (key === 'seed' && !Number.isInteger(value))) {
      throw new RangeError(`${label} must be ${key === 'seed' ? 'an integer' : 'finite'} between ${min} and ${max}.`);
    }
  }
  return { ...input };
}

const parameterName = (key: keyof WaterTransitionSettings) => `shelf${key[0].toUpperCase()}${key.slice(1)}`;

export function waterTransitionSettingsFromParameters(params: URLSearchParams): WaterTransitionSettings {
  const settings = { ...DEFAULT_WATER_TRANSITION_SETTINGS };
  for (const [key] of WATER_TRANSITION_FIELDS) {
    const name = parameterName(key), value = params.get(name);
    if (params.getAll(name).length > 1) throw new Error(`Duplicate ${name}.`);
    if (value !== null) {
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) throw new Error(`Invalid ${name}.`);
      settings[key] = Number(value);
    }
  }
  return validateWaterTransitionSettings(settings);
}

export function waterTransitionParameters(settings: Readonly<WaterTransitionSettings>): URLSearchParams {
  validateWaterTransitionSettings(settings);
  return new URLSearchParams(WATER_TRANSITION_FIELDS.map(([key]) => [parameterName(key), String(settings[key])]));
}
