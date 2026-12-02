import { islandColumns } from './island-preset';

export type Topology = 'square' | 'hex';
export type Address = { i: number; j: number }; // Hex: axial q, r.
export type Point = { x: number; y: number };
export type Vertex = Point & { z: number };
export type Cell = { address: Address; level: number; material: 'clay' | 'light' | 'dark'; characters?: number };
export type Face = {
  id: string;
  kind: 'top' | 'bottom' | 'side' | 'bevel' | 'water' | 'character';
  vertices: readonly Vertex[];
  cellId?: string;
  edgeId?: string;
  material?: Cell['material'];
  clayNormals?: readonly Vertex[];
  blockId?: string;
  cutInsets?: readonly [number, number];
};
export type Scene = { topology: Topology; cells: readonly Cell[]; faces: readonly Face[]; water: boolean };
type Edge = { id: string; start: Point; end: Point; neighbor: Address };
type Check = { label: string; pass: boolean; detail: string };

// Absolute tolerance in world units (or square world units for area checks).
export const TOLERANCE = 1e-9;
export const FOUNDATION_LEVEL = -6;
export const ELEVATION_STEP = 0.25;
export const MIN_LAB_ELEVATION_LEVEL = -16;
export const MAX_LAB_ELEVATION_LEVEL = 24;
export const CHARACTER_HEIGHT = 1;
export const SEA_LEVEL = 0;
export const SQUARE_SIDE = 2.5;
export const TILE_AREA = SQUARE_SIDE ** 2;
export const HEX_RADIUS = Math.sqrt((2 * TILE_AREA) / (3 * Math.sqrt(3)));
export const CAMERA_YAW_DEGREES = 45;
export const CAMERA_ELEVATION_DEGREES = 40;

const hexHalfWidth = Math.sqrt(3) * HEX_RADIUS / 2;
const corners = {
  square: [[-1, -1], [1, -1], [1, 1], [-1, 1]],
  hex: [[1, 1], [0, 2], [-1, 1], [-1, -1], [0, -2], [1, -1]],
} as const;
// Offset at edge k crosses from ring[k] to ring[(k+1) % n].
const neighbors = {
  square: [[0, -1], [1, 0], [0, 1], [-1, 0]],
  hex: [[0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1], [1, 0]],
} as const;

export function addressId({ i, j }: Address): string {
  return `${i},${j}`;
}

export function center(topology: Topology, { i, j }: Address): Point {
  return topology === 'square'
    ? { x: SQUARE_SIDE * i, y: SQUARE_SIDE * j }
    : { x: (2 * i + j) * hexHalfWidth, y: 3 * j * (HEX_RADIUS / 2) };
}

// Counterclockwise viewed from +Z. Hex starts at 30°, square at its lower-left in world XY.
// The integer corner lattice makes each incident cell compute identical shared endpoints.
export function ring(topology: Topology, { i, j }: Address): readonly Point[] {
  return topology === 'square'
    ? corners.square.map(([dx, dy]) => ({ x: (2 * i + dx) * (SQUARE_SIDE / 2), y: (2 * j + dy) * (SQUARE_SIDE / 2) }))
    : corners.hex.map(([dx, dy]) => ({ x: (2 * i + j + dx) * hexHalfWidth, y: (3 * j + dy) * (HEX_RADIUS / 2) }));
}

export function neighbor(topology: Topology, { i, j }: Address, edge: number): Address {
  const offset = neighbors[topology][edge];
  if (!offset) throw new RangeError(`Invalid ${topology} edge ${edge}`);
  return { i: i + offset[0], j: j + offset[1] };
}

export function edges(topology: Topology, address: Address): readonly Edge[] {
  const points = ring(topology, address);
  return points.map((start, k) => {
    const across = neighbor(topology, address, k);
    const ids = [addressId(address), addressId(across)];
    if (address.i > across.i || (address.i === across.i && address.j > across.j)) ids.reverse();
    return { id: ids.join('|'), start, end: points[(k + 1) % points.length], neighbor: across };
  });
}

export function anchor(topology: Topology, cell: Cell): Vertex {
  return { ...center(topology, cell.address), z: cell.level * ELEVATION_STEP };
}

