import { expect, test } from 'vitest';
import { chooseHighlands, extendHighland, placeHighland } from '../studies/v2/terrain/highlands';

function domain(boxes: number[][], anchor = [30, 30]) {
  const width = 128, height = 88;
  const clearance = Float32Array.from({ length: width * height }, (_, i) => {
    const x = i % width, y = Math.floor(i / width);
    return Math.max(0, ...boxes.map(([left, top, right, bottom]) => Math.min(x - left, y - top, right - x, bottom - y)));
  });
  return { clearance, width, step: 1, inset: 3, anchor: anchor[1] * width + anchor[0] };
}

test('highland sits in the wide body with a ridge, not in the middle of a long narrow extension', () => {
  const coast = domain([[6, 8, 54, 72], [44, 37, 120, 47]]);
  const guide = placeHighland(coast);
  expect(guide).toBeDefined();
  if (!guide) throw new Error('Expected a highland on the broad body');
  expect(guide.crest.x).toBeLessThan(54);
  expect(guide.width).toBeGreaterThan(15);
  expect(guide.ridge).toHaveLength(3);
  for (let i = 1; i < guide.ridge.length; i++) {
    const [a, b] = [guide.ridge[i - 1], guide.ridge[i]];
    for (let t = 0; t <= 1; t += 0.02) {
      const x = Math.floor(a.x + (b.x - a.x) * t), y = Math.floor(a.y + (b.y - a.y) * t);
      expect(coast.clearance[y * coast.width + x]).toBeGreaterThan(coast.inset);
    }
  }
  expect(placeHighland(coast)).toEqual(guide);
});

test('a detached loop cannot claim a summit and a skinny bank has no placement', () => {
  const coast = domain([[6, 8, 54, 72], [48, 37, 67, 43], [62, 5, 120, 80]]);
  expect(placeHighland(coast)?.crest.x).toBeLessThan(54);
  expect(placeHighland(domain([[6, 25, 117, 34]]))).toBeUndefined();
});

test('a cliff top reserves space beside the rim when choosing a crest', () => {
  const coast = domain([[6, 8, 92, 72]]);
  const unconstrained = placeHighland(coast)!;
  const x = unconstrained.crest.x;
  const fitted = placeHighland({
    ...coast,
    origin: { x: 0, y: 0 },
    cliffs: [{ length: 64, segments: [{ a: { x, y: 8 }, b: { x, y: 72 } }] }],
  })!;
  expect(Math.abs(fitted.crest.x - x)).toBeGreaterThanOrEqual(5);
});

test('even a long secondary bank needs comparable width to earn a guide', () => {
  const point = { x: 1, y: 1 };
  const main = { crest: point, ridge: [point], score: 100, width: 20 };
  const slender = { ...main, score: 90, width: 12 };
  const broad = { ...main, score: 75, width: 16 };
  expect(chooseHighlands([slender, main])).toEqual({ main, secondary: undefined });
  expect(chooseHighlands([broad, main])).toEqual({ main, secondary: broad });
});

test('a skinny extension does not earn another marker even when total interior area is ample', () => {
  const coast = domain([[6, 8, 54, 72], [44, 37, 120, 47]]);
  const main = placeHighland(coast)!;
  expect(main).toBeDefined();
  expect(extendHighland(coast, main)).toEqual({ secondary: undefined, shoulder: undefined });
});

test('broad pockets on the same bank can leave room for a second ridge and a lower shoulder', () => {
  const coast = domain([[6, 8, 54, 72], [44, 27, 84, 54], [70, 16, 120, 65]]);
  const main = placeHighland(coast)!;
  const extra = extendHighland(coast, main);
  expect(main.crest.x).toBeLessThan(54);
  expect(extra.secondary?.crest.x).toBeGreaterThan(70);
  expect(extra.shoulder?.x).toBeGreaterThan(70);
  const shoulder = extra.shoulder!;
  const localClearance = coast.clearance[Math.floor(shoulder.y) * coast.width + Math.floor(shoulder.x)];
  expect(localClearance).toBeLessThan(extra.secondary!.width);
  expect(extendHighland(coast, main)).toEqual(extra);
});
