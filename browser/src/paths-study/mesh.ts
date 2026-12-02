import { descentForHeight, project, type Frontage, type PlanPoint } from './island';

type PlanVertex = ReturnType<typeof project>;
type Vertex = PlanVertex & { level: number };
type TopKind = ReturnType<typeof descentForHeight>['pieces'][number]['kind'] | 'cap';
type Top = { kind: TopKind; vertices: Vertex[] };
type Wall = { kind: 'cliff' | 'descent-face'; vertices: Vertex[]; edge: [Vertex, Vertex] };
type Face = Top | Wall;

const epsilon = 1e-8;
const vertex = (point: PlanPoint, level: number): Vertex => ({ ...project(point), level });
const key = ({ x, y }: PlanVertex) => `${x.toFixed(8)},${y.toFixed(8)}`;
export const signedArea = (vertices: PlanVertex[]) => vertices.reduce((sum, a, i) => {
  const b = vertices[(i + 1) % vertices.length];
  return sum + a.x * b.y - b.x * a.y;
}, 0) / 2;

function top(kind: TopKind, outline: Vertex[]): Top {
  const vertices = outline.filter((a, i) => key(a) !== key(outline.at(i - 1)!));
  if (signedArea(vertices) < 0) vertices.reverse();
  return { kind, vertices };
}

export function terrainForHeight(height: number, frontage: Frontage = 'short') {
  const { switchback, pieces, cap } = descentForHeight(height, frontage);
  const tops = [top('cap', cap.map(point => vertex(point, 1)))];
  for (const piece of pieces) {
    const { kind, stations } = piece;
    if (switchback && kind === 'shelf') {
      const upper = pieces[1].stations.at(-1)!;
      const lower = pieces[3].stations[0];
      // Split the shared boundary so each ramp has its own full-width join.
      tops.push(top(kind, [
        ...stations.map(({ inner, level }) => vertex(inner, level)),
        ...stations.slice().reverse().map(({ outer, level }) => vertex(outer, level)),
        vertex(lower.inner, lower.level), vertex(upper.outer, upper.level),
      ]));
      continue;
    }
    for (let i = 1; i < stations.length; i++) {
      const a = stations[i - 1];
      const b = stations[i];
      tops.push(top(kind, [
        vertex(a.inner, a.level), vertex(b.inner, b.level),
        vertex(b.outer, b.level), vertex(a.outer, a.level),
      ]));
    }
  }

  const edges = tops.flatMap(({ kind, vertices }) => vertices.map((a, i) => ({
    kind, a, b: vertices[(i + 1) % vertices.length],
  })));
  const byDirection = new Map(edges.map(edge => [`${key(edge.a)}:${key(edge.b)}`, edge]));
  const walls: Wall[] = [];
  for (const { kind, a, b } of edges) {
    if (a.x - b.x < epsilon) continue;
    const neighbor = byDirection.get(`${key(b)}:${key(a)}`);
    const baseA = neighbor?.b ?? { ...a, level: 0 };
    const baseB = neighbor?.a ?? { ...b, level: 0 };
    if (a.level <= baseA.level + epsilon && b.level <= baseB.level + epsilon) continue;
    walls.push({
      kind: kind === 'cap' ? 'cliff' : 'descent-face',
      vertices: [a, b, baseB, baseA],
      edge: [a, b],
    });
  }
  return { switchback, tops, walls };
}

export function depthSpan(vertices: PlanVertex[], x: number): [number, number] {
  const depths = vertices.flatMap((a, i) => {
    const b = vertices[(i + 1) % vertices.length];
    if (a.x === b.x || x < Math.min(a.x, b.x) || x > Math.max(a.x, b.x)) return [];
    return [a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x)];
  });
  return [Math.min(...depths), Math.max(...depths)];
}

export function paintOrder(faces: Face[]): Face[] {
  const bounds = faces.map(({ vertices }) => ({
    min: Math.min(...vertices.map(({ x }) => x)), max: Math.max(...vertices.map(({ x }) => x)),
  }));
  const behind = faces.map(() => new Set<number>());
  // X is unchanged by elevation. Disjoint plan cells cannot change depth order
  // over their common X interval, even if they overlap in the final projection.
  for (let i = 0; i < faces.length; i++) {
    for (let j = 0; j < i; j++) {
      const min = Math.max(bounds[i].min, bounds[j].min);
      const max = Math.min(bounds[i].max, bounds[j].max);
      if (max - min < epsilon) continue;
      const x = (min + max) / 2;
      const depth = (face: Face) => depthSpan(face.vertices, x).reduce((a, b) => a + b) / 2;
      if (depth(faces[i]) > depth(faces[j])) behind[i].add(j);
      else behind[j].add(i);
    }
  }
  const ordered: Face[] = [];
  while (ordered.length < faces.length) {
    const next = behind.findIndex(deps => deps.size === 0);
    if (next < 0) throw new Error('Paths terrain faces do not have a consistent depth order');
    ordered.push(faces[next]);
    behind[next].add(next);
    behind.forEach((deps, i) => { if (i !== next) deps.delete(next); });
  }
  return ordered;
}
