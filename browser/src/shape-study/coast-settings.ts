import { reliefMeshSteps } from './relief-mesh';

export const coastUnits = [4, 2, 1, 0.5] as const;
export const MAX_RELIEF_HEIGHT = 12;
export const MAX_SHELF_DEPTH = 8;
export const coastFields = [
  { key: 'grid', param: 'coastGrid', label: 'Grid unit', min: 0, max: 3, step: 1, initial: 1 },
  { key: 'variation', param: 'coastVariation', label: 'Edge variation', min: 0, max: 4, step: 0.25, initial: 2.5 },
  { key: 'size', param: 'coastSize', label: 'Feature size', min: 4, max: 40, step: 1, initial: 14 },
  { key: 'seed', param: 'coastNoise', label: 'Noise seed', min: 0, max: 999, step: 1, initial: 0 },
] as const;
export const erosionFields = [
  { key: 'coverage', param: 'breakupCoverage', label: 'Coast coverage', min: 0, max: 100, step: 5, initial: 50 },
  { key: 'lobe', param: 'coastLobe', label: 'Fragment size', min: 8, max: 26, step: 1, initial: 17 },
  { key: 'reach', param: 'breakupReach', label: 'Nearshore reach', min: 12, max: 28, step: 1, initial: 22 },
  { key: 'channel', param: 'erosionChannel', label: 'Channel width', min: 0, max: 8, step: 0.5, initial: 4 },
  { key: 'beach', param: 'beachProtection', label: 'Beach protection', min: 0, max: 100, step: 5, initial: 90 },
] as const;
export const reliefFields = [
  { key: 'relief', param: 'coastRelief', label: 'Relief height', min: 0, max: MAX_RELIEF_HEIGHT, step: 0.25, initial: 0 },
  { key: 'heightScale', param: 'heightNoiseScale', label: 'Height noise scale', min: 24, max: 120, step: 2, initial: 58 },
  { key: 'spread', param: 'hillSpread', label: 'Hill spread', min: 0, max: 100, step: 5, initial: 50 },
  { key: 'pixel', param: 'reliefPixel', label: 'Pixel style', min: 0, max: 100, step: 5, initial: 0 },
  { key: 'mesh', param: 'reliefMesh', label: 'Reduce polygons', min: 0, max: reliefMeshSteps.length - 1, step: 1, initial: 0 },
] as const;
export const cliffFields = [
  { key: 'taper', param: 'cliffTaper', label: 'Cliff taper', min: 0, max: 4, step: 0.25, initial: 0 },
  { key: 'ledge', param: 'cliffLedge', label: 'Ledge depth', min: 0, max: 3, step: 0.25, initial: 0 },
] as const;
export const beachFields = [
  { key: 'beachWidth', param: 'beachGradeWidth', label: 'Beach grade width', min: 0, max: 16, step: 1, initial: 0 },
] as const;
export const seabedFields = [
  { key: 'shelfWidth', param: 'shelfWidth', label: 'Shelf width', min: 8, max: 24, step: 1, initial: 18 },
  { key: 'shelfDepth', param: 'shelfDepth', label: 'Shelf depth', min: 1, max: MAX_SHELF_DEPTH, step: 0.25, initial: 4.75 },
  { key: 'shelfCount', param: 'shelfCount', label: 'Shelf count', min: 1, max: 8, step: 1, initial: 5 },
  { key: 'shelfFlow', param: 'shelfFlow', label: 'Shelf flow', min: 0, max: 100, step: 5, initial: 65 },
  { key: 'shelfBreakup', param: 'shelfBreakup', label: 'Edge breakup', min: 0, max: 100, step: 5, initial: 50 },
  { key: 'reefCoverage', param: 'reefCoverage', label: 'Reef coverage', min: 0, max: 100, step: 5, initial: 45 },
  { key: 'reefGap', param: 'reefGap', label: 'Reef gap', min: 1, max: 10, step: 0.5, initial: 2.5 },
] as const;
export const allCoastFields = [...coastFields, ...erosionFields, ...reliefFields, ...cliffFields, ...beachFields, ...seabedFields];
export type CoastSettings = Record<typeof allCoastFields[number]['key'], number>;

export const defaultCoastSettings: Readonly<CoastSettings> = Object.freeze({
  grid: 1, variation: 2.5, size: 14, seed: 0, coverage: 50, lobe: 17, reach: 22, channel: 4,
  beach: 90, relief: 0, heightScale: 58, spread: 50, pixel: 0, mesh: 0, taper: 0, ledge: 0,
  beachWidth: 0, shelfWidth: 18, shelfDepth: 4.75, shelfCount: 5, shelfFlow: 65, shelfBreakup: 50,
  reefCoverage: 45, reefGap: 2.5,
});

export function readCoastSettings(params: URLSearchParams, defaults = defaultCoastSettings): CoastSettings {
  const settings = { ...defaults };
  for (const field of allCoastFields) {
    const raw = params.get(field.param);
    if (raw === null) continue;
    const value = Number(raw);
    settings[field.key] = raw.trim() && (field.key === 'grid'
      ? coastUnits.some(unit => unit === value)
      : Number.isFinite(value) && value >= field.min && value <= field.max && Number.isInteger(value / field.step))
      ? value : defaults[field.key];
  }
  return settings;
}
