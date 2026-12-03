import { findHexPath, GAMEPLAY_HEXES, SEA_APRON, getHex, getSeaHex, hexDistance, HEX_WIDTH, type Hex, type HexId } from './board';
import { deployRules } from './deploy';

export const boatSpawnTiles = deployRules.spawnTiles.map(id => {
  const tile = SEA_APRON.find(hex => hex.id === id) ?? GAMEPLAY_HEXES.find(hex => hex.id === id);
  if (tile?.terrain !== 'water') throw new Error(`Invalid boat spawn tile: ${id}`);
  return tile;
});
export const sailStart = boatSpawnTiles[0];
export const sailFacing = getHex('7,11')!;

const land = GAMEPLAY_HEXES.filter(hex => hex.terrain !== 'water');
const target = deployRules.card.waterTarget;
const isWater = (hex: Hex) => hex.terrain === target.terrain;
const offshore = [...GAMEPLAY_HEXES, ...SEA_APRON].filter(hex =>
  isWater(hex) && land.every(shore => hexDistance(hex, shore) >= deployRules.card.offshoreDistance));
const offshoreIds = new Set(offshore.map(hex => hex.id));

export function sailRoutes(start: Hex = sailStart) {
  const routes = new Map<HexId, Hex[]>();
  if (!isWater(start)) return routes;
  for (const hex of GAMEPLAY_HEXES) {
    if (!isWater(hex) || !hex.neighbors.some(id => getHex(id)?.terrain === target.adjacentTo)) continue;
    // Keep the offshore buffer when possible. A tight cove may require a coastal approach.
    const path = findHexPath(start.id, hex.id, next => next === hex || offshoreIds.has(next.id), true)
      ?? findHexPath(start.id, hex.id, isWater, true);
    if (path) routes.set(hex.id, path.hexes.map(id => getSeaHex(id)!));
  }
  return routes;
}

type Point = Pick<Hex, 'x' | 'y'>;
const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export function sailCourse(hexes: readonly Hex[]) {
  // For adjoining regular hexes, the midpoint between centers is the shared edge midpoint.
  const crossings = hexes.slice(1).map((hex, i) => mix(hexes[i], hex, 0.5));
  const points: Point[] = [hexes[0], crossings[0]];
  for (let i = 1; i < hexes.length - 1; i++) {
    const [entry, exit] = [crossings[i - 1], crossings[i]];
    const center = hexes[i];
    if (Math.abs((center.x - entry.x) * (exit.y - center.y) - (center.y - entry.y) * (exit.x - center.x)) > 1e-8) {
      // Round the hub inside its hex without moving either edge crossing.
      for (let j = 1; j < 12; j++) {
        const t = j / 12;
        points.push(mix(mix(entry, center, t), mix(center, exit, t), t));
      }
    }
    points.push(exit);
  }
  points.push(hexes.at(-1)!);
  const distances = [0];
  for (let i = 1; i < points.length; i++) {
    distances.push(distances[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  const length = distances.at(-1)!;
  return {
    points,
    crossings,
    duration: 700 + 390 * length / HEX_WIDTH,
    sample(progress: number) {
      const distance = length * progress;
      const i = Math.max(1, distances.findIndex(d => d >= distance));
      const a = points[i - 1], b = points[i];
      const at = mix(a, b, (distance - distances[i - 1]) / (distances[i] - distances[i - 1]));
      return { at, toward: { x: at.x + b.x - a.x, y: at.y + b.y - a.y } };
    },
  };
}

export function sailProgress(time: number): number {
  // Ramp up to a steady glide, then match the same braking curve at arrival.
  const ramp = 0.2;
  if (time < ramp) return time * time / (2 * ramp * (1 - ramp));
  if (time > 1 - ramp) return 1 - sailProgress(1 - time);
  return (time - ramp / 2) / (1 - ramp);
}
