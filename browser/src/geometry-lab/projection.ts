import { addressId, anchor, buildIsolatedColumn, edges, isolatedTileFaces, project, type Address, type Face, type Point, type Scene, type Topology, type Vertex } from './geometry';
import {
  DEPTH_TOLERANCE, EDGE_TOLERANCE, fittedReferenceFrame, rasterFacePoints, rasterize,
  type ArtworkProjection, type Frame,
} from './reference';
import { createEdgePadding, paddingMaterialGuard, type TextureCoverage } from './texture-coverage';

export type ProjectionImage = { width: number; height: number; rgba: Uint8ClampedArray };
export type Registration = { x: number; y: number; scale: number };
// x/y are fractions of the canonical frame, positive right/down; scale pivots around the image center.
export const defaultRegistration: Readonly<Registration> = { x: 0, y: 0, scale: 1 };
export type ProjectionReference = Readonly<{
  frame: Frame;
  scene: Scene;
  depth: number;
  isolated: Coverage;
  /** Scene visibility at capture time; the exported image itself uses only the isolated column. */
  captured: Coverage;
}>;
export type { ArtworkProjection } from './reference';

const REFERENCE_LONG_EDGE = 1024;
const LOCAL_ADDRESS = { i: 0, j: 0 };

export function createProjectionReference(terrain: Scene & { foundationBottom: number }, cellId: string): ProjectionReference {
  const cell = terrain.cells.find(candidate => addressId(candidate.address) === cellId);
  if (!cell) throw new RangeError(`Unknown Geometry Lab tile ${cellId}.`);
  const depth = anchor(terrain.topology, cell).z - terrain.foundationBottom;
  const reference = isolatedProjectionReference(terrain.topology, depth);
  return { ...reference, captured: canonicalCoverage(terrain, reference.frame, cell.address, anchor(terrain.topology, cell)) };
}

export function isolatedProjectionReference(topology: Topology, depth: number): ProjectionReference {
  const scene: Scene = {
    topology,
    cells: [{ address: LOCAL_ADDRESS, level: 0, material: 'clay' }],
    faces: isolatedTileFaces(topology, depth),
    water: false,
  };
  const frame = fittedReferenceFrame(scene, REFERENCE_LONG_EDGE);
  const isolated = canonicalCoverage(scene, frame, LOCAL_ADDRESS, { x: 0, y: 0, z: 0 });
  return { frame, scene, depth, isolated, captured: isolated };
}

function pngChunk(type: string, data = new Uint8Array()): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(new TextEncoder().encode(type), 4);
  bytes.set(data, 8);
  let crc = -1;
  for (let i = 4; i < bytes.length - 4; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  view.setUint32(bytes.length - 4, ~crc);
  return bytes;
}

/** Write color type 6 explicitly; no canvas color conversion, palette optimization or resampling. */
export async function exportProjectionReference(reference: ProjectionReference, metadata?: string): Promise<Blob> {
  const { width, height, rgba } = rasterize(reference.scene, reference.frame);
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8; // Eight bits per channel.
  header[9] = 6; // Truecolor with alpha.
  const stride = width * 4;
  const scanlines = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) scanlines.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const stream = new Blob([scanlines]).stream().pipeThrough(new CompressionStream('deflate'));
  const data = new Uint8Array(await new Response(stream).arrayBuffer());
  return new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    ...(metadata === undefined ? [] : [pngChunk('tEXt', new TextEncoder().encode(`ALT-Terrain-Reference\0${metadata}`))]),
    pngChunk('IDAT', data), pngChunk('IEND'),
  ], { type: 'image/png' });
}

type Surface = {
  left: number; right: number; top: number; bottom: number;
  depthAt: (x: number, y: number) => number;
  edgeDistance: (x: number, y: number) => number;
};
type Coverage = { surfaces: ReadonlyMap<number, Surface>; occluders: readonly Surface[] };

function surfaceKeys(topology: Scene['topology'], address: Address) {
  const edgeKeys = new Map(edges(topology, address).map((edge, i) => [edge.id, i]));
  return (face: Face) => face.kind === 'top' ? -1 : face.edgeId === undefined ? undefined : edgeKeys.get(face.edgeId);
}

