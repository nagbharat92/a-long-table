import { addressId, anchor, edges, ring, TOLERANCE, type Face, type Point, type Scene, type Topology, type Vertex } from './geometry';
export const BLOCK_HEIGHT = { min: .5, max: 2.5, step: .25, initial: 1 };
export const ARTWORK_DEPTH = 2.5;
export const BEVEL_WIDTH = { min: 0, max: .20, step: .005 };
export const BEVEL_SEGMENTS = { min: 1, max: 6 };
export const BLOCK_BEVEL = { top: .10, bottom: .025, vertical: .025, segments: 2 };
type BlockBevel = Record<keyof typeof BLOCK_BEVEL, number>;
type Span = { edge?: number; from: Point; to: Point };

export function partitionBlockHeights(depth: number, preferred: number): number[] {
  const { min, max, step } = BLOCK_HEIGHT;
  if (!Number.isSafeInteger(depth / step) || depth < min || !Number.isSafeInteger(preferred / step) ||
      preferred < min || preferred > max) throw new RangeError('This depth cannot be filled with supported whole blocks.');
  const heights = Array<number>(Math.floor(depth / preferred)).fill(preferred);
  const rest = depth % preferred;
  if (rest >= min) heights.unshift(rest);
  else if (rest > 0) {
    if (preferred - (min - rest) >= min) {
      heights[0] -= min - rest;
      heights.unshift(min);
    } else heights[0] += rest;
  }
  return heights;
}

function blockProfile(topology: Topology, settings: BlockBevel, height: number) {
  const outline = ring(topology, { i: 0, j: 0 });
  const normals = outline.map((start, i) => {
    const end = outline[(i + 1) % outline.length];
    const x = end.y - start.y, y = start.x - end.x;
    const length = Math.hypot(x, y);
    return { x: x / length, y: y / length };
  });
  const apothem = outline[0].x * normals[0].x + outline[0].y * normals[0].y;
  const radius = (width: number, limit: number) => Math.min(width, BEVEL_WIDTH.max, limit);
  const { segments } = settings;
  const top = radius(settings.top, height / 2 - TOLERANCE);
  const bottom = radius(settings.bottom, height / 2 - TOLERANCE);
  const vertical = radius(settings.vertical, apothem - Math.max(top, bottom) - TOLERANCE);
  const rim: Point[] = [];
  const spans: Span[] = [];
  const corners: { tip: Point; arc: Point[] }[] = [];
  for (const [i, p] of outline.entries()) {
    const last = normals[(i + normals.length - 1) % normals.length], next = normals[i];
    if (vertical > TOLERANCE) {
      const start = Math.atan2(last.y, last.x);
      const sweep = 2 * Math.PI / outline.length;
      const scale = 1 - vertical / apothem;
      const arc = Array.from({ length: segments + 1 }, (_, j) => {
        const angle = start + sweep * j / segments;
        return j === 0 ? last : j === segments ? next : { x: Math.cos(angle), y: Math.sin(angle) };
      });
      const points = arc.map(n => ({ x: p.x * scale + vertical * n.x, y: p.y * scale + vertical * n.y }));
      corners.push({ tip: p, arc: points });
      for (const [j, n] of arc.entries()) {
        rim.push(points[j]);
        spans.push(j < segments ? { from: n, to: arc[j + 1] } : { edge: i, from: next, to: next });
      }
    } else {
      rim.push(p);
      spans.push({ edge: i, from: next, to: next });
    }
  }
  const slice = (inset: number, z: number) => rim.map(p => {
    const scale = 1 - inset / apothem;
    return { x: p.x * scale, y: p.y * scale, z };
  });
  const rings: { vertices: Vertex[]; tilt: number; inset?: number }[] = [];
  if (bottom > TOLERANCE) for (let i = segments; i > 0; i--) {
    const angle = i * Math.PI / (2 * segments);
    const inset = bottom * (1 - Math.cos(angle));
    rings.push({ vertices: slice(inset, bottom * (1 - Math.sin(angle))), tilt: -angle, inset });
  }
  rings.push({ vertices: slice(0, bottom), tilt: 0 }, { vertices: slice(0, height - top), tilt: 0 });
  if (top > TOLERANCE) for (let i = 1; i <= segments; i++) {
    const angle = i * Math.PI / (2 * segments);
    rings.push({ vertices: slice(top * (1 - Math.cos(angle)), height - top * (1 - Math.sin(angle))), tilt: angle });
  }
  return { rings, spans, top, bottom, corners };
}

