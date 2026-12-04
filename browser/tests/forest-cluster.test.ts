import { expect, test } from 'vitest';
import { grassTop } from '../src/components/world-tile-surface';
import { forestCluster, forestClusterCount } from '../src/world-art-lab/forest-compositions';

test('all forest clusters use the same six connected footprints and differ only in preset assignments', () => {
  const signature = (variant: number) => forestCluster(variant).map(({ preset }) => preset.id).join(',');
  const origins = forestCluster(0).map(({ x, y }) => ({ x, y }));
  const [, upperRight, , front, , upperLeft] = grassTop.corners;
  const width = upperRight.x - upperLeft.x;
  const row = front.y - upperRight.y;
  const visited = new Set([0]);
  const queue = [0];
  for (const index of queue) {
    const tile = origins[index];
    origins.forEach((neighbor, i) => {
      if (visited.has(i)) return;
      const dx = Math.abs(neighbor.x - tile.x), dy = Math.abs(neighbor.y - tile.y);
      if ((dy === 0 && dx === width) || (dy === row && dx === width / 2)) {
        visited.add(i);
        queue.push(i);
        // A single shared edge must use identical endpoints on the two slabs.
        const absolute = (origin: typeof tile) => grassTop.corners
          .map(({ x, y }) => `${origin.x + x},${origin.y + y}`);
        const other = absolute(neighbor);
        expect(absolute(tile).filter(corner => other.includes(corner))).toHaveLength(2);
      }
    });
  }
  expect(visited.size).toBe(6);
  const mixes = new Set<string>();
  for (let variant = 0; variant < forestClusterCount; variant++) {
    const tiles = forestCluster(variant);
    expect(tiles.map(({ x, y }) => ({ x, y }))).toEqual(origins);
    expect(tiles.map(({ preset }) => preset.density).sort()).toEqual(['dense', 'dense', 'medium', 'medium', 'sparse', 'sparse']);
    expect(new Set(tiles.map(({ preset }) => preset.id)).size).toBe(6);
    mixes.add(signature(variant));
  }
  expect(mixes.size).toBe(forestClusterCount);
});
