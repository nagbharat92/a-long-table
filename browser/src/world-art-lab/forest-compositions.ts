import { grassTileOrigin } from '../components/world-tile-surface';

export type Density = 'sparse' | 'medium' | 'dense';
export type TreePlacement = { tree: string; x: number; y: number; scale: number; mirrored: boolean };
export type ForestPreset = { id: string; name: string; density: Density; floor: number; trees: readonly TreePlacement[] };
export const densities = ['sparse', 'medium', 'dense'] as const;
const t = (tree: string, x: number, y: number, scale = 1, mirrored = false): TreePlacement => ({ tree, x, y, scale, mirrored });

export const forestPresets: readonly ForestPreset[] = [
  { id: 'S01', name: 'Solitary pine', density: 'sparse', floor: 0, trees: [t('t01', 204, 139)] },
  { id: 'S02', name: 'Pine and sapling', density: 'sparse', floor: 1, trees: [t('t04', 286, 129, 0.96), t('t03', 160, 164, 0.92)] },
  { id: 'S03', name: 'Elder and sapling', density: 'sparse', floor: 2, trees: [t('t07', 266, 151, 0.98), t('t03', 166, 174, 0.81)] },
  { id: 'M01', name: 'Green woodland', density: 'medium', floor: 3, trees: [t('t01', 198, 102, 1.02), t('t02', 290, 142, 0.83), t('t03', 226, 190, 0.87)] },
  { id: 'M02', name: 'Golden grove', density: 'medium', floor: 4, trees: [t('t02', 305, 125, 1.04), t('t04', 233, 142, 0.96), t('t03', 156, 162, 0.89)] },
  { id: 'M03', name: 'Irregular grove', density: 'medium', floor: 5, trees: [t('t01', 235, 97, 0.85), t('t08', 167, 146, 0.95), t('t09', 298, 148, 0.83), t('t03', 249, 198, 0.74)] },
  { id: 'D01', name: 'Tall conifer stand', density: 'dense', floor: 6, trees: [t('t01', 239, 93, 1.05), t('t04', 307, 116, 0.91), t('t01', 163, 128, 0.79), t('t02', 280, 179, 0.84), t('t03', 202, 189, 0.80)] },
  { id: 'D02', name: 'Mixed canopy', density: 'dense', floor: 7, trees: [t('t02', 212, 101, 0.96), t('t01', 279, 108, 0.88), t('t05', 313, 151, 0.90), t('t09', 158, 155, 0.80), t('t03', 235, 204, 0.89)] },
  { id: 'D03', name: 'Mature woodland', density: 'dense', floor: 8, trees: [t('t01', 217, 96, 0.92), t('t02', 283, 113, 0.90), t('t09', 157, 145, 0.73), t('t06', 313, 154, 0.86), t('t07', 226, 185, 0.89), t('t03', 291, 196, 0.68)] },
];

const clusterCells = ([
  { col: 0, row: 0, density: 'medium' },
  { col: 1, row: 0, density: 'dense' },
  { col: -1, row: 1, density: 'sparse' },
  { col: 0, row: 1, density: 'dense' },
  { col: 1, row: 1, density: 'medium' },
  { col: 1, row: 2, density: 'sparse' },
] as const).map(({ col, row, density }) => ({ ...grassTileOrigin(col, row), density }));
const pairs = densities.map(density => {
  const presets = forestPresets.filter(preset => preset.density === density);
  return presets.flatMap(first => presets.filter(second => second !== first).map(second => [first, second]));
});
export const forestClusterCount = pairs.reduce((count, group) => count * group.length, 1);

export const forestClusterCandidates = clusterCells.flatMap(({ x, y, density }) =>
  forestPresets.filter(preset => preset.density === density).map(preset => ({ x, y, preset })));

export function forestCluster(variant: number) {
  const choices = new Map(densities.map((density, index) => {
    const group = pairs[index];
    const pair = group[variant % group.length];
    variant = Math.floor(variant / group.length);
    return [density, [...pair]] as const satisfies readonly [Density, ForestPreset[]];
  }));
  return clusterCells.map(({ x, y, density }) => {
    const preset = choices.get(density)?.shift();
    if (!preset) throw new Error(`Missing ${density} forest preset for the cluster.`);
    return { x, y, preset };
  });
}
