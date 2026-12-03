import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { animationFrame, atlasUrl, characterAppearance, type Character } from '../src/components/characters';
import manifest from '../src/character-lab/catalog.json';
import { boat, boatDeck, boatIdle, boatMotion, boatPassengerScale, boatPreviewDeck, crewIdleTime, drawRowboat } from '../src/components/rowboat';

it('resolves independent character palette, bow and clip swaps', () => {
  const archer = manifest.find(character => character.id === 'archer')!;
  const resolved = characterAppearance(archer, { color: 'red', bowColor: 'blue', clip: 'run' });
  expect(resolved.sheets).toEqual(['archer-red', 'archer-blue-bow']);
  expect(resolved.animation.id).toBe('run');
  expect(() => characterAppearance(archer, { color: 'orange' })).toThrow(/Unknown color/);
});

it('draws the configured fleet crew in deck order, skipping empty seats', () => {
  const ctx = { save() {}, restore() {} } as CanvasRenderingContext2D;
  const seats: [number, number, number, number][] = [];
  const draw = (x: number, y: number, size: number, seat: number) => seats.push([x, y, size, seat]);
  drawRowboat(ctx, [], { heading: 3, x: 10, y: 20, size: 2, crew: [draw, undefined, draw] });
  expect(seats).toEqual(boatPreviewDeck(3).passengers.filter(spot => spot.index !== 1)
    .map(spot => [10 + 2 * spot.x, 20 + 2 * spot.y, 2, spot.index]));
});

it('indexes every character color and explicit animation tag with a real atlas', () => {
  const units: Character[] = manifest;
  expect(units.map(unit => unit.id)).toEqual(['pawn', 'warrior', 'archer', 'torch', 'tnt', 'barrel', 'sheep', 'dead']);
  let samples = 0;
  for (const unit of units) {
    for (const variant of unit.variants) {
      expect(atlasUrl(variant.sheet)).toBeTruthy();
      if (unit.modularBow) expect(atlasUrl(`${variant.sheet}-bow`)).toBeTruthy();
      expect(new Set(variant.animations.map(clip => clip.id)).size).toBe(variant.animations.length);
      for (const clip of variant.animations) {
        expect(clip.frames.length).toBeGreaterThan(0);
        expect(clip.durations).toHaveLength(clip.frames.length);
        expect(clip.durations.every(duration => duration > 0)).toBe(true);
        expect(animationFrame(clip, clip.durations.reduce((sum, duration) => sum + duration, 0))).toBe(0);
        samples++;
      }
    }
  }
  expect(samples).toBe(197);
});

it('matches hull length without stretching and preserves a compact triangular crew', () => {
  expect(boatDeck(0).scale * 68 * 1.5).toBeCloseTo(boatDeck(2).scale * 126);
  expect(boatDeck(1).scale * Math.hypot(80, 59 * 1.5)).toBeCloseTo(boatDeck(5).scale * Math.hypot(102, 43 * 1.5));
  for (let heading = 0; heading < 8; heading++) {
    const deck = boatDeck(heading);
    expect(deck.scale).toBeGreaterThan(0.85);
    expect(deck.scale).toBeLessThan(1.2);
    expect(deck.passengers.map(spot => spot.y)).toEqual(deck.passengers.map(spot => spot.y).sort((a, b) => a - b));
    const [lead, aftLeft, aftRight] = [...deck.passengers].sort((a, b) => a.index - b.index);
    const spacing = (a: typeof lead, b: typeof lead) => Math.hypot(a.x - b.x, (a.y - b.y) * 1.5);
    expect(spacing(aftLeft, aftRight)).toBeCloseTo(22);
    expect(spacing(lead, aftLeft)).toBeCloseTo(Math.hypot(26, 11));
    expect(spacing(lead, aftRight)).toBeCloseTo(Math.hypot(26, 11));
  }
});

it('gives the larger lab crew more room without changing the gameplay hull alignment', () => {
  expect(boatPassengerScale).toBeCloseTo(0.72 * 1.5);
  for (let heading = 0; heading < 8; heading++) {
    const { passengers: gameplay, ...hull } = boatDeck(heading);
    const { passengers: preview, ...previewHull } = boatPreviewDeck(heading);
    expect(previewHull).toEqual(hull);
    expect(preview.map(spot => spot.y)).toEqual(preview.map(spot => spot.y).sort((a, b) => a - b));
    const separation = (crew: typeof preview, a: number, b: number) => {
      const first = crew.find(spot => spot.index === a)!;
      const second = crew.find(spot => spot.index === b)!;
      return Math.hypot(first.x - second.x, (first.y - second.y) * 1.5);
    };
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) expect(separation(preview, a, b)).toBeGreaterThan(separation(gameplay, a, b));
  }
});

it('bobs in place without fading and staggers the actual Pawn idle frames', () => {
  const idle = boat.variants[0].animations[0];
  expect(idle.id).toBe('idle');
  expect(new Set(idle.frames)).toEqual(new Set([3]));
  expect(boatIdle(0)).toEqual(boatIdle(2000));
  expect(boatIdle(1000)).toEqual({ x: 0, y: -1.5, opacity: 1 });
  const pawnIdle = manifest[0].variants[0].animations.find(clip => clip.id === 'idle')!;
  const cycleMs = pawnIdle.durations.reduce((total, ms) => total + ms, 0);
  expect(new Set([0, 1, 2].map(spot => animationFrame(pawnIdle, crewIdleTime(0, spot, cycleMs)))).size).toBe(3);
});

it('registers each boat heading on one atlas anchor and glides in its expected direction', () => {
  expect([boat.columns, boat.width, boat.height, boat.pivotX, boat.pivotY]).toEqual([4, 160, 128, 80, 70]);
  const png = readFileSync(new URL(`../src/character-lab/art/${boat.variants[0].sheet}.png`, import.meta.url));
  expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([640, 256, 6]);
  const expected = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
  const directions = boat.variants[0].animations.filter(clip => clip.id !== 'idle');
  expect(directions).toHaveLength(8);
  directions.forEach((clip, i) => {
    expect(new Set(clip.frames)).toEqual(new Set([i]));
    expect(boatMotion(i, 1000, 84)).toEqual({ x: expect.closeTo(0), y: expect.closeTo(0), opacity: 1 });
    const position = boatMotion(i, 1500, 84);
    expect([position.x === 0 ? 0 : Math.sign(position.x), position.y === 0 ? 0 : Math.sign(position.y)]).toEqual(expected[i]);
  });
});
