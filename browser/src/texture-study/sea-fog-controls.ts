import { button, element, group, setPressed, slider } from '../shape-study/ui-kit/ui-kit.js';
import { seaFogFields, type SeaFogSettings } from './lowlands/sea-fog';

export function createSeaFogControls(initial: SeaFogSettings, change: (next: SeaFogSettings) => void, signal: AbortSignal) {
  let settings = initial;
  const root = element('div', 'sea-fog-controls');
  const modes = group('Fog view');
  const buttons = ([
    ['off', 'Off'], ['reference', 'Pass 1'], ['custom', 'Custom'],
  ] as const).map(([mode, label]) => {
    const control = button(label, { signal, onClick: () => {
      if (settings.mode !== mode) update({ ...settings, mode });
    } });
    modes.append(control);
    return { mode, control };
  });
  const sliders = seaFogFields.map(([key, label]) => ({
    key,
    ...slider(label, {
      min: 0, max: 100, format: value => `${value}%`, signal,
      onInput: value => update({ ...settings, [key]: value }),
    }),
  }));
  root.append(modes, ...sliders.map(control => control.root));
  function set(next: SeaFogSettings) {
    settings = next;
    for (const { mode, control } of buttons) setPressed(control, mode === settings.mode);
    for (const { key, input, setValue } of sliders) {
      input.disabled = settings.mode !== 'custom';
      setValue(settings[key]);
    }
  }
  function update(next: SeaFogSettings) {
    set(next);
    change(next);
  }
  set(initial);
  return { root, set };
}
