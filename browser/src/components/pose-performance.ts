import { sampleVerticalArc, sampleVelocityStretch, type AirborneDeformation } from './performance-ballistics';
import type { PerformanceRoot } from './performance-displacement';
import { ease, settlingWeights, type PerformanceEasing } from './performance-easing';
import { neutralProportions, sampleProportions, type PerformanceProportions, type Proportions } from './performance-proportions';

export type PosePreset = PerformanceEasing & {
  anticipationMs: number;
  anticipationTilt: number;
  pullbackDistance: number;
  transitionMs: number;
  switchAt: number;
  displacement: number;
  transitionTilt: number;
  popHeight: number;
  deformation: AirborneDeformation;
  launchStretch: number;
  descentStretch: number;
  preservePopArea: boolean;
  settleMs: number;
  followThroughTilt: number;
  proportions: PerformanceProportions;
};

const linked = (vertical: number) => Object.freeze({ horizontal: 1 / vertical, vertical, preserveArea: true });
const preset = (values: Partial<PosePreset>, anticipation: number, movement: number, settle: number): Readonly<PosePreset> => Object.freeze({
  anticipationMs: 100, anticipationTilt: 5, pullbackDistance: 0,
  transitionMs: 60, switchAt: 0, displacement: 0, transitionTilt: 5, popHeight: 0,
  deformation: 'constant', launchStretch: 0.15, descentStretch: 0.15, preservePopArea: true,
  settleMs: 100, followThroughTilt: 5, reboundStrength: 0,
  anticipationEasing: 'ease-out', movementEasing: 'ease-out', settlingEasing: 'ease-out',
  ...values,
  proportions: Object.freeze({ anticipation: linked(anticipation), movement: linked(movement), settle: linked(settle) }),
});

export const posePresets = Object.freeze({
  snap: preset({ anticipationTilt: 10, pullbackDistance: 0.05, transitionMs: 80, switchAt: 0.10,
    displacement: 0.05, transitionTilt: 10, popHeight: 0.05, settleMs: 120, followThroughTilt: 10 }, 0.90, 1.05, 0.85),
  pop: preset({ transitionMs: 180, popHeight: 0.25, deformation: 'velocity', movementEasing: 'linear' }, 0.85, 1, 0.85),
  recoil: preset({ anticipationMs: 50, transitionMs: 80, displacement: -0.10, transitionTilt: -15, popHeight: 0.05,
    followThroughTilt: -10 }, 0.95, 1.10, 0.90),
  sink: preset({ transitionMs: 120, switchAt: 0.5, movementEasing: 'ease-in-out', settleMs: 180 }, 1, 0.90, 0.85),
  shift: preset({ pullbackDistance: 0.05, switchAt: 0.5, movementEasing: 'ease-in-out' }, 0.95, 1, 0.95),
});
export type PosePresetId = keyof typeof posePresets;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const nonnegative = (value: number) => Number.isFinite(value) ? Math.max(0, value) : 0;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export type PosePerformanceSample = {
  root: PerformanceRoot;
  pose: string;
  stage: 'ready' | 'anticipation' | 'transition' | 'settle' | 'complete';
  tilt: number;
  proportions: Proportions;
  mirrored: boolean;
  blur: 0;
  groundZ: number;
  clearance: number;
  segment: 0;
  segmentProgress: 0;
};

export function poseTimeline(preset: PosePreset) {
  const anticipationMs = nonnegative(preset.anticipationMs);
  const transitionMs = nonnegative(preset.transitionMs);
  const settleMs = nonnegative(preset.settleMs);
  const arrivalMs = anticipationMs + transitionMs;
  return { anticipationMs, transitionMs, settleMs, arrivalMs, durationMs: arrivalMs + settleMs };
}

