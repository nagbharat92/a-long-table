import { seededRandom } from '../core/random';
import { addressId, anchor, CAMERA_ELEVATION_DEGREES, CAMERA_YAW_DEGREES, center, ELEVATION_STEP, inverse, project, ring, SQUARE_SIDE,
  type Address, type Cell, type Face, type Point, type Scene, type Vertex } from '../geometry-lab/geometry';
import { BLOCK_BEVEL, buildModularTerrain } from '../geometry-lab/modular-terrain';
import { fittedReferenceFrame, type Frame, type Raster } from '../geometry-lab/reference';
import { decodeArtwork } from '../geometry-lab/source-artwork';
import type { RasterRequest, WorkerInput, WorkerOutput } from '../surface-lab/raster-worker';
import type { GridSize } from './formation';
import earthUrl from './terrain/grassy-earth-cube.png';
import grassyUrl from './terrain/grassy-cube.png';

type Tile = { address: Address; center: Vertex; outline: readonly Point[] };
export type BoardTerrain = 'flat' | 'step' | 'cross';

export type RoofReceiver = {
  corners: readonly Point[];
  z?: number;
  castOnly?: boolean;
  /** Visible roof pixels in projected world coordinates; shared by all roofs on this plane. */
  visiblePath?: Path2D;
};

export interface CharacterWorld {
  /** Center and size of the terrain, without raster padding, in projected world units. */
  bounds: { x: number; y: number; width: number; height: number };
  size: GridSize;
  tileWidth: number;
  terrain: BoardTerrain;
  water?: Tile;
  tile(address: Address): Tile | undefined;
  pick(point: Point): Tile | undefined;
  receivers: readonly RoofReceiver[];
  draw(ctx: CanvasRenderingContext2D): void;
}

// Fixed output budget: the viewport can reuse this image at any device density.
const RASTER_LONG_EDGE = 2048;
const WORKER_IDLE_MS = 15_000;
const CHARACTER_BOARD_BLOCK_HEIGHT = 1;
const grassArtwork = [{ name: 'Grassy Earth Terrain Cube', url: earthUrl }, { name: 'Grassy Terrain Cube', url: grassyUrl }];
const random = seededRandom(42);
const boardArt = Array.from({ length: 36 }, () => Math.floor(random() * grassArtwork.length));

function projectPoint(vertex: Vertex): Point {
  const { x, y } = project(vertex);
  return { x, y };
}

type GrassSetup = Extract<WorkerInput, { variants: readonly unknown[] }>;

async function exchange(worker: Worker, input: WorkerInput, transfer: Transferable[] = []) {
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  try {
    return await new Promise<Exclude<WorkerOutput, { error: string }>>((resolve, reject) => {
      worker.addEventListener('error', event => {
        event.preventDefault();
        reject(new Error(event.message || 'Character Lab grass renderer could not start.'));
      }, options);
      worker.addEventListener('messageerror', () => {
        reject(new Error('Character Lab could not read the grass renderer response.'));
      }, options);
      worker.addEventListener('message', ({ data }: MessageEvent<WorkerOutput>) => {
        if ('error' in data) reject(new Error(data.error));
        else resolve(data);
      }, options);
      worker.postMessage(input, transfer);
    });
  } finally {
    listeners.abort();
  }
}

function grassRenderer(setup: Omit<GrassSetup, 'variants'>) {
  let worker: Worker | undefined;
  let queue = Promise.resolve();
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  function close() {
    worker?.terminate();
    worker = undefined;
  }

  async function render(request: RasterRequest, signal: AbortSignal): Promise<Raster> {
    signal.throwIfAborted();
    if (!worker) {
      const variants = await Promise.all(grassArtwork.map(async ({ name, url }) => {
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error(`Character Lab could not load ${name} (${response.status}).`);
        const { image } = await decodeArtwork(await response.blob(), false);
        return { name, image };
      }));
      signal.throwIfAborted();
      worker = new Worker(new URL('../surface-lab/raster-worker.ts', import.meta.url), { type: 'module' });
      try {
        const response = await exchange(worker, { ...setup, variants }, variants.map(({ image }) => image.data.buffer));
        if (!('ready' in response)) throw new Error('Character Lab grass renderer did not initialize.');
      } catch (error) {
        close();
        throw error;
      }
    }
    signal.throwIfAborted();
    try {
      const response = await exchange(worker, request);
      if (!('raster' in response)) throw new Error('Character Lab grass renderer did not return a raster.');
      return response.raster;
    } catch (error) {
      close();
      throw error;
    }
  }

  return (request: RasterRequest, signal: AbortSignal) => {
    signal.throwIfAborted();
    clearTimeout(idleTimer);
    // Let an active raster finish and keep its registration. Superseded queued requests never reach the worker.
    const raster = queue.then(() => render(request, signal));
    const settled = () => { if (queue === done) idleTimer = setTimeout(close, WORKER_IDLE_MS); };
    const done = raster.then(settled, settled);
    queue = done;
    return new Promise<Raster>((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      void raster.then(resolve, reject).then(() => signal.removeEventListener('abort', abort));
    });
  };
}

