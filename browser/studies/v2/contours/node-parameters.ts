import { BEACH_FIELDS, DEFAULT_BEACH_SETTINGS } from '../texture-study/beach-settings';
import { coastFields, coastUnits, erosionFields } from './coast-settings';
import { topoFields } from '../texture-study/lowlands/topography';
import type { TerrainRecipe } from '../texture-study/lowlands/terrain-output';
import type { DirectionalDistanceSettings } from '../texture-study/lowlands/pre-erosion';
import type { Erosion2Settings } from '../texture-study/lowlands/erosion-2';
export type { TerrainRecipe } from '../texture-study/lowlands/terrain-output';
export type { DirectionalDistanceSettings } from '../texture-study/lowlands/pre-erosion';
export type { Erosion2Settings } from '../texture-study/lowlands/erosion-2';

type Parameter = { id: string; label: string; help: string };
type Range = Parameter & { kind: 'range'; min: number; max: number; step: number; unit?: string };
export type NodeParameter = Range | (Parameter & { kind: 'toggle' | 'seed' })
  | (Parameter & { kind: 'select'; options: readonly (readonly [string, string])[] });
export type NodeValue = number | boolean;

const coastHelp = {
  grid: 'Sets the coastline sampling step. Smaller steps preserve finer edges.',
  variation: 'Sets how far the shoreline can wander from the original island shape.',
  size: 'Sets the size of the bends in the shoreline. Larger values make broader bends.',
  seed: 'Changes the pattern of shoreline bends without changing the island seed.',
  coverage: 'Sets how much of the coast can break into offshore fragments.',
  lobe: 'Sets the typical size of the offshore fragments.',
  reach: 'Sets how far from shore the breakup can place fragments.',
  channel: 'Sets the width of the gaps that separate coastal fragments from the land.',
  beach: 'Protects marked beaches from coastal breakup. Higher values preserve more of the beach.',
} as const;

export const baseFields = [...coastFields, ...erosionFields];
const baseControls: NodeParameter[] = baseFields.map(({ key, param: id, label, min, max, step }) => key === 'grid'
  ? { kind: 'select', id, label, help: coastHelp[key], options: coastUnits.map(unit => [String(unit), `${unit} world units`] as const) }
  : { kind: 'range', id, label, help: coastHelp[key], min, max, step,
      unit: key === 'coverage' || key === 'beach' ? '%' : key === 'seed' ? undefined : ' world units' });

const [, , beachId, beachMin, beachMax] = BEACH_FIELDS[0];
export const distanceControls = [
  { kind: 'range', id: beachId, label: 'Beach reach', help: 'Sets how far sand extends inland. The distance starts at the back of the sand, or at the water when reach is zero.',
    min: beachMin, max: beachMax, step: 1, unit: '%', initial: DEFAULT_BEACH_SETTINGS.reach },
] as const;

export const guideControls = [
  { kind: 'range', id: 'guideSetback', label: 'Minimum setback', help: 'Keeps inland guide loops at least this far from water or sand.',
    min: 0.5, max: 12, step: 0.5, unit: ' world units', initial: 2 },
  { kind: 'range', id: 'guideInset', label: 'Interior inset', help: 'Sets how far the main guide loop sits inland as a percentage of the deepest point on that bank.',
    min: 5, max: 65, step: 1, unit: '%', initial: 27 },
  { kind: 'range', id: 'guidePocket', label: 'Minimum pocket radius', help: 'Skips secondary banks or peninsula loops that do not have enough room for a separate guide.',
    min: 0.5, max: 8, step: 0.5, unit: ' world units', initial: 2 },
] as const;

