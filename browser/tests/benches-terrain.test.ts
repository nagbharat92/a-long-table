import { expect, test } from 'vitest';
import { bakeBenchFootprints, benchCliffFields, benchShelfFields, placeBenches, readBenchSettings } from '../src/benches-study/terrain';
import { cliffFields, seabedFields } from '../src/shape-study/coast-settings';
import { chooseReliefAxis } from '../src/shape-study/relief-axis';
import { lowlands } from '../src/terrain/lowlands';

const defaults = readBenchSettings(new URLSearchParams());

test('limits bench tuning to supported values', () => {
  expect(readBenchSettings(new URLSearchParams('benchLimit=3&benchShare=21&benchRise=Infinity'))).toEqual(defaults);
  expect(readBenchSettings(new URLSearchParams('benchLimit=0&benchShare=50&benchRise=28&benchBreakup=0')))
    .toMatchObject({ limit: 0, share: 50, rise: 28, breakup: 0 });
  for (const rise of [1, 32]) {
    expect(readBenchSettings(new URLSearchParams(`benchRise=${rise}`)).rise).toBe(rise);
  }
  for (const rise of [0, 1.5, 33, 36, 48]) {
    expect(readBenchSettings(new URLSearchParams(`benchRise=${rise}`)).rise).toBe(32);
  }
  for (const inset of [0, 12]) {
    expect(readBenchSettings(new URLSearchParams(`benchInset=${inset}`)).inset).toBe(inset);
  }
  for (const inset of [-1, 1.5, 13]) {
    expect(readBenchSettings(new URLSearchParams(`benchInset=${inset}`)).inset).toBe(6);
  }
  for (const amount of [0, 16]) {
    expect(readBenchSettings(new URLSearchParams(`benchHeightVariation=${amount}`)).heightVariation).toBe(amount);
  }
  for (const amount of [-1, 1.5, 17]) {
    expect(readBenchSettings(new URLSearchParams(`benchHeightVariation=${amount}`)).heightVariation).toBe(12);
  }
});

test('cliff and shelf controls reuse coast ranges except for the bench shelf off setting', () => {
  for (const [bench, coast] of [[benchCliffFields, cliffFields], [benchShelfFields, seabedFields]] as const) {
    expect(bench.map(({ key, label, min, max, step }) => ({ key, label, min, max, step })))
      .toEqual(coast.map(({ key, label, min, max, step }) => ({ key, label, min: key === 'shelfDepth' ? 0 : min, max, step })));
  }
  expect(defaults).toMatchObject({ rise: 32, heightVariation: 12, inset: 6, taper: 0, ledge: 0, shelfDepth: 0 });
  expect(readBenchSettings(new URLSearchParams('benchCliffTaper=0.75&benchCliffLedge=1.25&benchShelfDepth=3.75')))
    .toMatchObject({ taper: 0.75, ledge: 1.25, shelfDepth: 3.75 });
  expect(readBenchSettings(new URLSearchParams('cliffTaper=1&shelfWidth=24'))).toEqual(defaults);
  expect(readBenchSettings(new URLSearchParams('benchCliffTaper=0.25&benchShelfWidth=24&benchReefGap=11')))
    .toMatchObject({ taper: 0.25, shelfWidth: 24, reefGap: defaults.reefGap });
});

test('the default island gets a broad, connected cut without changing its Lowlands footprint', () => {
  const seed = 902479;
  const { land, world: { width, height, tileSize }, beachCells, strait } = lowlands.resolve().generate(seed);
  const source = land.slice();
  const axis = chooseReliefAxis(land, width, height, tileSize, [...beachCells.keys()]);
  const place = () => placeBenches(land, width, height, tileSize, beachCells.keys(), seed, axis, defaults, strait);
  const plan = place();
  expect(plan.cuts).toHaveLength(1);
  expect(place().cuts.map(cut => cut.offset)).toEqual(plan.cuts.map(cut => cut.offset));
  const center = (i: number) => ({ x: (i % width + 0.5) * tileSize, y: (Math.floor(i / width) + 0.5) * tileSize });
  const cut = plan.cuts[0];
  const fullHeight = plan.mainland.filter(i => cut.edge(center(i)) >= cut.offset);
  expect(fullHeight.length / plan.mainland.length).toBeGreaterThan(0.35);
  expect(fullHeight.length / plan.mainland.length).toBeLessThan(0.60);
  expect(fullHeight.filter(i => !land[i - 1] || !land[i + 1] || !land[i - width] || !land[i + width]).length * tileSize)
    .toBeGreaterThan(65);
  expect([...beachCells.keys()].every(i => !plan.mainland.includes(i) || cut.edge(center(i)) < cut.offset)).toBe(true);
  expect(land).toEqual(source);
});

test('a roomy island can get a second tier; a narrow island gets none', () => {
  const width = 90, height = 68, tile = 4;
  const mask = (top: number, bottom: number) => Uint8Array.from({ length: width * height }, (_, i) =>
    Number(i % width >= 6 && i % width < width - 6 && Math.floor(i / width) >= top && Math.floor(i / width) < bottom));
  const roomy = mask(8, 60);
  const narrow = mask(30, 36);
  const axis = { low: { x: 24, y: 120 }, gradient: { x: 1 / 312, y: 0 } };
  const place = (land: Uint8Array, limit: number, beaches: number[] = []) =>
    placeBenches(land, width, height, tile, beaches, 67, axis, { ...defaults, limit });
  const plan = place(roomy, 2);
  expect(plan.cuts).toHaveLength(2);
  expect(plan.cuts[1].offset - plan.cuts[0].offset).toBeGreaterThanOrEqual(42);
  expect(place(roomy, 1).cuts[0].offset).toEqual(plan.cuts[0].offset);
  expect(place(roomy, 0).cuts).toEqual([]);
  expect(place(narrow, 2).cuts).toEqual([]);
  expect(place(roomy, 2, [...roomy.keys()].filter(i => roomy[i])).cuts).toEqual([]);
});

test('the baked cut reaches the rocky shore and the eligibility mask excludes detached land and sand', () => {
  const width = 70, height = 50, tile = 4;
  const land = Uint8Array.from({ length: width * height }, (_, i) => {
    const x = i % width, y = Math.floor(i / width);
    return Number(y >= 8 && y < 40 && ((x >= 5 && x <= 54) || (x >= 58 && x <= 65)));
  });
  const beaches = [20 * width + 5];
  const plan = placeBenches(land, width, height, tile, beaches, 10, { gradient: { x: 1, y: 0 } },
    { ...defaults, limit: 1, breakup: 0 });
  expect(plan.cuts).toHaveLength(1);
  const columns = width * tile;
  const field = bakeBenchFootprints(plan, land, width, height, tile, beaches, 0, columns, height * tile);
  const sample = (x: number) => {
    const start = ((20 * tile + 2) * columns + x * tile + 2) * 3;
    return [...field.subarray(start, start + 3)];
  };
  expect(sample(54)).toEqual([255, 0, 255]);
  expect(sample(58)).toEqual([255, 0, 0]);
  expect(sample(5)[2]).toBe(0);
});
