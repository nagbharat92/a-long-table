import { el, slider } from '../pilot/ui';
import { WATER_HEIGHT_RANGE, type WaterPlaneSettings } from './surface';

type Toggle = 'plane' | 'shadows' | 'reflections' | 'animate';
type Widgets = {
  checkbox: (label: string, checked: boolean) => { root: HTMLElement; input: HTMLInputElement };
  range: (label: string, min: number, max: number, step: number, value: number,
    onInput: (value: number) => void) => HTMLElement;
};

export function createWaterPlaneControls(initial: Readonly<WaterPlaneSettings>, signal: AbortSignal,
  changed: (next: WaterPlaneSettings) => void, widgets?: Widgets) {
  let settings = { ...initial };
  let oblique = true, seabed = true;
  function update(patch: Partial<WaterPlaneSettings>) {
    settings = { ...settings, ...patch };
    sync();
    changed(settings);
  }
  function toggle(field: Toggle, label: string) {
    const control = widgets?.checkbox(label, settings[field]) ?? (() => {
      const input = el('input');
      input.type = 'checkbox';
      input.checked = settings[field];
      const root = el('label', 'landform-checkbox');
      root.append(input, label);
      return { input, root };
    })();
    control.input.addEventListener('change', () => update({ [field]: control.input.checked }), { signal });
    return control;
  }
  const plane = toggle('plane', 'Show water plane');
  const tint = el('input');
  tint.type = 'color';
  tint.value = settings.color;
  tint.addEventListener('input', () => update({ color: tint.value.toUpperCase() }), { signal });
  const tintLabel = el('label', 'water-plane-color');
  tintLabel.append(el('span', '', 'Surface color'), tint);
  const range = (label: string, min: number, max: number, step: number, value: number, onInput: (value: number) => void) =>
    widgets?.range(label, min, max, step, value, onInput) ?? slider(label, min, max, step, value, onInput, signal);
  const { min, max, step } = WATER_HEIGHT_RANGE;
  const height = range('Water height', min, max, step, settings.height, height => update({ height }));
  const opacity = range('Opacity (%)', 0, 100, 1, settings.opacity, opacity => update({ opacity }));
  const reflection = range('Island reflection', 0, 100, 1, settings.islandReflection, islandReflection => update({ islandReflection }));
  const refraction = range('Refraction', 0, 100, 1, settings.refraction, refraction => update({ refraction }));
  const shadows = toggle('shadows', 'Cloud shadows');
  const reflections = toggle('reflections', 'Cloud reflections');
  const animate = toggle('animate', 'Animate clouds');
  function sync() {
    tint.disabled = height.querySelector('input')!.disabled = opacity.querySelector('input')!.disabled = !settings.plane;
    reflections.input.disabled = !settings.plane || settings.opacity === 0;
    for (const [row, value, available] of [[reflection, settings.islandReflection, oblique],
      [refraction, settings.refraction, oblique && seabed && settings.opacity < 100]] as const) {
      const input = row.querySelector('input')!;
      const text = value ? `${value}%` : 'Off';
      input.disabled = reflections.input.disabled || !available;
      input.setAttribute('aria-valuetext', text);
      row.querySelector('output')!.value = text;
    }
    animate.input.disabled = !settings.shadows && (reflections.input.disabled || !settings.reflections);
  }
  sync();
  return {
    water: [plane.root, height, tintLabel, opacity, reflection, refraction],
    clouds: [shadows.root, reflections.root, animate.root],
    setView(isOblique: boolean, showsSeabed: boolean) {
      oblique = isOblique;
      seabed = showsSeabed;
      sync();
    },
  };
}
