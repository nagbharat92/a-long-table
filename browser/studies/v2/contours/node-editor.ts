import './node-editor.css';
import { viewBar, viewIconButton } from '../pilot/view-hud';
import { bindViewportNavigation } from '../pilot/viewport-camera';
import { projectLandVertex } from '../world-family/core/landform-study';
import { baseViewBar } from './base-ui';
import { button, checkbox, element, inputField, selectField, slider, status } from './ui-kit/ui-kit.js';
import type { ContourNodeSource, IslandMask, ScalarPreview } from '../texture-study/lowlands/base-shape';
import { nodeLayoutLimit, nodeParameters, terrainConnections, terrainNodeIds, terrainNodes,
  type NodeParameter, type NodeValue, type TerrainNodeId } from './node-parameters';

export type { NodeParameter, NodeValue } from './node-parameters';
export type NodeEditorLayout = Record<string, { x: number; y: number } | undefined>;
type Projection = 'plan' | 'oblique';
type PreviewView = { yaw: number; projection: Projection };

export interface NodeGraph {
  readonly nodes: readonly {
    id: string;
    title: string;
    parameters: readonly NodeParameter[];
    output?: string;
    input?: string;
    description: string;
  }[];
  schema: string;
  isEnabled(id: string): boolean;
  setEnabled(id: string, enabled: boolean): void;
  reset?(id?: string): Promise<void>;
  /** Draw into a square backing canvas of `size` device pixels. Return false when no preview is available. */
  paint(id: string, canvas: HTMLCanvasElement, size: number, view: PreviewView): boolean;
}

const previewSize = 160;
const previewColors = { background: '#121212', land: '#efefef' };
const svgNamespace = 'http://www.w3.org/2000/svg';