/** Repeats one local block shell; only contact faces depend on neighbours. */
export function buildModularTerrain<T extends Scene & { foundationBottom: number }>(
  terrain: T, settings: BlockBevel, preferred = BLOCK_HEIGHT.min,
) {
  if (![settings.top, settings.bottom, settings.vertical].every(value => Number.isFinite(value) && value >= 0) ||
      !Number.isInteger(settings.segments) || settings.segments < BEVEL_SEGMENTS.min || settings.segments > BEVEL_SEGMENTS.max) {
    throw new RangeError('Invalid modular terrain bevel settings.');
  }
  const { topology, cells, foundationBottom } = terrain;
  const profiles = new Map<number, ReturnType<typeof blockProfile>>();
  function profileAt(height: number) {
    let profile = profiles.get(height);
    if (!profile) profiles.set(height, profile = blockProfile(topology, settings, height));
    return profile;
  }
  const standard = profileAt(preferred);
  const heights = new Map(cells.map(cell => [addressId(cell.address), anchor(topology, cell).z]));
  const stacks = new Map([...heights].map(([id, top]) => [id, partitionBlockHeights(top - foundationBottom, preferred)]));
  const belts = new Map([...stacks].map(([id, layers]) => {
    let z = foundationBottom;
    return [id, layers.map(height => {
      const { bottom, top } = profileAt(height);
      const span = [z + bottom, z + height - top] as const;
      z += height;
      return span;
    })];
  }));
  const incident = new Map<string, number>();
  const vertexKey = ({ x, y }: Point) => `${x},${y}`;
  if (standard.corners.length) for (const cell of cells) {
    for (const corner of ring(topology, cell.address)) {
      const key = vertexKey(corner);
      incident.set(key, (incident.get(key) ?? 0) + 1);
    }
  }
  const blocks: { id: string; cellId: string; bottom: number; top: number; fromTop: number; columnSize: number }[] = [];
  const faces: Face[] = [];
  for (const cell of cells) {
    const cellId = addressId(cell.address);
    const origin = anchor(topology, cell);
    const layers = stacks.get(cellId)!;
    const boundary = edges(topology, cell.address);
    const neighbours = boundary.map(edge => belts.get(addressId(edge.neighbor)) ?? []);
    let high = foundationBottom;
    for (const [layer, height] of layers.entries()) {
      const low = high;
      high += height;
      const id = `${cellId}:${layer}`;
      const profile = profileAt(height);
      blocks.push({ id, cellId, bottom: low, top: high, fromTop: layers.length - layer - 1, columnSize: layers.length });
      const at = (p: Vertex): Vertex => ({ x: origin.x + p.x, y: origin.y + p.y, z: low + p.z });
      const rings = profile.rings.map(({ vertices }) => vertices.map(at));
      const emit = (name: string, kind: Face['kind'], vertices: readonly Vertex[], clayNormals?: readonly Vertex[], edge?: number,
        cutInsets?: Face['cutInsets']) => {
        faces.push({ id: `${id}:${name}`, kind, vertices, cellId, material: cell.material, clayNormals,
          blockId: name.startsWith('junction-base:') ? undefined : id,
          edgeId: edge === undefined ? undefined : boundary[edge].id, cutInsets });
      };
      for (let r = 1; r < rings.length; r++) {
        const lower = rings[r - 1], upper = rings[r];
        const a = profile.rings[r - 1].tilt, b = profile.rings[r].tilt;
        const belt = a === 0 && b === 0;
        const normal = (point: Point, angle: number) => ({
          x: point.x * Math.cos(angle), y: point.y * Math.cos(angle), z: Math.sin(angle),
        });
        profile.spans.forEach(({ edge, from, to }, i) => {
          const j = (i + 1) % lower.length;
          if (belt && edge !== undefined && neighbours[edge].length) {
            const start = lower[i].z, end = upper[i].z;
            let cursor = start, piece = 0;
            const expose = (a: number, b: number) => {
              if (b - a <= TOLERANCE) return;
              emit(`band:${r}:${i}:${piece++}`, 'side', [
                { ...lower[i], z: a }, { ...lower[j], z: a }, { ...upper[j], z: b }, { ...upper[i], z: b },
              ], [normal(from, 0), normal(to, 0), normal(to, 0), normal(from, 0)], edge);
            };
            for (const [a, b] of neighbours[edge]) {
              if (b <= cursor || a >= end) continue;
              expose(cursor, a);
              cursor = Math.max(cursor, b);
            }
            expose(cursor, end);
            return;
          }
          emit(`band:${r}:${i}`, belt && edge !== undefined ? 'side' : 'bevel', [lower[i], lower[j], upper[j], upper[i]],
            [normal(from, a), normal(to, a), normal(to, b), normal(from, b)], belt || a < 0 ? edge : undefined,
            a < 0 ? [profile.rings[r - 1].inset ?? 0, profile.rings[r].inset ?? 0] : undefined);
        });
      }
      const floor = rings[0], roof = rings[rings.length - 1];
      if (layer === 0) {
        emit('bottom', 'bottom', [...floor].reverse());
        // The aligned corner relief can form a straight opening at enclosed junctions.
        // Back it at the common base without filling the visible grooves or changing the block.
        const cornerCells = topology === 'square' ? 4 : 3;
        profile.corners.forEach(({ tip, arc }, k) => {
          if (incident.get(vertexKey(boundary[k].start)) !== cornerCells) return;
          const base = (point: Point) => at({ ...point, z: 0 });
          for (let i = 1; i < arc.length; i++) {
            emit(`junction-base:${k}:${i}`, 'top', [base(tip), base(arc[i]), base(arc[i - 1])]);
          }
        });
      }
      if (layer === layers.length - 1) emit('top', 'top', roof);
      else if (Math.abs(profile.top - profile.bottom) > TOLERANCE) {
        // The two cap outlines are nested. Only the wider cap's overhang is exposed.
        const upward = profile.top < profile.bottom;
        const outer = upward ? roof : floor.map(p => ({ ...p, z: high }));
        const inner = upward ? floor.map(p => ({ ...p, z: high })) : roof;
        outer.forEach((start, i) => {
          const j = (i + 1) % outer.length;
          const patch = [start, outer[j], inner[j], inner[i]];
          if (upward) emit(`ledge:${i}`, 'top', patch);
          else faces.push({ id: `${cellId}:${layer + 1}:ledge:${i}`, kind: 'bottom', cellId,
            blockId: `${cellId}:${layer + 1}`, material: cell.material, vertices: patch.reverse() });
        });
      }
    }
  }
  return { scene: { ...terrain, faces }, blocks };
}
