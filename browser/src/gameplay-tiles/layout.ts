import { grassTileOrigin, grassTop } from '../components/world-tile-surface';
import { GAMEPLAY_HEXES, type Hex } from '../gameplay/board';

const [back, , , front] = grassTop.corners;
export function tileOrigin(hex: Hex) {
  return grassTileOrigin(hex.col, hex.row);
}

export const grassCells = GAMEPLAY_HEXES.filter(hex => hex.terrain === 'land');
export const islandCells = GAMEPLAY_HEXES.filter(hex => hex.terrain !== 'water');

export function grassVariant({ col, row }: Pick<Hex, 'col' | 'row'>, count: number) {
  const hash = Math.imul(col + 1, 73856093) ^ Math.imul(row + 1, 19349663);
  return (hash >>> 0) % count;
}

export function tileSurfaceCenter(hex: Hex) {
  const { x, y } = tileOrigin(hex);
  return { x: x + back.x, y: y + (back.y + front.y) / 2 };
}
