import type { BushPhase } from '../core/contracts';
import { element, type ButtonFactory, type Listen } from '../ui/dom';

export function mountForagingControls({
  controls,
  berries,
  playback,
  status,
  seedForm,
  newIsland,
  onSelect,
  onGather,
  onPhase,
  button,
  listen,
}: {
  controls: HTMLElement;
  berries: HTMLElement;
  playback: HTMLElement;
  status: HTMLOutputElement;
  seedForm: HTMLElement;
  newIsland: HTMLElement;
  onSelect: (id: string) => void;
  onGather: () => void;
  onPhase: (phase: BushPhase) => void;
  button: ButtonFactory;
  listen: Listen;
}): { bushSelect: HTMLSelectElement; stateOutput: HTMLOutputElement } {
  const summary = element('div', { class: 'foraging-summary' });
  summary.append(...controls.children, berries);
  controls.append(summary);
  const bushSelect = element('select', { 'aria-label': 'Bush' });
  listen(bushSelect, 'change', () => onSelect(bushSelect.value));
  const actions = element('div', { class: 'stack' });
  actions.append(bushSelect, button('Gather', onGather, { class: 'primary', 'aria-label': 'Gather selected bush' }));
  const states = element('div', { class: 'row bush-states', role: 'group', 'aria-label': 'Set bush state' });
  for (const [phase, label] of [['ripe', 'Ripe'], ['depleted', 'Depleted'], ['growing', 'Growing']] as const) {
    states.append(button(label, () => onPhase(phase)));
  }
  const stateOutput = element('output', {
    class: 'bush-state',
    'aria-label': 'Bush state',
    'aria-live': 'off',
    'data-testid': 'bush-state',
  });
  status.className = 'foraging-feedback';
  status.hidden = true;
  actions.append(states, stateOutput, status);
  const settings = element('details', { class: 'island-settings' });
  const islandControls = element('div', { class: 'stack' });
  islandControls.append(seedForm, newIsland);
  settings.append(element('summary', {}, 'Island'), islandControls);
  controls.append(actions, playback, settings);
  return { bushSelect, stateOutput };
}
