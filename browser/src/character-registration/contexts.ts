import { SQUARE_SIDE, type Address, type Vertex } from '../geometry-lab/geometry';
import { BLOCK_BEVEL } from '../geometry-lab/modular-terrain';
import type { Point } from './definition';
import { offsetFormationCenter, type GridSize } from './formation';

export type WorldContext = 'island' | 'table';
export type Population = 'single' | 'adjacent' | 'scattered' | 'dense';
export type TableSettings = {
  grid: GridSize;
  tileWidth: number;
  imageHeight: number;
  worldScale: number;
  offset: Point;
  depthOffset: number;
  pose: string;
  mirrored: boolean;
  population: Population;
  vary: boolean;
  shadows: boolean;
  guides: boolean;
  anchors: boolean;
};

export const tableTileWidth = { min: 1, max: 2.5, step: 0.05, initial: 2 };
export const tableDepthOffset = { min: -0.5, max: 0.7, step: 0.05, initial: 0.35 };
export const defaultTable: TableSettings = {
  grid: 6, tileWidth: tableTileWidth.initial, imageHeight: 3, worldScale: 1, offset: { x: 0, y: 0 },
  depthOffset: tableDepthOffset.initial,
  pose: 'idle', mirrored: false, population: 'single', vary: true, shadows: true, guides: true, anchors: false,
};

export function effectiveTableDepth(width: number, requested: number) {
  const direction = offsetFormationCenter({ x: 0, y: 0, z: 0 }, 1);
  const flatHalfWidth = width * (0.5 - BLOCK_BEVEL.top / SQUARE_SIDE);
  const maxOnRoof = flatHalfWidth / Math.max(Math.abs(direction.x), Math.abs(direction.y));
  return Math.max(tableDepthOffset.min, -maxOnRoof, Math.min(tableDepthOffset.max, maxOnRoof, requested));
}

export function tableCharacterGround(center: Vertex, width: number, requested: number) {
  return offsetFormationCenter(center, effectiveTableDepth(width, requested));
}

export function tableAddresses(size: GridSize, population: Population): Address[] {
  const first = -Math.floor(size / 2), last = first + size - 1;
  const edge = size === 3 ? first : first + 1;
  const opposite = size === 3 ? last : last - 1;
  const presets: Record<Population, readonly (readonly [number, number])[]> = {
    single: [[0, 0]],
    adjacent: [[0, 0], [-1, 0]],
    scattered: [[0, 0], [edge, edge], [last, edge], [first, opposite], [last, last]],
    dense: [[0, 0], [-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]],
  };
  return presets[population].map(([i, j]) => ({ i, j }));
}
