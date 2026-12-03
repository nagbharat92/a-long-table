import {
  addressId, anchor, CAMERA_ELEVATION_DEGREES, CAMERA_YAW_DEGREES, CHARACTER_HEIGHT, edges,
  ELEVATION_STEP, FOUNDATION_LEVEL, project, ring, SEA_LEVEL, type Face, type Point, type Scene, type Vertex,
} from './geometry'
import { PARTIAL_BACKING_ALPHA_LIMIT } from './texture-coverage'

type View = 'oblique' | 'plan'
type ImagePoint = Point & { depth: number }
type RasterVertex = ImagePoint & { world: Vertex }
type Project = (vertex: Vertex) => ImagePoint
type Rgb = readonly [number, number, number]

export type Frame = { width: number; height: number; origin: Point; pixelsPerUnit: number }
export type Raster = {
  rgba: Uint8ClampedArray<ArrayBuffer>; owner: Int32Array<ArrayBuffer>; width: number; height: number
  sourceAlpha?: Uint8Array
  filled?: Uint8Array
  clip?: Uint8Array
  submerged?: Uint8Array
}
export type ArtworkProjection = {
  cellId: string
  rgba: Uint8ClampedArray
  /** Source RGBA byte offset for a visible world-space fragment, or -1 for clay. */
  sample: (face: Face, x: number, y: number, z: number) => number
  /** Near-opaque donor. A partial foreground supplies its original RGBA offset for material checks. */
  samplePadding?: (face: Face, x: number, y: number, z: number, foreground?: number) => number
  showPadding?: boolean
  /** Low byte: candidate source alpha. Bit 8: the canonical projector accepts the fragment. */
  inspect?: (face: Face, x: number, y: number, z: number) => number
  referenceShell?: () => readonly Face[]
  meshOverlay?: {
    frame: Frame
    blockOrigin?: Vertex
    vertices: readonly Point[]
    edges: readonly (readonly [number, number])[]
    pins: readonly number[]
    material: readonly Point[]
  }
}
export type ArtworkProjections = ArtworkProjection | ReadonlyMap<string, ArtworkProjection>;
export const CLIP_ALLOWED = 1, CLIP_REJECTED = 2
type RasterOptions = { opacity?: number; artwork?: boolean; clipping?: boolean; ownership?: boolean; smoothNormals?: boolean }

const GEOMETRY_VERSION = 1
const DEFAULT_PIXELS_PER_UNIT = 96
const PADDING = 24
const MAX_DIMENSION = 8192
const MAX_PIXELS = 16 * 1024 * 1024
export const EDGE_TOLERANCE = 1e-7 // pixels at the sample center
export const DEPTH_TOLERANCE = 1e-9 // world units
const TINT: Rgb = [81, 149, 165]
const WATER_ALPHA = 112
const CHARACTER: Rgb = [72, 78, 87]
const PALETTE = {
  clay: { top: [197, 174, 151], side: [137, 113, 96] },
  light: { top: [225, 213, 196], side: [175, 154, 134] },
  dark: { top: [123, 113, 105], side: [82, 74, 68] },
} as const

function assertDimensions(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) {
    throw new RangeError(`Geometry Lab frame exceeds the ${MAX_DIMENSION}px axis or ${MAX_PIXELS}-pixel area limit`)
  }
}

function assertScale(pixelsPerUnit: number): void {
  if (!Number.isFinite(pixelsPerUnit) || pixelsPerUnit <= 0) {
    throw new RangeError('Geometry Lab needs a finite, positive pixel scale')
  }
}

function assertFrame(frame: Frame): void {
  assertDimensions(frame.width, frame.height)
  assertScale(frame.pixelsPerUnit)
  if (!Number.isFinite(frame.origin.x) || !Number.isFinite(frame.origin.y)) {
    throw new RangeError('Geometry Lab needs a finite frame origin')
  }
}

