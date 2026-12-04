import { CAMERA_YAW_DEGREES, neighbor, project, SQUARE_SIDE, type Address, type Vertex } from '../geometry-lab/geometry';
import { BLOCK_BEVEL } from '../geometry-lab/modular-terrain';
import type { Point } from './definition';

export type GridSize = 3 | 6;
export type CharacterCount = 1 | 2 | 3;
export type Slot = 0 | 1 | 2;
export type LabMode = 'registration' | 'world' | 'lighting' | 'performance';
export type LabSettings = {
  mode: LabMode;
  grid: GridSize;
  count: CharacterCount;
  spacing: number;
  depthOffset: number;
  neighbouringFormations: boolean;
  tiles: Record<GridSize, Address>;
  mirrors: Partial<Record<Slot, boolean>>;
  shadows: boolean;
  formationGuides: boolean;
  registrationGuides: boolean;
};

export const depthOffsetRange = { min: -0.5, max: 0.75, step: 0.05, initial: 0.35 };
export const defaultLab: LabSettings = {
  mode: 'registration', grid: 6, count: 1, spacing: 0.6, depthOffset: depthOffsetRange.initial,
  neighbouringFormations: false, tiles: { 3: { i: 0, j: 0 }, 6: { i: 0, j: 0 } },
  mirrors: {}, shadows: true, formationGuides: true, registrationGuides: true,
};

export const imageHeightRange = { min: 1, max: 4, step: 0.1, initial: 3 };

// Formation axes are ground-plane directions relative to the fixed camera, not pixels.
const angle = CAMERA_YAW_DEGREES * Math.PI / 180;
const across = { x: Math.cos(angle), y: -Math.sin(angle) };
const toward = { x: Math.sin(angle), y: Math.cos(angle) };
const layouts: Record<CharacterCount, readonly Point[]> = {
  1: [{ x: 0, y: 0 }],
  2: [{ x: -1, y: 0 }, { x: 1, y: 0 }],
  3: [{ x: 0, y: -1 }, { x: -Math.sqrt(3) / 2, y: 0.5 }, { x: Math.sqrt(3) / 2, y: 0.5 }],
};
const usableRadius = SQUARE_SIDE / 2 - BLOCK_BEVEL.top;
export const slots = [0, 1, 2] as const;

export function previewAddresses(selected: Address, includeNeighbours: boolean) {
  return includeNeighbours ? [selected, ...[0, 1, 2, 3].map(edge => neighbor('square', selected, edge))] : [selected];
}

function localRoots(count: CharacterCount, spacing: number) {
  const radius = usableRadius * Math.min(1, Math.max(0, spacing));
  return layouts[count].map(({ x, y }) => ({
    x: radius * (x * across.x + y * toward.x),
    y: radius * (x * across.y + y * toward.y),
  }));
}

function constrainOffset(roots: readonly Point[], requested: number) {
  let { min, max } = depthOffsetRange;
  // Intersect the permitted translation intervals for every root; never clamp individual roots.
  for (const root of roots) {
    for (const axis of ['x', 'y'] as const) {
      if (Math.abs(toward[axis]) < 1e-9) continue;
      const a = (-usableRadius - root[axis]) / toward[axis];
      const b = (usableRadius - root[axis]) / toward[axis];
      min = Math.max(min, Math.min(a, b));
      max = Math.min(max, Math.max(a, b));
    }
  }
  return Math.max(min, Math.min(max, requested));
}

export function effectiveDepthOffset(count: CharacterCount, spacing: number, requested: number) {
  return constrainOffset(localRoots(count, spacing), requested);
}

export function offsetFormationCenter(center: Vertex, offset: number): Vertex {
  return { x: center.x + toward.x * offset, y: center.y + toward.y * offset, z: center.z };
}

export function placeFormation(center: Vertex, count: CharacterCount, spacing: number,
    mirrors: LabSettings['mirrors'], fallbackMirror: boolean, requestedOffset = 0) {
  const roots = localRoots(count, spacing);
  const adjusted = offsetFormationCenter(center, constrainOffset(roots, requestedOffset));
  return roots.map(({ x, y }, index) => {
    const slot = slots[index];
    const root = {
      x: adjusted.x + x,
      y: adjusted.y + y,
      z: adjusted.z,
    };
    return { slot, root, projected: project(root), mirrored: mirrors[slot] ?? fallbackMirror };
  });
}

export type Figurine = ReturnType<typeof placeFormation>[number];

export function backToFront(a: Figurine, b: Figurine): number {
  const delta = a.projected.depth - b.projected.depth;
  return Math.abs(delta) > 1e-9 ? delta : a.slot - b.slot;
}
