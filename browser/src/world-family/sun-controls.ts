import { action, el, section } from '../pilot/ui';
import { DEFAULT_SUN, type SunSettings } from './render/island-sun';

const lightFields = [
  ['azimuth', 'Sun direction', 0, 360, 1],
  ['elevation', 'Sun elevation', 10, 85, 1],
  ['intensity', 'Sun intensity', 0, 2, 0.05],
  ['skyFill', 'Sky fill', 0, 1, 0.05],
  ['warmth', 'Sun warmth', 0, 1, 0.05],
] as const;
const shadowFields = [
  ['shadowStrength', 'Shadow strength', 0, 1, 0.05],
  ['softness', 'Shadow softness', 0, 8, 0.1],
] as const;

export function createSunControls(
  initial: SunSettings, change: (next: SunSettings) => void, signal: AbortSignal,
  options: {
    shadows?: boolean; help?: string;
    uiKit?: {
      slider(label: string, min: number, max: number, step: number, change: (value: number) => void): HTMLLabelElement;
      button(label: string, change: () => void): HTMLButtonElement;
    };
  } = {},
) {
  let settings = initial;
  const element = section(options.shadows ? 'Sun and shadows' : 'Sun');
  const stack = el('div', 'p-world-stack');
  const inputs = new Map<keyof SunSettings, HTMLInputElement | HTMLSelectElement>();
  const readouts = new Map<keyof SunSettings, HTMLOutputElement>();
  for (const [key, label, min, max, step] of options.shadows ? [...lightFields, ...shadowFields] : lightFields) {
    if (options.uiKit) {
      const row = options.uiKit.slider(label, min, max, step, value => change({ ...settings, [key]: value }));
      inputs.set(key, row.querySelector('input')!);
      readouts.set(key, row.querySelector('output')!);
      stack.append(row);
      continue;
    }
    const row = el('label', 'p-slider');
    const heading = el('span', 'p-slider-heading');
    const input = el('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.setAttribute('aria-label', label);
    const readout = el('output');
    inputs.set(key, input);
    readouts.set(key, readout);
    heading.append(el('span', '', label), readout);
    row.append(heading, input);
    input.addEventListener('input', () => change({ ...settings, [key]: input.valueAsNumber }), { signal });
    stack.append(row);
  }
  if (options.shadows) for (const [key, label, choices] of [
    ['shadowMode', 'Shadow mode', [['hard', 'Hard'], ['filtered', 'Filtered'], ['contact', 'Contact hardening']]],
    ['mapSize', 'Shadow quality', [['512', '512'], ['1024', '1024'], ['2048', '2048']]],
  ] as const) {
    const row = el('label', 'p-world-seed', label);
    const input = el('select');
    input.setAttribute('aria-label', label);
    for (const [value, text] of choices) {
      const option = el('option', '', text);
      option.value = value;
      input.append(option);
    }
    inputs.set(key, input);
    input.addEventListener('change', () => change(key === 'mapSize'
      ? { ...settings, mapSize: Number(input.value) as SunSettings['mapSize'] }
      : { ...settings, shadowMode: input.value as SunSettings['shadowMode'] }), { signal });
    row.append(input);
    stack.append(row);
  }
  const resetSun = () => change({ ...DEFAULT_SUN });
  const reset = options.uiKit?.button('Reset sun', resetSun) ?? action('Reset sun', resetSun, signal);
  stack.append(reset);
  if (options.help) stack.append(el('p', 'landform-help', options.help));
  element.append(stack);
  function update(next: SunSettings, disabled = false) {
    settings = next;
    for (const [key, input] of inputs) {
      input.value = String(settings[key]);
      input.disabled = disabled || (key === 'softness' && settings.shadowMode === 'hard');
      const readout = readouts.get(key);
      if (readout) readout.value = `${settings[key]}${key === 'azimuth' || key === 'elevation' || (key === 'softness' && settings.shadowMode === 'contact') ? '°' : ''}`;
    }
    reset.disabled = disabled;
  }
  update(initial);
  return { element, content: stack, update };
}