function unitPoint(vertex: Vertex, view: View): ImagePoint {
  return view === 'plan' ? { x: vertex.x, y: vertex.y, depth: vertex.z } : project(vertex)
}

function projectedBounds(scenes: readonly Scene[], view: View, pixelsPerUnit: number) {
  assertScale(pixelsPerUnit)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const scene of scenes) {
    for (const face of scene.faces) {
      for (const vertex of face.vertices) {
        const point = unitPoint(vertex, view)
        const x = point.x * pixelsPerUnit
        const y = point.y * pixelsPerUnit
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(point.depth)) {
          throw new RangeError('Geometry Lab cannot frame a non-finite vertex')
        }
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
      }
    }
  }
  if (minX === Infinity) minX = minY = maxX = maxY = 0
  return { minX, minY, maxX, maxY }
}

export function referenceFrame(
  scenes: readonly Scene[], view: View = 'oblique', pixelsPerUnit = DEFAULT_PIXELS_PER_UNIT,
): Frame {
  const { minX, minY, maxX, maxY } = projectedBounds(scenes, view, pixelsPerUnit)
  const left = Math.floor(minX) - PADDING
  const top = Math.floor(minY) - PADDING
  const frame = {
    width: Math.ceil(maxX) - left + PADDING,
    height: Math.ceil(maxY) - top + PADDING,
    origin: { x: -left, y: -top },
    pixelsPerUnit,
  }
  assertFrame(frame)
  return frame
}

export function fittedReferenceFrame(scene: Scene, longEdge: number): Frame {
  const { minX, minY, maxX, maxY } = projectedBounds([scene], 'oblique', 1)
  const spanX = maxX - minX, spanY = maxY - minY
  const pixelsPerUnit = (longEdge - 2 * PADDING) / Math.max(spanX, spanY)
  const width = Math.min(longEdge, Math.ceil(spanX * pixelsPerUnit) + 2 * PADDING)
  const height = Math.min(longEdge, Math.ceil(spanY * pixelsPerUnit) + 2 * PADDING)
  const frame = {
    width, height, pixelsPerUnit,
    origin: { x: (width - (maxX + minX) * pixelsPerUnit) / 2, y: (height - (maxY + minY) * pixelsPerUnit) / 2 },
  }
  assertFrame(frame)
  return frame
}

export function framePoint(vertex: Vertex, frame: Frame, view: View = 'oblique', projection?: Project): ImagePoint {
  const point = projection ? projection(vertex) : unitPoint(vertex, view)
  return {
    x: point.x * frame.pixelsPerUnit + frame.origin.x,
    y: point.y * frame.pixelsPerUnit + frame.origin.y,
    depth: point.depth,
  }
}

function edge(a: Point, b: Point, x: number, y: number): number {
  return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)
}

function edgeTolerance(a: Point, b: Point): number {
  return EDGE_TOLERANCE * Math.hypot(b.x - a.x, b.y - a.y)
}

type Fragment = (pixel: number, depth: number, a: Vertex, b: Vertex, c: Vertex, wb: number, wc: number, area: number) => void

function drawTriangle(a: RasterVertex, b: RasterVertex, c: RasterVertex, frame: Frame, fragment: Fragment): void {
  let area = edge(a, b, c.x, c.y)
  if (area === 0) return
  if (area < 0) {
    const swap = b
    b = c
    c = swap
    area = -area
  }
  const left = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x) - 0.5 - EDGE_TOLERANCE))
  const right = Math.min(frame.width - 1, Math.floor(Math.max(a.x, b.x, c.x) - 0.5 + EDGE_TOLERANCE))
  const top = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y) - 0.5 - EDGE_TOLERANCE))
  const bottom = Math.min(frame.height - 1, Math.floor(Math.max(a.y, b.y, c.y) - 0.5 + EDGE_TOLERANCE))
  const ab = edgeTolerance(a, b)
  const bc = edgeTolerance(b, c)
  const ca = edgeTolerance(c, a)
  const bDepth = b.depth - a.depth
  const cDepth = c.depth - a.depth
  for (let y = top; y <= bottom; y++) {
    const py = y + 0.5
    for (let x = left; x <= right; x++) {
      const px = x + 0.5
      const wc = edge(a, b, px, py)
      if (wc < -ab || edge(b, c, px, py) < -bc) continue
      const wb = edge(c, a, px, py)
      if (wb < -ca) continue
      fragment(y * frame.width + x, a.depth + (wb * bDepth + wc * cDepth) / area, a.world, b.world, c.world, wb, wc, area)
    }
  }
}