function graphIcon(d: string, slash?: string) {
  const svg = document.createElementNS(svgNamespace, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svgNamespace, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  if (slash) {
    const line = document.createElementNS(svgNamespace, 'path');
    line.setAttribute('class', 'contours-node-eye-slash');
    line.setAttribute('d', slash);
    svg.append(line);
  }
  return svg;
}

function coastPath(mask: IslandMask) {
  const path = new Path2D();
  for (const ring of mask.outline) {
    if (ring.length < 6) continue;
    path.moveTo(ring[0], ring[1]);
    for (let i = 2; i < ring.length; i += 2) path.lineTo(ring[i], ring[i + 1]);
    path.closePath();
  }
  return path;
}

function guidePath(lines: Float32Array) {
  const path = new Path2D();
  for (let i = 0; i + 3 < lines.length; i += 4) {
    path.moveTo(lines[i], lines[i + 1]);
    path.lineTo(lines[i + 2], lines[i + 3]);
  }
  return path;
}

function fieldTexture(field: Omit<ScalarPreview, 'displayMax'>, displayMax = 0) {
  const pixels = element('canvas');
  pixels.width = field.width;
  pixels.height = field.height;
  const ctx = pixels.getContext('2d');
  if (!ctx) return;
  const peak = displayMax || field.samples.reduce((highest, value) => Math.max(highest, value), 0);
  const image = ctx.createImageData(field.width, field.height);
  field.samples.forEach((value, i) => {
    const shade = peak ? Math.round(41 + 198 * Math.min(1, value / peak)) : 41;
    image.data.fill(shade, 4 * i, 4 * i + 3);
    image.data[4 * i + 3] = 255;
  });
  ctx.putImageData(image, 0, 0);
  return pixels;
}

function previewTransform(outline: IslandMask['outline'], { yaw, projection }: PreviewView) {
  const camera = { center: { x: 0, y: 0 }, yaw };
  const project = (x: number, y: number) => projectLandVertex({ x, y, z: 0 }, projection, camera);
  const u = project(1, 0), v = project(0, 1);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const ring of outline) for (let i = 0; i < ring.length; i += 2) {
    const x = ring[i] * u.x + ring[i + 1] * v.x;
    const y = ring[i] * u.y + ring[i + 1] * v.y;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const span = Math.max(maxX - minX, maxY - minY);
  if (!(span > 0)) return;
  const scale = (previewSize - 14) / span;
  return new DOMMatrix([scale * u.x, scale * u.y, scale * v.x, scale * v.y,
    (previewSize - scale * (minX + maxX)) / 2, (previewSize - scale * (minY + maxY)) / 2]);
}

function projectedPath(path: Path2D, transform: DOMMatrix) {
  const projected = new Path2D();
  projected.addPath(path, transform);
  return projected;
}

export function mountNodeEditor(
  stage: HTMLElement, primary: HTMLElement, tools: HTMLElement, islandFrame: HTMLElement, signal: AbortSignal,
  { graph: custom, dock, getSource, redraw, values, study, setValue, layout, saveLayout, legacy = false }: {
    graph?: NodeGraph;
    dock?: HTMLElement;
    getSource?(): ContourNodeSource | undefined;
    redraw(): void;
    values(): Readonly<Record<string, NodeValue>>;
    study?(): Record<string, unknown>;
    setValue(id: string, value: NodeValue, interactive?: boolean): Promise<void>;
    layout: NodeEditorLayout;
    saveLayout(layout: NodeEditorLayout): void;
    legacy?: boolean;
  },
) {
  const layer = element('section', 'contours-editor');
  if (custom) layer.classList.add('contours-editor-custom');
  layer.id = 'contours-node-editor';
  layer.setAttribute('aria-label', 'Terrain node editor');
  layer.hidden = true;
  const viewport = element('div', 'contours-graph-viewport');
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'group');
  viewport.setAttribute('aria-label', 'Node canvas');
  const graph = element('div', 'contours-graph');
  if (!custom && !legacy) graph.classList.add('contours-graph-sculpt');
  const wires = document.createElementNS(svgNamespace, 'svg');
  wires.setAttribute('class', 'contours-graph-wires');
  wires.setAttribute('aria-hidden', 'true');
  graph.append(wires);
  const resetButtons: HTMLButtonElement[] = [];
  let resetting = false;
  async function reset(id?: string) {
    if (!custom?.reset || resetting) return;
    resetting = true;
    for (const control of resetButtons) control.setAttribute('aria-disabled', 'true');
    try {
      await custom.reset(id);
      syncEnabled();
      syncInspector();
    } catch (error) {
      feedback.textContent = `Could not reset: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      resetting = false;
      for (const control of resetButtons) control.removeAttribute('aria-disabled');
    }
  }
  function makeCard(id: string, title: string, preview: string, outputName: string | undefined, inputs: string[],
    definition?: NodeGraph['nodes'][number]) {
    const card = element('article', 'contours-node');
    card.setAttribute('aria-label', title);
    card.dataset.nodeId = id;
    const heading = element('h3', 'contours-node-title');
    const select = element('button', 'contours-node-select', title);
    select.type = 'button';
    select.setAttribute('aria-pressed', 'false');
    select.setAttribute('aria-controls', 'contours-node-inspector');
    select.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown ArrowLeft ArrowRight');
    heading.append(select);
    card.addEventListener('pointerdown', event => { if (event.button === 0) event.stopPropagation(); }, { signal });
    card.addEventListener('click', () => selectNode(id), { signal });
    const thumbnail = element('canvas', 'contours-node-thumbnail');
    thumbnail.setAttribute('role', 'img');
    thumbnail.setAttribute('aria-label', preview);
    let eye: HTMLButtonElement | undefined;
    if (custom && definition) {
      eye = element('button', 'contours-node-eye');
      eye.type = 'button';
      eye.setAttribute('aria-label', `Enable ${title}`);
      const icon = graphIcon('M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5z M12 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0', 'M3 3l14 14');
      const off = element('span', 'contours-node-off-label', 'Off');
      off.setAttribute('aria-hidden', 'true');
      eye.append(icon, off);
      eye.addEventListener('click', event => {
        event.stopPropagation();
        custom.setEnabled(id, !custom.isEnabled(id));
        syncEnabled();
      }, { signal });
      heading.append(eye);
    }
    const meta = element('p', 'contours-node-meta', definition?.description ?? 'Waiting for island');
    const output = element('p', 'contours-node-output', outputName ?? (definition ? '' : 'Island and contours'));
    if (custom?.reset) {
      const restore = button('Reset', { signal, onClick: event => {
        event.stopPropagation();
        void reset(id);
      } });
      restore.classList.add('contours-node-reset');
      restore.setAttribute('aria-label', `Reset ${title}`);
      output.prepend(restore);
      resetButtons.push(restore);
    }
    let socket: HTMLElement | undefined;
    if (outputName) {
      socket = element('span', 'contours-node-socket');
      socket.setAttribute('aria-hidden', 'true');
      output.append(socket);
    }
    const ports = inputs.map((inputName, index) => {
      const input = element('span', 'contours-node-socket contours-node-input');
      input.setAttribute('role', 'img');
      input.setAttribute('aria-label', `${inputName} input`);
      input.title = `${inputName} input`;
      if (inputs.length > 1) input.style.bottom = `${8 + 14 * index}px`;
      card.append(input);
      return input;
    });
    card.append(heading, thumbnail, meta, output);
    graph.append(card);
    if (definition) thumbnail.hidden = true;
    return { id, card, select, thumbnail, meta, preview, socket, ports, eye, definition };
  }
  function contourCard(id: TerrainNodeId, preview: string, outputName: string | undefined, ...inputs: string[]) {
    return makeCard(id, terrainNodes[id].title, preview, outputName, inputs);
  }
  const maskCard = !custom ? contourCard('base-shape', 'Island mask preview', 'Land mask') : undefined;
  const distanceCard = custom ? undefined : legacy
    ? contourCard('coast-distance', 'Coast distance preview', 'Inland distance', 'Land mask')
    : contourCard('directional-distance', 'Directional distance preview', 'Angular relief', 'Land mask');
  const guidesCard = !custom && legacy ? contourCard('guides', 'Island guides preview', 'Guide paths', 'Inland distance') : undefined;
  const noiseCard = !custom && legacy ? contourCard('ridged-noise', 'Ridged noise preview', 'Noise field') : undefined;
  const erosionCard = !custom && !legacy ? contourCard('erosion-2', 'Erosion 2 preview', 'Eroded relief', 'Angular relief') : undefined;
  const outputCard = custom ? undefined : legacy
    ? contourCard('terrain-output', 'Terrain output preview', undefined, 'Noise field', 'Inland distance', 'Guide paths')
    : contourCard('terrain-output', 'Terrain output preview', undefined, 'Eroded relief');
  const connections = custom ? custom.nodes.slice(1).map((to, i) => {
    const { id: from, output } = custom.nodes[i];
    return { from, to: to.id, output: output || to.input || 'Output' };
  }) : terrainConnections(legacy);
  const cards = custom ? custom.nodes.map((node, i) => {
    const input = node.input || connections[i - 1]?.output;
    return makeCard(node.id, node.title, `${node.title} preview`, node.output || connections[i]?.output,
      input ? [input] : [], node);
  }) : [maskCard, distanceCard, guidesCard, noiseCard, erosionCard, outputCard].filter(card => card !== undefined);
  const byId = new Map(cards.map(card => [card.id, card]));
  for (const { id, card, select } of cards) {
    const position = layout[id];
    if (position) card.style.translate = `${position.x}px ${position.y}px`;
    select.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || drag) return;
      drag = { id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
        position: layout[id] ?? { x: 0, y: 0 }, moved: false };
      select.setPointerCapture(event.pointerId);
    }, { signal });
    select.addEventListener('pointermove', event => {
      if (drag?.pointer !== event.pointerId || drag.id !== id) return;
      const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      if (!drag.moved) {
        drag.moved = true;
        card.setAttribute('data-node-dragging', '');
        selectNode(id);
      }
      moveNode(id, card, drag.position.x + dx / zoom, drag.position.y + dy / zoom);
    }, { signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      select.addEventListener(type, event => {
        if (drag?.pointer === event.pointerId) finishNodeDrag();
      }, { signal });
    }
    select.addEventListener('keydown', event => {
      const unit = event.shiftKey ? 40 : 10;
      const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
      const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
      if ((!dx && !dy) || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      const { x, y } = layout[id] ?? { x: 0, y: 0 };
      moveNode(id, card, x + dx * unit, y + dy * unit);
      saveLayout(layout);
    }, { signal });
  }
  const graphLinks = connections.map(link => {
    const from = byId.get(link.from)!;
    const to = byId.get(link.to)!;
    const index = custom || !legacy || to.id !== 'terrain-output' ? 0 : link.output === 'noise-field' ? 0 : link.output === 'inland-distance' ? 1 : 2;
    const path = document.createElementNS(svgNamespace, 'path');
    wires.append(path);
      path.dataset.from = link.from;
      path.dataset.to = link.to;
      return { from, to, index, path };
  });
  function syncEnabled() {
      if (!custom) return;
      for (const { id, card, eye } of cards) {
        const enabled = custom.isEnabled(id);
        card.toggleAttribute('data-node-off', !enabled);
        eye?.setAttribute('aria-pressed', String(enabled));
      }
      for (const { from, to, path } of graphLinks) {
        path.toggleAttribute('data-inactive', from.card.hasAttribute('data-node-off') || to.card.hasAttribute('data-node-off'));
      }
  }
  function drawWires() {
      const graphRect = graph.getBoundingClientRect();
      const point = (socket: HTMLElement) => {
        const rect = socket.getBoundingClientRect();
        return {
          x: (rect.left + rect.width / 2 - graphRect.left) / zoom,
          y: (rect.top + rect.height / 2 - graphRect.top) / zoom,
        };
      };
      for (const { from, to, index, path } of graphLinks) {
        const { x: x1, y: y1 } = point(from.socket!);
        const { x: x2, y: y2 } = point(to.ports[index]);
        const distance = Math.max(12, Math.min(110, (x2 - x1) * 0.5 + Math.abs(y2 - y1) * 0.12));
        const bend = y1 === y2 && x2 < x1 ? 40 : 0;
        path.setAttribute('d', `M ${x1} ${y1} C ${x1 + distance} ${y1 + bend} ${x2 - distance} ${y2 + bend} ${x2} ${y2}`);
      }
  }
  function moveNode(id: string, card: HTMLElement, x: number, y: number) {
      const constrain = (n: number) => Math.round(Math.max(-nodeLayoutLimit, Math.min(nodeLayoutLimit, n)));
      const position = { x: constrain(x), y: constrain(y) };
      if (position.x || position.y) layout[id] = position;
      else delete layout[id];
      card.style.translate = `${position.x}px ${position.y}px`;
      drawWires();
  }
  function finishNodeDrag() {
      const current = drag;
      if (!current) return;
      drag = undefined;
      const card = byId.get(current.id)!;
      card.card.removeAttribute('data-node-dragging');
      if (card.select.hasPointerCapture(current.pointer)) card.select.releasePointerCapture(current.pointer);
      if (current.moved) saveLayout(layout);
  }
  if (guidesCard) guidesCard.thumbnail.title = 'Gold: inland loops. Cream: cliffs. Lilac: ridges. Cyan: valleys.';
  if (distanceCard) distanceCard.thumbnail.title = legacy ? 'Brighter means farther inland. The brightest point is scaled to each island.' : 'Brighter means higher terrain.';
  viewport.append(graph);
  const bar = viewBar('Node editor tools');
  bar.classList.add('contours-editor-bar');
  const graphHint = custom
    ? 'Drag empty space to pan. Scroll or pinch to zoom. Drag a node title to move it.'
    : 'Drag node titles to move them. Drag empty space to pan.';
  const instructions = element('p', 'contours-editor-hint', graphHint);
  const closeButton = custom ? button('Close node editor', { icon: 'M5 5l10 10M15 5 5 15', signal, onClick: close })
    : viewIconButton('Close node editor', 'close', close, signal);
  if (custom) closeButton.classList.add('view-hud-button');
  bar.append(viewIconButton('Fit graph', 'fit', () => fit(), signal), closeButton);
  baseViewBar(bar);
  if (dock) layer.append(viewport);
  else layer.append(viewport, instructions, bar);
  stage.append(layer);
  const openButton = button('Open node editor', { signal, onClick: open });
  openButton.setAttribute('aria-controls', layer.id);
  const header = element('div', 'contours-node-actions');
  const copy = button('Copy setup', { signal, onClick: () => { void copySetup(); } });
  const feedback = status();
  feedback.classList.add('contours-copy-feedback');
  const manualCopy = element('textarea', 'contours-copy-manual');
  manualCopy.readOnly = true;
  manualCopy.hidden = true;
  manualCopy.setAttribute('aria-label', 'Terrain setup text');
  if (custom) {
    openButton.setAttribute('aria-expanded', 'false');
    if (dock) {
      dock.append(bar);
      bar.prepend(openButton);
      bar.classList.add('contours-editor-docked');
      signal.addEventListener('abort', () => bar.remove(), { once: true });
    } else {
      const launcher = viewBar('Terrain graph');
      launcher.classList.add('contours-graph-launcher');
      launcher.append(openButton);
      stage.append(launcher);
      signal.addEventListener('abort', () => launcher.remove(), { once: true });
    }
    header.hidden = true;
    header.append(copy);
    if (custom.reset) {
      const resetAll = button('Reset all', { signal, onClick: () => { void reset(); } });
      header.append(resetAll);
      resetButtons.push(resetAll);
    }
    header.append(feedback, manualCopy);
  } else {
    header.append(openButton, copy, feedback, manualCopy);
  }
  primary.append(header);
  const inspector = element('section', 'contours-node-inspector');
  inspector.id = 'contours-node-inspector';
  inspector.setAttribute('aria-labelledby', 'contours-inspector-title');
  inspector.hidden = true;
  tools.before(inspector);
  const win = stage.ownerDocument.defaultView!;
  let selected: string | undefined;
  let fields: { id: string; sync(value: NodeValue): void }[] = [];
  let fieldEvents: AbortController | undefined;
  let zoom = 1, x = 20, y = 16;
  let source: ContourNodeSource | undefined;
  let coast: ReturnType<typeof coastPath> | undefined;
  let texture: HTMLCanvasElement | undefined;
  let noiseTexture: HTMLCanvasElement | undefined;
  let outputTexture: HTMLCanvasElement | undefined;
  const erosionViews = [['height', 'Height'], ['flow', 'Flow'], ['wear', 'Wear'], ['deposits', 'Deposits']] as const;
  let erosionView: typeof erosionViews[number][0] = 'height';
  let erosionTexture: HTMLCanvasElement | undefined;
  function updateErosionPreview() {
    const field = erosionView === 'height' ? undefined : source?.erosion?.[erosionView];
    erosionTexture = field && fieldTexture(field, field.displayMax);
  }
  let guides: { path: Path2D; color: string }[] | undefined;
  let view: PreviewView | undefined;
  let displayed: (PreviewView & { size: number }) | undefined;
  let scheduled = 0;
  let opened = false;
  let drag: { id: string; pointer: number; startX: number; startY: number;
    position: { x: number; y: number }; moved: boolean } | undefined;

  function syncInspector() {
    const current = values();
    for (const { id, sync } of fields) sync(current[id]);
  }
  function selectNode(id?: string) {
    if (selected === id) return;
    selected = id;
    for (const card of cards) {
      card.card.toggleAttribute('data-selected', card.id === id);
      card.select.setAttribute('aria-pressed', String(card.id === id));
    }
    inspector.hidden = !id;
    tools.toggleAttribute('data-contours-inspecting', Boolean(id));
    fieldEvents?.abort();
    fields = [];
    inspector.replaceChildren();
    if (!id) return;
    fieldEvents = new AbortController();
    const definition = byId.get(id)?.definition;
    const terrainId = id as TerrainNodeId;
    const node = definition ?? terrainNodes[terrainId];
    const title = element('h2', '', node.title);
    title.id = 'contours-inspector-title';
    inspector.append(title);
    const current = values();
    const parameters = definition?.parameters ?? nodeParameters(terrainId, legacy);
    if (!custom && !legacy && id === 'base-shape') {
      const coast = element('details', 'contours-coast-options');
      coast.append(element('summary', '', 'Coastline options'));
      for (const parameter of parameters) {
        const field = makeParameter(parameter, current[parameter.id], fieldEvents.signal);
        (parameter.id === 'seed' ? inspector : coast).append(field);
      }
      inspector.append(coast);
    } else {
      for (const parameter of parameters) inspector.append(makeParameter(parameter, current[parameter.id], fieldEvents.signal));
    }
    if (!custom && id === 'erosion-2') {
      const { root, input } = selectField('Preview map', erosionViews, {
        value: erosionView, signal: fieldEvents.signal, onChange(value) {
          const selection = erosionViews.find(([id]) => id === value);
          if (!selection) return;
          erosionView = selection[0];
          updateErosionPreview();
          displayed = undefined;
          schedulePreview();
        },
      });
      const help = element('p', 'contours-node-field-help', 'Inspect runoff, removed material, or settled sediment. This only changes the node preview.');
      help.id = 'contours-erosion-map-help';
      input.setAttribute('aria-describedby', help.id);
      inspector.append(root, help);
    }
  }
  function makeParameter(parameter: NodeParameter, value: NodeValue, fieldSignal: AbortSignal) {
    const { id, label, help } = parameter;
    const update = (value: NodeValue, interactive?: boolean) => {
      void setValue(id, value, interactive).catch(error => {
        feedback.textContent = `Could not update ${label.toLowerCase()}: ${error instanceof Error ? error.message : String(error)}`;
        syncInspector();
      });
    };
    let control: { root: HTMLElement; input: HTMLInputElement | HTMLSelectElement };
    let sync: (value: NodeValue) => void;
    switch (parameter.kind) {
      case 'range': {
        const { min, max, step, unit = '' } = parameter;
        const range = slider(label, {
          min, max, step, value: Number(value), signal: fieldSignal,
          format: value => `${value}${unit}`, onInput: value => {
            range.input.setAttribute('aria-valuetext', `${value}${unit}`);
            update(value, true);
          },
        });
        range.input.dataset.contoursLiveRange = '';
        control = range;
        sync = value => {
          range.setValue(Number(value));
          range.input.setAttribute('aria-valuetext', `${value}${unit}`);
        };
        break;
      }
      case 'toggle': {
        const toggle = checkbox(label, { checked: value === true, onChange: update, signal: fieldSignal });
        control = toggle;
        sync = value => { toggle.input.checked = value === true; };
        break;
      }
      case 'select': {
        const choice = selectField(label, parameter.options, {
          value: String(value), onChange: value => update(Number(value)), signal: fieldSignal,
        });
        control = choice;
        sync = value => { choice.input.value = String(value); };
        break;
      }
      case 'seed': {
        const seed = inputField(label, { type: 'number', value: Number(value), min: 0, max: 999999, step: 1, required: true });
        const commit = () => {
          if (!seed.input.reportValidity()) return;
          if (seed.input.valueAsNumber !== values()[id]) update(seed.input.valueAsNumber);
        };
        seed.input.addEventListener('change', commit, { signal: fieldSignal });
        seed.input.addEventListener('keydown', event => {
          if (event.key === 'Enter') { event.preventDefault(); commit(); }
        }, { signal: fieldSignal });
        control = seed;
        sync = value => { seed.input.value = String(value); };
        break;
      }
    }
    sync(value);
    fields.push({ id, sync });
    const field = element('div', 'contours-node-field');
    const description = element('p', 'contours-node-field-help', help);
    description.id = `contours-parameter-${id}-help`;
    control.input.setAttribute('aria-describedby', description.id);
    field.append(control.root, description);
    return field;
  }
  async function copySetup() {
    const current = values();
    const settings = custom ? undefined : study?.();
    const url = new URL(win.location.href);
    url.search = '';
    const [route, query] = url.hash.split('?');
    const parameters = new URLSearchParams(query);
    for (const [id, value] of Object.entries(current)) {
      parameters.set(id, typeof value === 'boolean' ? String(Number(value)) : String(value));
    }
    url.hash = `${route}?${parameters}`;
    const nodes = custom ? custom.nodes.map(({ id, title, parameters }) => ({
      id, title, enabled: custom.isEnabled(id),
      parameters: Object.fromEntries(parameters.map(({ id }) => [id, current[id]])),
    })) : terrainNodeIds(legacy).map(id => ({
      id, title: terrainNodes[id].title,
      parameters: Object.fromEntries(nodeParameters(id, legacy).map(({ id }) => [id, current[id]])),
    }));
    const text = JSON.stringify({
      schema: custom?.schema ?? 'contours-v2/setup@1', url: url.href, nodes, connections, study: settings,
    }, null, 2);
    manualCopy.hidden = true;
    try {
      await win.navigator.clipboard.writeText(text);
      feedback.textContent = 'Setup copied.';
    } catch {
      feedback.textContent = 'Clipboard unavailable. Copy the selected setup text.';
      manualCopy.value = text;
      manualCopy.hidden = false;
      manualCopy.focus();
      manualCopy.select();
    }
  }

  function applyTransform() {
    graph.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
  }
  function layoutBounds() {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const { id, card } of cards) {
      const offset = layout[id];
      const x = card.offsetLeft + (offset?.x ?? 0), y = card.offsetTop + (offset?.y ?? 0);
      left = Math.min(left, x); top = Math.min(top, y);
      right = Math.max(right, x + card.offsetWidth); bottom = Math.max(bottom, y + card.offsetHeight);
    }
    return { left, top, right, bottom };
  }
  function fit(initial = false) {
    if (!cards.length) return;
    const { left, top, right, bottom } = layoutBounds();
    const width = Math.max(1, right - left), height = Math.max(1, bottom - top);
    const insetTop = !dock && (custom || width + 44 > bar.offsetLeft) ? bar.offsetTop + bar.offsetHeight + 12 : 16;
    const insetBottom = dock ? dock.getBoundingClientRect().height + 20 : 40;
    const widthZoom = (viewport.clientWidth - 40) / width;
    // Keep the first view readable on narrow screens. Fit can still zoom out to show the entire chain.
    const initialZoom = custom && initial ? Math.max(0.8, widthZoom) : widthZoom;
    zoom = Math.max(0.01, Math.min(1, initialZoom, (viewport.clientHeight - insetTop - insetBottom) / height));
    x = 20 - left * zoom;
    y = insetTop - top * zoom;
    applyTransform();
    drawWires();
    schedulePreview();
  }
  function refresh(yaw: number, projection: Projection) {
    if (custom) {
      view = { yaw, projection };
      displayed = undefined;
      if (!layer.hidden) syncEnabled();
      schedulePreview();
      return;
    }
    if (layer.hidden) return;
    view = { yaw, projection };
    const data = getSource?.();
    if (source !== data) {
      if (source?.mask !== data?.mask) coast = data && coastPath(data.mask);
      if (source?.distance !== data?.distance) texture = data?.distance && fieldTexture(data.distance);
      if (source?.noise !== data?.noise) noiseTexture = data?.noise && fieldTexture(data.noise, data.noise.displayMax);
      if (source?.directionalHeight !== data?.directionalHeight) {
        texture = data?.directionalHeight && fieldTexture(data.directionalHeight, data.directionalHeight.displayMax);
      }
      if (source?.output !== data?.output) {
        outputTexture = data?.output && fieldTexture(data.output, data.output.displayMax);
      }
      if (source?.guides !== data?.guides) {
        const lines = data?.guides;
        guides = lines && ([
          [lines.inland, '#ffc74d'], [lines.cliffs, '#fff2d4'], [lines.crest, '#e0bdff'],
          [lines.secondary, '#b092de'], [lines.valley, '#78e3ff'],
        ] as const).flatMap(([line, color]) => line?.length ? [{ path: guidePath(line), color }] : []);
      }
      const changedErosion = source?.erosion !== data?.erosion;
      source = data;
      if (changedErosion) updateErosionPreview();
      instructions.textContent = data?.guideFieldBackend === 'cpu'
        ? 'GPU fields unavailable. Distance and guides are using the CPU.'
        : graphHint;
      displayed = undefined;
    }
    paintPreviews();
  }
  function schedulePreview() {
    if (scheduled || layer.hidden) return;
    scheduled = win.requestAnimationFrame(() => {
      scheduled = 0;
      paintPreviews();
    });
  }
  function paintPreviews() {
    if (layer.hidden || !view || !cards.length) return;
    // Rerasterize at the displayed device size, not the unzoomed card size.
    const size = Math.min(2048, Math.max(1, Math.ceil((cards[0].card.clientWidth - 20) * zoom * win.devicePixelRatio)));
    if (displayed?.yaw === view.yaw && displayed.projection === view.projection && displayed.size === size) return;
    displayed = { ...view, size };
    if (custom) {
      for (const { id, thumbnail } of cards) {
        if (thumbnail.width !== size) thumbnail.width = size;
        if (thumbnail.height !== size) thumbnail.height = size;
        thumbnail.hidden = !custom.paint(id, thumbnail, size, view);
      }
      drawWires();
      return;
    }
    const { terrainRecipe, noiseGuideMix, erosionDuration } = values();
    const noiseActive = terrainRecipe === 1 && noiseGuideMix !== 100;
    for (const { from, to, path } of graphLinks) {
      const inactive = legacy && to.id === 'terrain-output' && (from.id === 'ridged-noise' ? !noiseActive
        : from.id === 'guides' && terrainRecipe === 1 && noiseGuideMix === 0);
      path.toggleAttribute('data-inactive', inactive);
    }
    const transform = source && previewTransform(source.mask.outline, view);
    const outline = transform && coast && projectedPath(coast, transform);
    for (const [card, available, detail] of [
      [maskCard, coast, source ? `Seed ${source.mask.seed}` : 'Waiting for island'],
      [distanceCard, texture, legacy ? 'From water or the back of a beach' : 'Sloping height from the island outline'],
      [guidesCard, guides, 'Inland loops, cliffs, ridges and valleys'],
      [noiseCard, noiseTexture, terrainRecipe !== 1 ? 'Edit noise to use it for the island'
        : noiseGuideMix === 100 ? 'Not used at 100% Guide influence' : 'Seeded ridge pattern before coastal protection'],
      [erosionCard, erosionView === 'height' ? outputTexture : erosionTexture,
        erosionView !== 'height' ? `${erosionViews.find(([id]) => id === erosionView)?.[1]} preview`
          : erosionDuration ? 'Downhill runoff cuts and deposits sediment' : 'Bypassed: Duration is zero'],
      [outputCard, outputTexture, !legacy ? 'Final height drives the island and contours'
        : noiseActive ? 'Ridged noise drives island and contours' : 'Guided terrain drives island and contours'],
    ] as const) {
      if (!card) continue;
      const { thumbnail, meta } = card;
      const ctx = available && thumbnail.getContext('2d');
      thumbnail.hidden = !ctx;
      const message = ctx ? detail : source ? 'Preview unavailable' : 'Waiting for island';
      if (meta.textContent !== message) meta.textContent = message;
      if (!ctx || !source) continue;
      if (thumbnail.width !== size) thumbnail.width = size;
      if (thumbnail.height !== size) thumbnail.height = size;
      const density = size / previewSize;
      ctx.setTransform(density, 0, 0, density, 0, 0);
      ctx.fillStyle = previewColors.background;
      ctx.fillRect(0, 0, previewSize, previewSize);
      if (transform && outline) {
        const field = card === distanceCard ? legacy ? source.distance : source.directionalHeight
          : card === erosionCard ? erosionView === 'height' ? source.output : source.erosion?.[erosionView]
          : card === noiseCard ? source.noise : card === outputCard ? source.output : undefined;
        const pixels = card === distanceCard ? texture : card === noiseCard ? noiseTexture
          : card === erosionCard ? erosionView === 'height' ? outputTexture : erosionTexture
          : card === outputCard ? outputTexture : undefined;
        if (field && pixels) {
          const { step, width, height } = field;
          ctx.save();
          ctx.clip(outline, 'evenodd');
          ctx.fillStyle = '#292929';
          ctx.fillRect(0, 0, previewSize, previewSize);
          ctx.transform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f);
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(pixels, 0, 0, width * step, height * step);
          ctx.restore();
        } else {
          ctx.fillStyle = card === guidesCard ? '#404040' : previewColors.land;
          ctx.fill(outline, 'evenodd');
          if (card === guidesCard && guides) {
            ctx.lineWidth = 1.25;
            ctx.lineCap = 'round';
            for (const { path, color } of guides) {
              ctx.strokeStyle = color;
              ctx.stroke(projectedPath(path, transform));
            }
          }
        }
      }
      const name = `${card.preview} for seed ${source.mask.seed}`;
      if (thumbnail.getAttribute('aria-label') !== name) thumbnail.setAttribute('aria-label', name);
    }
    drawWires();
  }
  function setOpen(open: boolean) {
    layer.hidden = !open;
    islandFrame.inert = open;
    openButton.hidden = open;
    if (custom) {
      header.hidden = !open;
      openButton.setAttribute('aria-expanded', String(open));
      if (dock) bar.toggleAttribute('data-node-editor-open', open);
      if (open) syncEnabled();
    }
    if (!open) selectNode();
  }
  function open() {
    setOpen(true);
    const initial = custom ? !opened : !displayed;
    opened = true;
    redraw();
    if (initial) fit(Boolean(custom));
    else drawWires();
    if (custom) schedulePreview();
    viewport.focus({ preventScroll: true });
  }
  function close() {
    finishNodeDrag();
    endPan();
    setOpen(false);
    openButton.focus({ preventScroll: true });
  }
  const endPan = bindViewportNavigation(viewport, {
    signal,
    pan(dx, dy) {
      const { left, top, right, bottom } = layoutBounds();
      x = Math.max(44 - right * zoom, Math.min(viewport.clientWidth - 44 - left * zoom, x + dx));
      y = Math.max(32 - bottom * zoom, Math.min(viewport.clientHeight - 32 - top * zoom, y + dy));
      applyTransform();
    },
    zoom(factor, anchor) {
      const next = Math.max(0.01, Math.min(3, zoom * factor));
      const ax = viewport.clientWidth / 2 + (anchor?.x ?? 0), ay = viewport.clientHeight / 2 + (anchor?.y ?? 0);
      x = ax - (ax - x) * next / zoom;
      y = ay - (ay - y) * next / zoom;
      zoom = next;
      applyTransform();
      schedulePreview();
    },
    fit,
  });
  if (custom) viewport.addEventListener('focusin', event => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches('button:focus-visible')) return;
    const frame = viewport.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    const top = dock ? frame.top + 8 : bar.getBoundingClientRect().bottom + 8;
    const bottom = dock ? dock.getBoundingClientRect().top - 8 : frame.bottom - 8;
    if (rect.left < frame.left + 8) x += frame.left + 8 - rect.left;
    else if (rect.right > frame.right - 8) x += frame.right - 8 - rect.right;
    if (rect.top < top) y += top - rect.top;
    else if (rect.bottom > bottom) y += bottom - rect.bottom;
    applyTransform();
  }, { signal });
  stage.ownerDocument.addEventListener('keydown', event => {
    if (!layer.hidden && event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      close();
    }
  }, { signal });
  stage.ownerDocument.addEventListener('click', event => {
    const target = event.target;
    if (selected && target instanceof Element && !target.closest('.contours-node')
      && !inspector.contains(target) && !bar.contains(target)
      && !dock?.contains(target) && !(dock && header.contains(target))) selectNode();
  }, { signal });
  win.addEventListener('resize', schedulePreview, { signal });
  signal.addEventListener('abort', () => {
    if (scheduled) win.cancelAnimationFrame(scheduled);
    fieldEvents?.abort();
    tools.removeAttribute('data-contours-inspecting');
    islandFrame.inert = false;
    layer.remove();
    inspector.remove();
    header.remove();
  }, { once: true });
  return { refresh, syncInspector, isOpen: () => !layer.hidden };
}
