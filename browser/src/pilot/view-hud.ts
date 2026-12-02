import './view-hud.css';
import { action, choices, el } from './ui';

const icons = {
  single: 'M3 4h14v12H3z',
  grid: 'M3 3h5v5H3zM12 3h5v5h-5zM3 12h5v5H3zM12 12h5v5h-5z',
  split: 'M2 4h16v12H2zM10 4v12',
  plan: 'M10 1v6m-2-2 2 2 2-2M3 9h14v7H3z',
  oblique: 'm2 12 8-5 8 5-8 5zM10 1v4m-2-2 2 2 2-2',
  orbit: 'M17.5 9.5A7.5 7.5 0 1 1 10 2m-2-1.5L10 2 8 4.5M6.5 10.5 10 8.5l3.5 2-3.5 2z',
  fit: 'M7 3H3v4m10-4h4v4M3 13v4h4m10-4v4h-4',
};

function iconize(button: HTMLButtonElement, icon: keyof typeof icons, mirror = false): void {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', icons[icon]);
  if (mirror) path.setAttribute('transform', 'translate(20 0) scale(-1 1)');
  svg.append(path);
  button.ariaLabel = button.title = button.textContent;
  button.classList.add('view-hud-button');
  button.replaceChildren(svg);
}

export function viewChoices<T extends keyof typeof icons>(
  label: string, items: readonly { value: T; label: string }[], selected: T,
  change: (value: T) => void, signal: AbortSignal,
) {
  const choice = choices(label, items, selected, change, signal);
  choice.element.className = 'view-hud-group';
  choice.element.querySelectorAll('button').forEach((button, index) => iconize(button, items[index].value));
  return choice;
}

export function viewBar(label: string): HTMLDivElement {
  const bar = el('div', 'view-hud');
  bar.role = 'group';
  bar.ariaLabel = label;
  return bar;
}

export function viewIconButton(label: string, icon: keyof typeof icons, run: () => void, signal: AbortSignal, mirror = false) {
  const control = action(label, run, signal);
  iconize(control, icon, mirror);
  return control;
}

function viewTextButton(text: string, label: string, run: () => void, signal: AbortSignal) {
  const control = action(text, run, signal, 'view-hud-button');
  control.ariaLabel = control.title = label;
  return control;
}

export function viewZoomButtons(zoomOut: () => void, zoomIn: () => void, fit: () => void, signal: AbortSignal) {
  return [
    viewTextButton('−', 'Zoom out', zoomOut, signal),
    viewTextButton('+', 'Zoom in', zoomIn, signal),
    viewIconButton('Fit', 'fit', fit, signal),
  ];
}

interface ViewActions {
  rotateLeft(): void;
  rotateRight(): void;
  zoomOut(): void;
  zoomIn(): void;
  fit(): void;
}

export function createViewHud(seed: number, view: ViewActions, signal: AbortSignal) {
  const identity = el('figcaption', 'view-hud-seed');
  const value = el('strong');
  identity.append(el('span', '', 'Seed '), value);

  const controls = viewBar('View controls');
  const camera = el('div', 'view-hud-group');
  camera.role = 'group';
  camera.ariaLabel = 'Island camera';
  camera.append(
    viewIconButton('Rotate island left', 'orbit', view.rotateLeft, signal, true),
    viewIconButton('Rotate island right', 'orbit', view.rotateRight, signal),
    ...viewZoomButtons(view.zoomOut, view.zoomIn, view.fit, signal),
  );
  controls.append(camera);
  value.textContent = String(seed);
  return { identity, controls, camera, setSeed(next: number) { value.textContent = String(next); } };
}
