import { describe, expect, it } from 'vitest';
import { createCardGrid } from '../studies/v2/card-placement/grid';
import { createCardPolygons } from '../studies/v2/card-placement/grid-polygons';
import { DEFAULT_CARD_GRID, DEFAULT_CARD_PINCH, persistCardGrid, persistCardPinch, readCardGrid, readCardPinch } from '../studies/v2/card-placement/grid-settings';
import { createGridFocus, focusEase, GRID_SETTLE_MS } from '../studies/v2/card-placement/grid-focus';

type Grid = ReturnType<typeof createCardGrid>;

function mask(width: number, height: number, isLand: (x: number, y: number) => boolean): Uint8Array {
  return Uint8Array.from({ length: width * height }, (_, i) => Number(isLand(i % width, Math.floor(i / width))));
}

describe('card grid focus', () => {
  const width = 180, height = 160;
  const open = mask(width, height, () => true);
  const coast = mask(width, height, (x, y) => x !== 84 || y === 159);
  const point = { x: 69.5, y: 52.5 };
  const sites = [point, { x: 59.5, y: 52.5 }, { x: 79.5, y: 52.5 }, { x: 69.5, y: 66.5 }];
  const geometryPreset = { pinch: 66, reach: 100, falloff: 25 };
  const at = (field: NonNullable<ReturnType<typeof createGridFocus>>, x: number, y: number) => {
    if (x < field.left || y < field.top || x >= field.left + field.width || y >= field.top + field.height) return [0, 0, 0, 0];
    const i = ((y - field.top) * field.width + x - field.left) * 4;
    return [...field.data.slice(i, i + 4)];
  };

  it('compresses the web around a pinned click, stretches the transition, and leaves distant cells fixed', () => {
    const field = createGridFocus(open, width, height, sites, point, undefined, 0, geometryPreset)!;
    expect(at(field, 69, 52)).toEqual([0, 0, 0, 0]);
    // Both axes sample over twice their original width close to the click, not a translation.
    const nearWidth = 8 + at(field, 73, 52)[2] - at(field, 65, 52)[2];
    const nearHeight = 8 + at(field, 69, 56)[3] - at(field, 69, 48)[3];
    expect(nearWidth).toBeGreaterThan(16);
    expect(nearHeight).toBeGreaterThan(16);
    const transitionWidth = 8 + at(field, 101, 52)[2] - at(field, 93, 52)[2];
    expect(transitionWidth).toBeGreaterThan(0);
    expect(transitionWidth).toBeLessThan(8);
    expect(at(field, 120, 52)).toEqual([0, 0, 0, 0]);
  });

  it('fans inland where a channel blocks the shoreward side', () => {
    const field = createGridFocus(coast, width, height, sites, point, undefined, 0, geometryPreset)!;
    expect(at(field, 77, 52)[2]).toBeGreaterThan(1);
    expect(at(field, 77, 52)[2]).toBeLessThan(-at(field, 61, 52)[2]);
    expect(at(field, 83, 52)[2]).toBeLessThan(0.5);
    expect(at(field, 87, 52)).toEqual([0, 0, 0, 0]);
  });

  it('lets pinch, reach and falloff change separate parts of the compression', () => {
    const make = (overrides: Partial<typeof DEFAULT_CARD_PINCH>) =>
      createGridFocus(open, width, height, sites, point, undefined, 0, { ...geometryPreset, ...overrides })!;
    const normal = make({}), off = make({ pinch: 0 }), broad = make({ reach: 150 }), steep = make({ falloff: 100 });
    expect(off.data.every(value => value === 0)).toBe(true);
    expect(broad.radius).toBeCloseTo(normal.radius * 1.5);
    expect(steep.radius).toBe(normal.radius);
    expect(at(broad, 119, 52)[2]).toBeGreaterThan(0);
    expect(at(steep, 89, 52)[2]).toBeLessThan(at(normal, 89, 52)[2]);
    const half = make({ pinch: 50 });
    expect(at(half, 73, 52)[2]).toBeLessThan(at(normal, 73, 52)[2]);
  });

  it('round-trips bounded presets without persisting defaults', () => {
    expect(readCardGrid(new URLSearchParams())).toEqual({ density: 298 });
    expect(readCardPinch(new URLSearchParams())).toEqual({ pinch: 40, reach: 150, falloff: 100 });
    const url = new URLSearchParams('seed=17&cardPinch=999&cardPinchReach=10&cardPinchFalloff=no');
    const settings = readCardPinch(url);
    expect(settings).toEqual({ pinch: 70, reach: 50, falloff: 100 });
    persistCardPinch(url, settings);
    expect(url.toString()).toBe('seed=17&cardPinch=70&cardPinchReach=50');
    persistCardPinch(url, DEFAULT_CARD_PINCH);
    expect(url.toString()).toBe('seed=17');
  });

  it('leads in the center and trails with one outward rebound', () => {
    expect(focusEase(80, 0)).toBeGreaterThan(focusEase(80, 0.6));
    expect(focusEase(280, 0)).toBe(1);
    expect(focusEase(280, 0.6)).toBeGreaterThan(1);
    expect(focusEase(GRID_SETTLE_MS, 0.6)).toBe(1);
  });

  it('redirects from the current displacement rather than the original grid', () => {
    const first = createGridFocus(coast, width, height, sites, point, undefined, 0)!;
    const age = 145;
    const redirect = createGridFocus(coast, width, height, sites, { x: 91.5, y: 52.5 }, first, age)!;
    const [x, y, nextX, nextY] = at(redirect, 63, 52);
    expect(x).toBeCloseTo(at(first, 63, 52)[2] * focusEase(age, 6 / first.radius), 6);
    expect(y).toBe(0);
    expect(nextX).toBe(0);
    expect(nextY).toBe(0);
  });
});

