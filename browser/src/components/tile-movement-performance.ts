import { anticipationWeight, createPerformanceDisplacement, movementHeading,
  type DisplacementPreset, type PerformanceRoot as Root } from './performance-displacement';
import { neutralProportions, sampleProportions, travelProportions, type PerformanceProportions, type Proportions } from './performance-proportions';
import { defaultPerformanceEasing, ease, settlingWeights, type PerformanceEasing } from './performance-easing';

export interface MovementPreset extends DisplacementPreset, PerformanceEasing {
  proportions: PerformanceProportions;
  anticipationMs: number;
  anticipationTilt: number;
  travelMs: number;
  travelPose: 'walking' | 'running';
  blurEnabled: boolean;
  blurIntensity: number;
  followThroughTilt: number;
  settleMs: number;
}

export const defaultMovementPreset: Readonly<MovementPreset> = Object.freeze({
  ...defaultPerformanceEasing,
  anticipationEasing: 'ease-out',
  movementEasing: 'ease-in-out',
  settlingEasing: 'ease-out',
  proportions: travelProportions,
  anticipationMs: 100,
  anticipationTilt: 10,
  pullbackDistance: 0.05,
  travelMs: 250,
  travelPose: 'walking',
  blurEnabled: true,
  blurIntensity: 0.30,
  followThroughTilt: 10,
  settleMs: 100,
  slideDistance: 0,
});

export type MovementPath = {
  start: Root;
  edges: readonly [{ end: Root; projectedHorizontal: number }, ...{ end: Root; projectedHorizontal: number }[]];
};
export type TravelTiming = { model: 'linear' | 'adaptive'; compression: number };
export const distanceCompression = { min: 0.4, max: 1, step: 0.05, initial: 0.8 };
export const adaptiveTravelTiming: Readonly<TravelTiming> = { model: 'adaptive', compression: distanceCompression.initial };
export type MovementTimeline = { anticipationMs: number; travelMs: number; arrivalMs: number; durationMs: number };

type MovementSample = {
  proportions: Proportions;
  root: Root;
  pose: 'idle' | 'walking' | 'running';
  tilt: number;
  mirrored: boolean;
  blur: number;
  stage: 'ready' | 'anticipation' | 'travel' | 'settle' | 'complete';
};

function nonnegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function movementTimeline(preset: MovementPreset, edgeCount = 1, timing?: TravelTiming): MovementTimeline {
  const anticipationMs = nonnegative(preset.anticipationMs);
  const exponent = timing?.model === 'adaptive' ? timing.compression : 1;
  const travelMs = nonnegative(preset.travelMs) * edgeCount ** exponent;
  const arrivalMs = anticipationMs + travelMs;
  return { anticipationMs, travelMs, arrivalMs, durationMs: arrivalMs + nonnegative(preset.settleMs) };
}

export function movementArrival(preset: MovementPreset, edgeCount = 1, timing?: TravelTiming): number {
  return movementTimeline(preset, edgeCount, timing).arrivalMs;
}

export function movementDuration(preset: MovementPreset, edgeCount = 1, timing?: TravelTiming): number {
  return movementTimeline(preset, edgeCount, timing).durationMs;
}

function lean(degrees: number, direction: number, weight: number): number {
  return nonnegative(degrees) * direction * weight || 0;
}

function pathDistance(progress: number, edges: number) {
  // Keep the original one-edge curve. Longer moves ramp only at their ends, with constant speed at every joint.
  if (edges === 1) return progress + 0.35 * (anticipationWeight(progress) - progress);
  const ramp = 0.5;
  const deficit = 0.35 * ramp / 2;
  const total = edges - 2 * deficit;
  const t = progress * edges;
  const integrateRamp = (x: number) => {
    const u = x / ramp;
    return 0.65 * x + 0.35 * ramp * u ** 3 * (1 - 0.5 * u);
  };
  const distance = t < ramp ? integrateRamp(t) : t > edges - ramp
    ? total - integrateRamp(edges - t) : t - deficit;
  return distance / total * edges;
}

export function sampleTileMovement(
  preset: MovementPreset,
  elapsedMs: number,
  source: Root,
  destination: Root,
  projectedHorizontal: number,
): MovementSample {
  const { segment: _segment, segmentProgress: _segmentProgress, ...sample } =
    samplePathMovement(preset, elapsedMs, { start: source, edges: [{ end: destination, projectedHorizontal }] });
  return sample;
}

