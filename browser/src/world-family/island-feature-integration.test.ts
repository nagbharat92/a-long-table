import { describe, expect, it } from 'vitest';
import { generateIslandLandform } from './core/island-landform';
import { createIslandEnvironment } from './render/island-environment';
import { DEFAULT_SUN } from './render/island-sun';

describe('integrated island feature set', () => {
  it('keeps gullies, roads, circular commons and cloud lighting independent in the combined scene', () => {
    const island = generateIslandLandform(902479), before = structuredClone(island);
    const settings = { ...DEFAULT_SUN, mapSize: 512 as const, shadowStrength: 0 };
    const environment = createIslandEnvironment(island, settings, undefined, { mainRoad: true, clouds: true });
    const road = environment.surface.mainRoad!;
    expect(road.status, road.message).toBe('ready');
    expect(road.routes).toHaveLength(road.beaches);
    expect(island.ascents.every(ascent => ascent.kind === 'gully')).toBe(true);
    const center = road.commons!.center;
    expect(road.commons!.radius).toBe(12);
    expect(road.coverage(center.x, center.y)).toBe(1);
    const top = island.triangles.find(triangle => triangle.plane === 'top' && triangle.level === 0
      && !triangle.submerged && triangle.vertices.every(point => point.z === 0))!;
    const point = { ...center, z: 0 };
    const sunny = environment.surface.shade(top, point, 1);
    const cloudy = environment.surface.shade(top, point, 0.6);
    expect(cloudy.every((value, i) => value < sunny[i])).toBe(true);
    const viewport = { width: 24, height: 24, origin: { x: 12 - center.x, y: 12 - center.y } };
    const plan = environment.render('plan', viewport).raster.pixels.slice();
    environment.setCloudTime(120);
    environment.setCloudReflections(true);
    expect(environment.render('plan', viewport).raster.pixels).toEqual(plan);
    expect(environment.surface.mainRoad).toBe(road);
    const noRoad = createIslandEnvironment(island, settings, undefined, { clouds: true });
    expect(noRoad.surface.mainRoad).toBeUndefined();
    expect(noRoad.render('plan', viewport).raster.pixels).not.toEqual(plan);
    expect(island).toEqual(before);
  });
});