function coast() {
  const width = 240;
  const height = 104;
  const land = mask(width, height, (x, y) =>
    (x >= 6 && x < 112 && y >= 6 && y < 98) ||     // mainland
    (x >= 112 && x < 195 && y >= 47 && y < 57) ||  // attached headland
    (x >= 195 && x < 230 && y === 51) ||           // thin tail
    (x >= 120 && x < 140 && y === 42) ||           // offshore strip near otherwise viable sites
    (x >= 175 && x < 180 && y >= 9 && y < 14) ||   // too-small island with an interior sample
    (x >= 141 && x < 186 && y >= 70 && y < 98));   // viable second island
  return { land, width, height };
}

function checkFootprints({ labels, sites }: Grid, land: Uint8Array, width: number): Uint32Array {
  expect(labels).toBeInstanceOf(Uint16Array);
  expect(labels).toHaveLength(land.length);
  expect(sites.length).toBeLessThanOrEqual(0xffff);
  const areas = new Uint32Array(sites.length + 1);
  let badSamples = 0;
  labels.forEach((label, i) => {
    if (label > sites.length || (label !== 0 && !land[i])) badSamples++;
    areas[label]++;
  });
  expect(badSamples).toBe(0);

  const visited = new Uint8Array(labels.length);
  for (const [j, site] of sites.entries()) {
    const label = j + 1;
    const x = Math.floor(site.x);
    const y = Math.floor(site.y);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThan(width);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThan(land.length / width);
    const anchor = y * width + x;
    expect(labels[anchor]).toBe(label);
    expect(areas[label]).toBeGreaterThanOrEqual(28);
    const queue = [anchor];
    visited[anchor] = 1;
    const visit = (i: number) => {
      if (labels[i] !== label || visited[i]) return;
      visited[i] = 1;
      queue.push(i);
    };
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const i = queue[cursor];
      if (i % width > 0) visit(i - 1);
      if (i % width + 1 < width) visit(i + 1);
      visit(i - width);
      visit(i + width);
    }
    expect(queue).toHaveLength(areas[label]);
  }
  return areas;
}

function checkNearest({ labels, sites }: Grid, width: number): void {
  let mismatches = 0;
  for (let i = 0; i < labels.length; i++) {
    if (!labels[i]) continue;
    const x = i % width + 0.5;
    const y = Math.floor(i / width) + 0.5;
    const site = sites[labels[i] - 1];
    const selected = (site.x - x) ** 2 + (site.y - y) ** 2;
    if (sites.some(other => (other.x - x) ** 2 + (other.y - y) ** 2 < selected - 1e-9)) mismatches++;
  }
  expect(mismatches).toBe(0);
}