export function rasterFacePoints(
  face: Face, frame: Frame, view: View = 'oblique', projection?: Project,
): RasterVertex[] | undefined {
  const points = face.vertices.map(world => ({ ...framePoint(world, frame, view, projection), world }))
  if (points.length < 3) return
  if (points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.depth))) {
    throw new RangeError('Geometry Lab cannot rasterize a non-finite vertex')
  }
  const a = points[0]
  if (face.kind === 'side' || face.kind === 'bevel' || face.kind === 'bottom') {
    if (view === 'plan') return face.kind === 'bevel' && edge(a, points[1], points[2].x, points[2].y) > 0 ? points : undefined
    // The projected right/down basis crosses toward increasing depth.
    let signedArea = 0
    for (let i = 1; i < points.length - 1; i++) signedArea += edge(a, points[i], points[i + 1].x, points[i + 1].y)
    // At edge-on angles, roundoff can leave a tiny positive area and erroneously shade a row of pixels.
    if (signedArea <= EDGE_TOLERANCE) return
  }
  return points
}

function drawFace(face: Face, frame: Frame, view: View, fragment: Fragment, projection?: Project): void {
  const points = rasterFacePoints(face, frame, view, projection)
  if (!points) return
  const a = points[0]
  // Phase 1 faces are convex. Shared edges include both owners; depth and the tie rule resolve them.
  for (let i = 1; i < points.length - 1; i++) drawTriangle(a, points[i], points[i + 1], frame, fragment)
}

const TIE_ORDER: Record<Face['kind'], number> = { character: 0, top: 1, side: 2, bevel: 3, bottom: 4, water: 5 }

function writeColor(pixels: Uint8ClampedArray, offset: number, color: Rgb, alpha: number): void {
  pixels[offset] = color[0]
  pixels[offset + 1] = color[1]
  pixels[offset + 2] = color[2]
  pixels[offset + 3] = alpha
}

function bevelInks(face: Face) {
  const palette = PALETTE[face.material ?? 'clay']
  const [a, b, c] = face.vertices
  if (!a || !b || !c) return { top: palette.top, side: palette.side, slope: 0 }
  const nx = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y)
  const ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)
  const length = Math.hypot(nx, ny)
  const offset = length ? 12 * (nx - ny) / length : 0
  const nz = edge(a, b, c.x, c.y)
  return { top: palette.top, side: [palette.side[0] + offset, palette.side[1] + offset, palette.side[2] + offset] as Rgb,
    slope: nz / Math.hypot(length, nz) }
}

function underside(material: NonNullable<Face['material']>): Rgb {
  const [r, g, b] = PALETTE[material].side
  return [r * .84, g * .84, b * .84]
}

function clayNormalInk(face: Face, { x, y, z }: Vertex): Rgb {
  const material = face.material ?? 'clay'
  const { top, side } = PALETTE[material]
  const cap = z < 0 ? underside(material) : top
  const length = Math.hypot(x, y)
  const offset = length ? 12 * (x - y) / length : 0
  const t = Math.abs(z)
  const blend = (i: 0 | 1 | 2) => cap[i] * t + (side[i] + offset) * (1 - t)
  return [blend(0), blend(1), blend(2)]
}