export function orthographicProjection(yawDegrees: number, elevationDegrees: number) {
  const yaw = yawDegrees * Math.PI / 180;
  const elevation = elevationDegrees * Math.PI / 180;
  const cosYaw = Math.cos(yaw), sinYaw = Math.sin(yaw);
  const cosElevation = Math.cos(elevation), sinElevation = Math.sin(elevation);
  return {
    /** Unit scale, x right, y down, depth increasing toward the orthographic camera. */
    project({ x, y, z }: Vertex): Point & { depth: number } {
      const rotatedY = x * sinYaw + y * cosYaw;
      return {
        x: x * cosYaw - y * sinYaw,
        y: rotatedY * sinElevation - z * cosElevation,
        depth: rotatedY * cosElevation + z * sinElevation,
      };
    },
    /** Intersect the screen point's orthographic ray with the given world height. */
    inverse(point: Point, z: number): Vertex {
      const rotatedY = (point.y + z * cosElevation) / sinElevation;
      return { x: point.x * cosYaw + rotatedY * sinYaw, y: -point.x * sinYaw + rotatedY * cosYaw, z };
    },
  };
}

export const { project, inverse } = orthographicProjection(CAMERA_YAW_DEGREES, CAMERA_ELEVATION_DEGREES);

/** Right-handed Y-up renderer axes; the renderer's X and -Z span world XY. */
export function toRendererAxes({ x, y, z }: Vertex): Vertex {
  return { x, y: z, z: -y };
}

const atHeight = (points: readonly Point[], z: number): readonly Vertex[] => points.map(p => ({ ...p, z }));

// Ring edges have the solid on their left; rising from the bottom edge in this order faces outward.
function wallVertices(start: Point, end: Point, low: number, high: number): readonly Vertex[] {
  return [{ ...start, z: low }, { ...end, z: low }, { ...end, z: high }, { ...start, z: high }];
}

function topFace(topology: Topology, cell: Cell, origin: Vertex): Face {
  const cellId = addressId(cell.address);
  return { id: `top:${cellId}`, kind: 'top', cellId, material: cell.material,
    vertices: atHeight(ring(topology, cell.address), origin.z) };
}

function sideFace(edge: Edge, cell: Cell, low: number, high: number): Face {
  return { id: `side:${edge.id}`, kind: 'side', cellId: addressId(cell.address), edgeId: edge.id,
    material: cell.material, vertices: wallVertices(edge.start, edge.end, low, high) };
}

function addColumnFaces(faces: Face[], topology: Topology, cell: Cell, origin: Vertex,
  neighborHeight: (address: Address) => number) {
  faces.push(topFace(topology, cell, origin));
  for (const edge of edges(topology, cell.address)) {
    const low = neighborHeight(edge.neighbor);
    if (low < origin.z) faces.push(sideFace(edge, cell, low, origin.z));
  }
}

export function signedArea(points: readonly Point[]): number {
  return points.slice(1, -1).reduce((sum, p, k) => sum + cross(points[0], p, points[k + 2]) / 2, 0);
}

export const MAX_EXTRUSION = 2.5;

function checkExtrusion(extrusion: number) {
  if (!Number.isFinite(extrusion) || extrusion < 0 || extrusion > MAX_EXTRUSION) {
    throw new RangeError(`Extrusion must be between 0 and ${MAX_EXTRUSION} world units.`);
  }
}

export function buildPrimitive(topology: Topology, extrusion: number) {
  checkExtrusion(extrusion);
  const cell: Cell = { address: { i: 0, j: 0 }, level: 0, material: 'clay' };
  const origin = anchor(topology, cell);
  const top = topFace(topology, cell, origin);
  const walls = extrusion === 0 ? [] : edges(topology, cell.address)
    .map(edge => sideFace(edge, cell, origin.z - extrusion, origin.z));
  const base = extrusion === 0 ? [] : [...atHeight(top.vertices, origin.z - extrusion)].reverse();
  const area = signedArea(top.vertices);
  // Both canonical rings have parallel opposing sides perpendicular to X.
  const xs = top.vertices.map(point => point.x);
  const width = Math.max(...xs) - Math.min(...xs);
  return { top, walls, base, anchor: origin, area, width, extrusion, volume: area * extrusion };
}

/** Return the tile top and all exterior walls down to an absolute world Z, independent of neighbours. */
export function buildIsolatedColumn(topology: Topology, cell: Cell, foundationBottom: number): readonly Face[] {
  const origin = anchor(topology, cell);
  if (!Number.isFinite(foundationBottom) || foundationBottom > origin.z) {
    throw new RangeError('Tile foundation must be finite and at or below the tile top.');
  }
  const faces: Face[] = [];
  addColumnFaces(faces, topology, cell, origin, () => foundationBottom);
  return faces;
}

