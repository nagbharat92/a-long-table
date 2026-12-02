import './ui-kit/ui-kit.css';
import './ui-kit/coastal.css';
import './base-ui.css';
import { face, loader, seedForm, status } from './ui-kit/ui-kit.js';
import { bindLightSweep } from './ui-kit/light-sweep.js';
import type { PilotShell } from '../pilot/ui';
import type { StudyFeedback } from '../pilot/study';

export function prepareBaseUi(shell: PilotShell, shapes = true): HTMLElement {
  shell.root.classList.add('alt-ui');
  if (shapes) shell.root.classList.add('alt-base');
  if (!shapes || shell.root.classList.contains('has-study-side-panel') || shell.root.dataset.route === 'base') {
    shell.primary.closest('.p-panel')?.classList.add('pixel-frame', 'side-panel');
  }
  bindLightSweep(shell.root, shell.signal);
  shell.toolsContent.classList.add('ui-disclosures--divided');
  const error = shell.root.querySelector('.p-error');
  error?.classList.add('ui-status');
  shell.styleErrorAction = button => {
    button.classList.replace('p-button', 'ui-button');
    face(button, true);
  };
  return loader('Opening Base shapes…');
}

export function baseViewBar(bar: HTMLElement): void {
  bar.classList.add('pixel-frame', 'alt-base-bar');
  baseViewControls(bar);
}

export function baseViewControls(group: HTMLElement): void {
  for (const control of group.querySelectorAll<HTMLButtonElement>('button.view-hud-button:not(.key)')) {
    control.classList.remove('p-button');
    control.classList.add('key');
    face(control, true);
  }
}

export function baseSeedForm(shell: PilotShell, generate: (seed?: number) => void) {
  const form = seedForm({ value: 902479, onSubmit: generate, signal: shell.signal });
  form.root.classList.add('study-seed-form');
  form.input.defaultValue = form.input.value;
  let grid = false;
  const syncLabel = () => {
    const specific = form.input.value && Number(form.input.value) !== Number(form.input.defaultValue);
    form.action.ariaLabel = form.action.title = specific ? 'Generate from seed' : grid ? 'Generate four random islands' : 'Generate random island';
    form.input.ariaLabel = grid ? 'Seed (first island)' : 'Seed';
  };
  form.input.addEventListener('input', () => { form.input.setCustomValidity(''); syncLabel(); }, { signal: shell.signal });
  form.input.addEventListener('invalid', () => form.input.setCustomValidity('Enter a whole number from 0 to 999999.'), { signal: shell.signal });
  shell.primary.append(form.root);
  return (busy: boolean, four: boolean, seed: number) => {
    grid = four;
    if (form.input.defaultValue !== String(seed)) {
      form.input.defaultValue = String(seed);
      form.setSeed(seed);
    }
    form.setPending(busy);
    syncLabel();
  };
}

export function baseFeedback(): StudyFeedback {
  const loading = loader('Generating preview…');
  const error = status('Failed. Reload to retry.', { error: true });
  const root = document.createElement('div');
  root.className = 'study-loading';
  root.append(loading, error);
  return {
    root,
    setState(state) {
      root.hidden = state === 'ready';
      root.dataset.state = state;
      error.hidden = state !== 'error';
      loading.hidden = state !== 'loading';
    },
  };
}
