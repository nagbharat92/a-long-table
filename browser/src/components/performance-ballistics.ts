import { neutralProportions, type Proportions } from './performance-proportions';

export type VerticalMotion = 'legacy' | 'ballistic';
export type AirborneDeformation = 'constant' | 'velocity';
export const maxAirborneStretch = 0.30;

export function quadraticLift(towardPeak: number): number {
  return towardPeak * (2 - towardPeak);
}

/** t is normalized flight time. Velocity at the common apex is zero on both lobes. */
export function sampleVerticalArc(start: number, end: number, peak: number, apex: number, t: number, mode: VerticalMotion) {
  const ascending = t <= apex;
  const base = ascending ? start : end;
  const span = ascending ? apex : 1 - apex;
  const towardPeak = ascending ? t / span : (1 - t) / span;
  const remaining = 1 - towardPeak;
  const lift = peak - base;
  const weight = quadraticLift(towardPeak);
  const z = t <= 0 ? start : t >= 1 ? end : !Number.isFinite(lift) ? base * (1 - weight) + peak * weight
    : mode === 'legacy' ? base + lift * weight : peak - lift * remaining * remaining;
  return { z, ascending, normalizedSpeed: peak > base ? remaining : 0,
    velocity: remaining && lift ? (ascending ? 2 : -2) * (lift * remaining / span) : 0 };
}

export function airborneStretch(strength: number): number {
  return Number.isFinite(strength) ? Math.min(maxAirborneStretch, Math.max(0, strength)) : 0;
}

export function sampleVelocityStretch(speed: number, strength: number, preserveArea: boolean): Proportions {
  const vertical = 1 + airborneStretch(strength) * Math.max(0, Math.min(1, speed));
  return vertical === 1 ? neutralProportions : { horizontal: preserveArea ? 1 / vertical : 1, vertical };
}
