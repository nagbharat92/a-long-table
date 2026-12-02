import { expect, test } from 'vitest';
import { labCatalog, readSprite, spriteAlignment, spritePose, spriteTiming } from '../src/art-lab/sprites';
import { tileFormation } from '../src/art-lab/tile-preview';

const sample = {
  id: 'baker', label: 'Baker', state: 'idle', headY: 72,
  anchors: [[270, 604], [273, 610], [268, 600], [271, 604]],
} as const;
const urls = Object.fromEntries([1, 2, 3, 4].map(number => [`./art/baker-idle-${number}.png`, `/baker-idle-${number}.png`]));
const idle = { id: 'idle', label: 'Idle', frames: [1, 2, 3, 4, 5, 6], durations: [100, 100, 100, 100, 100, 100] };

test('discovers the existing Villager and preserves its authored feet and height', () => {
  const [character] = labCatalog();
  const [sprite] = character.clips;
  expect(character.id).toBe('villager');
  expect(character.clips.map(clip => clip.state)).toEqual(['idle', 'walk', 'alert', 'chop', 'foraging', 'gather-meat', 'gather-wool', 'mining']);
  expect(sprite.standingHeight).toBe(544);
  expect(sprite.frames.map(frame => frame.anchor)).toEqual([[271, 623], [276, 628], [265.5, 610], [270.5, 623]]);
});

test('enters on the planted second pose, then plays all eight frames in source order', () => {
  const [, walk] = labCatalog()[0].clips;
  expect(spriteTiming(walk, idle)).toEqual({ durations: Array(8).fill(75), cycleMs: 600 });
  expect(Array.from({ length: 9 }, (_, step) => spritePose(walk, idle, step * 75))).toEqual([1, 2, 3, 4, 5, 6, 7, 0, 1]);
});

test.each(['chop', 'foraging', 'gather-meat', 'gather-wool', 'mining'])('plays %s in source order on a fixed ground line', state => {
  const clip = labCatalog()[0].clips.find(clip => clip.state === state)!;
  expect(spriteTiming(clip, idle).cycleMs).toBe(1000);
  expect(new Set(clip.frames.map(frame => frame.anchor[1])).size).toBe(1);
  expect(Array.from({ length: 9 }, (_, step) => spritePose(clip, idle, step * 125))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0]);
});

test('plays all five Alert poses in a one-second loop', () => {
  const clip = labCatalog()[0].clips.find(clip => clip.state === 'alert')!;
  expect(spriteTiming(clip, idle)).toEqual({ durations: Array(5).fill(200), cycleMs: 1000 });
  expect([0, 200, 400, 600, 800, 1000].map(time => spritePose(clip, idle, time))).toEqual([0, 1, 2, 3, 4, 0]);
});

test('aligns the entry chin horizontally and matches head scale without moving the ground', () => {
  const [base, walk] = labCatalog()[0].clips;
  const fit = spriteAlignment(walk, base);
  expect((329 - walk.frames[1].anchor[0]) * fit.pixelsPerHeight + fit.offsetX).toBeCloseTo((352 - base.frames[0].anchor[0]) / 544);
  expect((334 - 187) * fit.pixelsPerHeight).toBeCloseTo((317 - 79) / 544);
  expect(fit.warning).toBe('');
  const mismatch = { ...walk, registration: { frame: 2, crownY: 210, chin: [329, 320] } };
  expect(spriteAlignment(mismatch, base).warning).toContain('Body proportions differ');
});

test('maps a different sprite and all four poses onto the same Pawn idle clock', () => {
  const sprite = readSprite(sample, urls);
  expect(sprite.standingHeight).toBe(532);
  expect(sprite.frames.map(frame => frame.url)).toEqual(Object.values(urls));
  expect([0, 100, 200, 300, 400, 500, 600].map(time => spritePose(sprite, idle, time))).toEqual([0, 1, 1, 2, 2, 3, 0]);
});

test('rejects invalid anchors or an incomplete frame set', () => {
  expect(() => readSprite({ ...sample, headY: 700 }, urls)).toThrow('Invalid Art Lab sprite metadata');
  expect(() => readSprite(sample, {})).toThrow('Missing Art Lab sprite frame: ./art/baker-idle-1.png');
});

test('the tile uses a centered single sprite or the existing guard-post formation and stagger', () => {
  const trio = tileFormation(3);
  expect(tileFormation(1)).toMatchObject([{ x: 0, phase: 0 }]);
  expect(tileFormation(2)).toEqual(trio.slice(1));
  expect(trio.map(point => point.phase * 600)).toEqual([0, 200, 400]);
  expect(trio[0].y).toBeLessThan(trio[1].y);
  expect(trio[1].x).toBeLessThan(trio[2].x);
});