const noiseControls = [
  { kind: 'seed', id: 'noiseSeed', label: 'Ridged noise seed', initial: 0,
    help: 'Changes the interior ridge pattern without changing the island outline. Press Enter or leave the field to apply.' },
  { kind: 'range', id: 'noiseScale', label: 'Feature scale', min: 20, max: 240, step: 1, initial: 104, unit: ' world units',
    help: 'Sets the size of the broad landforms. Increase it for wider ridges and valleys.' },
  { kind: 'range', id: 'noiseOctaves', label: 'Octaves', min: 1, max: 6, step: 1, initial: 3,
    help: 'Adds progressively finer layers of ridges. One octave shows only the broadest layer.' },
  { kind: 'range', id: 'noisePersistence', label: 'Persistence', min: 0, max: 80, step: 1, initial: 35, unit: '%',
    help: 'Sets how much each finer layer contributes. Lower values keep the large shapes dominant.' },
] as const;

export function isRidgedNoiseParameter(id: string): id is typeof noiseControls[number]['id'] {
  return noiseControls.some(control => control.id === id);
}

const peak = topoFields[1];
const peakControl = { kind: 'range', id: peak.key, label: peak.label, min: peak.min, max: peak.max,
  step: 1, initial: peak.initial, unit: ' world units',
  help: 'Sets the vertical scale of the terrain without changing the island footprint.' } as const;
const outputControls = [
  { kind: 'select', id: 'terrainRecipe', label: 'Height source', options: [['0', 'Existing guided terrain'], ['1', 'Ridged noise']] as const,
    help: 'Switch between the existing guided terrain and the new noise-driven surface on the same island.' },
  peakControl,
  { kind: 'range', id: 'noiseGuideMix', label: 'Guide influence', min: 0, max: 100, step: 1, initial: 0, unit: '%',
    help: 'In Ridged noise mode, blends the noise-driven height toward the existing guided profile. Zero shows noise without the guides.' },
  { kind: 'range', id: 'noiseCoastFade', label: 'Coast fade', min: 4, max: 96, step: 1, initial: 24, unit: ' world units',
    help: 'In Ridged noise mode, sets how gradually height rises beyond the protected coastal strip. Higher values spread the transition farther inland.' },
] as const;

const directionalControls = [
  { kind: 'range', id: 'distanceDirections', label: 'Directions', min: 4, max: 24, step: 1, initial: 9,
    help: 'Sets how many directions are measured back to the edge. Fewer directions make more angular faces.' },
  { kind: 'range', id: 'distanceSkew', label: 'Skew', min: 0, max: 1, step: 0.01, initial: 0.28,
    help: 'Biases the distance measurements so opposing slopes can have different widths.' },
  { kind: 'range', id: 'distanceAngle', label: 'Angle', min: -180, max: 180, step: 1, initial: 0, unit: '°',
    help: 'Rotates the measurement directions without rotating the shoreline.' },
  { kind: 'range', id: 'distanceAngularJitter', label: 'Angular jitter', min: 0, max: 1, step: 0.01, initial: 0.22,
    help: 'Makes the spacing between measurement directions less regular.' },
  { kind: 'range', id: 'distanceFalloff', label: 'Falloff', min: 0, max: 1, step: 0.01, initial: 0.64,
    help: 'Reshapes the transition between low ground and the crest.' },
  { kind: 'range', id: 'distanceFalloffJitter', label: 'Falloff jitter', min: 0, max: 1, step: 0.01, initial: 0,
    help: 'Adds seeded variation to how the different faces fall away.' },
  { kind: 'seed', id: 'distanceSeed', label: 'Distance seed', initial: 63128,
    help: 'Changes the repeatable directional and falloff variation. Press Enter or leave the field to apply.' },
] as const;

