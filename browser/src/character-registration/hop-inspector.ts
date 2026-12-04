import { defaultCrossHopPreset, defaultDescendHopPreset, defaultHopPreset, type HopPreset } from '../components/tile-hop-performance';
import { displacementLimits } from '../components/performance-displacement';
import { maxAirborneStretch } from '../components/performance-ballistics';
import type { PerformanceEasing } from '../components/performance-easing';
import { restoreProportions, type ProportionPhase, type SavedPerformanceProportions } from '../components/performance-proportions';
import { createLabAccordionSection, createLabToggle } from '../pilot/lab-workspace';
import { measuredSlider } from '../pilot/terrain-lab-view';
import { choices, el } from '../pilot/ui';
import { mountProportions } from './proportions-inspector';
import { easingOptions, mountPerformanceSelect } from './performance-select';

type HopScenario = 'ascend' | 'descend' | 'cross';
type HopPresentation = { guides: boolean; trajectory: boolean; anchor: boolean; shadows: boolean };

export type HopPreferences = HopPresentation & {
  scenario: HopScenario;
  presets: Record<HopScenario, HopPreset>;
  crossPresentation: HopPresentation;
};

type SavedHopPreset = Partial<Omit<HopPreset, 'proportions'>> & { proportions?: SavedPerformanceProportions };
export type SavedHopPreferences = Omit<HopPreferences, 'presets' | 'crossPresentation'> & {
  presets?: Partial<Record<HopScenario, SavedHopPreset>>;
  crossPresentation?: Partial<HopPresentation>;
  preset?: SavedHopPreset;
};

const hopDefaults = { ascend: defaultHopPreset, descend: defaultDescendHopPreset, cross: defaultCrossHopPreset } as const;
const presentationDefaults: Readonly<HopPresentation> = { guides: true, trajectory: true, anchor: false, shadows: true };
export const defaultHopPreferences: HopPreferences = {
  scenario: 'ascend', presets: hopDefaults, ...presentationDefaults, crossPresentation: presentationDefaults,
};

export function restoreHopPreferences(saved?: SavedHopPreferences): HopPreferences {
  const { preset, presets, crossPresentation, ...preferences } = saved ?? {};
  const restore = (scenario: HopScenario) => {
    const legacy = scenario === 'cross' ? undefined : preset;
    const current = presets?.[scenario];
    const savedPreset = legacy || current;
    return { ...hopDefaults[scenario], ...savedPreset && { verticalMotion: 'legacy' as const, airborneDeformation: 'constant' as const },
      ...legacy, ...current,
      proportions: restoreProportions(hopDefaults[scenario].proportions, current?.proportions ?? legacy?.proportions) };
  };
  return {
    ...defaultHopPreferences, ...preferences,
    presets: { ascend: restore('ascend'), descend: restore('descend'), cross: restore('cross') },
    crossPresentation: { ...presentationDefaults, ...crossPresentation },
  };
}

export function hopDirection(scenario: HopScenario, reverse: boolean): HopScenario {
  return reverse && scenario !== 'cross' ? (scenario === 'ascend' ? 'descend' : 'ascend') : scenario;
}

export function hopPresentation(hop: HopPreferences): HopPresentation {
  return hop.scenario === 'cross' ? hop.crossPresentation : hop;
}

export function resetHopPreferences(hop: HopPreferences): HopPreferences {
  return hop.scenario === 'cross'
    ? { ...hop, presets: { ...hop.presets, cross: hopDefaults.cross }, crossPresentation: presentationDefaults }
    : { ...defaultHopPreferences, presets: { ...hopDefaults, cross: hop.presets.cross }, crossPresentation: hop.crossPresentation };
}

