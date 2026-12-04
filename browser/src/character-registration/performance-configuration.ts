import type { ProportionTarget } from '../components/performance-proportions';
import { poseTimeline } from '../components/pose-performance';
import { movementTimeline } from '../components/tile-movement-performance';
import { studyTitle } from '../pilot/title';
import { hopDirection, hopPresentation } from './hop-inspector';
import type { PerformancePreferences } from './performance-inspector';
import { performancePaths } from './performance-paths';
import { easingOptions } from './performance-select';
import { poseName, posePresetLabels } from './pose-inspector';

const ms = (value: number) => `${Math.round(value)} ms`;
const units = (value: number) => `${value.toFixed(2)} u`;
const degrees = (value: number) => `${value}°`;
const percent = (value: number) => `${Math.round(value * 100)}%`;
const onOff = (value: boolean) => value ? 'On' : 'Off';
const title = (value: string) => value[0].toUpperCase() + value.slice(1);
const scale = (value: number) => {
  const display = `${value.toFixed(2)}×`;
  return Math.abs(value - Number(value.toFixed(2))) < 1e-12 ? display : `${display} (exact ${value})`;
};
const proportions = ({ horizontal, vertical, preserveArea }: ProportionTarget) =>
  `${scale(horizontal)} horizontal / ${scale(vertical)} vertical, preserve apparent area ${onOff(preserveArea).toLowerCase()}`;
const easing = (value: PerformancePreferences['preset']['movementEasing']) => easingOptions.find(([key]) => key === value)?.[1] ?? value;

export function performanceConfigurationName(state: PerformancePreferences): string {
  return state.mode === 'travel' ? 'Travel' : state.mode === 'pose' ? posePresetLabels[state.pose.preset]
    : title(hopDirection(state.hop.scenario, state.reverse));
}