function canonicalSurface(face: Face, frame: Frame, origin?: Vertex): Surface | undefined {
  const points = rasterFacePoints(face, frame, 'oblique', origin
    ? ({ x, y, z }) => project({ x: x - origin.x, y: y - origin.y, z: z - origin.z }) : undefined);
  if (!points) return undefined;
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const left = Math.min(...xs) - EDGE_TOLERANCE, right = Math.max(...xs) + EDGE_TOLERANCE;
  const top = Math.min(...ys) - EDGE_TOLERANCE, bottom = Math.max(...ys) + EDGE_TOLERANCE;
  const a = points[0];
  const normal = (i: number) => {
    const b = points[i], c = points[i + 1];
    const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
    const area = bx * cy - by * cx;
    return { area, bx, by, cx, cy, bd: b.depth - a.depth, cd: c.depth - a.depth };
  };
  let plane = normal(1);
  for (let i = 2; i < points.length - 1; i++) {
    const candidate = normal(i);
    if (Math.abs(candidate.area) > Math.abs(plane.area)) plane = candidate;
  }
  if (!plane.area) return undefined;
  const { area, bx, by, cx, cy, bd, cd } = plane;
  const dx = (bd * cy - cd * by) / area, dy = (cd * bx - bd * cx) / area;
  const direction = Math.sign(area);
  const boundaries = points.map((p, i) => {
    const end = points[(i + 1) % points.length];
    const right = end.x - p.x, down = end.y - p.y;
    const length = Math.hypot(right, down);
    return { x: p.x, y: p.y, dx: right * direction, dy: down * direction,
      minimum: -length * EDGE_TOLERANCE, inverseLength: 1 / length };
  });
  return { left, right, top, bottom, edgeDistance(x, y) {
    let distance = Infinity;
    for (const edge of boundaries) {
      distance = Math.min(distance, (edge.dx * (y - edge.y) - edge.dy * (x - edge.x)) * edge.inverseLength);
    }
    return distance;
  }, depthAt(x, y) {
    // Test the convex face at the continuous ray location, not the nearest export pixel.
    // The pixel-space edge and world-space depth tolerances match the CPU raster.
    if (x < left || x > right || y < top || y > bottom) return -Infinity;
    for (const edge of boundaries) {
      if (edge.dx * (y - edge.y) - edge.dy * (x - edge.x) < edge.minimum) return -Infinity;
    }
    return a.depth + dx * (x - a.x) + dy * (y - a.y);
  } };
}

function canonicalCoverage(scene: Scene, frame: Frame, address: Address, origin: Vertex): Coverage {
  const cellId = addressId(address);
  const keyFor = surfaceKeys(scene.topology, address);
  const surfaces = new Map<number, Surface>();
  const occluders: Surface[] = [];
  for (const face of scene.faces) {
    if (face.kind === 'water') continue;
    const surface = canonicalSurface(face, frame, origin);
    if (!surface) continue;
    const key = face.cellId === cellId ? keyFor(face) : undefined;
    if (key === undefined) occluders.push(surface);
    else surfaces.set(key, surface);
  }
  const receivers = [...surfaces.values()];
  return { surfaces, occluders: occluders.filter(surface => receivers.some(receiver =>
    receiver.left <= surface.right && receiver.right >= surface.left &&
    receiver.top <= surface.bottom && receiver.bottom >= surface.top)) };
}

export function artworkFit(frame: Frame, { width, height }: Pick<ProjectionImage, 'width' | 'height'>,
  { x, y, scale }: Registration = defaultRegistration) {
  const sourceScale = Math.min(frame.width / width, frame.height / height) * scale;
  return {
    sourceScale,
    left: frame.width * (0.5 + x) - width * sourceScale / 2,
    top: frame.height * (0.5 + y) - height * sourceScale / 2,
  };
}