export function createPosePerformance(preset: PosePreset, anchor: PerformanceRoot, heading: Pick<PerformanceRoot, 'x' | 'y'>,
    projectedHorizontal: number, source: string, destination: string) {
  const { anticipationMs, transitionMs, settleMs, arrivalMs, durationMs } = poseTimeline(preset);
  const length = Math.hypot(heading.x, heading.y);
  const axis = length ? { x: heading.x / length, y: heading.y / length } : { x: 0, y: 0 };
  const direction = Math.sign(projectedHorizontal) || 0;
  const popHeight = transitionMs ? nonnegative(preset.popHeight) : 0;
  const pullback = anticipationMs ? nonnegative(preset.pullbackDistance) : 0;
  const peakOffset = preset.displacement;
  // With no settle beat, bring translation home during transition instead of snapping on completion.
  const lastOffset = settleMs ? peakOffset : 0;
  const switchAt = clamp01(preset.switchAt);
  const anticipationTilt = anticipationMs ? -preset.anticipationTilt : 0;
  const anticipationTarget = sampleProportions(preset.proportions.anticipation, anticipationMs ? 1 : 0);
  const transitionTarget = preset.proportions.movement;
  const velocity = popHeight > 0 && preset.deformation === 'velocity';
  function frame(stage: PosePerformanceSample['stage'], pose: string, shift = 0, lift = 0, tilt = 0,
      proportions = neutralProportions): PosePerformanceSample {
    return {
      root: { x: anchor.x + axis.x * shift, y: anchor.y + axis.y * shift, z: anchor.z + lift },
      pose, stage, tilt: tilt * direction || 0, proportions, mirrored: direction < 0, blur: 0,
      groundZ: anchor.z, clearance: lift, segment: 0, segmentProgress: 0,
    };
  }
  function sample(elapsedMs: number, reverse = false): PosePerformanceSample {
    if (elapsedMs < 0 || Number.isNaN(elapsedMs)) return frame('ready', reverse ? destination : source);
    if (elapsedMs >= durationMs) return frame('complete', reverse ? source : destination);
    if (reverse && elapsedMs === 0) return frame('ready', destination);
    const time = reverse ? durationMs - elapsedMs : elapsedMs;
    if (time < anticipationMs) {
      const weight = ease(preset.anticipationEasing, time / anticipationMs);
      return frame('anticipation', source, -pullback * weight, 0, anticipationTilt * weight,
        sampleProportions(preset.proportions.anticipation, weight));
    }
    if (time < arrivalMs) {
      const t = (time - anticipationMs) / transitionMs;
      const weight = ease(preset.movementEasing, t);
      const arc = sampleVerticalArc(0, 0, popHeight, 0.5, t, 'ballistic');
      const vertical = lerp(anticipationTarget.vertical, transitionTarget.vertical, weight);
      const horizontal = lerp(anticipationTarget.horizontal, transitionTarget.horizontal, weight);
      const shift = settleMs ? lerp(-pullback, lastOffset, weight)
        : weight < 0.5 ? lerp(-pullback, peakOffset, 2 * weight) : lerp(peakOffset, 0, 2 * weight - 1);
      return frame('transition', t < switchAt ? source : destination, shift, arc.z,
        lerp(anticipationTilt, preset.transitionTilt, weight), velocity
          ? sampleVelocityStretch(arc.normalizedSpeed, arc.ascending ? preset.launchStretch : preset.descentStretch, preset.preservePopArea)
          : { horizontal: transitionTarget.preserveArea && (!anticipationMs || preset.proportions.anticipation.preserveArea)
              ? 1 / vertical : horizontal, vertical });
    }
    if (settleMs) {
      const weight = settlingWeights((time - arrivalMs) / settleMs, preset.settlingEasing, preset.reboundStrength);
      return frame('settle', destination, (transitionMs ? lastOffset : -pullback) * weight.position, 0,
        preset.followThroughTilt * weight.visual, sampleProportions(preset.proportions.settle, weight.visual));
    }
    return frame('complete', destination);
  }
  return { anticipationMs, transitionMs, settleMs, arrivalMs, durationMs, sample };
}