export function faceColor(face: Face): Rgb {
  if (face.kind === 'character') return CHARACTER
  if (face.kind === 'bottom') return underside(face.material ?? 'clay')
  if (face.kind !== 'side' && face.kind !== 'bevel') return PALETTE[face.material ?? 'clay'].top
  const { top, side, slope } = bevelInks(face)
  if (face.kind === 'side') return side
  if (slope < 0) {
    const bottom = underside(face.material ?? 'clay')
    const blend = (i: 0 | 1 | 2) => side[i] - (bottom[i] - side[i]) * slope
    return [blend(0), blend(1), blend(2)]
  }
  const blend = (i: 0 | 1 | 2) => top[i] * slope + side[i] * (1 - slope)
  return [blend(0), blend(1), blend(2)]
}

export function rasterize(scene: Scene, frame: Frame, view: View = 'oblique', projection?: Project,
  artwork?: ArtworkProjections, options?: RasterOptions): Raster {
  assertFrame(frame)
  const { width, height } = frame
  const rgba = new Uint8ClampedArray(width * height * 4)
  const owner = new Int32Array(width * height).fill(-1)
  const depth = new Float64Array(width * height).fill(-Infinity)
  const opaque = scene.faces.map((face, index) => ({ face, index }))
    .filter(({ face }) => face.kind !== 'water')
    .sort((a, b) => TIE_ORDER[a.face.kind] - TIE_ORDER[b.face.kind] ||
      (a.face.id < b.face.id ? -1 : a.face.id > b.face.id ? 1 : a.index - b.index))
  const waterBase: (Rgb | undefined)[] = []
  const transmission = 1 - WATER_ALPHA / 255
  for (const { face, index } of opaque) {
    const color = faceColor(face)
    const sampler = face.cellId === undefined || !artwork ? undefined
      : 'cellId' in artwork ? (artwork.cellId === face.cellId ? artwork : undefined) : artwork.get(face.blockId ?? face.cellId)
    const normalInks = options?.smoothNormals && !sampler && face.clayNormals &&
      new Map(face.vertices.map((vertex, i) => [vertex, clayNormalInk(face, face.clayNormals![i])]))
    if (scene.water && !normalInks) waterBase[index] = color
    drawFace(face, frame, view, (pixel, z, a, b, c, wb, wc, area) => {
      if (z <= depth[pixel] + DEPTH_TOLERANCE) return
      depth[pixel] = z
      owner[pixel] = index
      const offset = pixel * 4
      if (normalInks) {
        const start = normalInks.get(a)!, end = normalInks.get(b)!, inner = normalInks.get(c)!
        for (let channel = 0; channel < 3; channel++) {
          rgba[offset + channel] = start[channel] +
            (wb * (end[channel] - start[channel]) + wc * (inner[channel] - start[channel])) / area
        }
        rgba[offset + 3] = 255
      } else writeColor(rgba, offset, color, 255)
    }, projection)
  }
  const submerged = scene.water ? new Uint8Array(width * height) : undefined
  if (scene.water) {
    for (const face of scene.faces) {
      if (face.kind !== 'water') continue
      drawFace(face, frame, view, (pixel, z) => {
        if (z <= depth[pixel] + DEPTH_TOLERANCE || submerged![pixel]) return
        const offset = pixel * 4
        if (owner[pixel] < 0) writeColor(rgba, offset, TINT, WATER_ALPHA)
        else for (let channel = 0; channel < 3; channel++) {
          const color = waterBase[owner[pixel]]?.[channel] ?? rgba[offset + channel]
          rgba[offset + channel] = TINT[channel] + (color - TINT[channel]) * transmission
        }
        submerged![pixel] = 1
      }, projection)
    }
  }
  const sourceAlpha = artwork && options?.artwork ? new Uint8Array(width * height) : undefined
  const clip = artwork && options?.clipping ? new Uint8Array(width * height) : undefined
  const filled = artwork && ('cellId' in artwork ? [artwork] : [...artwork.values()]).some(sampler => sampler.showPadding)
    ? new Uint8Array(width * height) : undefined
  const opacity = options?.opacity ?? 1
  if (artwork && (opacity || sourceAlpha || clip || filled)) {
    // Sample only the artwork of the terrain face that won the opaque depth pass.
    for (const { face, index } of opaque) {
      if (face.cellId === undefined || face.kind === 'character') continue
      const sampler = 'cellId' in artwork ? (artwork.cellId === face.cellId ? artwork : undefined) : artwork.get(face.blockId ?? face.cellId)
      if (!sampler) continue
      const clay = faceColor(face)
      drawFace(face, frame, view, (pixel, z, a, b, c, wb, wc, area) => {
        if (owner[pixel] !== index || z !== depth[pixel]) return
        depth[pixel] = -Infinity // The opaque winner can also occur on a shared fan edge; shade it just once.
        const u = wb / area, v = wc / area
        const x = a.x + u * (b.x - a.x) + v * (c.x - a.x)
        const y = a.y + u * (b.y - a.y) + v * (c.y - a.y)
        const worldZ = a.z + u * (b.z - a.z) + v * (c.z - a.z)
        if (clip && sampler.inspect) {
          const result = sampler.inspect(face, x, y, worldZ)
          if (result >= 0) clip[pixel] = result & 256 ? CLIP_ALLOWED : result & 255 ? CLIP_REJECTED : 0
        }
        if (!opacity && !sourceAlpha && !sampler.showPadding) return
        const source = sampler.sample(face, x, y, worldZ)
        const alphaByte = source >= 0 ? sampler.rgba[source + 3] : 0
        if (sourceAlpha) sourceAlpha[pixel] = alphaByte
        const donor = alphaByte < PARTIAL_BACKING_ALPHA_LIMIT
          ? sampler.samplePadding?.(face, x, y, worldZ, alphaByte ? source : undefined) ?? -1 : -1
        if (donor >= 0 && filled && sampler.showPadding) filled[pixel] = alphaByte ? 2 : 1
        if (!alphaByte && donor < 0) return
        if (!opacity) return
        // Straight-alpha foreground over donor over clay; scene opacity fades the composite as a unit.
        const foregroundAlpha = alphaByte / 255
        const alpha = foregroundAlpha * opacity
        const backing = donor >= 0 ? (1 - foregroundAlpha) * sampler.rgba[donor + 3] / 255 * opacity : 0
        const offset = pixel * 4
        for (let channel = 0; channel < 3; channel++) {
          let color = clay[channel]
          if (alpha) color += (sampler.rgba[source + channel] - clay[channel]) * alpha
          if (backing) color += (sampler.rgba[donor + channel] - clay[channel]) * backing
          rgba[offset + channel] = submerged?.[pixel] ? TINT[channel] + (color - TINT[channel]) * transmission : color
        }
      }, projection)
    }
    if (clip) {
      // The reference can extend below a shallow displayed wall. Show that paint only
      // in otherwise empty pixels, never through an intervening tile.
      for (const sampler of 'cellId' in artwork ? [artwork] : artwork.values()) {
        if (!sampler.inspect || !sampler.referenceShell) continue
        const inspect = sampler.inspect
        for (const face of sampler.referenceShell()) {
          if (face.kind !== 'side') continue
          drawFace(face, frame, view, (pixel, _z, a, b, c, wb, wc, area) => {
            if (owner[pixel] >= 0 || clip[pixel]) return
            const u = wb / area, v = wc / area
            const result = inspect(face, a.x + u * (b.x - a.x) + v * (c.x - a.x),
              a.y + u * (b.y - a.y) + v * (c.y - a.y), a.z + u * (b.z - a.z) + v * (c.z - a.z))
            if (result >= 0 && (result & 255)) clip[pixel] = CLIP_REJECTED
          }, projection)
        }
      }
    }
  }
  return { rgba, owner, width, height, sourceAlpha, clip, submerged, filled }
}