describe('Card Placement V2 grid', () => {
  it('reproduces sites and labels by seed without changing the source raster', () => {
    const { land, width, height } = coast();
    const before = land.slice();
    const first = createCardGrid(land, width, height, 17);
    const other = createCardGrid(land, width, height, 18);
    expect(createCardGrid(land, width, height, 17)).toEqual(first);
    expect(other.sites).not.toEqual(first.sites);
    expect(land).toEqual(before);
  });

  it('tucks one small triangular-lattice pocket into the deep mainland', () => {
    const { land, width, height } = coast();
    const { sites } = createCardGrid(land, width, height, 17);
    const [center, ...ring] = sites.filter(site => site.core);
    expect(ring).toHaveLength(6);
    expect(center.x).toBeGreaterThan(30);
    expect(center.x).toBeLessThan(90);
    expect(center.y).toBeGreaterThan(30);
    expect(center.y).toBeLessThan(74);
    const distance = (a: typeof center, b: typeof center) => Math.hypot(a.x - b.x, a.y - b.y);
    const radius = distance(center, ring[0]);
    expect(radius).toBeGreaterThan(12);
    expect(radius).toBeLessThan(24);
    for (const [i, site] of ring.entries()) {
      expect(distance(center, site)).toBeCloseTo(radius, 8);
      expect(distance(site, ring[(i + 1) % ring.length])).toBeCloseTo(radius, 8);
    }
    for (const site of sites.filter(site => !site.core)) expect(distance(center, site)).toBeGreaterThan(radius * 1.15);
  });

  it('keeps nearest-site footprints connected, sizes down the headland, and drops coastal scraps', () => {
    const { land, width, height } = coast();
    const grid = createCardGrid(land, width, height, 902479, { density: 100 });
    const areas = checkFootprints(grid, land, width);
    checkNearest(grid, width);
    const label = (x: number, y: number) => grid.labels[y * width + x];
    const headland = grid.sites.flatMap((s, j) => s.x >= 137 && s.y >= 47 && s.y < 57 ? [areas[j + 1]] : []);
    const mainland = grid.sites.flatMap((s, j) => s.x < 105 ? [areas[j + 1]] : []);
    expect(headland.length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...headland)).toBeLessThan(Math.min(...mainland) * 0.75);
    for (let x = 135; x < 195; x++) expect(label(x, 51)).not.toBe(0);
    for (let x = 216; x < 230; x++) expect(label(x, 51)).toBe(0);
    for (let x = 120; x < 140; x++) expect(label(x, 42)).toBe(0);
    for (let y = 9; y < 14; y++) {
      for (let x = 175; x < 180; x++) expect(label(x, y)).toBe(0);
    }
    for (let y = 70; y < 98; y++) {
      for (let x = 141; x < 186; x++) expect(label(x, y)).toBe(0);
    }
  });

  it('builds convex closed rings with shared seams, bounded overspill, and no islet targets', () => {
    const width = 126, height = 72;
    const land = mask(width, height, (x, y) => (x >= 8 && x < 90 && y >= 7 && y < 61)
      || (x >= 92 && x < 116 && y >= 21 && y < 56));
    const grid = createCardGrid(land, width, height, 17);
    const polygons = createCardPolygons(grid, land, width, height);
    function margin({ x, y }: { x: number; y: number }, polygon: (typeof polygons)[number]) {
      return Math.min(...polygon.map((a, i) => {
        const b = polygon[(i + 1) % polygon.length];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        return length < 1e-8 ? Infinity : ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / length;
      }));
    }
    expect(polygons).toHaveLength(grid.sites.length);
    let sharedEdges = 0;
    for (const [j, polygon] of polygons.entries()) {
      expect(polygon.length).toBeGreaterThanOrEqual(3);
      expect(margin(grid.sites[j], polygon)).toBeGreaterThan(0);
      for (const p of polygon) expect(margin(p, polygon)).toBeGreaterThan(-1e-8);
      for (const [i, a] of polygon.entries()) {
        const b = polygon[(i + 1) % polygon.length];
        if (Math.hypot(a.x - b.x, a.y - b.y) < 1) continue;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (polygons.some((other, k) => k !== j && Math.abs(margin(mid, other)) < 1e-7)) sharedEdges++;
      }
    }
    expect(sharedEdges).toBeGreaterThan(polygons.length);
    let overWater = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const count = polygons.filter(poly => margin({ x: x + 0.5, y: y + 0.5 }, poly) > 1e-8).length;
      expect(count).toBeLessThanOrEqual(1);
      if (x >= 92 || x < 6 || y < 5 || y >= 63) expect(count).toBe(0);
      if (!land[y * width + x]) overWater += count;
    }
    expect(overWater).toBeGreaterThan(100);
  });

  it('keeps both banks of the authored channel while rejecting a similarly sized offshore islet', () => {
    const width = 126, height = 100;
    const land = mask(width, height, (x, y) => y >= 7 && y < 64 &&
      ((x >= 8 && x < 49) || (x >= 63 && x < 100))
      || (x >= 55 && x < 96 && y >= 68 && y < 97));
    const cut = mask(width, height, (x, y) => x >= 49 && x < 63 && y >= 18 && y < 55);
    const unlinked = createCardGrid(land, width, height, 17);
    const joined = createCardGrid(land, width, height, 17, DEFAULT_CARD_GRID, cut);
    expect(unlinked.labels[40 * width + 80]).toBe(0);
    expect(joined.labels[40 * width + 80]).toBeGreaterThan(0);
    expect(joined.labels[40 * width + 24]).toBeGreaterThan(0);
    expect(joined.labels[40 * width + 55]).toBe(0);
    expect(joined.labels[80 * width + 75]).toBe(0);
    expect(joined.mainland.filter(Boolean)).toHaveLength((41 + 37) * 57);
  });

  it('covers a broad density range and ignores the retired URL settings', () => {
    const { land, width, height } = coast();
    const run = (settings: Partial<typeof DEFAULT_CARD_GRID>) =>
      createCardGrid(land, width, height, 17, { ...DEFAULT_CARD_GRID, ...settings });
    const sparse = run({ density: 30 });
    const normal = run({ density: 100 });
    const dense = run({ density: 360 });
    expect(normal.sites.length).toBeGreaterThan(sparse.sites.length * 2);
    expect(dense.sites.length).toBeGreaterThan(normal.sites.length * 2);
    const url = new URLSearchParams('seed=17&coastView=plan&cardDensity=999&cardVariation=broken&cardCoastFit=42');
    expect(readCardGrid(url)).toEqual({ density: 360 });
    persistCardGrid(url, DEFAULT_CARD_GRID);
    expect(url.toString()).toBe('seed=17&coastView=plan');
  });

  it('keeps wide land filled without excessive site count or tiny cells at 500×500', () => {
    const width = 500;
    const height = 500;
    const land = new Uint8Array(width * height).fill(1);
    const grid = createCardGrid(land, width, height, 17, { density: 100 });
    const areas = checkFootprints(grid, land, width);
    expect(areas[0]).toBe(0);
    expect(grid.sites.length).toBeGreaterThan(180);
    expect(grid.sites.length).toBeLessThan(450);
    expect(Math.min(...areas.slice(1))).toBeGreaterThan(150);
    expect(Math.max(...areas.slice(1))).toBeLessThan(1900);
  });

  it('preserves exact nearest-site labels when avoiding a diagonal inland pinhole', () => {
    const width = 238;
    const height = 179;
    const land = mask(width, height, (x, y) => x >= 5 && x < 223 && y >= 6 && y < 171);
    const grid = createCardGrid(land, width, height, 15);
    expect(checkFootprints(grid, land, width)[0]).toBe(land.length - 218 * 165);
    checkNearest(grid, width);
  });

  it('returns no targets for water or land too thin to support any site', () => {
    const width = 36;
    const height = 16;
    const water = new Uint8Array(width * height);
    const sliver = mask(width, height, (_, y) => y === 7 || y === 8);
    for (const land of [water, sliver]) {
      expect(createCardGrid(land, width, height, 17)).toMatchObject({ labels: new Uint16Array(land.length), sites: [] });
    }
  });
});
