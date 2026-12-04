import './lab-workspace.css';
import { action, el, type PilotShell } from './ui';

interface LabWorkspaceOptions<T extends string> {
  title: string;
  modes: readonly { value: T; label: string; icon?: string }[];
  modeColumns?: 2;
  fixedInspectorModes?: readonly T[];
  initialMode: T;
  onModeChange?: (mode: T) => void;
}

interface LabWorkspace<T extends string> {
  viewport: HTMLDivElement;
  toolbar: HTMLDivElement;
  fitClearance(): number;
  inspector(mode: T): HTMLElement;
  inspectorControls(mode: T): HTMLElement;
  setMode(mode: T): void;
}

let workspaceCount = 0;

export function labIcon(d: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

export function createLabDisclosure(label: string, content: readonly HTMLElement[], open = false) {
  const element = el('details', 'p-lab-disclosure');
  element.open = open;
  element.append(el('summary', '', label), ...content);
  return element;
}

export function createLabAccordionSection(label: string, open = false) {
  const body = el('div', 'p-section');
  const element = createLabDisclosure(label, [body], open);
  return { element, body };
}

export function createLabWorkspace<T extends string>(shell: PilotShell, options: LabWorkspaceOptions<T>): LabWorkspace<T> {
  const { title, modes, modeColumns, fixedInspectorModes, initialMode, onModeChange } = options;
  if (!modes.some(mode => mode.value === initialMode) || new Set(modes.map(mode => mode.value)).size !== modes.length) {
    throw new Error('Lab workspace modes must be unique and include the initial mode.');
  }

  const id = `p-lab-${++workspaceCount}`;
  const { signal } = shell;
  const workspace = el('div', 'p-lab-workspace');
  workspace.setAttribute('role', 'region');
  workspace.setAttribute('aria-label', title);
  const navigation = el('div', 'p-lab-modes');
  if (modeColumns === 2) navigation.classList.add('p-lab-modes-two-columns');
  navigation.setAttribute('role', 'tablist');
  navigation.setAttribute('aria-label', 'Lab mode');

  const body = el('div', 'p-lab-body');
  const view = el('div', 'p-lab-view');
  const viewport = el('div', 'p-lab-viewport');
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', `${title} viewport`);
  const toolbar = el('div', 'p-lab-toolbar');
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'Viewport controls');
  view.append(viewport, toolbar);

  const sidebar = el('aside', 'p-lab-inspector');
  sidebar.id = `${id}-inspector`;
  sidebar.setAttribute('aria-label', 'Inspector');
  const inspectorHeader = el('div', 'p-lab-inspector-header');
  inspectorHeader.append(navigation);
  if (modes.length > 1) sidebar.append(inspectorHeader);
  const toggle = action('Inspector', () => {
    sidebar.hidden = !sidebar.hidden;
    syncInspectorToggle();
  }, signal, 'p-lab-inspector-toggle');
  toggle.setAttribute('aria-label', 'Inspector');
  toggle.setAttribute('aria-controls', sidebar.id);
  toggle.replaceChildren(labIcon('M3.5 4.5h13v11h-13zM12 4.5v11'));
  toolbar.append(toggle);
  function syncInspectorToggle(): void {
    toggle.setAttribute('aria-expanded', String(!sidebar.hidden));
    toggle.title = sidebar.hidden ? 'Show inspector' : 'Hide inspector';
  }
  syncInspectorToggle();

  let currentMode = initialMode;
  const entries = modes.map(({ value, label, icon }, index) => {
    const tab = action(label, () => setMode(value), signal);
    if (icon) {
      tab.classList.add('p-lab-icon-tab');
      tab.replaceChildren(labIcon(icon), el('span', '', label));
    }
    tab.id = `${id}-mode-${index}`;
    tab.setAttribute('role', 'tab');
    const hasControls = fixedInspectorModes?.includes(value);
    const panel = el('div', hasControls ? 'p-lab-fixed-inspector' : 'p-lab-inspector-mode');
    const controls = hasControls ? el('div', 'p-lab-inspector-controls') : undefined;
    const content = controls ? el('div', 'p-lab-inspector-mode') : panel;
    panel.id = `${id}-panel-${index}`;
    content.tabIndex = 0;
    if (controls) panel.append(controls, content);
    if (modes.length > 1) {
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
    } else panel.style.gridRow = '2';
    tab.setAttribute('aria-controls', panel.id);
    tab.addEventListener('keydown', event => {
      let next: number;
      const direction = getComputedStyle(navigation).direction === 'rtl' ? -1 : 1;
      switch (event.key) {
        case 'ArrowLeft': next = (index - direction + modes.length) % modes.length; break;
        case 'ArrowRight': next = (index + direction + modes.length) % modes.length; break;
        case 'ArrowUp':
        case 'ArrowDown':
          if (!modeColumns) return;
          next = index + (event.key === 'ArrowUp' ? -modeColumns : modeColumns);
          if (next < 0 || next >= modes.length) return;
          break;
        case 'Home': next = 0; break;
        case 'End': next = modes.length - 1; break;
        default: return;
      }
      event.preventDefault();
      setTabStop(next);
      entries[next].tab.focus();
    }, { signal });
    navigation.append(tab);
    sidebar.append(panel);
    return { value, tab, panel, controls, content };
  });
  navigation.addEventListener('focusout', event => {
    if (!(event.relatedTarget instanceof Node) || !navigation.contains(event.relatedTarget)) {
      setTabStop(entries.findIndex(entry => entry.value === currentMode));
    }
  }, { signal });

  function setTabStop(index: number): void {
    entries.forEach(({ tab }, position) => { tab.tabIndex = position === index ? 0 : -1; });
  }

  function showMode(value: T): void {
    entries.forEach(({ value: mode, tab, panel }) => {
      panel.hidden = value !== mode;
      tab.setAttribute('aria-selected', String(value === mode));
    });
    setTabStop(entries.findIndex(entry => entry.value === value));
  }

  function inspector(mode: T): HTMLElement {
    const entry = entries.find(candidate => candidate.value === mode);
    if (!entry) throw new Error(`Unknown lab workspace mode: ${mode}`);
    return entry.content;
  }

  function inspectorControls(mode: T): HTMLElement {
    const entry = entries.find(candidate => candidate.value === mode);
    if (!entry?.controls) throw new Error(`No fixed controls for lab workspace mode: ${mode}`);
    return entry.controls;
  }

  function setMode(mode: T): void {
    if (mode === currentMode) return;
    const index = entries.findIndex(entry => entry.value === mode);
    if (index < 0) throw new Error(`Unknown lab workspace mode: ${mode}`);
    const active = workspace.ownerDocument.activeElement;
    const restoreFocus = entries.some(entry => entry.value === currentMode && entry.panel.contains(active)) || navigation.contains(active);
    currentMode = mode;
    showMode(mode);
    if (restoreFocus) entries[index].tab.focus();
    onModeChange?.(mode);
  }

  showMode(initialMode);
  body.append(view, sidebar);

  // Keep the original error node connected to PilotShell.showError, outside the collapsible inspector.
  const error = shell.root.querySelector('.p-error');
  if (error) workspace.append(error);
  workspace.append(body);
  shell.root.classList.add('p-has-lab-workspace');
  shell.stage.append(workspace);
  return {
    viewport, toolbar, inspector, inspectorControls, setMode,
    fitClearance() {
      if (!toolbar.offsetHeight) return 0;
      return Math.max(0, viewport.getBoundingClientRect().bottom - toolbar.getBoundingClientRect().top + 8);
    },
  };
}

