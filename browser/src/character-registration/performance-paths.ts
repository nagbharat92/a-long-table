import type { Address } from '../geometry-lab/geometry';
import type { GridSize } from './formation';

type PathPreset = { label: string; size: GridSize; tiles: readonly [Address, Address, ...Address[]] };

export const performancePaths = {
  single: { label: 'Single tile', size: 3, tiles: [{ i: 0, j: 0 }, { i: 1, j: 0 }] },
  straight: { label: 'Straight path', size: 6, tiles: [{ i: -2, j: 0 }, { i: -1, j: 0 }, { i: 0, j: 0 }, { i: 1, j: 0 }] },
  turn: { label: 'Single turn', size: 6, tiles: [{ i: -2, j: -1 }, { i: -1, j: -1 }, { i: 0, j: -1 }, { i: 0, j: 0 }, { i: 0, j: 1 }] },
  turns: { label: 'Multiple turns', size: 6, tiles: [
    { i: -2, j: -2 }, { i: -1, j: -2 }, { i: -1, j: -1 }, { i: 0, j: -1 }, { i: 0, j: 0 }, { i: 1, j: 0 },
  ] },
} as const satisfies Record<string, PathPreset>;

export type PerformancePath = keyof typeof performancePaths;

export function isPerformancePath(value: string): value is PerformancePath {
  return Object.hasOwn(performancePaths, value);
}