export function maskPixels(scene: Scene, raster: Raster, target: 'top' | string): Uint8ClampedArray {
  const mask = new Uint8ClampedArray(raster.width * raster.height * 4)
  const packed = new Uint32Array(mask.buffer)
  const selected = scene.faces.map(face => target === 'top' ? face.kind === 'top' : face.kind === 'side' && face.id === target)
  for (let pixel = 0; pixel < raster.owner.length; pixel++) {
    if (selected[raster.owner[pixel]]) packed[pixel] = 0xffffffff
  }
  return mask
}

export function visibleSideIds(scene: Scene, raster: Raster): string[] {
  const visible = new Set<string>()
  for (const index of raster.owner) {
    const face = scene.faces[index]
    if (face?.kind === 'side') visible.add(face.id)
  }
  return [...visible].sort()
}

type CharacterContact = { topFaceId: string; cellId: string; world: Vertex }

function characterContacts(scene: Scene): CharacterContact[] {
  const groundHeights = new Map(scene.cells.map(cell => [addressId(cell.address), anchor(scene.topology, cell).z]))
  const contacts: CharacterContact[] = []
  for (const face of scene.faces) {
    if (face.kind !== 'character' || face.cellId === undefined || !face.vertices.length) continue
    const z = groundHeights.get(face.cellId)
    if (z === undefined || !face.vertices.every(point => point.z === z + CHARACTER_HEIGHT)) continue
    // The top ring matches the proxy footprint; its center gives the ground contact without reimplementing placement.
    const sum = face.vertices.reduce((total, point) => ({ x: total.x + point.x, y: total.y + point.y }), { x: 0, y: 0 })
    contacts.push({ topFaceId: face.id, cellId: face.cellId, world: { x: sum.x / face.vertices.length, y: sum.y / face.vertices.length, z } })
  }
  return contacts
}

