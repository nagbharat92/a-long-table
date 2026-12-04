import type { Point, Registration } from './definition';

const svg = 'http://www.w3.org/2000/svg';
const anchors = [['root', 'Root'], ['leftFoot', 'Left foot'], ['rightFoot', 'Right foot']] as const;
const corners = ['nw', 'ne', 'sw', 'se'] as const;
export type Handle = typeof anchors[number][0] | typeof corners[number];

export function updateAnchor(registration: Registration, handle: Handle, point: Point): Registration {
  if (handle === 'root' || handle === 'leftFoot' || handle === 'rightFoot') {
    return { ...registration, [handle]: { ...registration[handle], ...point } };
  }
  const head = registration.head;
  const right = head.x + head.width, bottom = head.y + head.height;
  const west = handle.endsWith('w'), north = handle.startsWith('n');
  const x = west ? Math.min(point.x, right - 1) : head.x;
  const y = north ? Math.min(point.y, bottom - 1) : head.y;
  return { ...registration, head: {
    x, y, width: (west ? right : Math.max(point.x, x + 1)) - x,
    height: (north ? bottom : Math.max(point.y, y + 1)) - y,
  } };
}

export function createRegistrationGuides() {
  const element = document.createElementNS(svg, 'svg');
  element.classList.add('p-character-guides');
  element.setAttribute('aria-hidden', 'true');
  const add = <T extends keyof SVGElementTagNameMap>(tag: T, className: string) => {
    const node = document.createElementNS(svg, tag);
    node.classList.add(className);
    element.append(node);
    return node;
  };
  const image = add('rect', 'p-character-image-bounds');
  const ground = add('line', 'p-character-ground');
  const head = add('rect', 'p-character-head-bounds');
  const headLabel = add('text', 'p-character-guide-label');
  headLabel.textContent = 'Head bounds';
  const hit = (handle: Handle, className: string, radius: number) => {
    const node = add('circle', className);
    node.dataset.handle = handle;
    node.setAttribute('r', String(radius));
    return node;
  };
  const headHandles = corners.map(handle => hit(handle, 'p-character-head-handle', 5));
  const footAndRoot = anchors.map(([handle, text]) => {
    const node = hit(handle, handle === 'root' ? 'p-character-root-handle' : 'p-character-foot-handle', 6);
    const label = add('text', 'p-character-guide-label');
    label.textContent = text;
    return { handle, node, label };
  });
  const attr = (node: SVGElement, values: Record<string, number>) => {
    for (const [name, value] of Object.entries(values)) node.setAttribute(name, String(value));
  };
  const rect = (node: SVGRectElement, a: Point, b: Point) =>
    attr(node, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
  return {
    element,
    draw(registration: Registration, width: number, height: number, project: (point: Point) => Point) {
      const start = project({ x: 0, y: 0 }), end = project({ x: width, y: height });
      rect(image, start, end);
      const root = project(registration.root);
      attr(ground, { x1: start.x, x2: end.x, y1: root.y, y2: root.y });
      const { x, y, width: w, height: h } = registration.head;
      const limits = [project({ x, y }), project({ x: x + w, y }), project({ x, y: y + h }), project({ x: x + w, y: y + h })];
      rect(head, limits[0], limits[3]);
      attr(headLabel, { x: Math.min(limits[0].x, limits[1].x), y: limits[0].y - 10 });
      headHandles.forEach((node, i) => attr(node, { cx: limits[i].x, cy: limits[i].y }));
      const centerX = (start.x + end.x) / 2;
      for (const { handle, node, label } of footAndRoot) {
        const point = project(registration[handle]);
        const inactive = handle !== 'root' && registration[handle].active === false;
        node.toggleAttribute('data-inactive', inactive);
        label.toggleAttribute('data-inactive', inactive);
        const outside = point.x >= centerX ? 1 : -1;
        attr(node, { cx: point.x, cy: point.y });
        attr(label, handle === 'root' ? { x: point.x, y: point.y + 21 } : { x: point.x + 12 * outside, y: point.y - 11 });
        label.setAttribute('text-anchor', handle === 'root' ? 'middle' : outside < 0 ? 'end' : 'start');
      }
    },
  };
}
