import { seededRandom } from '../core/random';

const patches = [
  { col: 6, row: 4, reach: 2.5, variant: 'brush-patch' },
  { col: 4, row: 12, reach: 2.3, variant: 'brush-patch' },
  { col: 9, row: 7, reach: 2.3, variant: 'tall-grass' },
  { col: 10, row: 11, reach: 2, variant: 'tall-grass' },
] as const;

export function gameplayGrass(col: number, row: number): {
  variant: 'brush-patch' | 'tall-grass' | 'open-meadow' | undefined;
  rotation: number;
} {
  const random = seededRandom(Math.imul(col + 1, 0x7feb352d) ^ Math.imul(row + 1, 0x846ca68b));
  const variation = random();
  const rotation = random() * Math.PI * 2;
  const x = col + (row & 1) / 2;
  let strongest = 0;
  let dominant: 'brush-patch' | 'tall-grass' | undefined;
  for (const patch of patches) {
    const dx = x - patch.col - (patch.row & 1) / 2;
    const dy = (row - patch.row) * Math.sqrt(3) / 2;
    const influence = 1 - Math.hypot(dx, dy) / patch.reach;
    if (influence > strongest) {
      strongest = influence;
      dominant = patch.variant;
    }
  }
  const variant = dominant && strongest + variation * .33 > .36 ? dominant
    : strongest + variation * .48 > .28 ? 'open-meadow' : undefined;
  return { variant, rotation };
}
