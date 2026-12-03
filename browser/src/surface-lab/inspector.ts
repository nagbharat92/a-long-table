import { createLabField, createLabToggle } from '../pilot/lab-workspace';
import { measuredSlider } from '../pilot/terrain-lab-view';
import { action, el, section } from '../pilot/ui';
import { DEFAULT_SURFACE, shuffleColour } from './modulation';
import { noiseDefaults, noiseTypes, shuffleNoise, usesOctaves, type NoiseSettings, type NoiseSpace, type NoiseType } from './noise';

export type Mode = 'uniform' | NoiseSpace;
export type Experiment = { colour: typeof DEFAULT_SURFACE; noise?: NoiseSettings; showMask: boolean };
export const surfaceModes = [
  { value: 'uniform', label: 'Uniform', icon: 'M3 4h14v12H3zM6 8h8M6 12h8' },
  { value: 'tile', label: 'Tile Noise', icon: 'M2.5 2.5h15v15h-15zM10 2.5v15M2.5 10h15M5 6h2M13 14h2M13.5 6h.5M5.5 14h.5' },
  { value: 'world', label: 'World Noise', icon: 'M2.5 2.5h15v15h-15zM2.5 7c5-5 10 5 15 0M2.5 12c5-5 10 5 15 0' },
] as const;
export function defaultExperiment(mode: Mode): Experiment {
  const noise = mode === 'uniform' ? undefined : noiseDefaults(mode);
  return { colour: { ...DEFAULT_SURFACE }, noise, showMask: false };
}

