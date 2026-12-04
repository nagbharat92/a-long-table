export type PerformanceRoot = { x: number; y: number; z: number };
type Heading = Pick<PerformanceRoot, 'x' | 'y'>;

export type DisplacementPreset = { pullbackDistance: number; slideDistance: number };
export const displacementLimits = { pullback: 0.30, slide: 0.40, step: 0.01 };

export function anticipationWeight(progress: number): number {
  return progress * progress * (3 - 2 * progress);
}

export function settlingWeight(progress: number): number {
  return (1 - progress) ** 3;
}

export function movementHeading(from: Heading, to: Heading): Heading {
  return { x: to.x - from.x, y: to.y - from.y };
}

/** Visual offsets only. A heading supplies the direction; the anchor owns the elevation. */
export function createPerformanceDisplacement(preset: DisplacementPreset,
    source: PerformanceRoot, destination: PerformanceRoot, departure: Heading, arrival: Heading,
    timing: { anticipationMs: number; movementMs: number; settleMs: number }, maxSlide = displacementLimits.slide) {
  const distance = (value: number, max: number, enabled: boolean) =>
    enabled && Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : 0;
  const pullback = distance(preset.pullbackDistance, displacementLimits.pullback, timing.movementMs > 0 && timing.anticipationMs > 0);
  const slide = distance(preset.slideDistance, Math.min(displacementLimits.slide, maxSlide), timing.movementMs > 0 && timing.settleMs > 0);
  const offset = (anchor: PerformanceRoot, heading: Heading, amount: number) => {
    const length = Math.hypot(heading.x, heading.y);
    if (!amount || !Number.isFinite(length) || !length) return { ...anchor };
    return { x: anchor.x - heading.x / length * amount, y: anchor.y - heading.y / length * amount, z: anchor.z };
  };
  return {
    anticipate: (weight: number) => offset(source, departure, pullback * weight),
    settle: (weight: number) => offset(destination, arrival, slide * weight),
    takeoff: offset(source, departure, pullback),
    touchdown: offset(destination, arrival, slide),
    pullback, slide,
  };
}
