import { describe, expect, it } from 'vitest';
import { BOARD_BASE_HEIGHT, BOARD_COLUMNS, BOARD_ROWS, GAMEPLAY_HEXES, HEX_CORNERS, SEA_APRON, findHexPath, getHex, hexAcrossEdge, hexDistance, type Terrain } from '../src/gameplay/board';
import { sailCourse, sailProgress, sailRoutes, sailStart } from '../src/gameplay/sail';
import { deployRules, landingTargets, landPerson, startingCrew } from '../src/gameplay/deploy';

const COVE_WATER = '7,10';
const expectedHeights: Record<Terrain, number> = { water: 0, beach: 0.25, land: 0.5, mountain: 1 };

function patchSizes(terrain: Terrain) {
  const remaining = new Set(GAMEPLAY_HEXES.filter(hex => hex.terrain === terrain).map(hex => hex.id));
  const sizes: number[] = [];
  for (const id of remaining) {
    const queue = [id];
    remaining.delete(id);
    for (const step of queue) {
      for (const neighbor of getHex(step)!.neighbors) {
        if (remaining.delete(neighbor)) queue.push(neighbor);
      }
    }
    sizes.push(queue.length);
  }
  return sizes.sort((a, b) => a - b);
}

describe('fixed gameplay board', () => {
  it('crosses each shared edge at its midpoint and keeps the course offshore until the final approach', () => {
    const land = GAMEPLAY_HEXES.filter(hex => hex.terrain !== 'water');
    const nearShore = [...GAMEPLAY_HEXES, ...SEA_APRON].filter(hex => land.some(shore => hexDistance(shore, hex) <= 1));
    expect(sailStart).toMatchObject({ id: '6,17', terrain: 'water' });
    expect(Math.min(...land.map(hex => hexDistance(sailStart, hex)))).toBe(4);
    expect(sailProgress(0)).toBe(0);
    expect(sailProgress(1)).toBe(1);
    expect(sailProgress(0.01)).toBeLessThan(0.001);
    expect(sailProgress(0.99)).toBeGreaterThan(0.999);
    const routes = [...sailRoutes().values()];
    const squaredDistance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    for (const route of routes) {
      const course = sailCourse(route);
      const target = route.at(-1)!;
      expect(course.points[0]).toBe(sailStart);
      expect(course.points.at(-1)).toBe(target);
      expect(course.crossings).toHaveLength(route.length - 1);
      for (const [i, crossing] of course.crossings.entries()) {
        expect(crossing).toEqual({ x: (route[i].x + route[i + 1].x) / 2, y: (route[i].y + route[i + 1].y) / 2 });
        expect(course.points).toContain(crossing);
      }
      const allowed = target.id === COVE_WATER ? route : route.filter(hex => hex === target || !nearShore.includes(hex));
      for (let i = 0; i <= 200; i++) {
        const { at } = course.sample(sailProgress(i / 200));
        const distanceToWater = Math.min(...allowed.map(hex => squaredDistance(at, hex)));
        const distanceToForbidden = Math.min(...[...GAMEPLAY_HEXES, ...SEA_APRON].map(hex => squaredDistance(at, hex)));
        expect(distanceToWater).toBeLessThanOrEqual(distanceToForbidden + 1e-8);
      }
    }
    expect(sailCourse(routes.reduce((a, b) => a.length > b.length ? a : b)).duration)
      .toBeGreaterThan(sailCourse(routes.reduce((a, b) => a.length < b.length ? a : b)).duration);
  });

  it('only offers reachable beach approaches and plans water-only routes', () => {
    const routes = sailRoutes();
    const land = GAMEPLAY_HEXES.filter(hex => hex.terrain !== 'water');
    expect(routes.size).toBe(16);
    expect(routes.has(COVE_WATER)).toBe(true);
    expect(routes.has(sailStart.id)).toBe(false);
    expect([...routes.values()].some(route => route.some(hex => SEA_APRON.includes(hex)))).toBe(true);
    for (const [target, route] of routes) {
      expect(route[0]).toBe(sailStart);
      expect(route.at(-1)?.id).toBe(target);
      expect(route.at(-1)?.neighbors.some(id => getHex(id)?.terrain === 'beach')).toBe(true);
      expect(route.every((hex, i) => hex.terrain === 'water' && (!i || hexDistance(route[i - 1], hex) === 1))).toBe(true);
      if (target !== COVE_WATER) expect(route.slice(0, -1).every(hex => land.every(shore => hexDistance(hex, shore) >= 2))).toBe(true);
    }
    expect(sailRoutes(getHex('6,10')!).size).toBe(0);
  });

  it('only lands aboard crew on adjacent beaches with room and preserves their next-move allowance', () => {
    const boat = getHex(COVE_WATER)!;
    const crew = startingCrew();
    expect(crew).toEqual([{ id: 'warriors', name: 'Warriors', occupant: 'blue-warriors', sprite: 'warrior', color: 'blue', movement: 1 }]);
    const warrior = crew[0];
    crew.push({ ...warrior, id: 'guest-1' }, { ...warrior, id: 'guest-2' });
    const [beach] = landingTargets(boat, crew);
    expect(landingTargets(boat, crew)).toHaveLength(3);
    expect(beach.remaining).toBe(deployRules.hexCapacity);
    expect(landPerson(boat, crew, warrior.id, getHex('12,8')!)).toBe(false);
    expect(landPerson(boat, crew, warrior.id, getHex('7,11')!)).toBe(false);
    expect(landPerson(boat, crew, warrior.id, beach.hex)).toBe(true);
    expect(landPerson(boat, crew, warrior.id, beach.hex)).toBe(false);
    expect(landingTargets(boat, crew).find(target => target.hex === beach.hex)?.remaining).toBe(2);
    expect(landPerson(boat, crew, 'guest-1', beach.hex)).toBe(true);
    expect(landPerson(boat, crew, 'guest-2', beach.hex)).toBe(true);
    expect(landingTargets(boat, crew).some(target => target.hex === beach.hex)).toBe(false);
    expect(crew.every(person => person.movement === 1)).toBe(true);
    expect(sailRoutes(boat).get(boat.id)).toEqual([boat]);
    expect(sailRoutes(boat).get('13,8')?.at(-1)?.id).toBe('13,8');
  });
  it('has a connected 100-hex island, three separate beaches and two inland rises', () => {
    expect([BOARD_COLUMNS, BOARD_ROWS, GAMEPLAY_HEXES.length]).toEqual([14, 16, 224]);
    expect(patchSizes('beach')).toEqual([4, 5, 5]);
    expect(patchSizes('mountain')).toEqual([4, 4]);
    const dry = GAMEPLAY_HEXES.filter(hex => hex.terrain !== 'water');
    expect(dry).toHaveLength(100);
    expect(dry.every(hex => findHexPath(dry[0].id, hex.id, next => next.terrain !== 'water'))).toBe(true);
    expect(BOARD_BASE_HEIGHT).toBe(expectedHeights.water);
    for (const hex of GAMEPLAY_HEXES) {
      expect(hex.height).toBe(expectedHeights[hex.terrain]);
      const onCoast = hex.neighbors.some(id => getHex(id)?.terrain === 'water');
      if (hex.terrain === 'beach') expect(onCoast).toBe(true);
      if (hex.terrain === 'mountain') expect(onCoast).toBe(false);
    }
    expect(getHex(COVE_WATER)?.terrain).toBe('water');
    expect(getHex(COVE_WATER)?.neighbors.filter(id => getHex(id)?.terrain === 'beach')).toHaveLength(3);
  });


  it('uses the same neighbor grid for geometry and routes, and can measure a detour without defining travel rules', () => {
    for (const hex of GAMEPLAY_HEXES) {
      const across = HEX_CORNERS.map((_, edge) => hexAcrossEdge(hex, edge)).filter(next => next !== undefined);
      expect(across.map(next => next.id)).toEqual(hex.neighbors);
      for (const next of across) {
        expect(next.neighbors).toContain(hex.id);
        expect(hexDistance(hex, next)).toBe(1);
      }
    }
    const from = getHex('6,10')!, to = getHex('3,10')!;
    const direct = findHexPath(from.id, to.id, next => next.terrain !== 'water');
    const around = findHexPath(from.id, to.id, next => next.terrain === 'beach' || next.terrain === 'land');
    expect(direct?.steps).toBe(hexDistance(from, to));
    expect(around?.steps).toBeGreaterThan(direct!.steps);
    expect(around?.hexes).not.toContain('4,10');
    expect(findHexPath(from.id, COVE_WATER, () => false)).toBeUndefined();
  });
});