export function referenceMetadata(scene: Scene, frame: Frame): object {
  assertFrame(frame)
  const landmark = (world: Vertex) => ({ world, pixel: framePoint(world, frame) })
  const contacts = characterContacts(scene)
  return {
    schemaVersion: 1,
    geometryVersion: GEOMETRY_VERSION,
    topology: scene.topology,
    frame,
    camera: {
      view: 'oblique',
      type: 'orthographic',
      yawDegrees: CAMERA_YAW_DEGREES,
      elevationDegrees: CAMERA_ELEVATION_DEGREES,
      worldAxes: 'X and Y horizontal, Z up; origin at tile (0,0) center at sea level',
      imageAxes: 'X right, Y down; pixel centers at n + 0.5',
      projection: 'u = x cos(yaw) - y sin(yaw); v = (x sin(yaw) + y cos(yaw)) sin(elevation) - z cos(elevation)',
      framing: 'pixel.x = u * pixelsPerUnit + origin.x; pixel.y = v * pixelsPerUnit + origin.y',
      depth: 'World units in the orthographic depth direction, increasing toward the camera',
    },
    elevationStep: ELEVATION_STEP,
    foundationLevel: FOUNDATION_LEVEL,
    characterHeight: CHARACTER_HEIGHT,
    cells: scene.cells.map(cell => {
      const id = addressId(cell.address)
      const center = anchor(scene.topology, cell)
      const atTop = (point: Point) => landmark({ ...point, z: center.z })
      return {
        id,
        ...cell,
        terrainAnchor: landmark(center),
        characterAnchors: contacts.filter(contact => contact.cellId === id)
          .map(({ topFaceId, world }) => ({ topFaceId, ...landmark(world) })),
        vertices: ring(scene.topology, cell.address).map(atTop),
        edges: edges(scene.topology, cell.address).map(({ id: edgeId, neighbor, start, end }, index) => ({
          id: edgeId, index, neighbor, start: atTop(start), end: atTop(end),
          midpoint: atTop({ x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }),
        })),
      }
    }),
    faces: scene.faces.map(face => ({ ...face, projectedVertices: face.vertices.map(vertex => framePoint(vertex, frame)) })),
    guide: 'Full geometric linework, including hidden edges and occluded anchors; not a visibility mask',
    masks: {
      coverage: 'Visible opaque faces at pixel centers; selected pixels are opaque white, all others transparent black',
      top: 'All visible terrain top faces; character proxies occlude terrain',
      side: 'One visible terrain side face by face ID; back-facing and occluded pixels are excluded',
      ties: 'Character, then top, then side; ties of one kind use ascending face ID',
      ignoresWater: true,
    },
    water: {
      enabled: scene.water,
      surfaceZ: SEA_LEVEL,
      alpha: WATER_ALPHA / 255,
      tintRgb: TINT,
      footprint: 'Submerged terrain cells and their empty edge-neighbors; level-zero cells do not seed water',
      compositing: 'Separate translucent plane, blended once only if in front of opaque geometry; opaque wins equal depth',
    },
  }
}

