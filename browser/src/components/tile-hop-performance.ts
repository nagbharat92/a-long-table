import { anticipationWeight as smoothstep, createPerformanceDisplacement, movementHeading,
  type DisplacementPreset, type PerformanceRoot as Root } from './performance-displacement';
import { hopProportions, neutralProportions, relaxedHopProportions, sampleProportions,
  type PerformanceProportions, type Proportions } from './performance-proportions';
import { defaultPerformanceEasing, ease, settlingWeights, type PerformanceEasing } from './performance-easing';
import { quadraticLift, sampleVerticalArc, sampleVelocityStretch, type AirborneDeformation, type VerticalMotion } from './performance-ballistics';

type Pose = 'idle' | 'walking' | 'running';
type Stage = 'ready' | 'preparation' | 'anticipation' | 'airborne' | 'settle' | 'recovery' | 'complete';

export type HopPreset = DisplacementPreset & PerformanceEasing & {
  proportions: PerformanceProportions;
  verticalMotion: VerticalMotion;
  airborneDeformation: AirborneDeformation;
  launchStretch: number;
  descentStretch: number;
  preserveAirborneArea: boolean;
  preparationMs: number;
  anticipationMs: number;
  anticipationTilt: number;
  airborneMs: number;
  height: number;
  ascendApex: number;
  descendApex: number;
  airborneTilt: number;
  pose: Pose;
  blurEnabled: boolean;
  blurIntensity: number;
  landingTilt: number;
  settleMs: number;
  recoveryMs: number;
};

export const defaultHopPreset: Readonly<HopPreset> = Object.freeze({
  ...defaultPerformanceEasing,
  anticipationEasing: 'ease-out',
  movementEasing: 'ease-out',
  settlingEasing: 'ease-out',
  verticalMotion: 'ballistic',
  airborneDeformation: 'velocity',
  launchStretch: 0.15,
  descentStretch: 0.15,
  preserveAirborneArea: true,
  proportions: hopProportions,
  preparationMs: 100,
  anticipationMs: 100,
  anticipationTilt: 5,
  pullbackDistance: 0.10,
  airborneMs: 280,
  height: 0.6,
  ascendApex: 0.35,
  descendApex: 0.5,
  airborneTilt: 10,
  pose: 'running',
  blurEnabled: true,
  blurIntensity: 0.20,
  landingTilt: 15,
  settleMs: 100,
  slideDistance: 0,
  recoveryMs: 80,
});

export const defaultDescendHopPreset: Readonly<HopPreset> = Object.freeze({
  ...defaultHopPreset,
  proportions: relaxedHopProportions,
  anticipationMs: 50,
  pullbackDistance: 0.05,
  airborneMs: 240,
  airborneTilt: 5,
  movementEasing: 'ease-in',
});

export const defaultCrossHopPreset: Readonly<HopPreset> = Object.freeze({
  ...defaultHopPreset,
  proportions: relaxedHopProportions,
  anticipationMs: 150,
  anticipationTilt: 10,
  airborneMs: 300,
  height: 1.5,
  ascendApex: 0.5,
  movementEasing: 'ease-in-out',
});

type HopGap = { entry: number; exit: number; z: number };

type HopSample = {
  proportions: Proportions;
  root: Root;
  pose: Pose;
  tilt: number;
  mirrored: boolean;
  blur: number;
  stage: Stage;
  groundZ: number;
  clearance: number;
  progress: number;
};

const edgeMargin = 0.05;
const minApex = 0.01;
const maxApex = 1 - minApex;

function nonnegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function bisect(lower: number, upper: number, moveLower: (mid: number) => boolean): number {
  for (let i = 0; i < 48; i++) {
    const mid = (lower + upper) / 2;
    if (moveLower(mid)) lower = mid;
    else upper = mid;
  }
  return (lower + upper) / 2;
}

