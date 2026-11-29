import { HEX_BASE_HEIGHT, HEX_RADIUS, HEX_TILE_TYPES, HEX_WIDTH, type Terrain } from '../components/hex-tile';

export { HEX_CORNERS, HEX_WIDTH, type Terrain } from '../components/hex-tile';
export type HexId = `${number},${number}`;

export interface Hex {
  readonly id: HexId;
  readonly col: number;
  readonly row: number;
  readonly q: number;
  readonly r: number;
  readonly x: number;
  readonly y: number;
  readonly terrain: Terrain;
  readonly height: number;
  readonly neighbors: readonly HexId[];
}

// Directions match the six edges in HEX_CORNERS order.
const directions = [[1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1]] as const;

// Sampled from Island Lab seed 902479, then edited to hold the cove,
// distinct beaches and two rises fixed through playtesting.
const layout = [
  '..............',
  '......#.......',
  '.....###......',
  '....####......',
  '....#######...',
  '....###mm#bb..',
  '..######mm##b.',
  '.b##########b.',
  '.b##########b.',
  '.b##mmb#.####.',
  '.b##m#b...###.',
  '.b##m#b....##.',
  '.#####b.......',
  '.#####........',
  '..###.........',
  '..............',
] as const;

export const BOARD_COLUMNS = 14;
export const BOARD_ROWS = 16;
export const BOARD_BASE_HEIGHT = HEX_BASE_HEIGHT;
const terrainByGlyph: Readonly<Record<string, Terrain>> = { '.': 'water', b: 'beach', '#': 'land', m: 'mountain' };
const id = (col: number, row: number): HexId => `${col},${row}`;

function neighborId(q: number, r: number, [dq, dr]: typeof directions[number], padding = 0): HexId | undefined {
  const row = r + dr, col = q + dq + Math.floor(row / 2);
  if (col >= -padding && col < BOARD_COLUMNS + padding && row >= -padding && row < BOARD_ROWS + padding) return id(col, row);
}

function makeHex(col: number, row: number, terrain: Terrain, padding = 0): Hex {
  const q = col - Math.floor(row / 2);
  const neighbors = directions.map(direction => neighborId(q, row, direction, padding)).filter(value => value !== undefined);
  return {
    id: id(col, row), col, row, q, r: row,
    x: (q + row / 2) * HEX_WIDTH, y: row * HEX_RADIUS * 1.5,
    terrain, height: HEX_TILE_TYPES[terrain].height, neighbors,
  };
}

function createHexes(): Hex[] {
  if (layout.length !== BOARD_ROWS || layout.some(row => row.length !== BOARD_COLUMNS)) {
    throw new Error('Gameplay layout does not match the grid dimensions.');
  }
  return layout.flatMap((line, row) => [...line].map((glyph, col) => {
    const terrain = terrainByGlyph[glyph];
    if (!terrain) throw new Error(`Unknown terrain at ${id(col, row)}.`);
    return makeHex(col, row, terrain);
  }));
}

export const GAMEPLAY_HEXES: readonly Hex[] = createHexes();
const byId = new Map(GAMEPLAY_HEXES.map(hex => [hex.id, hex]));
export const getHex = (hexId: HexId): Hex | undefined => byId.get(hexId);

const SEA_APRON_PADDING = 2;
export const SEA_APRON: readonly Hex[] = Array.from({ length: BOARD_ROWS + 2 * SEA_APRON_PADDING }, (_, row) =>
  Array.from({ length: BOARD_COLUMNS + 2 * SEA_APRON_PADDING }, (_, col) =>
    [col - SEA_APRON_PADDING, row - SEA_APRON_PADDING] as const)
    .filter(([col, row]) => !getHex(id(col, row)))
    .map(([col, row]) => makeHex(col, row, 'water', SEA_APRON_PADDING))).flat();
const seaById = new Map([...GAMEPLAY_HEXES, ...SEA_APRON].map(hex => [hex.id, hex]));
export const getSeaHex = (hexId: HexId) => seaById.get(hexId);

export function hexAcrossEdge(hex: Hex, edge: number) {
  const direction = directions[edge];
  const neighbor = direction && neighborId(hex.q, hex.r, direction);
  return neighbor === undefined ? undefined : getHex(neighbor);
}

export function hexDistance(a: Hex, b: Hex): number {
  const q = a.q - b.q, r = a.r - b.r;
  return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
}

// Distance here counts edges, not turns. The caller supplies all traversal rules.
export function findHexPath(from: HexId, to: HexId, canTraverse: (next: Hex, previous: Hex) => boolean, includeSeaApron = false) {
  const grid = includeSeaApron ? seaById : byId;
  if (!grid.has(from) || !grid.has(to)) return undefined;
  const previous = new Map<HexId, HexId | undefined>([[from, undefined]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    if (current === to) {
      const hexes: HexId[] = [];
      for (let step: HexId | undefined = to; step !== undefined; step = previous.get(step)) hexes.push(step);
      return { hexes: hexes.reverse(), steps: hexes.length - 1 };
    }
    const hex = grid.get(current)!;
    const neighbors = includeSeaApron ? directions.map(direction => neighborId(hex.q, hex.r, direction, SEA_APRON_PADDING)) : hex.neighbors;
    for (const neighbor of neighbors) {
      if (neighbor === undefined || previous.has(neighbor) || !canTraverse(grid.get(neighbor)!, hex)) continue;
      previous.set(neighbor, current);
      queue.push(neighbor);
    }
  }
  return undefined;
}
