import { describe, expect, it } from 'vitest';
import { connectLandform } from '../src/core/landform-connections';
import { LANDFORM_FIXTURE } from '../src/core/landform-study';
import { terrainMaterialOptions, routePositionAt } from '../src/render/landform-materials';
import { rasterLandform, type LandPalette } from '../src/render/landform-study';

const palette: LandPalette = {
  water: [82, 105, 106], top: [182, 198, 147],
  light: [184, 181, 159], middle: [147, 152, 139], dark: [116, 127, 120],
  levels: [[211, 217, 184], [164, 187, 142], [112, 142, 120]],
};

describe('connected terrain material treatment', () => {
  const terrain = connectLandform();

  it.each(['current', 'oblique'] as const)('visibly changes land pixels without moving the connected geometry in %s', projection => {
    const flat = rasterLandform(projection, palette, terrain.masses, { triangles: terrain.triangles });
    const detailed = rasterLandform(projection, palette, terrain.masses, terrainMaterialOptions(terrain, palette));
    let land = 0, changed = 0;
    for (let i = 0; i < flat.levels.length; i++) {
      if (flat.levels[i] < 0) continue;
      land++;
      if (flat.pixels.subarray(i * 4, i * 4 + 3).some((value, channel) => value !== detailed.pixels[i * 4 + channel])) changed++;
    }
    expect(changed / land).toBeGreaterThan(0.30);
    expect(detailed.depth).toEqual(flat.depth);
    expect(detailed.levels).toEqual(flat.levels);
    expect(rasterLandform(projection, palette, terrain.masses, terrainMaterialOptions(terrain, palette)).pixels).toEqual(detailed.pixels);
  });

  it('keeps diagnostic plan tones independent of material treatment', () => {
    const flat = rasterLandform('plan', palette, terrain.masses, { triangles: terrain.triangles });
    const detailed = rasterLandform('plan', palette, terrain.masses, terrainMaterialOptions(terrain, palette));
    expect(detailed.pixels).toEqual(flat.pixels);
    expect(LANDFORM_FIXTURE.map(mass => mass.height)).toEqual([0, 20, 48]);
  });

  it('samples the full route at distance-based speed and rejects invalid playback input', () => {
    expect(routePositionAt(terrain.route, 0)).toEqual(terrain.route[0]);
    const end = routePositionAt(terrain.route, 1);
    const expected = terrain.route[terrain.route.length - 1];
    expect(end.x).toBeCloseTo(expected.x, 8);
    expect(end.y).toBeCloseTo(expected.y, 8);
    expect(end.z).toBe(48);
    expect(routePositionAt(terrain.route, 0.5).z).toBeGreaterThanOrEqual(0);
    for (const progress of [-1, 2, NaN]) expect(() => routePositionAt(terrain.route, progress)).toThrow('progress');
    expect(() => routePositionAt([], 0)).toThrow('at least two');
  });
});