function requiredHeight(timeRatio: number, gap: number) {
  const ratio = Math.min(1, timeRatio);
  return (edgeMargin + gap * (1 - ratio) ** 2) / quadraticLift(ratio);
}

function fitArc(height: number, apex: number, enter: number, exit: number, rise: number, drop: number) {
  // The two lobes meet at a zero-slope peak. On either lobe, the smallest
  // height in the clearance interval must be at one of its endpoints.
  const onAscent = (peakAt: number) => requiredHeight(enter / peakAt, rise);
  const onDescent = (peakAt: number) => requiredHeight((1 - exit) / (1 - peakAt), drop);
  const requiredAt = (peakAt: number) => Math.max(onAscent(peakAt), onDescent(peakAt));
  if (requiredAt(apex) <= height) return { apex, height };

  // Moving the peak later costs ascent clearance but buys descent clearance.
  // Balance them to find the lowest possible arc, then keep the peak as
  // close to the authored timing as the available height allows.
  const balanced = bisect(minApex, maxApex, mid => onAscent(mid) < onDescent(mid));
  const effectiveHeight = Math.max(height, requiredAt(balanced));
  const effectiveApex = apex < balanced
    ? bisect(apex, balanced, mid => requiredAt(mid) > effectiveHeight)
    : bisect(balanced, apex, mid => requiredAt(mid) <= effectiveHeight);
  return { apex: effectiveApex, height: Math.max(effectiveHeight, requiredAt(effectiveApex)) };
}

/**
 * One hop between two tile tops. A number describes a shared step boundary;
 * a gap describes the two banks and the lower surface in between. Boundaries
 * are fractions between logical anchors; sampled progress is a fraction between
 * the displaced roots. `point` and the effective `apex` use flight time.
 * The effective `height` is lift above the higher top, and `groundZ` is the
 * surface under the root (it changes at a boundary, not along the arc).
 * Level travel uses the ascending timing.
 *
 * A positive margin is impossible where the clearance envelope overlaps a
 * planted endpoint. On that side, cap the reach at 90% of the distance from
 * the boundary to the endpoint and report the hop as adjusted. Coincident XY
 * anchors can still hop in place, but have no spatial clearance envelope.
 */
