export type Proportions = Readonly<{ horizontal: number; vertical: number }>;
export type ProportionTarget = Proportions & { readonly preserveArea: boolean };
export type ProportionPhase = 'anticipation' | 'movement' | 'settle';
export type PerformanceProportions = Readonly<Record<ProportionPhase, ProportionTarget>>;
export type SavedPerformanceProportions = Partial<Record<ProportionPhase, Partial<ProportionTarget>>>;

export const neutralProportions: Proportions = Object.freeze({ horizontal: 1, vertical: 1 });
export const proportionRange = { min: 0.75, max: 1.30, step: 0.01 };
const target = (horizontal: number, vertical: number): ProportionTarget => Object.freeze({ horizontal, vertical, preserveArea: false });
const linkedTarget = (vertical: number): ProportionTarget => Object.freeze({ horizontal: 1 / vertical, vertical, preserveArea: true });
export const travelProportions: PerformanceProportions = Object.freeze({
  anticipation: linkedTarget(0.90),
  movement: linkedTarget(1.02),
  settle: linkedTarget(0.85),
});
export const hopProportions: PerformanceProportions = Object.freeze({
  anticipation: linkedTarget(0.85),
  movement: target(0.95, 1.05),
  settle: linkedTarget(0.80),
});
export const relaxedHopProportions: PerformanceProportions = Object.freeze({
  anticipation: linkedTarget(0.95),
  movement: hopProportions.movement,
  settle: linkedTarget(0.90),
});

export function restoreProportions(defaults: PerformanceProportions, saved?: SavedPerformanceProportions): PerformanceProportions {
  return {
    anticipation: { ...defaults.anticipation, ...saved?.anticipation },
    movement: { ...defaults.movement, ...saved?.movement },
    settle: { ...defaults.settle, ...saved?.settle },
  };
}

export function adjustProportions(target: ProportionTarget, axis: keyof Proportions, value: number): ProportionTarget {
  const { min, max, step } = proportionRange;
  const requested = Math.round(value / step) * step;
  if (!target.preserveArea) return { ...target, [axis]: Math.max(min, Math.min(max, requested)) };
  // Keep the edited axis on the slider grid. Store the other axis at the exact reciprocal.
  const lower = Math.max(min, Math.ceil(1 / max / step) * step);
  const upper = Math.min(max, Math.floor(1 / min / step) * step);
  const scale = Math.max(lower, Math.min(upper, requested));
  const other = axis === 'horizontal' ? 'vertical' : 'horizontal';
  return { ...target, [axis]: scale, [other]: 1 / scale };
}

/** Evaluates one pose beat with the same weight as its other performance effects. */
export function sampleProportions(target: ProportionTarget, weight: number): Proportions {
  if (weight === 0) return neutralProportions;
  if (weight >= 1) return { horizontal: target.horizontal, vertical: target.vertical };
  const horizontal = 1 + (target.horizontal - 1) * weight;
  return {
    horizontal,
    vertical: target.preserveArea ? 1 / horizontal : 1 + (target.vertical - 1) * weight,
  };
}

type Point = { x: number; y: number };
export function placePerformanceSprite(anchor: Point, pivot: Point, unitScale: number,
    mirrored: boolean, tilt: number, proportions = neutralProportions) {
  const down = unitScale * proportions.vertical;
  const across = (mirrored ? -unitScale : unitScale) * proportions.horizontal;
  const cos = Math.cos(tilt), sin = Math.sin(tilt);
  return {
    across, down,
    project(point: Point) {
      const x = (point.x - pivot.x) * across, y = (point.y - pivot.y) * down;
      return { x: anchor.x + x * cos - y * sin, y: anchor.y + x * sin + y * cos };
    },
    unproject(point: Point) {
      const x = point.x - anchor.x, y = point.y - anchor.y;
      return { x: pivot.x + (x * cos + y * sin) / across, y: pivot.y + (y * cos - x * sin) / down };
    },
  };
}