const GUIDE_STROKES: Record<Face['kind'], string> = {
  top: '#34312e',
  bottom: '#67605b',
  side: '#67605b',
  bevel: '#67605b',
  character: '#313d50',
  water: '#316574',
}

function crossMarker(point: Point, radius: number): string {
  return `<path d="M${point.x - radius},${point.y}h${radius * 2}M${point.x},${point.y - radius}v${radius * 2}"/>`
}

export function guideSvg(scene: Scene, frame: Frame): string {
  assertFrame(frame)
  const { width, height } = frame
  const nodes = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    '<title>Geometry Lab reference guide</title>',
    '<desc>Full geometry, including hidden edges. Crosses mark terrain anchors; ringed crosses mark character ground contacts. Masks instead show visible terrain pixels only.</desc>',
  ]
  if (width >= 220) {
    nodes.push('<text x="12" y="16" fill="#34312e" font-family="sans-serif" font-size="10">Full geometry · hidden edges included</text>')
  }
  for (const kind of ['water', 'side', 'top', 'character'] as const) {
    nodes.push(`<g fill="none" stroke="${GUIDE_STROKES[kind]}" stroke-width="1.2">`)
    for (const face of scene.faces) {
      if (face.kind !== kind || !face.vertices.length) continue
      const points = face.vertices.map(vertex => framePoint(vertex, frame))
      if (points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
        throw new RangeError('Geometry Lab cannot draw a non-finite vertex')
      }
      nodes.push(`<polygon points="${points.map(point => `${point.x},${point.y}`).join(' ')}"/>`)
    }
    nodes.push('</g>')
  }
  nodes.push('<g id="terrain-anchors" fill="none" stroke="#34312e" stroke-width="1.2">')
  for (const cell of scene.cells) nodes.push(crossMarker(framePoint(anchor(scene.topology, cell), frame), 4))
  nodes.push('</g>', '<g id="character-anchors" fill="none" stroke="#313d50" stroke-width="1.2">')
  for (const { world } of characterContacts(scene)) {
    const point = framePoint(world, frame)
    nodes.push(`<circle cx="${point.x}" cy="${point.y}" r="5"/>`, crossMarker(point, 2))
  }
  nodes.push('</g>', '</svg>')
  return nodes.join('\n')
}

export function pixelCanvas(rgba: Uint8ClampedArray, width: number, height: number): HTMLCanvasElement {
  assertDimensions(width, height)
  if (rgba.length !== width * height * 4) throw new RangeError('Pixel buffer does not match Geometry Lab frame')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Geometry Lab requires a 2D canvas')
  const image = context.createImageData(width, height)
  image.data.set(rgba)
  context.putImageData(image, 0, 0)
  return canvas
}
