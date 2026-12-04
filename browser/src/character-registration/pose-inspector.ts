import { maxAirborneStretch } from '../components/performance-ballistics';
import { displacementLimits } from '../components/performance-displacement';
import type { PerformanceEasing } from '../components/performance-easing';
import { posePresets, poseTimeline, type PosePreset, type PosePresetId } from '../components/pose-performance';
import { restoreProportions, type ProportionPhase, type SavedPerformanceProportions } from '../components/performance-proportions';
import { createLabAccordionSection, createLabToggle } from '../pilot/lab-workspace';
import { measuredSlider } from '../pilot/terrain-lab-view';
import { el } from '../pilot/ui';
import { characterAsset } from './definition';
import { easingOptions, mountPerformanceSelect } from './performance-select';
import { mountProportions } from './proportions-inspector';

const poses = characterAsset.poses.map(({ id, name }) => [id, name] as const);
const hasPose = (id: string | undefined) => poses.some(([value]) => value === id);
export const poseName = (id: string) => poses.find(([value]) => value === id)?.[1] ?? id;
export const posePresetLabels: Record<PosePresetId, string> = { snap: 'Snap', pop: 'Pop', recoil: 'Recoil', sink: 'Sink', shift: 'Shift' };
const ids = Object.keys(posePresets) as PosePresetId[];
const suggestedTargets: Record<PosePresetId, string> = { snap: 'chop-impact', pop: 'celebrate', recoil: 'alert', sink: 'resting', shift: 'consider' };
export type PosePreferences = {
  preset: PosePresetId;
  presets: Record<PosePresetId, PosePreset>;
  source: string;
  destination: string;
  attention: 'right' | 'left';
  guides: boolean;
  anchor: boolean;
  shadows: boolean;
};
export type SavedPosePreferences = Partial<Omit<PosePreferences, 'presets'>> & {
  presets?: Partial<Record<PosePresetId, Partial<Omit<PosePreset, 'proportions'>> & { proportions?: SavedPerformanceProportions }>>;
};

export function suggestedPoseTarget(preset: PosePresetId): string {
  const target = suggestedTargets[preset];
  return hasPose(target) ? target : characterAsset.masterPose;
}

const suggestedPoseSource = (preset: PosePresetId) =>
  preset === 'snap' && hasPose('chop-windup') ? 'chop-windup' : characterAsset.masterPose;

export const defaultPosePreferences: PosePreferences = {
  preset: 'snap', presets: posePresets, source: suggestedPoseSource('snap'), destination: suggestedPoseTarget('snap'),
  attention: 'right', guides: true, anchor: false, shadows: true,
};

export function restorePosePreferences(saved?: SavedPosePreferences): PosePreferences {
  if (!saved) return defaultPosePreferences;
  const restore = (id: PosePresetId) => {
    const defaults = posePresets[id], patch = saved.presets?.[id];
    return { ...defaults, ...patch, proportions: restoreProportions(defaults.proportions, patch?.proportions) };
  };
  const preset = saved.preset && Object.hasOwn(posePresets, saved.preset) ? saved.preset : defaultPosePreferences.preset;
  return {
    ...defaultPosePreferences, ...saved, preset,
    source: saved.source && hasPose(saved.source) ? saved.source : suggestedPoseSource(preset),
    destination: saved.destination && hasPose(saved.destination) ? saved.destination : suggestedPoseTarget(preset),
    presets: { snap: restore('snap'), pop: restore('pop'), recoil: restore('recoil'), sink: restore('sink'), shift: restore('shift') },
  };
}

