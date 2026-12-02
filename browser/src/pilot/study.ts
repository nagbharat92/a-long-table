import './study.css';
import { choices, el, type PilotController, type PilotShell } from './ui';
import { button, group, loader, seedForm, setPressed, status } from '../shape-study/ui-kit/ui-kit.js';

export type StudyState = 'loading' | 'ready' | 'error';
export interface StudyFeedback {
  root: HTMLElement;
  setState(value: StudyState): void;
}

export const paintStudyLoading = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

export function studyChoices<T extends string | number>(
  shell: PilotShell, label: string, items: readonly { value: T; label: string }[], selected: T, change: (value: T) => void,
) {
  if (shell.root.dataset.skin !== undefined) return choices(label, items, selected, change, shell.signal);
  const element = group(label);
  const controls = items.map(item => button(item.label, {
    signal: shell.signal,
    onClick() { change(item.value); set(item.value); },
  }));
  function set(value: T): void {
    controls.forEach((control, index) => setPressed(control, items[index].value === value));
  }
  element.append(...controls);
  set(selected);
  return { element, set };
}

export function studySeedForm(shell: PilotShell, generate: (seed?: number) => void) {
  if (shell.root.dataset.skin !== undefined) return legacySeedForm(shell, generate);
  const { signal } = shell;
  const form = seedForm({ value: 902479, onSubmit: generate, signal });
  form.root.classList.add('study-seed-form');
  form.input.defaultValue = form.input.value;
  let grid = false;
  const syncLabel = () => {
    const specific = form.input.value && Number(form.input.value) !== Number(form.input.defaultValue);
    form.action.ariaLabel = form.action.title = specific ? 'Generate from seed' : grid ? 'Generate four random islands' : 'Generate random island';
    form.input.ariaLabel = grid ? 'Seed (first island)' : 'Seed';
  };
  form.input.addEventListener('input', () => { form.input.setCustomValidity(''); syncLabel(); }, { signal });
  form.input.addEventListener('invalid', () => form.input.setCustomValidity('Enter a whole number from 0 to 999999.'), { signal });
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

function legacySeedForm(shell: PilotShell, generate: (seed?: number) => void) {
  const { signal } = shell;
  const form = el('form', 'study-seed-form');
  const input = el('input');
  input.type = 'text';
  input.inputMode = 'numeric';
  input.pattern = '[0-9]{1,6}';
  input.title = 'Enter a different seed to generate it.';
  const label = el('label', '', 'Seed');
  label.append(input);
  const button = el('button', 'p-button p-primary');
  let grid = false;
  const edited = () => input.value && input.value !== input.defaultValue;
  function syncLabel(): void {
    const specific = edited();
    button.textContent = specific ? 'Generate' : 'Random';
    button.ariaLabel = button.title = specific ? 'Generate from seed' : grid ? 'Generate four random islands' : 'Generate random island';
    input.ariaLabel = grid ? 'Seed (first island)' : 'Seed';
  }
  input.addEventListener('input', () => { input.setCustomValidity(''); syncLabel(); }, { signal });
  input.addEventListener('invalid', () => input.setCustomValidity('Enter a whole number from 0 to 999999.'), { signal });
  form.addEventListener('submit', event => {
    event.preventDefault();
    generate(edited() ? Number(input.value) : undefined);
  }, { signal });
  form.append(label, button);
  shell.primary.append(form);
  return function setState(busy: boolean, four: boolean, seed: number): void {
    grid = four;
    const current = String(seed);
    if (input.defaultValue !== current) input.defaultValue = input.value = current;
    input.disabled = button.disabled = busy;
    syncLabel();
  };
}

function studyFeedback(): StudyFeedback {
  const loading = loader('Generating preview…');
  const error = status('Failed. Reload to retry.', { error: true });
  const root = el('div', 'study-loading');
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

export function studyLayout(shell: PilotShell, title: string, description: string): void {
  shell.root.classList.add('p-world-family');
  shell.subject.append(el('h1', '', title), el('p', 'p-muted', description));
}

export function viewportStrip(identity: HTMLElement, controls: HTMLElement): HTMLDivElement {
  const strip = el('div', 'study-viewport-strip');
  strip.append(identity, controls);
  return strip;
}

export function createStudyGrid<T extends PilotController>(
  shell: PilotShell,
  options: {
    count: 1 | 4;
    grid?: boolean;
    label(index: number): string;
    mount(target: PilotShell, index: number): Promise<T>;
  },
) {
  const lifetime = new AbortController();
  const controllers: T[] = [];
  let pending = Promise.resolve();
  shell.stage.replaceChildren();
  const cells = Array.from({ length: options.count }, (_, index) => {
    const cell = el('div', 'study-cell');
    cell.role = 'group';
    cell.setAttribute('aria-label', options.label(index));
    if (shell.root.dataset.skin === undefined) {
      const feedback = studyFeedback();
      cell.append(feedback.root);
      shell.stage.append(cell);
      return { cell, loading: feedback.root, setState: feedback.setState };
    }
    const loading = el('div', 'study-loading');
    loading.role = 'status';
    const message = el('span');
    loading.append(el('span', 'study-spinner'), message);
    cell.append(loading);
    shell.stage.append(cell);
    return { cell, loading, setState(value: StudyState) {
      loading.hidden = value === 'ready';
      loading.dataset.state = value;
      message.textContent = value === 'error' ? 'Failed. Reload to retry.' : 'Generating preview…';
    } };
  });
  function state(index: number, value: StudyState): void {
    const { cell, setState } = cells[index];
    cell.setAttribute('aria-busy', String(value === 'loading'));
    setState(value);
  }
  function setLayout(grid: boolean): void {
    shell.stage.classList.toggle('study-grid', grid);
    cells.forEach(({ cell }, index) => { cell.hidden = !grid && index > 0; });
  }
  function destroy(): void {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    controllers.forEach(controller => controller.destroy());
    shell.stage.replaceChildren();
    shell.stage.classList.remove('study-grid');
  }
  cells.forEach((_, index) => state(index, 'loading'));
  setLayout(options.grid === true);
  shell.signal.addEventListener('abort', destroy, { once: true, signal: lifetime.signal });
  if (shell.signal.aborted) destroy();
  return {
    cells, controllers, state, setLayout, destroy, signal: lifetime.signal,
    ensure(count: number) {
      return pending = pending.then(async () => {
        for (let index = 0; index < Math.min(count, cells.length); index++) {
          if (controllers[index]) continue;
          state(index, 'loading');
          // Paint before a renderer performs synchronous work.
          await paintStudyLoading();
          if (lifetime.signal.aborted) return;
          try {
            const controller = await options.mount({ ...shell, stage: cells[index].cell, signal: lifetime.signal }, index);
            if (lifetime.signal.aborted) { controller.destroy(); return; }
            controllers[index] = controller;
            state(index, 'ready');
          } catch (cause) {
            if (!lifetime.signal.aborted) {
              cells[index].cell.replaceChildren(cells[index].loading);
              state(index, 'error');
              shell.showError(cause);
            }
          }
        }
      });
    },
  };
}
