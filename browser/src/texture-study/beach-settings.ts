import { BEACH_PALETTE } from './palettes';

export const BEACH_COLORS = [
  ['beachWet', 'Wet sand'],
  ['beachDamp', 'Damp sand'],
  ['beachMid', 'Middle sand'],
  ['beachColor', 'Dry sand'],
  ['beachPale', 'Inland sand'],
] as const;
export const BEACH_FIELDS = [
  ['reach', 'Reach (%)', 'beachReach', 0, 100],
] as const;

export type BeachSettings = Record<typeof BEACH_FIELDS[number][0], number> & { colors: readonly string[] };
export const DEFAULT_BEACH_SETTINGS: Readonly<BeachSettings> = Object.freeze({
  colors: BEACH_PALETTE, reach: 75,
});

function readParameter(params: URLSearchParams, key: string): string | undefined {
  const [value, ...duplicates] = params.getAll(key);
  if (duplicates.length) throw new Error(`Duplicate ${key}.`);
  return value;
}

export function beachSettingsFromParameters(params: URLSearchParams): BeachSettings {
  const settings = {
    ...DEFAULT_BEACH_SETTINGS,
    colors: BEACH_COLORS.map(([key], index) => {
      const color = readParameter(params, key) ?? BEACH_PALETTE[index];
      if (!/^#[a-f\d]{6}$/i.test(color)) throw new Error(`Invalid ${key}.`);
      return color.toUpperCase();
    }),
  };
  const [field, , key, min, max] = BEACH_FIELDS[0];
  function readReach(key: string): number | undefined {
    const value = readParameter(params, key);
    if (value === undefined) return undefined;
    const number = Number(value);
    if (!/^\d+$/.test(value) || number < min || number > max) {
      throw new Error(`Invalid ${key}.`);
    }
    return number;
  }
  let reach = readReach(key);
  if (reach === undefined) {
    const legacyMin = readReach('beachMinReach');
    const legacyMax = readReach('beachMaxReach');
    if (legacyMin !== undefined && legacyMax !== undefined && legacyMin > legacyMax) {
      throw new Error('Beach min reach cannot exceed max reach.');
    }
    reach = legacyMax ?? legacyMin;
  }
  settings[field] = reach ?? DEFAULT_BEACH_SETTINGS[field];
  return settings;
}

export function persistBeachSettings(params: URLSearchParams, settings: Readonly<BeachSettings>): void {
  params.delete('beachMinReach');
  params.delete('beachMaxReach');
  BEACH_COLORS.forEach(([key], index) => {
    const color = settings.colors[index];
    if (color !== BEACH_PALETTE[index]) params.set(key, color);
    else params.delete(key);
  });
  for (const [field, , key] of BEACH_FIELDS) {
    if (settings[field] !== DEFAULT_BEACH_SETTINGS[field]) params.set(key, String(settings[field]));
    else params.delete(key);
  }
}
