import './paths.css';
import { el, type PilotController, type PilotShell } from '../pilot/ui';
import { selectField, slider } from '../shape-study/ui-kit/ui-kit.js';
import { cliffHeight, frontageFor, frontages, pathsSites, project, readCliffHeight, unproject } from './island';
import { paintOrder, terrainForHeight } from './mesh';

const svgNs = 'http://www.w3.org/2000/svg';
const riseScale = 0.88;
type ScreenPoint = ReturnType<typeof project>;

function points(vertices: readonly ScreenPoint[]) {
  return vertices.map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
}

function polygon(className: string) {
  const shape = document.createElementNS(svgNs, 'polygon');
  shape.classList.add(className);
  return shape;
}

function shadeFace(face: SVGPolygonElement, a: ScreenPoint, b: ScreenPoint) {
  const [ax, ay] = unproject(a.x, a.y);
  const [bx, by] = unproject(b.x, b.y);
  const dx = bx - ax;
  const dy = by - ay;
  const light = (0.8 * dy - 0.6 * dx) / Math.hypot(dx, dy);
  face.style.setProperty('--paths-face-light', `${Math.round(52 + 39 * light)}%`);
}

export function mountPathsStudy(shell: PilotShell, parameters: URLSearchParams): PilotController {
  let height = readCliffHeight(parameters);
  let frontage = frontageFor(parameters.get('edge'));
  const scene = document.createElementNS(svgNs, 'svg');
  scene.classList.add('paths-island');
  scene.setAttribute('role', 'img');

  const shore = polygon('paths-shore');
  const mesh = document.createElementNS(svgNs, 'g');
  scene.append(shore, mesh);
  shell.stage.append(scene);
  shell.subject.append(el('h1', '', 'Paths'), el('p', 'p-muted', 'One descent along the cliff.'));

  const edge = selectField('Cliff edge', frontages, {
    value: frontage, signal: shell.signal,
    onChange(value) {
      frontage = frontageFor(value);
      if (frontage === 'short') parameters.delete('edge');
      else parameters.set('edge', frontage);
      saveLocation();
      render();
    },
  });
  const control = slider('Cliff height', {
    min: cliffHeight.min, max: cliffHeight.max, value: height, signal: shell.signal,
    format: value => `${value} wu`,
    onInput(value) {
      height = value;
      parameters.set('height', String(height));
      saveLocation();
      render();
    },
  });
  const note = el('p', 'p-muted', 'The coastline stays fixed as the cliff rises.');
  note.id = 'paths-height-note';
  control.input.setAttribute('aria-describedby', note.id);
  shell.toolsContent.append(edge.root, control.root, note);

  function saveLocation() {
    const query = parameters.toString();
    history.replaceState(history.state, '', query ? `#/paths?${query}` : '#/paths');
  }

  function render() {
    const rise = height * riseScale;
    const { rim, back, viewBox } = pathsSites[frontage];
    scene.setAttribute('viewBox', viewBox);
    shore.setAttribute('points', points(rim.map(project)));
    const { switchback, tops, walls } = terrainForHeight(height, frontage);
    const raised = ({ x, y, level }: ScreenPoint & { level: number }) => ({ x, y: y - rise * level });
    const shapes = paintOrder([...tops, ...walls]).flatMap(face => {
      const { kind, vertices } = face;
      const shape = polygon(kind === 'cap' ? 'paths-rim'
        : 'edge' in face ? `paths-${kind}` : 'paths-descent-piece');
      shape.setAttribute('points', points(vertices.map(raised)));
      if ('edge' in face) shadeFace(shape, ...face.edge);
      else if (kind !== 'cap') shape.dataset.piece = kind;
      if (kind !== 'cap' && kind !== 'cliff') return [shape];
      const edge = document.createElementNS(svgNs, 'polyline');
      edge.classList.add('paths-rim-edge');
      const outline = 'edge' in face ? face.edge : back.map(point => ({ ...project(point), level: 1 }));
      edge.setAttribute('points', points(outline.map(raised)));
      return [shape, edge];
    });
    mesh.replaceChildren(...shapes);
    scene.dataset.switchbacks = switchback ? '1' : '0';
    const island = frontage === 'short' ? 'Small island' : 'Long-edge island';
    const descent = switchback ? 'switchback descent' : 'single cliffside descent';
    scene.setAttribute('aria-label', `${island} with a ${descent}`);
    control.input.setAttribute('aria-valuetext', `${height} world ${height === 1 ? 'unit' : 'units'}`);
  }
  render();

  return { destroy: () => scene.remove(), snapshot: () => ({ height, edge: frontage }) };
}