export function formatPerformanceConfiguration(state: PerformancePreferences): string {
  const name = performanceConfigurationName(state);
  const lines = [
    `${studyTitle('character-registration')} | ${name}${state.reverse ? ' (Reverse on)' : ''}`,
    `Playback: ${state.speed}×, reverse ${onOff(state.reverse).toLowerCase()}, loop ${onOff(state.loop).toLowerCase()}`,
  ];
  if (state.mode === 'travel') {
    const preset = state.preset;
    const path = performancePaths[state.path];
    const count = path.tiles.length - 1;
    const timeline = movementTimeline(preset, count, state.timing);
    lines.push(
      `Path: ${path.label} (${count} ${count === 1 ? 'tile' : 'tiles'}), ${title(state.timing.model)} timing, distance compression ${state.timing.compression.toFixed(2)}${state.timing.model === 'linear' ? ' (inactive)' : ''}`,
      `Anticipation: ${ms(preset.anticipationMs)}, tilt ${degrees(preset.anticipationTilt)}, pullback ${units(preset.pullbackDistance)}, easing ${easing(preset.anticipationEasing)}, ${proportions(preset.proportions.anticipation)}`,
      `Travel: ${ms(preset.travelMs)} base per tile, ${ms(timeline.travelMs)} for path at 1×, ${title(preset.travelPose)}, motion blur ${onOff(preset.blurEnabled).toLowerCase()} (${percent(preset.blurIntensity)}), easing ${easing(preset.movementEasing)}, ${proportions(preset.proportions.movement)}`,
      `Follow-through: ${ms(preset.settleMs)} settle, initial tilt ${degrees(preset.followThroughTilt)}, slide ${units(preset.slideDistance)}, easing ${easing(preset.settlingEasing)}, rebound ${percent(preset.reboundStrength)}, ${proportions(preset.proportions.settle)}`,
      `Presentation: source/destination guides ${onOff(state.guides).toLowerCase()}, ground anchor ${onOff(state.anchor).toLowerCase()}, shadows ${onOff(state.shadows).toLowerCase()}`,
      `Total at 1×: ${ms(timeline.durationMs)}`,
    );
  } else if (state.mode === 'pose') {
    const { preset: id, presets, source, destination, attention, guides, anchor, shadows } = state.pose;
    const preset = presets[id];
    const usesVelocity = preset.deformation === 'velocity' && preset.popHeight > 0 && preset.transitionMs > 0;
    lines.push(
      `Mode: Stationary Pose. Source: ${poseName(source)}. Destination: ${poseName(destination)}. Attention: ${title(attention)}.`,
      `Anticipation: ${ms(preset.anticipationMs)}, tilt ${degrees(preset.anticipationTilt)}, pullback ${units(preset.pullbackDistance)}, easing ${easing(preset.anticipationEasing)}, ${proportions(preset.proportions.anticipation)}`,
      `Transition: ${ms(preset.transitionMs)}, sprite switch ${percent(preset.switchAt)}, displacement ${units(preset.displacement)}, tilt ${degrees(preset.transitionTilt)}, pop height ${units(preset.popHeight)}, easing ${easing(preset.movementEasing)}`,
      `  Pop deformation: ${preset.deformation === 'velocity' ? 'Velocity-driven' : 'Constant'}${preset.popHeight === 0 || !preset.transitionMs ? ' (inactive)' : ''}`,
      `  Constant${usesVelocity ? ' (inactive)' : ''}: ${proportions(preset.proportions.movement)}`,
      `  Velocity-driven${usesVelocity ? '' : ' (inactive)'}: launch stretch ${percent(preset.launchStretch)}, descent stretch ${percent(preset.descentStretch)}, preserve apparent area ${onOff(preset.preservePopArea).toLowerCase()}`,
      `Follow-through: ${ms(preset.settleMs)} settle, initial tilt ${degrees(preset.followThroughTilt)}, easing ${easing(preset.settlingEasing)}, rebound ${percent(preset.reboundStrength)}, ${proportions(preset.proportions.settle)}`,
      `Presentation: spatial guides ${onOff(guides).toLowerCase()}, ground anchor ${onOff(anchor).toLowerCase()}, shadows ${onOff(shadows).toLowerCase()}`,
      `Total at 1×: ${ms(poseTimeline(preset).durationMs)}`,
    );
  } else {
    const direction = hopDirection(state.hop.scenario, state.reverse);
    const preset = state.hop.presets[direction];
    const view = hopPresentation(state.hop);
    const apex = direction === 'descend' ? preset.descendApex : preset.ascendApex;
    const velocity = preset.airborneDeformation === 'velocity';
    const total = preset.preparationMs + preset.anticipationMs + preset.airborneMs + preset.settleMs + preset.recoveryMs;
    if (direction !== state.hop.scenario) lines.push(`Selected Hop scenario: ${title(state.hop.scenario)}`);
    lines.push(
      `Preparation: ${ms(preset.preparationMs)}`,
      `Anticipation: ${ms(preset.anticipationMs)}, tilt ${degrees(preset.anticipationTilt)}, pullback ${units(preset.pullbackDistance)}, easing ${easing(preset.anticipationEasing)}, ${proportions(preset.proportions.anticipation)}`,
      `Airborne: ${ms(preset.airborneMs)}, height ${units(preset.height)}, apex ${percent(apex)}, ${title(preset.pose)}, tilt ${degrees(preset.airborneTilt)}, motion blur ${onOff(preset.blurEnabled).toLowerCase()} (${percent(preset.blurIntensity)})`,
      `  Horizontal easing: ${easing(preset.movementEasing)}. Vertical motion: ${title(preset.verticalMotion)}.`,
      `  Deformation: ${velocity ? 'Velocity-driven' : 'Constant'}`,
      `  Constant${velocity ? ' (inactive)' : ''}: ${proportions(preset.proportions.movement)}`,
      `  Velocity-driven${velocity ? '' : ' (inactive)'}: launch stretch ${percent(preset.launchStretch)}, descent stretch ${percent(preset.descentStretch)}, preserve apparent area ${onOff(preset.preserveAirborneArea).toLowerCase()}`,
      `Landing: ${ms(preset.settleMs)} settle, initial tilt ${degrees(preset.landingTilt)}, slide ${units(preset.slideDistance)}, easing ${easing(preset.settlingEasing)}, rebound ${percent(preset.reboundStrength)}, ${proportions(preset.proportions.settle)}`,
      `Recovery: ${ms(preset.recoveryMs)}`,
      `Presentation: spatial guides ${onOff(view.guides).toLowerCase()}, trajectory ${onOff(view.trajectory).toLowerCase()}, ground anchors ${onOff(view.anchor).toLowerCase()}, shadows ${onOff(view.shadows).toLowerCase()}`,
      `Total at 1×: ${ms(total)}`,
    );
  }
  return lines.join('\n');
}