function makeBoard(size: GridSize, layout: BoardTerrain) {
  const start = -Math.floor(size / 2);
  const cells: Cell[] = Array.from({ length: size ** 2 }, (_, index) => {
    const i = index % size + start, j = Math.floor(index / size) + start;
    return { address: { i, j }, level: layout === 'step' && i === 1 ? CHARACTER_BOARD_BLOCK_HEIGHT / ELEVATION_STEP : 0, material: 'clay' };
  });
  const waterAddress = { i: 0, j: 0 };
  const waterId = addressId(waterAddress);
  const land = layout === 'cross' ? cells.filter(({ address }) => address.j === waterAddress.j && address.i !== waterAddress.i) : cells;
  // Both grid sizes use the same fixed scatter for overlapping addresses.
  const artworkByCell = Object.fromEntries(land.map(({ address }) =>
    [addressId(address), boardArt[(address.j + 3) * 6 + address.i + 3]]));
  const terrain: Scene & { foundationBottom: number } = {
    topology: 'square', cells: land, faces: [], water: false, foundationBottom: -CHARACTER_BOARD_BLOCK_HEIGHT,
  };
  const { scene: modular, blocks } = buildModularTerrain(terrain, BLOCK_BEVEL, CHARACTER_BOARD_BLOCK_HEIGHT);
  const waterZ = -2 * ELEVATION_STEP;
  const waterFace: Face = { id: `water:${waterId}`, kind: 'water', cellId: waterId,
    vertices: ring(terrain.topology, waterAddress).map(point => ({ ...point, z: waterZ })) };
  const scene = layout === 'cross' ? { ...modular, water: true, faces: [...modular.faces, waterFace] } : modular;
  const water = layout === 'cross' ? { address: waterAddress, center: { ...center(scene.topology, waterAddress), z: waterZ } } : undefined;
  return { scene, cells: land, water, rasterGrass: grassRenderer({ scene, blocks, artworkByCell }) };
}

const boards = new Map<GridSize | BoardTerrain, ReturnType<typeof makeBoard>>();

function visibleRoofs({ owner, width, height, submerged }: Raster, frame: Frame, roofs: ReadonlyMap<number, RoofReceiver>,
    waterZ?: number) {
  const paths = new Map<number, Path2D>();
  const planeByFace: (number | undefined)[] = [];
  for (const [index, roof] of roofs) {
    const z = roof.z ?? 0;
    planeByFace[index] = z;
    if (!paths.has(z)) paths.set(z, new Path2D());
  }
  if (waterZ !== undefined) paths.set(waterZ, new Path2D());
  // The water pass tints without replacing the opaque owner; the same mask makes it the exposed receiver.
  const planeAt = (pixel: number) => submerged?.[pixel] ? waterZ : planeByFace[owner[pixel]];
  // Match the depth winners of the terrain artwork so walls, bevels and gaps cannot receive shadows.
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let start = 0, plane = planeAt(row);
    for (let x = 1; x <= width; x++) {
      const next = x < width ? planeAt(row + x) : undefined;
      if (plane === next) continue;
      if (plane !== undefined) paths.get(plane)!.rect(start, y, x - start, 1);
      start = x;
      plane = next;
    }
  }
  const k = 1 / frame.pixelsPerUnit;
  const transform = new DOMMatrix([k, 0, 0, k, -frame.origin.x * k, -frame.origin.y * k]);
  for (const [z, pixels] of paths) {
    const path = new Path2D();
    path.addPath(pixels, transform);
    paths.set(z, path);
  }
  return paths;
}

