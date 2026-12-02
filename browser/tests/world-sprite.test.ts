import { expect, test } from 'vitest';
import { placeWorldSprite, type WorldSpriteAsset } from '../src/components/world-sprite';

test('swapping sprites keeps their authored ground pivots on the same scene anchor', () => {
  const anchor = { x: 240, y: 147 };
  const first: WorldSpriteAsset = {
    id: 'tall', label: 'Tall figure', src: '/tall.png',
    width: 1000, height: 1500, displayHeight: 300, pivot: { x: 450, y: 1400 },
  };
  const second: WorldSpriteAsset = {
    id: 'short', label: 'Short figure', src: '/short.png',
    width: 600, height: 800, displayHeight: 200, pivot: { x: 125, y: 760 },
  };
  expect(placeWorldSprite(first, anchor)).toMatchObject({ left: 150, top: -133, width: 200, scale: 0.2 });
  expect(placeWorldSprite(second, anchor)).toMatchObject({ left: 208.75, top: -43, width: 150, scale: 0.25 });
  for (const asset of [first, second]) {
    const placed = placeWorldSprite(asset, anchor);
    expect(placed.left + placed.scale * asset.pivot.x).toBe(anchor.x);
    expect(placed.top + placed.scale * asset.pivot.y).toBe(anchor.y);
  }
});
