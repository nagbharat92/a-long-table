import { describe, expect, it } from 'vitest'
import { fixtureCells } from '../src/geometry-lab/fixtures'
import { addressId, anchor, arrangementWater, buildElevatedArrangement, buildScene, inverse, project, type Face, type Scene, type Vertex } from '../src/geometry-lab/geometry'
import { pickTop } from '../src/geometry-lab/elevation-view'
import {
  framePoint, guideSvg, maskPixels, rasterize, referenceFrame, referenceMetadata, visibleSideIds, type Raster,
} from '../src/geometry-lab/reference'

const quad = (z: number, x0 = -1, x1 = 1): Vertex[] => [
  { x: x0, y: -1, z }, { x: x1, y: -1, z },
  { x: x1, y: 1, z }, { x: x0, y: 1, z },
]
const face = (id: string, kind: Face['kind'], vertices: Vertex[]): Face => ({ id, kind, vertices })
const scene = (faces: readonly Face[], water = false): Scene => ({ topology: 'square', cells: [], faces, water })
const pixelAt = (raster: Raster, x: number, y: number) => Math.floor(y) * raster.width + Math.floor(x)
const color = (raster: Raster, i: number) => [...raster.rgba.subarray(i * 4, i * 4 + 4)]

describe('Geometry Lab reference images', () => {
  it.each(['square', 'hex'] as const)('blends adjacent %s water patches once and leaves dry tops and picking unchanged', topology => {
    const base = buildElevatedArrangement(topology, 'junction', .25, new Map())
    const [a, b, dry] = base.cells.map(cell => addressId(cell.address))
    const terrain = buildElevatedArrangement(topology, 'junction', .25, new Map([[a, -3], [b, -6]]))
    const water = arrangementWater(terrain)
    const wet = { ...terrain, water: true, faces: [...terrain.faces, ...water] }
    const frame = referenceFrame([wet], 'plan', 32)
    const result = rasterize(wet, frame, 'plan')
    const plain = rasterize(terrain, frame, 'plan')
    const sample = (vertex: Vertex) => {
      const { x, y } = framePoint(vertex, frame, 'plan')
      return pixelAt(result, x, y)
    }
    const [pa, pb, pd] = terrain.cells.map(cell => anchor(topology, cell))
    const join = sample({ x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2, z: 0 })
    expect(color(result, join)).toEqual(color(result, sample(pa)))
    expect(color(result, join)).toEqual(color(result, sample(pb)))
    expect(color(result, sample(pa))).not.toEqual(color(plain, sample(pa)))
    expect(color(result, sample(pd))).toEqual(color(plain, sample(pd)))
    expect(result.owner).toEqual(plain.owner)
    const idAt = (index: number) => terrain.faces[result.owner[index]]?.cellId
    expect(idAt(sample(pd))).toBe(dry)
    expect(pickTop(wet, frame, framePoint(pa, frame, 'plan'), vertex => ({ ...vertex, depth: vertex.z }))).toBe(a)
  })

  it.each(['square', 'hex'] as const)('picks the nearest visible %s roof, not a roof behind a wall', topology => {
    const flat = buildElevatedArrangement(topology, 'pair', .25, new Map())
    const [back, front] = flat.cells.map(cell => addressId(cell.address))
    const raised = buildElevatedArrangement(topology, 'pair', .25, new Map([[front, 8]]))
    const frame = referenceFrame([raised], 'oblique', 32)
    const rearRoof = scene(raised.faces.filter(face => face.kind === 'top' && face.cellId === back))
    const rear = rasterize(rearRoof, frame)
    const result = rasterize(raised, frame)
    const sample = (pixel: number) => ({ x: pixel % frame.width + .5, y: Math.floor(pixel / frame.width) + .5 })
    const hidden = rear.owner.findIndex((owner, i) => owner >= 0 &&
      raised.faces[result.owner[i]]?.kind === 'side' && raised.faces[result.owner[i]]?.cellId === front)
    expect(hidden).toBeGreaterThanOrEqual(0)
    expect(pickTop(rearRoof, frame, sample(hidden), project)).toBe(back)
    expect(pickTop(raised, frame, sample(hidden), project)).toBeUndefined()
    const exposed = result.owner.findIndex(owner => raised.faces[owner]?.kind === 'top' && raised.faces[owner]?.cellId === front)
    expect(exposed).toBeGreaterThanOrEqual(0)
    expect(pickTop(raised, frame, sample(exposed), project)).toBe(front)
  })

  it.each(['square', 'hex'] as const)('occludes %s water behind raised terrain at an oblique angle', topology => {
    const flat = buildElevatedArrangement(topology, 'pair', .25, new Map())
    const [back, front] = flat.cells.map(cell => addressId(cell.address))
    const terrain = buildElevatedArrangement(topology, 'pair', .25, new Map([[back, -3], [front, 6]]))
    const water = arrangementWater(terrain)
    const wet = { ...terrain, water: true, faces: [...terrain.faces, ...water] }
    const frame = referenceFrame([wet], 'oblique', 32)
    const dry = rasterize(terrain, frame)
    const composed = rasterize(wet, frame)
    const waterOnly = rasterize(scene(water, true), frame)
    let blocked = 0, visible = 0
    for (let i = 0; i < dry.owner.length; i++) {
      if (!waterOnly.rgba[i * 4 + 3]) continue
      const owner = terrain.faces[dry.owner[i]]
      const changed = color(composed, i).some((value, j) => value !== dry.rgba[i * 4 + j])
      if (owner?.cellId === front && !changed) blocked++
      if (changed) visible++
    }
    expect(blocked).toBeGreaterThan(0)
    expect(visible).toBeGreaterThan(0)
    expect(composed.owner).toEqual(dry.owner)
  })

  it('uses a stable union crop and applies origin and scale exactly once', () => {
    const first = scene([face('top', 'top', quad(-0.75))])
    const second: Scene = { ...scene([face('top', 'top', quad(1, 0, 3))]), topology: 'hex' }
    const frame = referenceFrame([first, second])
    expect(frame).toEqual(referenceFrame([second, first]))
    expect(frame.pixelsPerUnit).toBe(96)
    for (const { faces } of [first, second]) {
      for (const vertex of faces[0].vertices) {
        const unit = project(vertex)
        const point = framePoint(vertex, frame)
        expect(point).toEqual({
          x: unit.x * 96 + frame.origin.x, y: unit.y * 96 + frame.origin.y, depth: unit.depth,
        })
        expect(point.x).toBeGreaterThan(0)
        expect(point.y).toBeGreaterThan(0)
        expect(point.x).toBeLessThan(frame.width)
        expect(point.y).toBeLessThan(frame.height)
      }
    }
    expect(() => referenceFrame([first], 'oblique', Infinity)).toThrow(RangeError)
    expect(() => referenceFrame([second], 'oblique', 8_192)).toThrow(RangeError)
    expect(() => rasterize(first, { ...frame, width: 8192, height: 4096 })).toThrow(RangeError)
  })

  it('can frame a long 19-cell hex composition at full reference scale', () => {
    const cells = Array.from({ length: 19 }, (_, j) => ({ address: { i: 0, j }, level: 0, material: 'clay' as const }))
    const terrain = buildScene('hex', cells)
    expect(referenceFrame([terrain], 'plan').height).toBeGreaterThan(4096)
    expect(referenceFrame([terrain]).pixelsPerUnit).toBe(96)
  })

  it('gives shared edges coverage and resolves coplanar ties independently of face order', () => {
    const terrain = scene([face('a', 'top', quad(0, -1, 0)), face('b', 'top', quad(0, 0, 1))])
    const frame = referenceFrame([terrain], 'plan', 8)
    // Put the shared edge directly on a column of pixel centers.
    frame.origin.x += 0.5
    const raster = rasterize(terrain, frame, 'plan')
    const reversed = scene([...terrain.faces].reverse())
    const mirroredOrder = rasterize(reversed, frame, 'plan')
    expect(raster.rgba).toEqual(mirroredOrder.rgba)
    expect(terrain.faces[raster.owner[pixelAt(raster, frame.origin.x, frame.origin.y)]].id).toBe('a')
    expect(reversed.faces[mirroredOrder.owner[pixelAt(raster, frame.origin.x, frame.origin.y)]].id).toBe('a')
    for (let dx = -8; dx <= 8; dx++) {
      expect(color(raster, pixelAt(raster, frame.origin.x + dx, frame.origin.y))[3]).toBe(255)
    }
    expect(color(raster, 0)).toEqual([0, 0, 0, 0])
  })

  it('depth-tests water without changing ownership or compounding translucent coverage', () => {
    const bed = face('bed', 'top', quad(-1, -1, 0))
    const bank = face('bank', 'top', quad(0, 0, 0.5))
    const character = face('figure', 'character', quad(1, 0.5, 1))
    const waterA = face('water', 'water', quad(0, -2, 1))
    const waterB = { ...waterA, id: 'overlapping-water' }
    const wet = scene([bed, bank, character, waterA, waterB], true)
    const frame = referenceFrame([wet], 'plan', 8)
    const under = rasterize(wet, frame, 'plan')
    const dry = rasterize(scene([bed, bank, character]), frame, 'plan')
    const once = rasterize(scene([bed, bank, character, waterA], true), frame, 'plan')
    const sample = (x: number) => pixelAt(under, frame.origin.x + x * 8, frame.origin.y)
    expect(under.owner).toEqual(dry.owner)
    expect(under.rgba).toEqual(once.rgba)
    expect(color(under, sample(-1.5))[3]).toBeGreaterThan(0)
    expect(color(under, sample(-1.5))[3]).toBeLessThan(255)
    expect(color(under, sample(-0.5))[3]).toBe(255)
    expect(color(under, sample(-0.5))).not.toEqual(color(dry, sample(-0.5)))
    expect(color(under, sample(0.25))).toEqual(color(dry, sample(0.25)))
    expect(color(under, sample(0.75))).toEqual(color(dry, sample(0.75)))
    const mask = maskPixels(wet, under, 'top')
    expect(mask[sample(-1.5) * 4 + 3]).toBe(0)
    expect(mask[sample(-0.5) * 4 + 3]).toBe(255)
    expect(mask[sample(0.75) * 4 + 3]).toBe(0)
  })

  it('culls a back-facing wall before reporting visible side masks', () => {
    const vertices = [
      { x: 1, y: -1, z: 0 }, { x: 1, y: 1, z: 0 },
      { x: 1, y: 1, z: 1 }, { x: 1, y: -1, z: 1 },
    ]
    const front = face('right wall', 'side', vertices)
    const back = face('reverse', 'side', [...vertices].reverse())
    const walls = scene([front, back])
    const frame = referenceFrame([walls], 'oblique', 12)
    const raster = rasterize(walls, frame)
    expect(visibleSideIds(walls, raster)).toEqual([front.id])
    expect(maskPixels(walls, raster, front.id).some(value => value === 255)).toBe(true)
    expect(maskPixels(walls, raster, back.id).some(value => value !== 0)).toBe(false)
  })

  it('interpolates oblique depth per pixel instead of assigning one order to an entire face', () => {
    const screen = quad(0)
    const flat = face('terrain', 'top', screen.map(point => inverse(point, 0)))
    const inclined = face('figure', 'character', screen.map(point => inverse(point, point.x)))
    const crossing = scene([inclined, flat])
    const frame = referenceFrame([crossing], 'oblique', 16)
    const raster = rasterize(crossing, frame)
    const left = pixelAt(raster, frame.origin.x - 8, frame.origin.y)
    const right = pixelAt(raster, frame.origin.x + 8, frame.origin.y)
    expect(crossing.faces[raster.owner[left]].id).toBe('terrain')
    expect(crossing.faces[raster.owner[right]].id).toBe('figure')
  })

  it.each(['square', 'hex'] as const)('exports complete %s landmarks and real side-mask coverage in the same frame', topology => {
    const cells = fixtureCells(topology, 'populated')
    const terrain = buildScene(topology, cells)
    const frame = referenceFrame([terrain], 'oblique', 12)
    const raster = rasterize(terrain, frame)
    const meta = referenceMetadata(terrain, frame) as {
      frame: typeof frame; cells: {
        terrainAnchor: { world: Vertex; pixel: ReturnType<typeof framePoint> }
        characterAnchors: { world: Vertex; pixel: ReturnType<typeof framePoint> }[]
        edges: { id: string }[]
      }[]
    }
    expect(meta.frame).toEqual(frame)
    expect(meta.cells).toHaveLength(cells.length)
    const first = anchor(topology, cells[0])
    expect(meta.cells[0].terrainAnchor).toEqual({ world: first, pixel: framePoint(first, frame) })
    const contacts = meta.cells.flatMap(cell => cell.characterAnchors)
    expect(contacts.length).toBe(cells.reduce((sum, cell) => sum + (cell.characters ?? 0), 0))
    for (const contact of contacts) {
      expect(contact.pixel).toEqual(framePoint(contact.world, frame))
    }
    expect(new Set(meta.cells.flatMap(cell => cell.edges.map(edge => edge.id))).size)
      .toBeLessThan(meta.cells.reduce((sum, cell) => sum + cell.edges.length, 0))

    const sides = visibleSideIds(terrain, raster)
    expect(sides.length).toBeGreaterThan(0)
    expect(sides.length).toBeLessThan(terrain.faces.filter(face => face.kind === 'side').length)
    const sideMask = maskPixels(terrain, raster, sides[0])
    const topMask = maskPixels(terrain, raster, 'top')
    const sideIndex = terrain.faces.findIndex(face => face.id === sides[0])
    let coverage = 0
    for (let pixel = 0; pixel < raster.owner.length; pixel++) {
      const owner = raster.owner[pixel]
      const side = sideMask[pixel * 4 + 3]
      const top = topMask[pixel * 4 + 3]
      if (side) coverage++
      if (side !== (owner === sideIndex ? 255 : 0) || top !== (terrain.faces[owner]?.kind === 'top' ? 255 : 0)) {
        throw new Error(`Unexpected mask coverage at pixel ${pixel}`)
      }
    }
    expect(coverage).toBeGreaterThan(0)
    const svg = guideSvg(terrain, frame)
    expect(svg).toContain(`width="${frame.width}" height="${frame.height}" viewBox="0 0 ${frame.width} ${frame.height}"`)
    expect(svg).toContain('including hidden edges')
    expect(svg.match(/<polygon /g)).toHaveLength(terrain.faces.length)
    expect(svg.match(/<circle /g)).toHaveLength(contacts.length)
  })
})