export function mountSurfaceInspector(panel: HTMLElement, mode: Mode, experiment: Experiment,
  change: (interactive?: boolean) => void, signal: AbortSignal) {
  let shuffleCount = 0;
  panel.classList.add('p-surface-inspector');
  const settings = el('div', 'p-surface-settings');
  const actions = el('footer', 'p-surface-actions');
  panel.append(settings, actions);
  const colour = section('Colour modulation');
  const toggle = createLabToggle(mode === 'uniform' ? 'Enable colour modulation' : 'Enable effect', true, checked => {
    experiment.colour.enabled = checked;
    sync();
    change();
  }, signal);
  const help = el('p', 'p-muted', mode === 'uniform'
    ? 'Each slider sets the maximum change in either direction. The seed fixes each tile’s variation.'
    : mode === 'tile' ? 'Each tile has its own signed colour shift. The mask controls how much of that shift appears.'
      : 'The field crosses tile boundaries. Dark areas shift toward negative values, light areas toward positive values.');
  help.id = `surface-${mode}-colour-help`;
  const keys = [
    { key: 'brightness', label: 'Brightness', max: 30, unit: '%' },
    { key: 'saturation', label: 'Saturation', max: 30, unit: '%' },
    { key: 'hue', label: 'Hue', max: 15, unit: '°' },
  ] as const;
  const strengths = keys.map(({ key, label, max, unit }) => {
    const slider = measuredSlider(label, 0, max, 1, experiment.colour[key], value => `±${value}${unit}`, value => {
      experiment.colour[key] = value;
      change(true);
    }, signal);
    const input = slider.field.querySelector('input')!;
    input.setAttribute('aria-describedby', help.id);
    return { key, slider, input };
  });
  colour.append(toggle.element, ...strengths.map(({ slider }) => slider.field), help);
  settings.append(colour);

  const shuffleSeed = action(mode === 'uniform' ? 'Shuffle variation' : 'Shuffle Seed', () => {
    if (experiment.noise) experiment.noise.seed = (experiment.noise.seed + 1) >>> 0;
    else experiment.colour.seed = (experiment.colour.seed + 1) >>> 0;
    change();
  }, signal);
  shuffleSeed.title = 'Choose a different deterministic seed';
  const reset = action('Reset', () => {
    Object.assign(experiment, defaultExperiment(mode));
    shuffleCount = 0;
    sync();
    change();
  }, signal);
  reset.title = 'Restore this experiment’s default settings and seed';
  let syncNoise: (() => void) | undefined;
  if (mode !== 'uniform' && experiment.noise) {
    const noise = section('Noise');
    const type = el('select');
    type.setAttribute('aria-label', 'Noise type');
    for (const [value, label] of Object.entries(noiseTypes)) {
      const option = el('option', '', label);
      option.value = value;
      type.append(option);
    }
    type.addEventListener('change', () => {
      experiment.noise!.type = type.value as NoiseType;
      sync();
      change();
    }, { signal });
    const specs = [
      { key: 'frequency', label: 'Frequency', min: .02, max: 6, step: .01, format: (v: number) => `${v.toFixed(2)} / unit` },
      { key: 'octaves', label: 'Octaves', min: 1, max: 6, step: 1, format: String },
      { key: 'contrast', label: 'Contrast', min: .25, max: 8, step: .05, format: (v: number) => `${v.toFixed(2)}×` },
      { key: 'bias', label: 'Coverage bias', min: -.5, max: .5, step: .01, format: (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}` },
      { key: 'warp', label: 'Warp strength', min: 0, max: 2, step: .05, format: (v: number) => `${v.toFixed(2)}×` },
    ] as const;
    const sliders = specs.map(({ key, label, min, max, step, format }) => {
      const slider = measuredSlider(label, min, max, step, experiment.noise![key], format, value => {
        experiment.noise![key] = value;
        change(true);
      }, signal);
      return { key, slider, input: slider.field.querySelector('input')! };
    });
    sliders.find(({ key }) => key === 'frequency')!.input.title = 'Noise frequency per world unit. Higher values make smaller patches.';
    sliders.find(({ key }) => key === 'bias')!.input.title = 'Shifts mask values lighter or darker; not a percentage of surface area.';
    const invert = createLabToggle('Invert mask', false, value => { experiment.noise!.invert = value; change(); }, signal);
    const show = createLabToggle('Show mask', false, value => { experiment.showMask = value; change(); }, signal);
    const shuffle = action('Shuffle Noise', () => {
      const settings = experiment.noise!;
      experiment.noise = shuffleNoise(settings, (settings.seed + ++shuffleCount) | 0);
      sync();
      change();
    }, signal);
    const shuffleAll = action('Shuffle All', () => {
      const settings = experiment.noise!;
      const seed = (settings.seed + 1) >>> 0;
      experiment.noise = shuffleNoise({ ...settings, seed }, (seed + ++shuffleCount) | 0);
      experiment.colour = shuffleColour(experiment.colour, seed);
      sync();
      change();
    }, signal);
    shuffleAll.title = 'Shuffle the seed, noise settings and colour strengths in this tab';
    const row = el('div', 'p-lab-control-row');
    row.append(shuffleSeed, shuffle);
    noise.append(createLabField('Noise type', type), ...sliders.map(({ slider }) => slider.field),
      invert.element, show.element);
    settings.append(noise);
    actions.append(row, shuffleAll, reset);
    syncNoise = () => {
      const state = experiment.noise!;
      const inactive = !experiment.colour.enabled;
      type.value = state.type;
      type.disabled = inactive;
      for (const { key, slider, input } of sliders) {
        slider.set(state[key]);
        const hidden = key === 'octaves' && !usesOctaves(state.type) || key === 'warp' && state.type !== 'warp';
        slider.field.hidden = hidden;
        input.disabled = hidden || inactive;
      }
      invert.input.checked = state.invert;
      show.input.checked = experiment.showMask;
      invert.input.disabled = show.input.disabled = shuffle.disabled = shuffleAll.disabled = inactive;
    };
  } else actions.append(shuffleSeed, reset);
  function sync() {
    toggle.input.checked = experiment.colour.enabled;
    for (const { key, slider, input } of strengths) {
      slider.set(experiment.colour[key]);
      input.disabled = !experiment.colour.enabled;
    }
    shuffleSeed.disabled = !experiment.colour.enabled;
    syncNoise?.();
  }
  sync();
}