const hydraulicControls = [
  { kind: 'range', id: 'erosionDuration', label: 'Duration', min: 0, max: 1, step: 0.01, initial: 0.32,
    help: 'Sets how long erosion works on the slopes. Zero uses the original terrain unchanged.' },
  { kind: 'range', id: 'erosionDowncutting', label: 'Downcutting', min: 0, max: 1, step: 0.01, initial: 0.48,
    help: 'Controls how deeply concentrated runoff can cut into the terrain.' },
  { kind: 'range', id: 'erosionScale', label: 'Erosion scale', min: 0, max: 1, step: 0.01, initial: 0.38,
    help: 'Shifts the effect from smaller gullies toward broader drainage features.' },
  { kind: 'range', id: 'erosionSediment', label: 'Sediment discharge', min: 0, max: 1, step: 0.01, initial: 0.35,
    help: 'Controls how readily transported sediment settles where runoff loses carrying capacity.' },
  { kind: 'range', id: 'erosionShape', label: 'Shape change', min: 0, max: 1, step: 0.01, initial: 0.15,
    help: 'Lets erosion work farther into the ridge shoulders. Low values protect the original mountain forms.' },
  { kind: 'seed', id: 'erosionSeed', label: 'Erosion seed', initial: 20674,
    help: 'Changes the repeatable variation in rainfall. Press Enter or leave the field to apply.' },
] as const;

export function readErosion2Settings(params: URLSearchParams): Erosion2Settings {
  const [duration, downcutting, scale, sediment, shape, seed] = hydraulicControls;
  const raw = params.get(seed.id);
  return {
    erosionDuration: readRange(params, duration), erosionDowncutting: readRange(params, downcutting),
    erosionScale: readRange(params, scale), erosionSediment: readRange(params, sediment), erosionShape: readRange(params, shape),
    erosionSeed: raw !== null && /^\d{1,6}$/.test(raw) ? Number(raw) : seed.initial,
  };
}

export function readDirectionalDistanceSettings(params: URLSearchParams): DirectionalDistanceSettings {
  const [directions, skew, angle, angularJitter, falloff, falloffJitter, distanceSeed] = directionalControls;
  const seed = (id: string, initial: number) => {
    const raw = params.get(id);
    return raw !== null && /^\d{1,6}$/.test(raw) ? Number(raw) : initial;
  };
  return {
    distanceDirections: readRange(params, directions), distanceSkew: readRange(params, skew),
    distanceAngle: readRange(params, angle), distanceAngularJitter: readRange(params, angularJitter),
    distanceFalloff: readRange(params, falloff), distanceFalloffJitter: readRange(params, falloffJitter),
    distanceSeed: seed(distanceSeed.id, distanceSeed.initial),
  };
}

export function readTerrainRecipe(params: URLSearchParams, seed: number): TerrainRecipe {
  const [noiseSeed, scale, octaves, persistence] = noiseControls;
  const rawSeed = params.get(noiseSeed.id);
  return {
    noiseSeed: rawSeed !== null && /^\d{1,6}$/.test(rawSeed) ? Number(rawSeed) : seed,
    noiseScale: readRange(params, scale),
    noiseOctaves: readRange(params, octaves),
    noisePersistence: readRange(params, persistence),
    terrainRecipe: Number(params.get('terrainRecipe') === '1'),
    noiseGuideMix: readRange(params, outputControls[2]),
    noiseCoastFade: readRange(params, outputControls[3]),
  };
}

export const terrainNodes = {
  'base-shape': { title: 'Base shape', parameters: [
    { kind: 'seed', id: 'seed', label: 'Island seed', help: 'Regenerates the island footprint, including its channels and islets. Press Enter or leave the field to apply.' },
    ...baseControls,
    { kind: 'toggle', id: 'coastStrait', label: 'Winding channel', help: 'Allows a winding channel to split the island when the seed has a suitable neck.' },
  ] },
  'coast-distance': { title: 'Distance from coast', parameters: distanceControls },
  guides: { title: 'Guides', parameters: guideControls },
  'ridged-noise': { title: 'Ridged Noise', parameters: noiseControls },
  'directional-distance': { title: 'Directional Distance', parameters: directionalControls },
  'erosion-2': { title: 'Erosion 2', parameters: hydraulicControls },
  'terrain-output': { title: 'Terrain Output', parameters: outputControls },
} as const satisfies Record<string, { title: string; parameters: readonly NodeParameter[] }>;