export function isolatedTileFaces(topology: Topology, depth: number): readonly Face[] {
  if (!Number.isFinite(depth) || depth < 0) throw new RangeError('Invalid tile reference depth.');
  return buildIsolatedColumn(topology, { address: { i: 0, j: 0 }, level: 0, material: 'clay' }, -depth);
}

export const arrangements = [
  { value: 'single', label: 'Single' },
  { value: 'pair', label: 'Pair' },
  { value: 'junction', label: 'Junction' },
  { value: 'cluster', label: 'Cluster' },
  { value: 'island', label: 'Island' },
] as const;
export type Arrangement = typeof arrangements[number]['value'];
const latticeOrigin = { i: 0, j: 0 };
const pointId = ({ x, y }: Point) => `${x},${y}`;

function arrangementAddresses(topology: Topology, arrangement: Arrangement): Address[] {
  const across = (edge: number) => neighbor(topology, latticeOrigin, edge);
  switch (arrangement) {
    case 'single': return [latticeOrigin];
    case 'pair': return [latticeOrigin, across(topology === 'square' ? 1 : 5)];
    case 'junction': return topology === 'square'
      ? [latticeOrigin, across(1), { i: 1, j: 1 }, across(2)]
      : [latticeOrigin, across(5), across(0)];
    case 'cluster': return topology === 'hex'
      ? [latticeOrigin, ...neighbors.hex.map((_, edge) => across(edge))]
      : [-1, 0, 1].flatMap(j => [-1, 0, 1].map(i => ({ i, j })));
    case 'island': return islandColumns.map(({ address }) => address);
  }
}

export function arrangementElevations(arrangement: Arrangement): Map<string, number> {
  return new Map(arrangement === 'island' ? islandColumns.map(({ address, elevation }) =>
    [addressId(address), elevation / ELEVATION_STEP]) : []);
}

export function buildFlatArrangement(topology: Topology, arrangement: Arrangement, extrusion: number) {
  checkExtrusion(extrusion);
  const addresses = arrangementAddresses(topology, arrangement);
  const occupied = new Set(addresses.map(addressId));
  const exterior: Edge[] = [];
  const gridEdges = new Map<string, Edge>();
  const tiles = addresses.map(address => {
    const cell: Cell = { address, level: 0, material: 'clay' };
    const origin = anchor(topology, cell);
    for (const edge of edges(topology, address)) {
      if (!gridEdges.has(edge.id)) gridEdges.set(edge.id, edge);
      if (!occupied.has(addressId(edge.neighbor))) exterior.push(edge);
    }
    return { address, anchor: origin, top: topFace(topology, cell, origin) };
  });

  // Fixed arrangements have one exterior loop, with no holes or point-only joins.
  const byStart = new Map(exterior.map(edge => [pointId(edge.start), edge]));
  const rim: Point[] = [];
  let current = exterior[0];
  for (let i = 0; i < exterior.length; i++) {
    rim.push(current.start);
    byStart.delete(pointId(current.start));
    const next = byStart.get(pointId(current.end));
    if (i === exterior.length - 1 && pointId(current.end) === pointId(exterior[0].start)) break;
    if (!next) throw new Error('The Geometry Lab arrangement does not have one continuous exterior.');
    current = next;
  }
  const outline = rim.filter((point, i) => Math.abs(cross(
    rim[(i + rim.length - 1) % rim.length], point, rim[(i + 1) % rim.length],
  )) > TOLERANCE);
  const walls: Face[] = extrusion === 0 ? [] : outline.map((start, i) => ({
    id: `rim:${i}`, kind: 'side', material: 'clay',
    vertices: wallVertices(start, outline[(i + 1) % outline.length], -extrusion, 0),
  }));
  return {
    tiles, gridEdges: [...gridEdges.values()], exterior, outline: atHeight(outline, 0), walls,
    area: tiles.reduce((sum, tile) => sum + signedArea(tile.top.vertices), 0),
  };
}

