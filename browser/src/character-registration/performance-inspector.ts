import { adaptiveTravelTiming, defaultMovementPreset, distanceCompression, movementTimeline,
  type MovementPreset, type TravelTiming } from '../components/tile-movement-performance';
import { displacementLimits } from '../components/performance-displacement';
import type { PerformanceEasing } from '../components/performance-easing';
import { restoreProportions, travelProportions, type ProportionPhase, type SavedPerformanceProportions } from '../components/performance-proportions';
import { createLabAccordionSection, createLabField, createLabToggle, labIcon } from '../pilot/lab-workspace';
import { measuredSlider } from '../pilot/terrain-lab-view';
import { action, choices, el } from '../pilot/ui';
import { defaultTable } from './contexts';
import { isPerformancePath, performancePaths, type PerformancePath } from './performance-paths';
import { defaultHopPreferences, mountHopInspector, restoreHopPreferences, type HopPreferences, type SavedHopPreferences } from './hop-inspector';
import { mountProportions } from './proportions-inspector';
import { easingOptions, mountPerformanceSelect } from './performance-select';
import { formatPerformanceConfiguration, performanceConfigurationName } from './performance-configuration';
import { defaultPosePreferences, mountPoseInspector, restorePosePreferences, type PosePreferences, type SavedPosePreferences } from './pose-inspector';

export type PerformancePreferences = {
  preset: MovementPreset;
  mode: 'travel' | 'hop' | 'pose';
  hop: HopPreferences;
  pose: PosePreferences;
  timing: TravelTiming;
  path: PerformancePath;
  speed: 0.25 | 0.5 | 1 | 2;
  loop: boolean;
  reverse: boolean;
  guides: boolean;
  anchor: boolean;
  shadows: boolean;
};

export const defaultPerformancePreferences: PerformancePreferences = {
  preset: { ...defaultMovementPreset },
  mode: 'travel',
  hop: defaultHopPreferences,
  pose: defaultPosePreferences,
  timing: { ...adaptiveTravelTiming },
  path: 'straight',
  speed: 1,
  loop: false,
  reverse: false,
  guides: true,
  anchor: false,
  shadows: true,
};

export type SavedPerformancePreferences = Omit<PerformancePreferences, 'preset' | 'path' | 'timing' | 'mode' | 'hop' | 'pose'> & {
  preset: Partial<Omit<MovementPreset, 'proportions'>> & { followThroughMs?: number; proportions?: SavedPerformanceProportions };
  path?: PerformancePath;
  timing?: TravelTiming;
  mode?: PerformancePreferences['mode'];
  hop?: SavedHopPreferences;
  pose?: SavedPosePreferences;
};

export function restorePerformancePreferences(saved?: SavedPerformancePreferences): PerformancePreferences {
  const { followThroughMs: _obsolete, ...preset } = saved?.preset ?? {};
  return { ...defaultPerformancePreferences, ...saved, timing: saved?.timing ?? { ...adaptiveTravelTiming },
    path: saved?.path && isPerformancePath(saved.path) ? saved.path : defaultPerformancePreferences.path,
    preset: { ...defaultMovementPreset, ...preset, proportions: restoreProportions(travelProportions, preset.proportions) },
    hop: restoreHopPreferences(saved?.hop), pose: restorePosePreferences(saved?.pose) };
}

