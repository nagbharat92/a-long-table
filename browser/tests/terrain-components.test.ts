import { describe, expect, it } from 'vitest';
import { carveBaseCoast } from '../src/shape-study/base-coast';
import { planCoastStrait } from '../src/shape-study/coast-strait';
import { lowlands, readLowlandsPresentation, readLowlandsSettings } from '../src/terrain/lowlands';
import { publishLowlands, resolvePublishedLowlands } from '../src/terrain/lowlands-publication';
import { generateIslandLandform } from '../src/world-family/core/island-landform';
import { activeIslandLandTriangles } from '../src/world-family/core/island-layers';

function fixtureStore() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
  };
}

describe('shared Lowlands terrain', () => {
  it('uses the reviewed terrain settings without changing the shipped v1 pin', () => {
    const params = new URLSearchParams();
    expect(lowlands.latest).toBe('v2');
    expect(readLowlandsSettings(params)).toEqual({
      grid: 2, variation: 4, size: 19, seed: 144,
      coverage: 100, lobe: 18, reach: 16, channel: 2, beach: 10,
      relief: 8, heightScale: 24, spread: 75, pixel: 100, mesh: 4,
      taper: 4, ledge: 1, beachWidth: 0,
      shelfWidth: 18, shelfDepth: 2.5, shelfCount: 3, shelfFlow: 65, shelfBreakup: 100,
      reefCoverage: 100, reefGap: 1,
    });
    expect(readLowlandsPresentation(params)).toEqual({ projection: 'oblique', showSeabed: true });

    const pin = new URLSearchParams('lowlandsRevision=v1');
    expect(readLowlandsSettings(pin)).toMatchObject({ relief: 0, mesh: 0, shelfCount: 5 });
    expect(readLowlandsPresentation(pin)).toEqual({ projection: 'plan', showSeabed: false });

    const overrides = new URLSearchParams('coastRelief=3.25&coastView=plan&coastSeabed=0');
    expect(readLowlandsSettings(overrides).relief).toBe(3.25);
    expect(readLowlandsPresentation(overrides)).toEqual({ projection: 'plan', showSeabed: false });
  });

  it.each([902479, 381452, 381454])('preserves the approved foundation for seed %s', seed => {
    const island = generateIslandLandform(seed);
    const coast = carveBaseCoast(island.world);
    expect(lowlands.resolve().generate(seed)).toEqual({
      ...coast,
      triangles: activeIslandLandTriangles(island, { base: true, uplands: false, beaches: false }),
      world: island.world,
      beachCells: island.beach.landSurfaces,
      strait: planCoastStrait({ ...island.world, cells: coast.land }),
    });
  });

  it('keeps drafts local, follows published defaults, and preserves earlier pins', () => {
    const store = fixtureStore();
    const original = resolvePublishedLowlands(store);
    const draft = readLowlandsSettings(new URLSearchParams('coastRelief=9'), original);
    expect(draft.relief).toBe(9);
    expect(resolvePublishedLowlands(store).defaults.relief).toBe(8);
    const first = publishLowlands(store, original.id, draft, false);
    const second = publishLowlands(store, original.id, { ...draft, relief: 10 }, true);
    expect(resolvePublishedLowlands(store)).toMatchObject({ id: second, defaults: { relief: 10 }, windingChannel: true });
    expect(resolvePublishedLowlands(store, first)).toMatchObject({ defaults: { relief: 9 }, windingChannel: false });
    expect(resolvePublishedLowlands(store, original.id)).toMatchObject(original);
    expect(() => resolvePublishedLowlands(fixtureStore(), first)).toThrow('not available');
    expect(() => publishLowlands(store, original.id, { ...draft, relief: 999 }, true)).toThrow('Invalid');
    expect(resolvePublishedLowlands(store).id).toBe(second);
  });

  it('replaces the pre-v2 active default but keeps its published link readable', () => {
    const store = fixtureStore();
    const prefix = 'a-long-table:terrain:lowlands:';
    const id = 'published-8c728933-38f6-456a-8f02-d867ed511f1e';
    const settings = { ...lowlands.resolve('v1').defaults, relief: 3.25 };
    const saved = JSON.stringify({ source: 'v1', settings, windingChannel: true });
    store.setItem(prefix + id, saved);
    store.setItem(prefix + 'latest', id);
    expect(resolvePublishedLowlands(store)).toMatchObject({ id: 'v2', defaults: { relief: 8 }, windingChannel: true });
    expect(resolvePublishedLowlands(store, id)).toMatchObject({ id, source: 'v1', defaults: settings });
    expect(store.getItem(prefix + id)).toBe(saved);
  });
});