export function buildElevatedArrangement(
  topology: Topology, arrangement: Arrangement, extrusion: number, levels: ReadonlyMap<string, number>,
): Scene & { foundationBottom: number } {
  checkExtrusion(extrusion);
  const cells: Cell[] = arrangementAddresses(topology, arrangement).map(address => ({
    address, level: levels.get(addressId(address)) ?? 0, material: 'clay',
  }));
  const byId = new Map(cells.map(cell => [addressId(cell.address), cell]));
  const foundationBottom = Math.min(SEA_LEVEL, ...cells.map(cell => cell.level * ELEVATION_STEP)) - extrusion;
  const height = (address: Address) => {
    const cell = byId.get(addressId(address));
    return cell ? cell.level * ELEVATION_STEP : foundationBottom;
  };
  const faces: Face[] = [];
  for (const cell of cells) {
    if (!Number.isInteger(cell.level) || cell.level < MIN_LAB_ELEVATION_LEVEL || cell.level > MAX_LAB_ELEVATION_LEVEL) {
      throw new RangeError(`Invalid Geometry Lab elevation for ${addressId(cell.address)}.`);
    }
    addColumnFaces(faces, topology, cell, anchor(topology, cell), height);
  }
  return { topology, cells, faces, water: false, foundationBottom };
}

export function arrangementWater(terrain: Pick<Scene, 'topology' | 'cells'>): Face[] {
  return terrain.cells.filter(cell => cell.level * ELEVATION_STEP < SEA_LEVEL).map(({ address }) => {
    const cellId = addressId(address);
    return { id: `water:${cellId}`, kind: 'water', cellId, vertices: atHeight(ring(terrain.topology, address), SEA_LEVEL) };
  });
}

function waterFootprints(topology: Topology, cells: ReadonlyMap<string, Cell>): Map<string, Address> {
  const footprints = new Map<string, Address>();
  for (const [id, cell] of cells) {
    if (cell.level * ELEVATION_STEP >= SEA_LEVEL) continue;
    footprints.set(id, cell.address);
    // One finite apron of empty edge-neighbours, seeded by submerged terrain only.
    for (let k = 0; k < neighbors[topology].length; k++) {
      const across = neighbor(topology, cell.address, k);
      const acrossId = addressId(across);
      if (!cells.has(acrossId)) footprints.set(acrossId, across);
    }
  }
  return footprints;
}

function characterFaces(origin: Vertex, cellId: string, count: number): Face[] {
  const faces: Face[] = [];
  // Same world-space dimensions and offsets for both candidates; this isn't gameplay capacity.
  const spacing = Math.min(0.7, 1.4 / Math.max(1, count - 1));
  const halfWidth = Math.min(0.16, spacing / 3);
  const halfDepth = 0.135;
  const high = origin.z + CHARACTER_HEIGHT;
  for (let i = 0; i < count; i++) {
    const id = `character:${cellId}:${i}`;
    const x = origin.x + (i - (count - 1) / 2) * spacing;
    const { y } = origin;
    const footprint = [
      { x: x - halfWidth, y: y - halfDepth }, { x: x + halfWidth, y: y - halfDepth },
      { x: x + halfWidth, y: y + halfDepth }, { x: x - halfWidth, y: y + halfDepth },
    ];
    // The bottom is flush with the terrain top: no coincident bottom cap.
    faces.push({ id: `${id}:top`, kind: 'character', cellId, vertices: atHeight(footprint, high) });
    footprint.forEach((start, k) => {
      const end = footprint[(k + 1) % footprint.length];
      faces.push({ id: `${id}:side:${k}`, kind: 'character', cellId, vertices: wallVertices(start, end, origin.z, high) });
    });
  }
  return faces;
}

function validCell(cell: Cell): boolean {
  return Number.isSafeInteger(cell.address.i) && Number.isSafeInteger(cell.address.j)
    && Number.isSafeInteger(cell.level) && cell.level >= FOUNDATION_LEVEL
    && Number.isSafeInteger(cell.characters ?? 0) && (cell.characters ?? 0) >= 0;
}

