import type { Cell, Topology } from './geometry';

export type FixtureId = 'single' | 'flat' | 'terrace' | 'raiser' | 'coast' | 'mixed' | 'populated';

export const fixtures: readonly { id: FixtureId; label: string; description: string }[] = [
  { id: 'single', label: 'Single tile', description: 'One tile at sea level with exposed foundation walls.' },
  { id: 'flat', label: 'Flat cluster', description: 'Four level-zero tiles: a four-way square junction or two three-way hex junctions.' },
  { id: 'terrace', label: 'Terrace', description: 'Three joined bands at levels 0, 1, and 3, with one- and two-step walls.' },
  { id: 'raiser', label: 'Isolated raiser', description: 'A one-unit rise with flat ground across every edge.' },
  { id: 'coast', label: 'Coastline', description: 'Raised land, level-zero dry shore, two submerged steps, and one finite apron of water.' },
  { id: 'mixed', label: 'Mixed materials', description: 'The flat cluster with three neutral materials and unchanged geometry.' },
  { id: 'populated', label: 'Populated cluster', description: 'Three one-unit character proxies standing on the same tile in the flat cluster.' },
];

type PresetCell = readonly [i: number, j: number, level?: number, material?: Cell['material'], characters?: number];
const flat = [[0, 0], [1, 0], [0, 1], [1, 1]] as const;
const presets: Record<FixtureId, readonly PresetCell[]> = {
  single: [[0, 0]],
  flat,
  terrace: [[-1, -1], [0, -1, 1], [1, -1, 3], [-1, 0], [0, 0, 1], [1, 0, 3]],
  raiser: [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0, 4], [1, 0], [-1, 1], [0, 1], [1, 1]],
  coast: [[-1, -1, 2], [0, -1], [1, -1, -1], [-1, 0, 1], [0, 0], [1, 0, -3]],
  mixed: [[0, 0, 0, 'clay'], [1, 0, 0, 'light'], [0, 1, 0, 'dark'], [1, 1, 0, 'clay']],
  populated: [[0, 0, 0, 'clay', 3], ...flat.slice(1)],
};

// Equal-area grids receive the same authored addresses, heights and contents; only topology changes.
export function fixtureCells(_topology: Topology, id: FixtureId): Cell[] {
  return presets[id].map(([i, j, level = 0, material = 'clay', characters]) =>
    ({ address: { i, j }, level, material, ...(characters === undefined ? {} : { characters }) }));
}
