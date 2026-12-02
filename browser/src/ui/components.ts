export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const result = document.createElement(tag);
  result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}

export interface ActionOptions {
  primary?: boolean;
  quiet?: boolean;
  label?: string;
  disabled?: boolean;
}

export function action(
  label: string,
  run: () => void,
  signal: AbortSignal,
  options: ActionOptions = {},
): HTMLButtonElement {
  const result = node('button', `game-action${options.primary ? ' game-action-primary' : ''}${options.quiet ? ' game-action-quiet' : ''}`, label);
  result.type = 'button';
  result.disabled = options.disabled ?? false;
  if (options.label) result.setAttribute('aria-label', options.label);
  result.addEventListener('click', run, { signal });
  return result;
}

export function toggle(
  label: string,
  initial: boolean,
  change: (pressed: boolean) => void,
  signal: AbortSignal,
): { element: HTMLButtonElement; set: (pressed: boolean) => void } {
  let pressed = initial;
  const element = action(label, () => {
    set(!pressed);
    change(pressed);
  }, signal);
  function set(next: boolean): void {
    pressed = next;
    element.setAttribute('aria-pressed', String(next));
  }
  set(initial);
  return { element, set };
}

export function choices<T extends string>(
  label: string,
  values: readonly { value: T; label: string }[],
  initial: T,
  change: (value: T) => void,
  signal: AbortSignal,
): { element: HTMLDivElement; set: (value: T) => void } {
  const element = node('div', 'game-choices');
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', label);
  const buttons = new Map<T, HTMLButtonElement>();
  for (const choice of values) {
    const control = action(choice.label, () => {
      set(choice.value);
      change(choice.value);
    }, signal);
    buttons.set(choice.value, control);
    element.append(control);
  }
  function set(value: T): void {
    for (const [key, control] of buttons) control.setAttribute('aria-pressed', String(key === value));
  }
  set(initial);
  return { element, set };
}

export function counter(label: string, initial: number): { element: HTMLOutputElement; set: (value: number) => void } {
  const element = node('output', 'game-counter');
  element.setAttribute('aria-label', label);
  const name = node('span', 'game-meta', label);
  const value = node('strong', '', String(initial));
  element.append(name, value);
  return {
    element,
    set(next) {
      if (value.textContent !== String(next)) value.textContent = String(next);
    },
  };
}

export function range(
  label: string,
  options: { min: number; max: number; step: number; value: number },
  change: (value: number) => void,
  signal: AbortSignal,
): HTMLLabelElement {
  const element = node('label', 'game-range');
  const heading = node('span', 'game-range-heading');
  const value = node('output', '', String(options.value));
  heading.append(node('span', '', label), value);
  const input = node('input');
  input.type = 'range';
  input.min = String(options.min);
  input.max = String(options.max);
  input.step = String(options.step);
  input.value = String(options.value);
  input.setAttribute('aria-label', label);
  input.addEventListener('input', () => {
    value.value = input.value;
    change(input.valueAsNumber);
  }, { signal });
  element.append(heading, input);
  return element;
}

export function section(title: string, description?: string): HTMLElement {
  const result = node('section', 'game-section');
  result.append(node('h3', '', title));
  if (description) result.append(node('p', 'game-meta', description));
  return result;
}

export function drawer(
  id: string,
  title: string,
  trigger: HTMLButtonElement,
  parent: HTMLElement,
  signal: AbortSignal,
): { element: HTMLDialogElement; content: HTMLDivElement; open: () => void; close: () => void } {
  const element = node('dialog', 'game-drawer');
  element.id = id;
  element.setAttribute('aria-labelledby', `${id}-title`);
  const header = node('header', 'game-panel-heading');
  const heading = node('h2', '', title);
  heading.id = `${id}-title`;
  header.append(heading, action('Close', close, signal, { label: `Close ${title.toLowerCase()}`, quiet: true }));
  const content = node('div', 'game-panel-content');
  element.append(header, content);
  parent.append(element);
  trigger.setAttribute('aria-controls', id);
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.addEventListener('click', open, { signal });
  element.addEventListener('close', () => {
    trigger.setAttribute('aria-expanded', 'false');
    if (!signal.aborted && trigger.isConnected) trigger.focus();
  }, { signal });
  element.addEventListener('click', event => {
    const bounds = element.getBoundingClientRect();
    if (event.target === element && (event.clientX < bounds.left || event.clientX > bounds.right
      || event.clientY < bounds.top || event.clientY > bounds.bottom)) close();
  }, { signal });
  element.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const controls = [...element.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')]
      .filter(control => control.getClientRects().length > 0);
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first && last) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last && first) {
      event.preventDefault();
      first.focus();
    }
  }, { signal });
  signal.addEventListener('abort', close, { once: true });
  function open(): void {
    if (element.open || signal.aborted) return;
    element.showModal();
    trigger.setAttribute('aria-expanded', 'true');
  }
  function close(): void {
    if (element.open) element.close();
  }
  return { element, content, open, close };
}

export function tabs(
  id: string,
  items: readonly { id: string; label: string; content: HTMLElement }[],
  signal: AbortSignal,
): HTMLElement {
  const element = node('div', 'game-tabs');
  const list = node('div', 'game-tab-list');
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-label', 'UI library');
  const buttons: HTMLButtonElement[] = [];
  function select(index: number): void {
    buttons.forEach((control, i) => {
      control.setAttribute('aria-selected', String(i === index));
      control.tabIndex = i === index ? 0 : -1;
      items[i].content.hidden = i !== index;
    });
  }
  items.forEach((item, index) => {
    const control = action(item.label, () => select(index), signal);
    control.id = `${id}-${item.id}-tab`;
    control.setAttribute('role', 'tab');
    control.setAttribute('aria-controls', `${id}-${item.id}-panel`);
    item.content.id = `${id}-${item.id}-panel`;
    item.content.setAttribute('role', 'tabpanel');
    item.content.setAttribute('aria-labelledby', control.id);
    item.content.tabIndex = 0;
    control.addEventListener('keydown', event => {
      let next = index;
      if (event.key === 'ArrowRight') next = (index + 1) % items.length;
      else if (event.key === 'ArrowLeft') next = (index + items.length - 1) % items.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = items.length - 1;
      else return;
      event.preventDefault();
      select(next);
      buttons[next].focus();
    }, { signal });
    buttons.push(control);
    list.append(control);
  });
  element.append(list, ...items.map(item => item.content));
  select(0);
  return element;
}