export type TerrainNodeId = keyof typeof terrainNodes;
export const legacyNodeIds = ['base-shape', 'coast-distance', 'guides', 'ridged-noise', 'terrain-output'] as const;
export const sculptNodeIds = ['base-shape', 'directional-distance', 'erosion-2', 'terrain-output'] as const;
export const terrainNodeIds = (legacy: boolean): readonly TerrainNodeId[] => legacy ? legacyNodeIds : sculptNodeIds;
export const nodeParameters = (id: TerrainNodeId, legacy: boolean): readonly NodeParameter[] =>
  !legacy && id === 'terrain-output' ? [peakControl] : terrainNodes[id].parameters;
export type NodeLayout = Partial<Record<TerrainNodeId, { x: number; y: number }>>;
export const nodeLayoutLimit = 8192;

export function readNodeLayout(raw: string | null, legacy: boolean): NodeLayout {
  const layout: NodeLayout = {};
  if (!raw) return layout;
  const current = !legacy && raw.startsWith('e:');
  const distanceOnly = !legacy && raw.startsWith('d:');
  const ids = legacy || current ? terrainNodeIds(legacy) : distanceOnly
    ? ['base-shape', 'directional-distance', 'terrain-output'] as const
    : ['base-shape', 'directional-distance', undefined, undefined, 'terrain-output'] as const;
  for (const [index, pair] of (current || distanceOnly ? raw.slice(2) : raw).split(';', ids.length).entries()) {
    const id = ids[index];
    if (!id) continue;
    if (!/^-?\d{1,4},-?\d{1,4}$/.test(pair)) continue;
    const [x, y] = pair.split(',').map(Number);
    if ((x || y) && Math.max(Math.abs(x), Math.abs(y)) <= nodeLayoutLimit) layout[id] = { x, y };
  }
  return layout;
}

export function writeNodeLayout(layout: NodeLayout, legacy: boolean) {
  const positions = terrainNodeIds(legacy).map(id => {
    const position = layout[id];
    return position ? `${position.x},${position.y}` : '';
  }).join(';').replace(/;+$/, '');
  return positions && !legacy ? `e:${positions}` : positions;
}

const legacyConnections = [
  { from: 'base-shape', to: 'coast-distance', output: 'land-mask' },
  { from: 'coast-distance', to: 'guides', output: 'inland-distance' },
  { from: 'coast-distance', to: 'terrain-output', output: 'inland-distance' },
  { from: 'guides', to: 'terrain-output', output: 'guide-paths' },
  { from: 'ridged-noise', to: 'terrain-output', output: 'noise-field' },
] as const;
const sculptConnections = [
  { from: 'base-shape', to: 'directional-distance', output: 'land-mask' },
  { from: 'directional-distance', to: 'erosion-2', output: 'distance-height' },
  { from: 'erosion-2', to: 'terrain-output', output: 'eroded-height' },
] as const;
export const terrainConnections = (legacy: boolean) => legacy ? legacyConnections : sculptConnections;

export type GuideParameters = Readonly<Record<typeof guideControls[number]['id'], number>>;

function readRange(params: URLSearchParams, { id, min, max, step, initial }: Range & { initial: number }) {
  const raw = params.get(id);
  if (!raw?.trim()) return initial;
  const value = Number(raw);
  return value >= min && value <= max && Math.abs(value / step - Math.round(value / step)) < 1e-8 ? value : initial;
}

export function readBeachReach(params: URLSearchParams) {
  return readRange(params, distanceControls[0]);
}

export function readGuideParameters(params: URLSearchParams): GuideParameters {
  const [setback, inset, pocket] = guideControls;
  return {
    guideSetback: readRange(params, setback),
    guideInset: readRange(params, inset),
    guidePocket: readRange(params, pocket),
  };
}