export function createTileHop(
  preset: HopPreset, source: Root, destination: Root, projectedHorizontal: number,
  boundary: number | HopGap, footReach = 0.16,
): {
  durationMs: number; landingMs: number; adjusted: boolean; horizontalLimited: boolean; apex: number; height: number;
  point(progress: number): Root;
  sample(elapsedMs: number): HopSample;
} {
  const start = { x: source.x, y: source.y, z: source.z };
  const end = { x: destination.x, y: destination.y, z: destination.z };
  const heading = movementHeading(start, end);
  const { x: dx, y: dy } = heading;
  const distance = Math.hypot(dx, dy), step = end.z - start.z;
  if (![start.x, start.y, start.z, end.x, end.y, end.z, distance, step].every(Number.isFinite)) {
    throw new RangeError('Hop requires finite world roots and displacement.');
  }
  const groundHigh = Math.max(start.z, end.z);
  const requestedApex = step < 0 ? preset.descendApex : preset.ascendApex;
  const fallbackApex = step < 0 ? defaultHopPreset.descendApex : defaultHopPreset.ascendApex;
  const authoredApex = clamp(Number.isFinite(requestedApex) ? requestedApex : fallbackApex, minApex, maxApex);
  const authoredHeight = nonnegative(preset.height);
  const gap = typeof boundary === 'number' ? undefined : { ...boundary };
  if (gap && (!(0 < gap.entry && gap.entry < gap.exit && gap.exit < 1) ||
      !Number.isFinite(gap.z) || gap.z >= Math.min(start.z, end.z) || distance === 0)) {
    throw new RangeError('Hop gap requires two interior banks and a surface below both roots.');
  }
  const edge = typeof boundary === 'number' && boundary > 0 && boundary < 1 ? boundary : 0.5;
  const preparationEnd = nonnegative(preset.preparationMs);
  const anticipationMs = nonnegative(preset.anticipationMs);
  const movementMs = nonnegative(preset.airborneMs);
  const settleMs = nonnegative(preset.settleMs);
  const takeoffMs = preparationEnd + anticipationMs;
  const landingMs = takeoffMs + movementMs;
  const settleEnd = landingMs + settleMs;
  const durationMs = settleEnd + nonnegative(preset.recoveryMs);
  if (!Number.isFinite(durationMs)) throw new RangeError('Hop duration exceeds the numeric range.');
  const lastBoundary = gap?.exit ?? edge;
  // Keep the landing root on the destination surface, even on an unusually short bank.
  const { takeoff, touchdown, anticipate, settle, pullback, slide } = createPerformanceDisplacement(
    preset, start, end, heading, heading, { anticipationMs, movementMs, settleMs }, (1 - lastBoundary) * distance * 0.9);
  const flightDistance = distance ? distance + pullback - slide : 0;
  const toFlightProgress = (progress: number) =>
    distance && (pullback || slide) ? (progress * distance + pullback) / flightDistance : progress;
  const firstBank = toFlightProgress(gap?.entry ?? edge), lastBank = toFlightProgress(lastBoundary);
  const reach = flightDistance > 0 ? nonnegative(footReach) / flightDistance : 0;
  const overlapsStart = reach >= firstBank, overlapsEnd = reach >= 1 - lastBank;
  const enterProgress = overlapsStart ? firstBank * 0.1 : firstBank - reach;
  const exitProgress = overlapsEnd ? 1 - (1 - lastBank) * 0.1 : lastBank + reach;
  const timeAt = (progress: number) => bisect(0, 1, mid => smoothstep(mid) < progress);
  const enter = timeAt(enterProgress), exit = timeAt(exitProgress);
  const { verticalMotion, movementEasing, anticipationEasing, settlingEasing, reboundStrength,
    airborneDeformation, launchStretch, descentStretch, preserveAirborneArea } = preset;
  const rise = groundHigh - start.z, drop = groundHigh - end.z;
  const { apex, height } = distance === 0 && step === 0
    ? { apex: authoredApex, height: authoredHeight }
    : verticalMotion === 'ballistic' ? { apex: authoredApex,
      height: Math.max(authoredHeight, requiredHeight(enter / authoredApex, rise), requiredHeight((1 - exit) / (1 - authoredApex), drop)) }
      : fitArc(authoredHeight, authoredApex, enter, exit, rise, drop);
  const peak = groundHigh + height;
  if (!Number.isFinite(peak)) throw new RangeError('Hop peak exceeds the numeric range.');
  const verticalAt = (t: number) => sampleVerticalArc(start.z, end.z, peak, apex, t, verticalMotion);
  const desiredHorizontal = (t: number) => ease(movementEasing, t);
  let mix = 1;
  if (movementEasing !== 'legacy' && distance > 0) {
    // Blend only as much as needed towards the safe Legacy timing; changing X/Y never refits Z.
    const minZ = groundHigh + edgeMargin - 1e-10;
    const firstSafe = start.z >= minZ ? 0 : bisect(0, apex, t => verticalAt(t).z < minZ);
    const lastSafe = end.z >= minZ ? 1 : bisect(apex, 1, t => verticalAt(t).z >= minZ);
    const early = desiredHorizontal(firstSafe), late = desiredHorizontal(lastSafe);
    if (early > enterProgress) mix = Math.min(mix, (enterProgress - smoothstep(firstSafe)) / (early - smoothstep(firstSafe)));
    if (late < exitProgress) mix = Math.min(mix, (smoothstep(lastSafe) - exitProgress) / (smoothstep(lastSafe) - late));
    mix = clamp(mix, 0, 1);
  }
  const horizontalLimited = mix < 1;
  const flightProgress = (t: number) => horizontalLimited
    ? smoothstep(t) + mix * (desiredHorizontal(t) - smoothstep(t)) : desiredHorizontal(t);
  const adjusted = apex !== requestedApex || height !== preset.height || (typeof boundary === 'number' && edge !== boundary)
    || overlapsStart || overlapsEnd || nonnegative(footReach) !== footReach;

  const direction = Number.isFinite(projectedHorizontal) ? Math.sign(projectedHorizontal) : 0;
  const mirrored = direction < 0;
  const anticipationTilt = nonnegative(preset.anticipationTilt);
  const airborneTilt = nonnegative(preset.airborneTilt);
  const landingTilt = nonnegative(preset.landingTilt);
  const takeoffTilt = takeoffMs > preparationEnd ? -anticipationTilt : 0;
  const pose = preset.pose;
  const initialProportions = { ...preset.proportions.anticipation };
  const airborneProportions = sampleProportions(preset.proportions.movement, 1);
  const landingProportions = { ...preset.proportions.settle };
  const blur = preset.blurEnabled && distance > 0 ? clamp(nonnegative(preset.blurIntensity), 0, 1) : 0;

  function flightPoint(t: number, progress: number, z: number): Root {
    if (t <= 0) return { ...takeoff };
    if (t >= 1) return { ...touchdown };
    return { x: takeoff.x + (touchdown.x - takeoff.x) * progress, y: takeoff.y + (touchdown.y - takeoff.y) * progress, z };
  }

  function point(progress: number): Root {
    const t = Number.isNaN(progress) ? 0 : clamp(progress, 0, 1);
    return flightPoint(t, flightProgress(t), verticalAt(t).z);
  }

  function grounded(stage: Stage, atEnd = false, angle = 0, anchor = atEnd ? end : start, proportions = neutralProportions): HopSample {
    return {
      root: { ...anchor }, pose: 'idle', tilt: direction * angle || 0, mirrored, blur: 0,
      stage, groundZ: anchor.z, clearance: 0, progress: atEnd ? 1 : 0, proportions,
    };
  }

  function sample(elapsedMs: number): HopSample {
    if (elapsedMs < 0 || Number.isNaN(elapsedMs)) return grounded('ready');
    if (elapsedMs < preparationEnd) return grounded('preparation');
    if (elapsedMs < takeoffMs) {
      const t = (elapsedMs - preparationEnd) / (takeoffMs - preparationEnd);
      const weight = ease(anticipationEasing, t);
      return grounded('anticipation', false, -anticipationTilt * weight, anticipate(weight), sampleProportions(initialProportions, weight));
    }
    if (elapsedMs < landingMs) {
      const t = (elapsedMs - takeoffMs) / (landingMs - takeoffMs);
      const progress = flightProgress(t);
      const vertical = verticalAt(t);
      const root = flightPoint(t, progress, vertical.z);
      const groundZ = progress < firstBank ? start.z : gap && progress < lastBank ? gap.z : end.z;
      const turn = smoothstep(Math.min(1, 4 * t));
      const tilt = direction * (takeoffTilt * (1 - turn) + airborneTilt * turn) || 0;
      return { root, pose, tilt, mirrored, blur: t > 0 ? blur : 0, stage: 'airborne',
        groundZ, clearance: root.z - groundZ, progress, proportions: airborneDeformation === 'velocity'
          ? sampleVelocityStretch(vertical.normalizedSpeed, vertical.ascending ? launchStretch : descentStretch, preserveAirborneArea)
          : airborneProportions };
    }
    if (elapsedMs < settleEnd) {
      const t = (elapsedMs - landingMs) / (settleEnd - landingMs);
      const { position, visual } = settlingWeights(t, settlingEasing, reboundStrength);
      return grounded('settle', true, landingTilt * visual, settle(position), sampleProportions(landingProportions, visual));
    }
    return grounded(elapsedMs < durationMs ? 'recovery' : 'complete', true);
  }

  return { durationMs, landingMs, adjusted, horizontalLimited, apex, height, point, sample };
}
