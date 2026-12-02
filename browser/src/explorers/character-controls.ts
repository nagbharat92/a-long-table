import type { CharacterMode } from '../core/contracts';
import { element, type ButtonFactory } from '../ui/dom';

export function mountCharacterControls({
  controls,
  playback,
  initialMode,
  onModeChange,
  button,
}: {
  controls: HTMLElement;
  playback: HTMLElement;
  initialMode: CharacterMode;
  onModeChange: (mode: CharacterMode) => void;
  button: ButtonFactory;
}): void {
  const modes = element('div', { class: 'stack', role: 'group', 'aria-label': 'Character motion' });
  const modeButtons = new Map<CharacterMode, HTMLButtonElement>();
  for (const [value, label] of [['idle', 'Idle'], ['hop', 'Hop'], ['shallows', 'Shallows']] as const) {
    const control = button(label, () => {
      onModeChange(value);
      for (const [key, candidate] of modeButtons) candidate.setAttribute('aria-pressed', String(key === value));
    }, { 'aria-pressed': String(initialMode === value) });
    modeButtons.set(value, control);
    modes.append(control);
  }
  controls.append(modes, playback);
}
