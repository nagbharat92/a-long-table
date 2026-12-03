export const TERRAIN_ROLES = ['top', 'middle', 'bottom'] as const;
export type TerrainRole = typeof TERRAIN_ROLES[number];
export type TerrainSet = {
  id: string;
  name: string;
  roles: Partial<Record<TerrainRole, string | null>>;
};

export function terrainRole(fromTop: number, blockCount: number): TerrainRole {
  if (fromTop === 0) return 'top';
  return fromTop === blockCount - 1 ? 'bottom' : 'middle';
}

type TerrainSetLibrary = { selected: string; sets: TerrainSet[] };
const STORAGE_KEY = 'a-long-table-terrain-sets-v1';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function isTerrainSet(value: unknown): value is TerrainSet {
  return isRecord(value) && typeof value.id === 'string' && Boolean(value.id) &&
    typeof value.name === 'string' && Boolean(value.name.trim()) && isRecord(value.roles) &&
    Object.entries(value.roles).every(([role, id]) =>
      TERRAIN_ROLES.some(candidate => candidate === role) && (id === null || typeof id === 'string' && Boolean(id)));
}

export function loadTerrainSets(): TerrainSetLibrary {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === null) return { selected: 'grass', sets: [{ id: 'grass', name: 'Grass', roles: {} }] };
  const value: unknown = JSON.parse(raw);
  if (!isRecord(value) || typeof value.selected !== 'string' || !Array.isArray(value.sets) ||
      !value.sets.every(isTerrainSet) || new Set(value.sets.map(set => set.id)).size !== value.sets.length ||
      !value.sets.some(set => set.id === value.selected)) {
    throw new Error('The saved terrain sets are not valid.');
  }
  return { selected: value.selected, sets: value.sets };
}

export function saveTerrainSets(value: TerrainSetLibrary) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
}
