import { describe, expect, it } from 'vitest';
import { buildElevatedArrangement } from '../src/geometry-lab/geometry';
import { BLOCK_BEVEL, buildModularTerrain } from '../src/geometry-lab/modular-terrain';
import { terrainRole } from '../src/geometry-lab/terrain-set';

describe('terrain roles', () => {
  it.each([
    ['top'],
    ['top', 'bottom'],
    ['top', 'middle', 'bottom'],
    ['top', 'middle', 'middle', 'bottom'],
    ['top', 'middle', 'middle', 'middle', 'bottom'],
  ].map(roles => [roles.length, roles] as const))('distributes %i blocks top to bottom', (count, roles) => {
    expect(Array.from({ length: count }, (_, position) => terrainRole(position, count))).toEqual(roles);
  });

  it('uses the column order, including a thinner bottom block, without changing its neighbors', () => {
    const terrain = buildElevatedArrangement('square', 'pair', .75, new Map([['1,0', 2]]));
    const { blocks } = buildModularTerrain(terrain, BLOCK_BEVEL, .75);
    const byColumn = (id: string) => blocks.filter(block => block.cellId === id)
      .sort((a, b) => a.fromTop - b.fromTop)
      .map(block => [block.top - block.bottom, terrainRole(block.fromTop, block.columnSize)]);
    expect(byColumn('0,0')).toEqual([[.75, 'top']]);
    expect(byColumn('1,0')).toEqual([[.75, 'top'], [.5, 'bottom']]);
    expect(blocks.every(block => block.bottom >= terrain.foundationBottom)).toBe(true);
  });
});