export function createLabToolbarPopover(label: string, signal: AbortSignal) {
  const element = el('details', 'p-lab-toolbar-popover');
  const trigger = el('summary', 'p-lab-toolbar-trigger', label);
  trigger.title = label;
  trigger.setAttribute('role', 'button');
  trigger.setAttribute('aria-expanded', 'false');
  element.addEventListener('toggle', () => trigger.setAttribute('aria-expanded', String(element.open)), { signal });
  const content = el('div', 'p-lab-toolbar-popover-content');
  content.setAttribute('role', 'group');
  content.setAttribute('aria-label', label);
  element.append(trigger, content);

  function dismissFromOutside(event: PointerEvent): void {
    if (element.open && !event.composedPath().includes(element)) element.open = false;
  }

  element.ownerDocument.addEventListener('pointerdown', dismissFromOutside, { capture: true, signal });
  element.addEventListener('focusout', event => {
    if (event.relatedTarget instanceof Node && !element.contains(event.relatedTarget)) element.open = false;
  }, { signal });
  element.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !element.open) return;
    event.preventDefault();
    event.stopPropagation();
    element.open = false;
    trigger.focus();
  }, { signal });
  return { element, content, trigger };
}

export function createLabField(
  label: string,
  control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
): HTMLLabelElement {
  const field = el('label', 'p-lab-field');
  if (!control.title) control.title = label;
  field.append(el('span', '', label), control);
  return field;
}

export function createLabToggle(label: string, checked: boolean, change: (checked: boolean) => void, signal: AbortSignal) {
  const element = el('label', 'p-lab-toggle');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', () => change(input.checked), { signal });
  const track = el('span', 'p-lab-switch-track');
  track.setAttribute('aria-hidden', 'true');
  element.append(el('span', '', label), input, track);
  return { element, input };
}

export function createLabFileInput(label: string, accept: string) {
  const element = el('label', 'p-lab-file');
  const caption = el('span', '', label);
  const input = el('input');
  input.type = 'file';
  input.accept = accept;
  input.setAttribute('aria-label', label);
  element.append(caption, input);
  return {
    element, input,
    setLabel(next: string) { caption.textContent = next; input.setAttribute('aria-label', next); },
  };
}