export function mountHopInspector(parent: HTMLElement, get: () => HopPreferences, reversed: () => boolean, describe: () => string,
    change: (next: HopPreferences, interactive?: boolean) => void, commit: () => void, signal: AbortSignal) {
  const updates: (() => void)[] = [];
  function group(label: string, open = false) {
    const section = createLabAccordionSection(label, open);
    parent.append(section.element);
    return section.body;
  }
  choice(group('Scenario', true), 'Hop scenario', [
    { value: 'ascend', label: 'Ascend' }, { value: 'descend', label: 'Descend' }, { value: 'cross', label: 'Cross' },
  ] as const, () => get().scenario, value => change({ ...get(), scenario: value }));
  function choice<T extends string>(panel: HTMLElement, label: string, items: readonly { value: T; label: string }[],
      read: () => T, write: (value: T) => void) {
    const control = choices(label, items, read(), write, signal);
    panel.append(control.element);
    updates.push(() => control.set(read()));
    return control;
  }
  const direction = () => hopDirection(get().scenario, reversed());
  const activePreset = () => get().presets[direction()];
  const patch = (preset: Partial<HopPreset>, interactive = false) => {
    const state = get(), key = direction();
    change({ ...state, presets: { ...state.presets, [key]: { ...state.presets[key], ...preset } } }, interactive);
  };
  const ms = (value: number) => `${value} ms`;
  const degrees = (value: number) => `${value}°`;
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const units = (value: number) => `${value.toFixed(2)} u`;
  type Numeric = { [K in keyof HopPreset]: HopPreset[K] extends number ? K : never }[keyof HopPreset];
  function easing(panel: HTMLElement, key: Exclude<keyof PerformanceEasing, 'reboundStrength'>, label = 'Easing') {
    updates.push(mountPerformanceSelect(panel, label, easingOptions, () => activePreset()[key],
      value => patch({ [key]: value }), signal));
  }
  function proportions(panel: HTMLElement, phase: ProportionPhase) {
    const directions = Object.keys(hopDefaults) as HopScenario[];
    const first = hopDefaults.ascend.proportions[phase];
    const sameDefaults = directions.every(scenario => hopDefaults[scenario].proportions[phase] === first);
    for (const scenario of sameDefaults ? ['ascend'] as const : directions) {
      const fields = sameDefaults ? panel : el('div', 'p-section');
      if (!sameDefaults) {
        panel.append(fields);
        updates.push(() => { fields.hidden = direction() !== scenario; });
      }
      updates.push(mountProportions(fields, hopDefaults[scenario].proportions[phase], () => activePreset().proportions[phase],
        (value, interactive) => patch({ proportions: { ...activePreset().proportions, [phase]: value } }, interactive), commit, signal));
    }
  }
  function slider(panel: HTMLElement, label: string, key: Numeric, min: number, max: number, step: number,
      display: (value: number) => string, only?: HopScenario) {
    const directions = Object.keys(hopDefaults) as HopScenario[];
    if (!only && directions.some(scenario => hopDefaults[scenario][key] !== hopDefaults.ascend[key])) {
      for (const scenario of directions) slider(panel, label, key, min, max, step, display, scenario);
      return;
    }
    const control = measuredSlider(label, min, max, step, hopDefaults[only ?? 'ascend'][key], display,
      value => patch({ [key]: value }, true), signal);
    const input = control.field.querySelector('input')!;
    input.addEventListener('change', commit, { signal });
    input.addEventListener('dblclick', commit, { signal });
    updates.push(() => {
      control.field.hidden = !!only && direction() !== only;
      control.set(activePreset()[key]);
      if (key === 'blurIntensity') input.disabled = !activePreset().blurEnabled;
    });
    panel.append(control.field);
  }
  function toggle(panel: HTMLElement, label: string, read: () => boolean, write: (value: boolean) => void) {
    const control = createLabToggle(label, read(), write, signal);
    updates.push(() => { control.input.checked = read(); });
    panel.append(control.element);
  }
  slider(group('Preparation'), 'Preparation duration', 'preparationMs', 0, 400, 1, ms);
  const anticipate = group('Anticipation');
  slider(anticipate, 'Anticipation duration', 'anticipationMs', 0, 400, 1, ms);
  slider(anticipate, 'Anticipation tilt', 'anticipationTilt', 0, 25, 1, degrees);
  slider(anticipate, 'Pullback distance', 'pullbackDistance', 0, displacementLimits.pullback, displacementLimits.step, units);
  easing(anticipate, 'anticipationEasing');
  proportions(anticipate, 'anticipation');
  const air = group('Airborne', true);
  slider(air, 'Airborne duration', 'airborneMs', 100, 800, 1, ms);
  slider(air, 'Hop height', 'height', 0, 1.5, 0.05, units);
  slider(air, 'Apex position', 'ascendApex', 0.15, 0.85, 0.05, percent, 'ascend');
  slider(air, 'Apex position', 'descendApex', 0.15, 0.85, 0.05, percent, 'descend');
  slider(air, 'Apex position', 'ascendApex', 0.15, 0.85, 0.05, percent, 'cross');
  slider(air, 'Airborne tilt', 'airborneTilt', 0, 25, 1, degrees);
  choice(air, 'Airborne pose', [{ value: 'idle', label: 'Idle' }, { value: 'walking', label: 'Walking' },
    { value: 'running', label: 'Running' }] as const, () => activePreset().pose, pose => patch({ pose }));
  toggle(air, 'Enable motion blur', () => activePreset().blurEnabled, blurEnabled => patch({ blurEnabled }));
  slider(air, 'Motion blur intensity', 'blurIntensity', 0, 1, 0.01, percent);
  easing(air, 'movementEasing', 'Horizontal easing');
  updates.push(mountPerformanceSelect(air, 'Vertical motion', [['legacy', 'Legacy'], ['ballistic', 'Ballistic']] as const,
    () => activePreset().verticalMotion, verticalMotion => patch({ verticalMotion }), signal));
  updates.push(mountPerformanceSelect(air, 'Airborne deformation', [['constant', 'Constant'], ['velocity', 'Velocity-driven']] as const,
    () => activePreset().airborneDeformation, airborneDeformation => patch({ airborneDeformation }), signal));
  const constant = el('div', 'p-character-airborne-fields');
  const velocity = el('div', 'p-character-airborne-fields');
  proportions(constant, 'movement');
  slider(velocity, 'Launch stretch', 'launchStretch', 0, maxAirborneStretch, 0.01, percent);
  slider(velocity, 'Descent stretch', 'descentStretch', 0, maxAirborneStretch, 0.01, percent);
  toggle(velocity, 'Preserve apparent area', () => activePreset().preserveAirborneArea, preserveAirborneArea => patch({ preserveAirborneArea }));
  air.append(constant, velocity);
  updates.push(() => {
    constant.hidden = activePreset().airborneDeformation !== 'constant';
    velocity.hidden = !constant.hidden;
  });
  const correction = el('p', 'p-muted p-character-status');
  correction.setAttribute('role', 'status');
  air.append(correction);
  const land = group('Landing');
  slider(land, 'Initial landing tilt', 'landingTilt', 0, 25, 1, degrees);
  slider(land, 'Settling duration', 'settleMs', 0, 400, 1, ms);
  slider(land, 'Slide distance', 'slideDistance', 0, displacementLimits.slide, displacementLimits.step, units);
  easing(land, 'settlingEasing');
  slider(land, 'Rebound strength', 'reboundStrength', 0, 1, 0.01, percent);
  proportions(land, 'settle');
  slider(group('Recovery'), 'Recovery duration', 'recoveryMs', 0, 400, 1, ms);
  const presentation = group('Presentation');
  for (const [label, key] of [['Show spatial guides', 'guides'], ['Show hop trajectory', 'trajectory'],
    ['Show ground anchors', 'anchor'], ['Show shadows', 'shadows']] as const) {
    toggle(presentation, label, () => hopPresentation(get())[key], value => {
      const state = get();
      change(state.scenario === 'cross'
        ? { ...state, crossPresentation: { ...state.crossPresentation, [key]: value } }
        : { ...state, [key]: value });
    });
  }
  const total = el('output');
  total.setAttribute('aria-label', 'Total hop duration');
  const readout = el('div', 'p-lab-field');
  readout.append(el('span', '', 'Total hop duration'), total);
  parent.append(readout);
  return () => {
    updates.forEach(update => update());
    const preset = activePreset();
    correction.textContent = describe();
    total.value = ms(preset.preparationMs + preset.anticipationMs + preset.airborneMs + preset.settleMs + preset.recoveryMs);
  };
}
