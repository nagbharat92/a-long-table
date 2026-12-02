// Native elements retain keyboard, focus, form, and assistive-technology behavior.
export function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function listen(node, event, handler, signal) {
  if (handler) node.addEventListener(event, handler, { signal });
}

export function face(target, framed = false) {
  const surface = element('span', framed ? 'surface control-surface' : 'surface');
  surface.setAttribute('aria-hidden', 'true');
  target.prepend(surface);
  return surface;
}

export function button(label, {
  type = 'button', primary = false, icon, pressed, disabled = false, onClick, signal,
} = {}) {
  const node = element('button', primary ? 'generate' : icon ? 'key' : 'ui-button');
  node.type = type;
  node.disabled = disabled;
  setPressed(node, pressed);
  face(node, true);
  if (icon) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', icon);
    svg.append(path);
    node.append(svg);
    node.setAttribute('aria-label', label);
    node.title = label;
  } else node.append(element('span', 'ui-button-label', label));
  listen(node, 'click', onClick, signal);
  return node;
}

export function setPressed(node, pressed) {
  if (pressed === undefined) node.removeAttribute('aria-pressed');
  else node.setAttribute('aria-pressed', String(pressed));
}

export function group(label, { toolbar = false } = {}) {
  const node = element('div', toolbar ? 'view-bar pixel-frame' : 'ui-group');
  node.setAttribute('role', 'group');
  node.setAttribute('aria-label', label);
  return node;
}

export function panel(label, { tag = 'aside' } = {}) {
  const node = element(tag, 'side-panel pixel-frame');
  if (label) node.setAttribute('aria-label', label);
  return node;
}

export function accordion(label, { open = false } = {}) {
  const root = element('details');
  const summary = element('summary', '', label);
  const surface = face(summary);
  root.open = open;
  root.append(summary);
  return { root, summary, surface };
}

export function slider(label, {
  min = 0, max = 100, step = 1, value = min, disabled = false,
  accessibleLabel, format = String, onInput, signal,
} = {}) {
  const root = element('label', 'field');
  const heading = element('span');
  const valueLabel = element('output');
  valueLabel.setAttribute('aria-hidden', 'true');
  heading.append(element('b', '', label), valueLabel);
  const input = element('input');
  input.type = 'range';
  Object.assign(input, { min: String(min), max: String(max), step: String(step), disabled });
  input.setAttribute('aria-label', accessibleLabel ?? label);
  const setValue = next => {
    input.value = String(next);
    valueLabel.value = format(input.valueAsNumber);
  };
  setValue(value);
  listen(input, 'input', () => {
    setValue(input.valueAsNumber);
    onInput?.(input.valueAsNumber);
  }, signal);
  root.append(heading, input);
  return { root, input, setValue };
}

export function checkbox(label, { checked = false, disabled = false, name, onChange, signal } = {}) {
  const root = element('label', 'ui-check');
  const input = element('input');
  Object.assign(input, { type: 'checkbox', checked, disabled });
  if (name) input.name = name;
  const mark = element('span', 'ui-check-mark');
  mark.setAttribute('aria-hidden', 'true');
  root.append(input, mark, element('span', '', label));
  listen(input, 'change', () => onChange?.(input.checked), signal);
  return { root, input };
}

function wrapField(label, input, { className = '', hint, hintId } = {}) {
  const root = element('label', `ui-field${className ? ` ${className}` : ''}`);
  const control = element('span', 'seed-input');
  face(control, true);
  control.append(input);
  root.append(element('span', '', label), control);
  if (hint !== undefined) {
    if (!hintId) throw new TypeError('A hint needs a unique hintId.');
    const description = element('small', 'ui-hint', hint);
    description.id = hintId;
    root.append(description);
    input.setAttribute('aria-describedby', hintId);
  }
  return { root, input };
}

export function inputField(label, {
  type = 'text', value, name, min, max, step, pattern, inputMode, required = false,
  disabled = false, hint, hintId, onInput, signal,
} = {}) {
  const input = element('input', 'ui-input');
  input.type = type;
  for (const [key, val] of Object.entries({ value, name, min, max, step, pattern, inputMode })) {
    if (val !== undefined) input[key] = String(val);
  }
  Object.assign(input, { required, disabled });
  listen(input, 'input', () => onInput?.(input.value), signal);
  return wrapField(label, input, { hint, hintId });
}

export function selectField(label, options, { value, disabled = false, onChange, signal } = {}) {
  const input = element('select', 'ui-select');
  input.disabled = disabled;
  for (const [key, text] of options) {
    const option = element('option', '', text);
    option.value = key;
    input.append(option);
  }
  if (value !== undefined) input.value = value;
  listen(input, 'change', () => onChange?.(input.value), signal);
  return wrapField(label, input, { className: 'ui-select-field' });
}

export function routeLink(label, href, { current = false } = {}) {
  const node = element('a', 'ui-link', label);
  node.href = href;
  if (current) node.setAttribute('aria-current', 'location');
  return node;
}

export function status(text = '', { error = false, visuallyHidden = false } = {}) {
  const node = element('div', visuallyHidden ? 'sr-only' : 'ui-status', text);
  node.setAttribute('role', error ? 'alert' : 'status');
  return node;
}

export function loader(label) {
  const node = status();
  node.classList.add('ui-loader');
  const mark = element('span', 'ui-loading-mark');
  mark.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 3; i++) mark.append(element('i'));
  node.append(mark, element('span', '', label));
  return node;
}

export function setBusy(region, busy) {
  region.setAttribute('aria-busy', String(busy));
}

export function progress(label, { value, max = 100 } = {}) {
  const root = element('label', 'ui-field');
  const control = element('progress', 'ui-progress');
  control.max = max;
  if (value !== undefined) control.value = value;
  root.append(element('span', '', label), control);
  return { root, control };
}

export function seedForm({ value, onSubmit, signal }) {
  const root = element('form', 'seed-row');
  const field = inputField('Seed', {
    name: 'seed', value, inputMode: 'numeric', pattern: '[0-9]{1,6}', required: true,
  });
  field.input.title = 'Enter a whole number from 0 to 999999.';
  const action = button('Random', { type: 'submit', primary: true });
  const label = action.querySelector('.ui-button-label');
  let current = value;
  const edited = () => field.input.value !== '' && Number(field.input.value) !== current;
  const sync = () => { label.textContent = edited() ? 'Generate' : 'Random'; };
  listen(field.input, 'input', sync, signal);
  listen(root, 'submit', event => {
    event.preventDefault();
    if (!action.disabled && root.reportValidity()) onSubmit?.(edited() ? Number(field.input.value) : undefined);
  }, signal);
  const setSeed = next => {
    current = next;
    field.input.value = String(next);
    sync();
  };
  const setPending = pending => {
    field.input.disabled = action.disabled = pending;
    setBusy(root, pending);
  };
  root.append(field.root, action);
  return { root, input: field.input, action, setSeed, setPending };
}