export function createArtworkProjection(
  reference: ProjectionReference, image: ProjectionImage, registration: Registration, terrain: Scene, cellId: string,
  // When supplied, map canonical frame pixels to original image pixels instead of using rigid registration.
  mapSource?: (x: number, y: number) => Point | undefined,
  padding?: TextureCoverage,
  materialTrace: readonly Point[] = [],
  beveled = false,
): ArtworkProjection | undefined {
  if (reference.scene.topology !== terrain.topology) return undefined;
  const cell = terrain.cells.find(candidate => addressId(candidate.address) === cellId);
  if (!cell) return undefined;
  const { frame } = reference;
  const { width, height, rgba } = image;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
      width * height * 4 !== rgba.length) {
    return undefined;
  }
  let pixelOffset: (px: number, py: number) => number;
  if (mapSource) {
    pixelOffset = (px, py) => {
      const source = mapSource(px, py);
      if (!source || !(source.x >= 0 && source.x < width && source.y >= 0 && source.y < height)) return -1;
      return (Math.floor(source.y) * width + Math.floor(source.x)) * 4;
    };
  } else {
    const { x, y, scale } = registration;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(scale > 0) || !Number.isFinite(scale)) return undefined;
    const { sourceScale, left, top } = artworkFit(frame, image, registration);
    if (!Number.isFinite(left) || !Number.isFinite(top) || !sourceScale) return undefined;
    pixelOffset = (px, py) => {
      const sx = Math.floor((px - left) / sourceScale), sy = Math.floor((py - top) / sourceScale);
      if (sx < 0 || sx >= width || sy < 0 || sy >= height) return -1;
      return (sy * width + sx) * 4;
    };
  }

  const origin = anchor(terrain.topology, cell);
  const keyFor = surfaceKeys(terrain.topology, cell.address);
  // The destination depth pass resolves the rounded neighbours. Their sharp
  // counterparts would mask newly exposed paint along a bevel or a step.
  const current = beveled ? undefined : canonicalCoverage(terrain, frame, cell.address, origin);
  const candidates = [...reference.isolated.surfaces.values(), ...reference.captured.occluders];
  const referenceSurfaces = [...reference.isolated.surfaces];

  function allows(key: number | undefined, localZ: number, px: number, py: number, depth: number) {
    if (key === undefined) return false;
    const isolated = reference.isolated.surfaces.get(key), captured = reference.captured.surfaces.get(key);
    if (!isolated || !captured || localZ < -reference.depth - DEPTH_TOLERANCE || localZ > DEPTH_TOLERANCE) return false;
    if (Math.abs(isolated.depthAt(px, py) - depth) > DEPTH_TOLERANCE ||
        Math.abs(captured.depthAt(px, py) - depth) > DEPTH_TOLERANCE) return false;
    for (const surface of candidates) {
      if (surface !== isolated && surface.depthAt(px, py) > depth + DEPTH_TOLERANCE) return false;
    }
    if (current?.occluders.some(surface => surface.depthAt(px, py) > depth + DEPTH_TOLERANCE)) return false;
    return true;
  }

  // Follow the fixed artwork ray back to the authored sharp shell. The same ray
  // crosses bevel strip boundaries and meets the unmodified roof and wall mapping.
  function destination(face: Face, wx: number, wy: number, wz: number) {
    const z = wz - origin.z;
    const point = project({ x: wx - origin.x, y: wy - origin.y, z });
    const px = point.x * frame.pixelsPerUnit + frame.origin.x, py = point.y * frame.pixelsPerUnit + frame.origin.y;
    let key = keyFor(face);
    let { depth } = point;
    const onBevel = beveled && face.kind === 'bevel';
    if (onBevel) {
      key = undefined;
      depth = -Infinity;
      for (const [candidate, surface] of referenceSurfaces) {
        const hit = surface.depthAt(px, py);
        if (hit > depth + DEPTH_TOLERANCE) { depth = hit; key = candidate; }
      }
    }
    return { key, px, py, allowed: allows(key, z, px, py, depth) };
  }
  const nearest = padding?.enabled && padding.distance > 0
    ? createEdgePadding(padding.distance, frame.width, frame.height, (key, x, y) => {
      const depth = reference.isolated.surfaces.get(key)?.depthAt(x, y) ?? -Infinity;
      if (!Number.isFinite(depth) || (current &&
          Math.abs((current.surfaces.get(key)?.depthAt(x, y) ?? -Infinity) - depth) > DEPTH_TOLERANCE) ||
        !allows(key, 0, x, y, depth)) return -1;
      const source = pixelOffset(x, y);
      return source >= 0 && rgba[source + 3] >= 250 ? source : -1;
    })
    : undefined;
  const compatible = nearest && paddingMaterialGuard(rgba, width, materialTrace);
  function read(face: Face, wx: number, wy: number, wz: number, inspect: boolean) {
    if (face.cellId !== cellId || (face.kind !== 'top' && face.kind !== 'side' && !(beveled && face.kind === 'bevel'))) return -1;
    const { px, py, allowed } = destination(face, wx, wy, wz);
    if (!inspect) return allowed ? pixelOffset(px, py) : -1;
    const source = pixelOffset(px, py);
    return (allowed ? 256 : 0) | (source < 0 ? 0 : rgba[source + 3]);
  }
  return {
    cellId, rgba,
    sample: (face, x, y, z) => read(face, x, y, z, false),
    samplePadding: nearest && padding ? (face, wx, wy, wz, foreground) => {
      if (face.cellId !== cellId || (face.kind !== 'top' && face.kind !== 'side' && !(beveled && face.kind === 'bevel'))) return -1;
      const { key, px, py, allowed } = destination(face, wx, wy, wz);
      if (key === undefined || !allowed) return -1;
      const surface = reference.isolated.surfaces.get(key);
      if (!surface || surface.edgeDistance(px, py) > padding.distance) return -1;
      return nearest(key, px, py, foreground !== undefined && compatible
        ? source => compatible(foreground, source) : undefined);
    } : undefined,
    showPadding: Boolean(nearest && padding?.showFilled),
    inspect: (face, x, y, z) => read(face, x, y, z, true),
    referenceShell: () => buildIsolatedColumn(terrain.topology, cell, origin.z - reference.depth),
  };
}
