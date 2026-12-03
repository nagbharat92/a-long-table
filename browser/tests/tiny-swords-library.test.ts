import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import manifest from '../public/character-lab-art/manifest.json';
import { groupLibrary, libraryArt, libraryCategories, loadPackArt, type LibraryAsset } from '../src/components/pack-catalog';

const directory = new URL('../public/character-lab-art/', import.meta.url);

test('demos can resolve pack artwork directly by stable ID or by family, variant and clip', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(manifest)));
  try {
    const pack = await loadPackArt();
    const tower = pack.select('Buildings', 'Wood Tower', { variant: 'Red', clip: 'Idle' });
    expect(tower.frames?.length).toBeGreaterThan(1);
    expect(pack.get(tower.id)).toBe(tower);
    expect(pack.select('Buildings', 'Wood Tower', { variant: 'Red', clip: 'Destroyed' }))
      .toBe(pack.select('Buildings', 'Wood Tower', { variant: 'Blue', clip: 'Destroyed' }));
    expect(() => pack.select('Buildings', 'Wood Tower', { variant: 'Orange' })).toThrow(/Unknown Tiny Swords variant/);
  } finally { fetchMock.mockRestore(); }
});

test('the CC0 library covers all categories with unique entries and valid atlas coordinates', () => {
  const ids = new Set<string>();
  const files = new Set<string>();
  const categories = new Set<string>();
  for (const asset of manifest.assets) {
    expect(ids.has(asset.id), asset.id).toBe(false);
    ids.add(asset.id);
    files.add(asset.file);
    categories.add(asset.category);
    expect(asset.file).toMatch(/^[a-z0-9-]+\.png$/);
    const png = readFileSync(new URL(asset.file, directory));
    expect(png.subarray(0, 8).toString('hex'), asset.file).toBe('89504e470d0a1a0a');
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    expect(asset.width).toBeGreaterThan(0);
    expect(asset.height).toBeGreaterThan(0);
    if (asset.frames) {
      expect(asset.frames.length).toBeGreaterThan(0);
      for (const frame of asset.frames) {
        expect(frame.x).toBeGreaterThanOrEqual(0);
        expect(frame.y).toBeGreaterThanOrEqual(0);
        expect(frame.x + asset.width).toBeLessThanOrEqual(width);
        expect(frame.y + asset.height).toBeLessThanOrEqual(height);
        expect(frame.duration).toBeGreaterThan(0);
      }
    } else {
      expect([asset.width, asset.height]).toEqual([width, height]);
    }
  }
  expect(categories).toEqual(new Set(['Units', 'Buildings', 'Resources', 'Scenery', 'Terrain', 'Effects', 'UI']));
  expect(files).toEqual(new Set(readdirSync(directory).filter(file => file.endsWith('.png'))));
});

test('grouping keeps every non-unit asset and shares clips without erasing uncolored states', () => {
  const assets = manifest.assets as LibraryAsset[];
  const groups = groupLibrary(assets);
  expect(new Set(groups.keys())).toEqual(new Set(libraryCategories));
  const reachable = [...groups.values()].flatMap(families =>
    families.flatMap(family => family.clips.flatMap(clip => [...clip.art.values()])));
  expect(reachable.filter(asset => asset.category !== 'Units').map(asset => asset.id).sort())
    .toEqual(assets.filter(asset => asset.category !== 'Units').map(asset => asset.id).sort());
  const tower = groups.get('Buildings')!.find(family => family.label === 'Wood Tower')!;
  expect(tower.variants).toEqual(['Blue', 'Red', 'Purple', 'Yellow']);
  const idle = tower.clips.find(clip => clip.label === 'Idle')!;
  const destroyed = tower.clips.find(clip => clip.label === 'Destroyed')!;
  expect(libraryArt(idle, 'Red')?.frames?.length).toBeGreaterThan(1);
  expect(libraryArt(idle, 'Red')).not.toBe(libraryArt(idle, 'Blue'));
  expect(libraryArt(destroyed, 'Red')).toBe(libraryArt(destroyed, 'Blue'));
  expect(groups.get('Character parts')!.map(family => family.label)).toEqual(['Barrel sheet', 'Archer body', 'Archer Bow', 'Arrows']);
});