export async function prepareWorld(size: GridSize, signal: AbortSignal, tileWidth = SQUARE_SIDE,
  terrain: BoardTerrain = 'flat'): Promise<CharacterWorld> {
  signal.throwIfAborted();
  if (!Number.isFinite(tileWidth) || tileWidth <= 0) throw new RangeError('Character Lab requires a positive tile width.');
  const hasRelief = terrain !== 'flat';
  if (hasRelief && size !== 3) throw new RangeError('Character Lab hop terrain requires a 3×3 board.');
  const key = hasRelief ? terrain : size;
  let board = boards.get(key);
  if (!board) boards.set(key, board = makeBoard(size, terrain));
  const { scene, cells, rasterGrass } = board;
  const horizontalScale = tileWidth / SQUARE_SIDE;
  const scaleXY = (vertex: Vertex): Vertex => horizontalScale === 1 ? vertex :
    { x: vertex.x * horizontalScale, y: vertex.y * horizontalScale, z: vertex.z };
  // Only the frame and world-facing metadata use transformed vertices; the worker keeps canonical sampler coordinates.
  const scaledScene = horizontalScale === 1 ? scene : {
    ...scene, faces: scene.faces.map(face => ({ ...face, vertices: face.vertices.map(scaleXY) })),
  };
  const tiles = new Map(cells.map(cell => {
    const center = scaleXY(anchor('square', cell));
    const outline = ring('square', cell.address).map(point => projectPoint(scaleXY({ ...point, z: center.z })));
    return [addressId(cell.address), { address: cell.address, center, outline }];
  }));
  const roofs = new Map<number, RoofReceiver>();
  const roofTiles = new Map<number, Tile>();
  let water: Tile | undefined;
  let left = Infinity, right = -Infinity, upper = Infinity, lower = -Infinity;
  for (const [index, face] of scaledScene.faces.entries()) {
    const corners = face.vertices.map(projectPoint);
    for (const { x, y } of corners) {
      left = Math.min(left, x); right = Math.max(right, x);
      upper = Math.min(upper, y); lower = Math.max(lower, y);
    }
    // Exclude the builder's junction backing faces and ledges below the tile's roof.
    const tile = face.kind === 'top' && face.cellId !== undefined ? tiles.get(face.cellId) : undefined;
    if (tile && face.vertices.every(vertex => vertex.z === tile.center.z)) {
      roofs.set(index, hasRelief ? { corners, z: tile.center.z } : { corners });
      if (hasRelief) roofTiles.set(index, tile);
    } else if (face.kind === 'water' && board.water) {
      water = { address: board.water.address, center: scaleXY(board.water.center), outline: corners };
      roofs.set(index, { corners, z: water.center.z, castOnly: true });
    }
  }
  const bounds = { x: (left + right) / 2, y: (upper + lower) / 2, width: right - left, height: lower - upper };
  const frame = fittedReferenceFrame(scaledScene, RASTER_LONG_EDGE);
  const raster = await rasterGrass({
    frame, verticalRatio: 1, yaw: CAMERA_YAW_DEGREES, elevation: CAMERA_ELEVATION_DEGREES, horizontalScale,
  }, signal);
  signal.throwIfAborted();
  const visibility = hasRelief ? visibleRoofs(raster, frame, roofs, water?.center.z) : undefined;
  const receivers = [...roofs.values()].map(roof => visibility ? { ...roof, visiblePath: visibility.get(roof.z ?? 0) } : roof);
  const { rgba, width, height: pixelHeight, owner, submerged } = raster;
  if (water && submerged) {
    // Keep the shared tint over submerged terrain, but don't let the editor backdrop show through open water.
    for (let pixel = 0; pixel < owner.length; pixel++) {
      if (submerged[pixel] && owner[pixel] < 0) rgba[pixel * 4 + 3] = 255;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = pixelHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Character Lab requires Canvas 2D for its grass fixture.');
  context.putImageData(new ImageData(rgba, width, pixelHeight), 0, 0);
  const { origin, pixelsPerUnit } = frame;
  // Undo the raster framing (including transparent padding), not the caller's transform.
  const x = -origin.x / pixelsPerUnit, y = -origin.y / pixelsPerUnit;
  const drawWidth = width / pixelsPerUnit, drawHeight = pixelHeight / pixelsPerUnit;
  const ownership = hasRelief ? raster.owner : undefined;
  return {
    bounds, size, tileWidth, terrain, water, receivers,
    tile(address) { return tiles.get(addressId(address)); },
    pick(point) {
      if (ownership) {
        const x = Math.floor(point.x * pixelsPerUnit + origin.x), y = Math.floor(point.y * pixelsPerUnit + origin.y);
        if (!(x >= 0 && y >= 0 && x < width && y < pixelHeight)) return undefined;
        return roofTiles.get(ownership[y * width + x]);
      }
      const { x, y } = inverse(point, anchor(scene.topology, cells[0]).z);
      return tiles.get(addressId({ i: Math.floor(x / tileWidth + 0.5), j: Math.floor(y / tileWidth + 0.5) }));
    },
    draw(ctx) { ctx.drawImage(canvas, x, y, drawWidth, drawHeight); },
  };
}