export function mountPerformanceInspector(
  parent: HTMLElement,
  fixedControls: HTMLElement,
  get: () => PerformancePreferences,
  actions: {
    change(next: PerformancePreferences, interactive?: boolean): void;
    commit(): void;
    play(): void;
    reset(): void;
    defaults(): void;
    canPlay(): boolean;
    playing(): boolean;
    describeHop(): string;
  },
  signal: AbortSignal,
): () => void {
  const syncs: ((state: PerformancePreferences) => void)[] = [];
  const ms = (value: number) => `${Math.round(value)} ms`;
  const degrees = (value: number) => `${value}°`;
  const units = (value: number) => `${value.toFixed(2)} u`;
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const updatePreset = (patch: Partial<MovementPreset>, interactive = false) => {
    const state = get();
    actions.change({ ...state, preset: { ...state.preset, ...patch } }, interactive);
  };

  function toggle(panel: HTMLElement, label: string, read: (state: PerformancePreferences) => boolean, write: (value: boolean) => void) {
    const control = createLabToggle(label, read(get()), write, signal);
    panel.append(control.element);
    syncs.push(state => { control.input.checked = read(state); });
  }

  function preferenceToggle(panel: HTMLElement, label: string, key: 'guides' | 'anchor' | 'shadows') {
    toggle(panel, label, state => state[key], value => actions.change({ ...get(), [key]: value }));
  }

  function slider(
    panel: HTMLElement, label: string, key: { [K in keyof MovementPreset]: MovementPreset[K] extends number ? K : never }[keyof MovementPreset],
    min: number, max: number, step: number, format: (value: number) => string, disabled?: (state: PerformancePreferences) => boolean,
  ) {
    const control = measuredSlider(label, min, max, step, defaultMovementPreset[key], format,
      value => updatePreset({ [key]: value }, true), signal);
    const input = control.field.querySelector('input')!;
    const commit = () => actions.commit();
    input.addEventListener('change', commit, { signal });
    input.addEventListener('dblclick', commit, { signal });
    panel.append(control.field);
    syncs.push(state => {
      control.set(state.preset[key]);
      input.disabled = disabled?.(state) ?? false;
    });
  }

  function proportions(panel: HTMLElement, phase: ProportionPhase) {
    syncs.push(mountProportions(panel, travelProportions[phase], () => get().preset.proportions[phase],
      (value, interactive) => updatePreset({ proportions: { ...get().preset.proportions, [phase]: value } }, interactive),
      actions.commit, signal));
  }

  function easing(panel: HTMLElement, key: Exclude<keyof PerformanceEasing, 'reboundStrength'>) {
    syncs.push(mountPerformanceSelect(panel, 'Easing', easingOptions, () => get().preset[key],
      value => updatePreset({ [key]: value }), signal));
  }

  const playback = el('div', 'p-character-playback');
  const row = el('div', 'p-character-playback-row');
  const play = action('Play', () => actions.play(), signal, 'p-character-play');
  play.setAttribute('aria-label', 'Play movement');
  play.prepend(labIcon('M7 4.5v11l9-5.5z'));
  function iconButton(label: string, icon: string, run: () => void) {
    const button = action('', run, signal);
    button.title = label;
    button.setAttribute('aria-label', label);
    button.append(labIcon(icon));
    return button;
  }
  function playbackToggle(label: string, icon: string, key: 'loop' | 'reverse') {
    const button = iconButton(label, icon, () => actions.change({ ...get(), [key]: !get()[key] }));
    syncs.push(state => button.setAttribute('aria-pressed', String(state[key])));
    return button;
  }
  row.append(play,
    iconButton('Reset', 'M4 8a6 6 0 1 1 .2 4.7M4 3v5h5', actions.reset),
    playbackToggle('Loop playback', 'M4 7h12m-3-3 3 3-3 3M16 13H4m3-3-3 3 3 3', 'loop'),
    playbackToggle('Reverse direction', 'M16.5 10h-13m5-5-5 5 5 5', 'reverse'));
  syncs.push(() => { play.disabled = !actions.canPlay() || actions.playing(); });
  const speed = choices<PerformancePreferences['speed']>('Playback speed', [
    { value: 0.25, label: '0.25×' }, { value: 0.5, label: '0.5×' },
    { value: 1, label: '1×' }, { value: 2, label: '2×' },
  ], get().speed, value => actions.change({ ...get(), speed: value }), signal);
  playback.append(row, speed.element);
  const mode = choices<PerformancePreferences['mode']>('Performance mode', [
    { value: 'travel', label: 'Travel' }, { value: 'hop', label: 'Hop' }, { value: 'pose', label: 'Pose' },
  ], get().mode, value => actions.change({ ...get(), mode: value }), signal);
  playback.append(mode.element);
  fixedControls.append(playback);
  syncs.push(state => speed.set(state.speed));

  const path = createLabAccordionSection('Path', true);
  const pathSelect = el('select');
  for (const [id, route] of Object.entries(performancePaths)) {
    pathSelect.add(new Option(route.label, id));
  }
  pathSelect.addEventListener('change', () => {
    const id = pathSelect.value;
    if (isPerformancePath(id)) actions.change({ ...get(), path: id });
  }, { signal });
  path.body.append(createLabField('Path preset', pathSelect));
  syncs.push(state => { pathSelect.value = state.path; });

  const anticipation = createLabAccordionSection('Anticipation');
  slider(anticipation.body, 'Anticipation duration', 'anticipationMs', 0, 200, 1, ms);
  slider(anticipation.body, 'Anticipation tilt', 'anticipationTilt', 0, 15, 1, degrees);
  slider(anticipation.body, 'Pullback distance', 'pullbackDistance', 0, displacementLimits.pullback, displacementLimits.step, units);
  easing(anticipation.body, 'anticipationEasing');
  proportions(anticipation.body, 'anticipation');

  const travel = createLabAccordionSection('Travel', true);
  const timingLabel = el('span', 'p-muted', 'Timing model');
  const timing = choices<TravelTiming['model']>('Timing model', [
    { value: 'linear', label: 'Linear' }, { value: 'adaptive', label: 'Adaptive' },
  ], get().timing.model, model => actions.change({ ...get(), timing: { ...get().timing, model } }), signal);
  travel.body.append(timingLabel, timing.element);
  slider(travel.body, 'Base tile duration', 'travelMs', 50, 600, 1, value => `${ms(value)} / tile`);
  const { min, max, step, initial } = distanceCompression;
  const compression = measuredSlider('Distance compression', min, max, step, initial, value => value.toFixed(2),
    value => actions.change({ ...get(), timing: { ...get().timing, compression: value } }, true), signal);
  const compressionInput = compression.field.querySelector('input')!;
  for (const event of ['change', 'dblclick']) compressionInput.addEventListener(event, actions.commit, { signal });
  travel.body.append(compression.field);
  syncs.push(state => {
    timing.set(state.timing.model);
    compression.field.hidden = state.timing.model !== 'adaptive';
    compression.set(state.timing.compression);
  });
  const pose = choices<MovementPreset['travelPose']>('Travel pose', [
    { value: 'walking', label: 'Walking' }, { value: 'running', label: 'Running' },
  ], get().preset.travelPose, travelPose => updatePreset({ travelPose }), signal);
  travel.body.append(pose.element);
  syncs.push(state => pose.set(state.preset.travelPose));
  toggle(travel.body, 'Enable motion blur', state => state.preset.blurEnabled, blurEnabled => updatePreset({ blurEnabled }));
  slider(travel.body, 'Motion blur intensity', 'blurIntensity', 0, 1, 0.01,
    percent, state => !state.preset.blurEnabled);
  easing(travel.body, 'movementEasing');
  proportions(travel.body, 'movement');

  const followThrough = createLabAccordionSection('Follow-through');
  slider(followThrough.body, 'Initial tilt', 'followThroughTilt', 0, 15, 1, degrees);
  slider(followThrough.body, 'Settling duration', 'settleMs', 0, 300, 1, ms);
  slider(followThrough.body, 'Slide distance', 'slideDistance', 0, displacementLimits.slide, displacementLimits.step, units);
  easing(followThrough.body, 'settlingEasing');
  slider(followThrough.body, 'Rebound strength', 'reboundStrength', 0, 1, 0.01, percent);
  proportions(followThrough.body, 'settle');

  const presentation = createLabAccordionSection('Presentation');
  preferenceToggle(presentation.body, 'Show source/destination guides', 'guides');
  preferenceToggle(presentation.body, 'Show ground anchor', 'anchor');
  preferenceToggle(presentation.body, 'Show shadows', 'shadows');

  const summary = el('div', 'p-section');
  summary.setAttribute('role', 'group');
  summary.setAttribute('aria-label', 'Performance summary');
  function readout(label: string) {
    const name = el('span', '', label);
    const field = el('div', 'p-lab-field');
    const value = el('output');
    value.setAttribute('aria-label', label);
    field.append(name, value);
    summary.append(field);
    return value;
  }
  const length = readout('Path length'), travelTime = readout('Travel duration');
  const speedReadout = readout('Average travel speed'), total = readout('Total performance duration');
  syncs.push(state => {
    const edges = performancePaths[state.path].tiles.length - 1;
    const timeline = movementTimeline(state.preset, edges, state.timing);
    length.value = `${edges} ${edges === 1 ? 'tile' : 'tiles'}`;
    travelTime.value = ms(timeline.travelMs);
    speedReadout.value = timeline.travelMs > 0 ? `${(edges * defaultTable.tileWidth * 1000 / timeline.travelMs).toFixed(2)} u/s` : '—';
    total.value = ms(timeline.durationMs);
  });
  const travelGroups = [path.element, anticipation.element, travel.element, followThrough.element, presentation.element, summary];
  const hopGroups = el('div', 'p-character-hop-properties');
  const syncHop = mountHopInspector(hopGroups, () => get().hop, () => get().reverse, actions.describeHop,
    (hop, interactive) => actions.change({ ...get(), hop }, interactive), actions.commit, signal);
  const poseGroups = el('div', 'p-character-hop-properties');
  const syncPose = mountPoseInspector(poseGroups, () => get().pose,
    (pose, interactive) => actions.change({ ...get(), pose }, interactive), actions.commit, signal);
  const copyStatus = el('p', 'p-muted p-character-status');
  copyStatus.setAttribute('role', 'status');
  const copyText = el('textarea');
  copyText.readOnly = true;
  copyText.rows = 6;
  copyText.setAttribute('aria-label', 'Performance configuration');
  const manualCopy = el('div', 'p-section');
  manualCopy.hidden = true;
  manualCopy.append(copyText);
  let lastState: PerformancePreferences | undefined;
  const copy = action('', async () => {
    const state = get();
    const name = performanceConfigurationName(state);
    const text = formatPerformanceConfiguration(state);
    copyStatus.textContent = '';
    manualCopy.hidden = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      if (signal.aborted || get() !== state) return;
      copyStatus.textContent = 'Could not copy automatically. Select and copy the configuration below.';
      copyText.value = text;
      manualCopy.hidden = false;
      copyText.focus();
      copyText.select();
      return;
    }
    if (!signal.aborted && get() === state) copyStatus.textContent = `${name} configuration copied.`;
  }, signal);
  parent.append(...travelGroups, hopGroups, poseGroups, copy, copyStatus, manualCopy, action('Reset to defaults', () => actions.defaults(), signal));

  function sync() {
    const state = get();
    if (lastState !== state) {
      copy.textContent = `Copy ${performanceConfigurationName(state)} configuration`;
      copyStatus.textContent = '';
      manualCopy.hidden = true;
      lastState = state;
    }
    mode.set(state.mode);
    for (const group of travelGroups) group.hidden = state.mode !== 'travel';
    hopGroups.hidden = state.mode !== 'hop';
    poseGroups.hidden = state.mode !== 'pose';
    if (state.mode === 'hop') syncHop();
    if (state.mode === 'pose') syncPose();
    syncs.forEach(update => update(state));
  }
  sync();
  return sync;
}