export function pathDisplacement(preset: MovementPreset, { start, edges }: MovementPath,
    timeline = movementTimeline(preset, edges.length)) {
  const last = edges.length - 1;
  const destination = { ...edges[last].end, z: start.z };
  const departure = movementHeading(start, edges[0].end);
  const arrival = movementHeading(last === 0 ? start : edges[last - 1].end, destination);
  return createPerformanceDisplacement(preset, start, destination, departure, arrival, {
    anticipationMs: timeline.anticipationMs, movementMs: timeline.travelMs, settleMs: timeline.durationMs - timeline.arrivalMs,
  }, Math.hypot(arrival.x, arrival.y) / (edges.length === 1 ? 2 : 3));
}

/** Sample orthogonal, equal-length edges on a flat route. Negative time gives the ready pose. */
export function samplePathMovement(
  preset: MovementPreset, elapsedMs: number, path: MovementPath, timeline = movementTimeline(preset, path.edges.length),
): MovementSample & { segment: number; segmentProgress: number } {
  const { start: source, edges } = path;
  const directionAt = (index: number) => Math.sign(edges[index].projectedHorizontal) || 0;
  const initialDirection = directionAt(0);
  const { anticipationMs: anticipation, travelMs, arrivalMs: arrival, durationMs: complete } = timeline;

  if (elapsedMs < 0 || Number.isNaN(elapsedMs)) {
    return { root: { ...source }, pose: 'idle', tilt: 0, mirrored: initialDirection < 0, blur: 0,
      stage: 'ready', segment: 0, segmentProgress: 0, proportions: neutralProportions };
  }
  const displacement = pathDisplacement(preset, path, timeline);
  if (elapsedMs < anticipation) {
    const weight = ease(preset.anticipationEasing, elapsedMs / anticipation);
    const tilt = lean(preset.anticipationTilt, -initialDirection, weight);
    return { root: displacement.anticipate(weight), pose: 'idle', tilt, mirrored: initialDirection < 0, blur: 0,
      stage: 'anticipation', segment: 0, segmentProgress: 0, proportions: sampleProportions(preset.proportions.anticipation, weight) };
  }
  if (elapsedMs < arrival) {
    const progress = (elapsedMs - anticipation) / travelMs;
    const distance = preset.movementEasing === 'legacy' ? pathDistance(progress, edges.length)
      : ease(preset.movementEasing, progress) * edges.length;
    const segment = Math.min(edges.length - 1, Math.floor(distance));
    const segmentProgress = distance - segment;
    const start = segment === 0 ? source : edges[segment - 1].end;
    const end = edges[segment].end;
    const root = segment === 0 && segmentProgress === 0 ? { ...displacement.takeoff } : {
      x: start.x + (end.x - start.x) * segmentProgress,
      y: start.y + (end.y - start.y) * segmentProgress,
      z: source.z,
    };
    // Keep the offsets away from interior joints so turns retain their original position and speed.
    const window = edges.length === 1 ? 1 : 0.5;
    if (segment === 0 && segmentProgress > 0 && segmentProgress < window && displacement.pullback) {
      const weight = 1 - anticipationWeight(segmentProgress / window);
      root.x += (displacement.takeoff.x - source.x) * weight;
      root.y += (displacement.takeoff.y - source.y) * weight;
    }
    if (segment === edges.length - 1 && segmentProgress > 1 - window && displacement.slide) {
      const weight = anticipationWeight((segmentProgress - (1 - window)) / window);
      root.x += (displacement.touchdown.x - end.x) * weight;
      root.y += (displacement.touchdown.y - end.y) * weight;
    }
    const moved = root.x !== displacement.takeoff.x || root.y !== displacement.takeoff.y;
    const blur = preset.blurEnabled && moved ? Math.min(1, nonnegative(preset.blurIntensity)) : 0;
    return {
      root, pose: preset.travelPose, tilt: 0, mirrored: directionAt(segment) < 0, blur,
      stage: 'travel', segment, segmentProgress,
      proportions: sampleProportions(preset.proportions.movement, 1),
    };
  }

  // The destination is on the source plane; tile movement never lifts the root.
  const segment = edges.length - 1;
  const { x, y } = edges[segment].end;
  const root = { x, y, z: source.z };
  const direction = directionAt(segment), mirrored = direction < 0;
  if (elapsedMs < complete) {
    const progress = (elapsedMs - arrival) / (complete - arrival);
    const { position, visual } = settlingWeights(progress, preset.settlingEasing, preset.reboundStrength);
    const tilt = lean(preset.followThroughTilt, direction, visual);
    return { root: displacement.settle(position), pose: 'idle', tilt, mirrored, blur: 0, stage: 'settle', segment, segmentProgress: 1,
      proportions: sampleProportions(preset.proportions.settle, visual) };
  }
  return { root, pose: 'idle', tilt: 0, mirrored, blur: 0, stage: 'complete', segment, segmentProgress: 1, proportions: neutralProportions };
}