export function buildScene(
  topology: Topology, cells: readonly Cell[], { water = false, characters = true }: { water?: boolean; characters?: boolean } = {},
): Scene {
  const byId = new Map<string, Cell>();
  for (const cell of cells) {
    const id = addressId(cell.address);
    if (!validCell(cell)) throw new RangeError(`Invalid address, elevation or character count for cell ${id}`);
    if (byId.has(id)) throw new RangeError(`Duplicate cell ${id}`);
    byId.set(id, cell);
  }
  const faces: Face[] = [];
  for (const [cellId, cell] of byId) {
    const origin = anchor(topology, cell);
    addColumnFaces(faces, topology, cell, origin,
      address => (byId.get(addressId(address))?.level ?? FOUNDATION_LEVEL) * ELEVATION_STEP);
    if (characters && cell.characters) faces.push(...characterFaces(origin, cellId, cell.characters));
  }
  if (water) {
    for (const [cellId, address] of waterFootprints(topology, byId)) {
      faces.push({ id: `water:${cellId}`, kind: 'water', cellId, vertices: atHeight(ring(topology, address), SEA_LEVEL) });
    }
  }
  return { topology, cells, faces, water };
}

/** A connected composition is nonempty and joined by edges, not just touching corners. */
export function connected(topology: Topology, cells: readonly Cell[]): boolean {
  if (!cells.length) return false;
  const remaining = new Set(cells.map(cell => addressId(cell.address)));
  const queue = [cells[0].address];
  remaining.delete(addressId(queue[0]));
  for (const address of queue) {
    for (let k = 0; k < neighbors[topology].length; k++) {
      const across = neighbor(topology, address, k);
      if (remaining.delete(addressId(across))) queue.push(across);
    }
  }
  return remaining.size === 0;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const cross = (a: Point, b: Point, p: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
const close = (a: number, b: number) => Math.abs(a - b) <= TOLERANCE;
const matches = (actual: readonly Vertex[], expected: readonly Vertex[]) =>
  actual.length === expected.length && actual.every((p, k) => distance(p, expected[k]) <= TOLERANCE && close(p.z, expected[k].z));

export function validateScene(scene: Scene): readonly Check[] {
  const { topology, cells, faces, water } = scene;
  const byId = new Map(cells.map(cell => [addressId(cell.address), cell]));
  const tops = faces.filter(face => face.kind === 'top');
  const sides = faces.filter(face => face.kind === 'side');
  const surface = faces.filter(face => face.kind === 'water');
  const topById = new Map(tops.map(face => [face.cellId, face]));
  const sideByEdge = new Map(sides.map(face => [face.edgeId, face]));
  const waterById = new Map(surface.map(face => [face.cellId, face]));
  const validCells = cells.filter(validCell).length;
  let areaError = 0, endpointError = 0, anchorError = 0, inverseError = 0;
  let joinedEdges = 0, equalJoins = 0, reciprocal = true, roofs = true;
  let expectedWalls = 0, validWalls = 0, expectedBoundaryWalls = 0, equalJoinWalls = 0;

  for (const [id, cell] of byId) {
    const roof = topById.get(id);
    const origin = anchor(topology, cell);
    const boundary = ring(topology, cell.address);
    roofs &&= !!roof && roof.material === cell.material && matches(roof.vertices, atHeight(boundary, origin.z));
    if (roof && roof.vertices.length >= 3) {
      const points = roof.vertices;
      const area = signedArea(points);
      const centroid = points.reduce((sum, p) => ({ x: sum.x + p.x / points.length, y: sum.y + p.y / points.length,
        z: sum.z + p.z / points.length }), { x: 0, y: 0, z: 0 });
      areaError = Math.max(areaError, Math.abs(area - TILE_AREA));
      anchorError = Math.max(anchorError, Math.abs(origin.z - centroid.z), distance(project(origin), project(centroid)));
      for (const p of [origin, ...points]) inverseError = Math.max(inverseError, distance(inverse(project(p), p.z), p));
    }
    for (const edge of edges(topology, cell.address)) {
      const acrossId = addressId(edge.neighbor);
      const across = byId.get(acrossId);
      if (across && id < acrossId) {
        joinedEdges++;
        if (across.level === cell.level) {
          equalJoins++;
          if (sideByEdge.has(edge.id)) equalJoinWalls++;
        }
        const back = edges(topology, across.address).find(candidate => addressId(candidate.neighbor) === id);
        reciprocal &&= back?.id === edge.id;
        if (back) endpointError = Math.max(endpointError, distance(edge.start, back.end), distance(edge.end, back.start));
      }
      const lowerLevel = across?.level ?? FOUNDATION_LEVEL;
      if (lowerLevel >= cell.level) continue;
      expectedWalls++;
      if (!across) expectedBoundaryWalls++;
      const side = sideByEdge.get(edge.id);
      if (side?.cellId === id && side.material === cell.material
        && matches(side.vertices, wallVertices(edge.start, edge.end, lowerLevel * ELEVATION_STEP, origin.z))) validWalls++;
    }
  }

  const expectedWater = water ? waterFootprints(topology, byId) : new Map<string, Address>();
  const waterMatches = [...expectedWater].every(([id, address]) => {
    const face = waterById.get(id);
    return face && matches(face.vertices, atHeight(ring(topology, address), SEA_LEVEL));
  });
  const wetLand = surface.filter(face => byId.has(face.cellId ?? '')).length;
  const proxies = new Map<string, Face[]>();
  for (const face of faces) {
    if (face.kind !== 'character') continue;
    const id = face.id.split(':').slice(0, 3).join(':');
    let proxy = proxies.get(id);
    if (!proxy) proxies.set(id, proxy = []);
    proxy.push(face);
  }
  const proxyCounts = new Map<string, number>();
  const proxyGeometry = [...proxies.values()].every(group => {
    const id = group[0].cellId;
    const cell = id && byId.get(id);
    if (!cell || group.length !== 5 || group.some(face => face.cellId !== id || face.vertices.length !== 4)) return false;
    proxyCounts.set(id, (proxyCounts.get(id) ?? 0) + 1);
    const feet = anchor(topology, cell).z;
    const head = feet + CHARACTER_HEIGHT;
    const points = group.flatMap(face => face.vertices);
    const tile = edges(topology, cell.address);
    return close(Math.min(...points.map(p => p.z)), feet) && close(Math.max(...points.map(p => p.z)), head)
      && points.every(p => (close(p.z, feet) || close(p.z, head)) && tile.every(e => cross(e.start, e.end, p) >= -TOLERANCE));
  });
  const specifiedProxies = cells.reduce((sum, cell) => sum + (cell.characters ?? 0), 0);

  return [
    { label: 'Cell addresses and levels', pass: validCells === cells.length && byId.size === cells.length,
      detail: `${byId.size} unique addresses; ${validCells}/${cells.length} cells on integer coordinates and levels at or above ${FOUNDATION_LEVEL}.` },
    { label: 'Edge-connected composition', pass: connected(topology, cells), detail: `${byId.size} occupied cells; corner contact does not connect them.` },
    { label: 'Canonical area and material', pass: roofs && tops.length === cells.length && areaError <= TOLERANCE,
      detail: `${tops.length}/${cells.length} roofs; ${TILE_AREA} units² target with max signed-area error ${areaError.toExponential(2)}.` },
    { label: 'Reciprocal edges', pass: reciprocal && endpointError <= TOLERANCE,
      detail: `${joinedEdges} joined edges; max reversed-endpoint distance ${endpointError.toExponential(2)}.` },
    { label: 'Exposed walls only', pass: validWalls === expectedWalls && sides.length === expectedWalls,
      detail: `${validWalls}/${expectedWalls} walls match edge and height (${sides.length} drawn); ${expectedBoundaryWalls} boundary walls expected down to z=${FOUNDATION_LEVEL * ELEVATION_STEP}. ${equalJoinWalls}/${equalJoins} equal joins have walls; expected none.` },
    { label: 'Anchors and inverse projection', pass: roofs && anchorError <= TOLERANCE && inverseError <= TOLERANCE,
      detail: `Max projected roof-center error ${anchorError.toExponential(2)}; max inverse error ${inverseError.toExponential(2)} (unit scale).` },
    { label: 'Finite water at z=0', pass: waterMatches && surface.length === expectedWater.size && waterById.size === surface.length,
      detail: `${surface.length}/${expectedWater.size} patches: ${wetLand} over occupied cells, ${surface.length - wetLand} apron; level-zero cells stay dry.${water ? '' : ' Water hidden.'}` },
    { label: 'Character ground contact', pass: proxyGeometry && (!proxies.size || cells.every(c => (proxyCounts.get(addressId(c.address)) ?? 0) === (c.characters ?? 0))),
      detail: `${proxies.size}/${specifiedProxies} proxies shown; each drawn proxy must sit on its own tile and span ${CHARACTER_HEIGHT} unit.${!proxies.size && specifiedProxies ? ' No proxy geometry to check.' : ''}` },
  ];
}