export function mountPoseInspector(parent: HTMLElement, read: () => PosePreferences,
    write: (state: PosePreferences, interactive?: boolean) => void, commit: () => void, signal: AbortSignal) {
  const updates: (() => void)[] = [];
  const active = () => read().presets[read().preset];
  const change = (patch: Partial<PosePreset>, interactive = false) => {
    const state = read();
    write({ ...state, presets: { ...state.presets, [state.preset]: { ...active(), ...patch } } }, interactive);
  };
  function group(label: string, open = false) {
    const section = createLabAccordionSection(label, open);
    parent.append(section.element);
    return section.body;
  }
  function select<K extends 'preset' | 'source' | 'destination' | 'attention'>(panel: HTMLElement, label: string, key: K,
      options: readonly (readonly [PosePreferences[K], string])[]) {
    updates.push(mountPerformanceSelect(panel, label, options, () => read()[key], value => write({ ...read(), [key]: value }), signal));
  }
  function easing(panel: HTMLElement, key: Exclude<keyof PerformanceEasing, 'reboundStrength'>) {
    updates.push(mountPerformanceSelect(panel, 'Easing', easingOptions, () => active()[key], value => change({ [key]: value }), signal));
  }
  function editedSlider(panel: HTMLElement, label: string, key: { [K in keyof PosePreset]: PosePreset[K] extends number ? K : never }[keyof PosePreset],
      min: number, max: number, step: number, format: (value: number) => string) {
    const distinct = ids.some(id => posePresets[id][key] !== posePresets.snap[key]);
    for (const id of distinct ? ids : ['snap'] as const) {
      const control = measuredSlider(label, min, max, step, posePresets[id][key], format, value => change({ [key]: value }, true), signal);
      const input = control.field.querySelector('input')!;
      for (const event of ['change', 'dblclick']) input.addEventListener(event, commit, { signal });
      panel.append(control.field);
      updates.push(() => {
        control.field.hidden = distinct && read().preset !== id;
        if (!control.field.hidden) control.set(active()[key]);
      });
    }
  }
  function proportions(panel: HTMLElement, phase: ProportionPhase) {
    for (const id of ids) {
      const fields = el('div', 'p-section');
      panel.append(fields);
      const sync = mountProportions(fields, posePresets[id].proportions[phase], () => active().proportions[phase],
        (value, interactive) => change({ proportions: { ...active().proportions, [phase]: value } }, interactive), commit, signal);
      updates.push(() => { fields.hidden = read().preset !== id; if (!fields.hidden) sync(); });
    }
  }
  function toggle(panel: HTMLElement, label: string, checked: () => boolean, writeValue: (value: boolean) => void) {
    const { element, input } = createLabToggle(label, checked(), writeValue, signal);
    panel.append(element);
    updates.push(() => { input.checked = checked(); });
  }
  const ms = (value: number) => `${value} ms`;
  const degrees = (value: number) => `${value}°`;
  const units = (value: number) => `${value.toFixed(2)} u`;
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const setup = group('Pose setup', true);
  select(setup, 'Performance preset', 'preset', ids.map(id => [id, posePresetLabels[id]]));
  select(setup, 'Source pose', 'source', poses);
  select(setup, 'Destination pose', 'destination', poses);
  select(setup, 'Direction of attention', 'attention', [['right', 'Right'], ['left', 'Left']]);
  const anticipation = group('Anticipation');
  editedSlider(anticipation, 'Anticipation duration', 'anticipationMs', 0, 400, 1, ms);
  editedSlider(anticipation, 'Anticipation tilt', 'anticipationTilt', 0, 25, 1, degrees);
  editedSlider(anticipation, 'Pullback distance', 'pullbackDistance', 0, displacementLimits.pullback, displacementLimits.step, units);
  easing(anticipation, 'anticipationEasing');
  proportions(anticipation, 'anticipation');
  const transition = group('Transition', true);
  editedSlider(transition, 'Transition duration', 'transitionMs', 0, 600, 1, ms);
  editedSlider(transition, 'Sprite-switch timing', 'switchAt', 0, 1, 0.01, percent);
  editedSlider(transition, 'Directional displacement', 'displacement', -0.30, 0.30, 0.01, units);
  editedSlider(transition, 'Transition tilt', 'transitionTilt', -25, 25, 1, degrees);
  editedSlider(transition, 'Pop height', 'popHeight', 0, 0.60, 0.01, units);
  easing(transition, 'movementEasing');
  const popMode = el('div', 'p-section');
  const motionSync = mountPerformanceSelect(popMode, 'Pop deformation', [['constant', 'Constant'], ['velocity', 'Velocity-driven']],
    () => active().deformation, deformation => change({ deformation }), signal);
  transition.append(popMode);
  const constant = el('div', 'p-section'), velocity = el('div', 'p-section');
  proportions(constant, 'movement');
  editedSlider(velocity, 'Launch stretch', 'launchStretch', 0, maxAirborneStretch, 0.01, percent);
  editedSlider(velocity, 'Descent stretch', 'descentStretch', 0, maxAirborneStretch, 0.01, percent);
  toggle(velocity, 'Preserve apparent area', () => active().preservePopArea, preservePopArea => change({ preservePopArea }));
  transition.append(constant, velocity);
  updates.push(() => {
    popMode.hidden = active().popHeight <= 0 || active().transitionMs <= 0;
    motionSync();
    velocity.hidden = popMode.hidden || active().deformation !== 'velocity';
    constant.hidden = !velocity.hidden;
  });
  const settle = group('Follow-through');
  editedSlider(settle, 'Settling duration', 'settleMs', 0, 400, 1, ms);
  editedSlider(settle, 'Initial tilt', 'followThroughTilt', -25, 25, 1, degrees);
  easing(settle, 'settlingEasing');
  editedSlider(settle, 'Rebound strength', 'reboundStrength', 0, 1, 0.01, percent);
  proportions(settle, 'settle');
  const presentation = group('Presentation');
  for (const [label, key] of [['Show spatial guides', 'guides'], ['Show ground anchor', 'anchor'], ['Show shadows', 'shadows']] as const) {
    toggle(presentation, label, () => read()[key], value => write({ ...read(), [key]: value }));
  }
  const total = el('output');
  total.setAttribute('aria-label', 'Total pose duration');
  const field = el('div', 'p-lab-field');
  field.append(el('span', '', 'Total pose duration'), total);
  parent.append(field);
  return () => { updates.forEach(update => update()); total.value = ms(poseTimeline(active()).durationMs); };
}
