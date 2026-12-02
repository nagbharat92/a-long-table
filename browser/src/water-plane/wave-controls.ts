import { button, checkbox, element, slider } from '../shape-study/ui-kit/ui-kit.js';
import { defaultWaves, waveFields, wavesAnimating, type WaveSettings } from './wave-settings';

export function createWaveControls(signal: AbortSignal, change: (next: WaveSettings) => void) {
  let settings = defaultWaves;
  const root = element('div', 'water-plane-controls');
  const show = checkbox('Show waves', { signal, onChange: show => change({ ...settings, show }) });
  const motion = checkbox('Animate waves', {
    signal, onChange: animate => change({ ...settings, motion: animate ? 'animated' : 'still' }),
  });
  const guides = checkbox('Show wave arcs', { signal, onChange: guides => change({ ...settings, guides }) });
  const sliders = waveFields.map(([key, label, , min, max, step]) => ({
    key,
    ...slider(label, { min, max, step, signal,
      format: value => key === 'reach' || key === 'spacing' ? `${value} u` : `${value}%`,
      onInput: value => change({ ...settings, [key]: value }),
    }),
  }));
  const reset = button('Reset waves', { signal, onClick: () => change({ ...defaultWaves }) });
  const actions = element('div', 'ui-group');
  actions.append(reset);
  root.append(show.root, motion.root);
  for (const { key, root: row } of sliders) {
    if (key === 'spacing') root.append(guides.root);
    root.append(row);
  }
  root.append(actions);
  return {
    root,
    set(next: WaveSettings, available: boolean, reduce: boolean, ripples: boolean) {
      settings = next;
      show.input.checked = next.show;
      show.input.disabled = !available;
      motion.input.checked = wavesAnimating(next, reduce);
      motion.input.disabled = !available || !(next.show || ripples);
      guides.input.checked = next.guides;
      for (const { key, input, setValue } of sliders) {
        input.disabled = key === 'spacing' ? !next.guides && (!available || !next.show)
          : key === 'speed' ? motion.input.disabled : !available || !next.show;
        if (key === 'spacing') input.setAttribute('aria-valuetext', `${next.spacing} world units`);
        setValue(next[key]);
      }
    },
  };
}
