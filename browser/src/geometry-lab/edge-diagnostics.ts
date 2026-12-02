import { createLabToggle } from '../pilot/lab-workspace';
import { action, el, slider } from '../pilot/ui';

export type EdgeDiagnostics = {
  geometry: boolean;
  artwork: boolean;
  clipping: boolean;
  ownership: boolean;
  opacity: number;
};

export const diagnosticInk = {
  geometry: [103, 226, 246],
  artwork: [255, 190, 86],
  clipping: [237, 129, 222],
  step: [255, 244, 224],
} as const;

const overlays = [
  ['geometry', 'Geometry boundaries', 'Cyan lines and dots mark the real tile edges and corners.'],
  ['artwork', 'Artwork boundaries', 'Amber traces nontransparent artwork at its rendered position, before the opacity slider.'],
  ['clipping', 'Clipping masks', 'Magenta shows where projection is allowed. Hatching marks sampled paint rejected by clipping.'],
  ['ownership', 'Surface ownership', 'Colors show the visible owner. Solid wall edges are exterior; dashed ones are steps. A shared top edge has no wall.'],
] as const;

export function createEdgeDiagnostics(signal: AbortSignal, redraw: () => void) {
  const defaults: EdgeDiagnostics = { geometry: false, artwork: false, clipping: false, ownership: false, opacity: 1 };
  const state = { ...defaults };
  const element = el('details', 'geometry-debug geometry-edge-diagnostics');
  element.append(el('summary', '', 'Edge diagnostics'));
  const body = el('div', 'p-section geometry-edge-controls');
  element.append(body);
  const toggles = overlays.map(([key, label, description]) => {
    const help = el('p', 'p-muted', description);
    help.id = `geometry-diagnostic-${key}-help`;
    const toggle = createLabToggle(label, false, value => {
      state[key] = value;
      sync();
      redraw();
    }, signal);
    toggle.input.setAttribute('aria-describedby', help.id);
    const item = el('div', 'geometry-edge-control');
    item.append(toggle.element, help);
    body.append(item);
    return { key, input: toggle.input };
  });
  const opacity = slider('Artwork opacity', 0, 100, 1, 100, value => {
    state.opacity = value / 100;
    sync();
    redraw();
  }, signal, { resetTo: 100 });
  const range = opacity.querySelector('input')!;
  const output = opacity.querySelector('output')!;
  const reset = action('Reset diagnostics', () => {
    Object.assign(state, defaults);
    sync();
    redraw();
  }, signal);
  const legend = el('ul', 'geometry-edge-legend p-muted');
  legend.setAttribute('aria-label', 'Diagnostic legend');
  const entries = [
    { key: 'geometry', label: 'Geometry edges', color: diagnosticInk.geometry },
    { key: 'artwork', label: 'Rendered alpha edge', color: diagnosticInk.artwork },
    { key: 'clipping', label: 'Allowed projection / rejected paint', color: diagnosticInk.clipping },
    { key: 'ownership', label: 'Tile colors / solid exterior / dashed step' },
  ] as const;
  const items = entries.map(({ key, label, ...rest }) => {
    const item = el('li', '', label);
    if ('color' in rest) item.style.setProperty('--edge-ink', `rgb(${rest.color.join(',')})`);
    else item.classList.add('geometry-edge-owner-key');
    legend.append(item);
    return { key, item };
  });
  body.append(opacity, reset, legend);

  function sync() {
    for (const { key, input } of toggles) input.checked = state[key];
    for (const { key, item } of items) item.hidden = !state[key];
    legend.hidden = !toggles.some(({ key }) => state[key]);
    const value = String(Math.round(state.opacity * 100));
    range.value = value;
    range.setAttribute('aria-valuetext', `${value}%`);
    output.value = `${value}%`;
  }
  sync();

  return { element, snapshot: () => ({ ...state }), active: () => (state.opacity !== 1 ||
    state.geometry || state.artwork || state.clipping || state.ownership) ? state : undefined };
}
