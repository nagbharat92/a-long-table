import { describe, expect, it } from 'vitest';
import { resolveTile } from '../src/components/tile-recipes';
import { populatedTiles } from '../src/gameplay/tile-placements';

describe('tile catalog', () => {
  it('rebuilds the authored island at the same hexes with original occupants', () => {
    expect([...populatedTiles].map(([hex, { tile }]) => [hex, tile.recipe])).toEqual([
      ['4,7', 'pasture'], ['8,7', 'homestead'], ['7,3', 'woodlot'], ['2,12', 'woodlot'],
      ['3,6', 'watchtower'], ['11,9', 'watchtower'], ['5,12', 'guard-post'], ['2,7', 'guard-post'], ['11,7', 'guard-post'],
    ]);
    expect(populatedTiles.get('4,7')?.tile.slots.get('flock')?.occupant)
      .toMatchObject({ kind: 'resource', count: 3, faction: 'villagers', mood: 'neutral', tags: ['livestock'], links: [] });
    expect(populatedTiles.get('5,12')?.tile.slots.get('garrison')?.occupant.count).toBe(3);
  });

  it('swaps just one slot without mutating its recipe or the starting island', () => {
    const changed = resolveTile({ ground: 'land', recipe: 'watchtower', occupants: { rooftop: 'villager' } });
    expect(changed.place.kind).toBe('place');
    expect(changed.slots.get('structure')?.occupantId).toBe('stone-tower');
    expect(changed.slots.get('rooftop')?.occupantId).toBe('villager');
    expect(populatedTiles.get('3,6')?.tile.slots.get('rooftop')?.occupantId).toBe('red-archer');
  });

  it('rejects unknown slots, incompatible ground, overflow and unsupported roof occupants', () => {
    expect(() => resolveTile({ ground: 'beach', recipe: 'woodlot' })).toThrow(/needs land/);
    expect(() => resolveTile({ ground: 'land', recipe: 'woodlot', occupants: { rooftop: null } })).toThrow(/Unknown slot/);
    expect(() => resolveTile({ ground: 'land', recipe: 'watchtower', occupants: { rooftop: 'red-warriors' } })).toThrow(/cannot occupy/);
    expect(() => resolveTile({ ground: 'land', recipe: 'watchtower', occupants: { structure: null } })).toThrow(/needs a rooftop/);
    expect(resolveTile({ ground: 'land', recipe: 'watchtower', occupants: { rooftop: null } }).slots.size).toBe(1);
  });
});
