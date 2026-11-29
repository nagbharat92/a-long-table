import { islandOrbitCenter, islandOrbitViewport } from '../world-family/core/island-view';
import { projectLandVertex, type LandTriangle, type LandVertex } from '../world-family/core/landform-study';
import { appendHexPath, appendHexWaterGridCell, drawHexCoast, HEX_BASE_HEIGHT, HEX_CORNERS, HEX_ROW_HEIGHT,
  HEX_TILE_TYPES, HEX_WATER_GRID, HEX_WIDTH, hexTileGeometry, hexTop } from '../components/hex-tile';
import { drawShallowWater, drawTerrainMarker, drawTerrainTile, mountainRockVariant, terrainTileVariants, type TerrainVariantId,
  type TerrainTileArt } from '../components/terrain-tile';
import { GAMEPLAY_HEXES, hexAcrossEdge, type Hex, type HexId } from './board';
import { forestTileArt } from './forest-art';
import { gameplayGrass } from './grass-art';
import { boatPreviewDeck, boatRiderScale, crewIdleTime, drawRowboat } from '../components/rowboat';
import { animationFrame, drawCharacter } from '../components/characters';
import type { RiderArt } from './crew-art';
import type { landingTargets, Person } from './deploy';
import { drawIslandShore, joinShoreEdges } from '../components/shore-joins';
import type { WaterFoam } from '../components/water-foam';

const geometry = GAMEPLAY_HEXES.filter(hex => hex.terrain !== 'water').map(hex => ({
  hex, ...hexTileGeometry({ ...hex, neighbors: HEX_CORNERS.map((_, edge) => hexAcrossEdge(hex, edge)) }),
}));
const coastline = joinShoreEdges(geometry.flatMap(tile => tile.shore.map(([a, b]) => [a, b] as const)));
const shallowCells = [...new Set(geometry.flatMap(tile => HEX_CORNERS.flatMap((_, edge) => {
  const neighbor = hexAcrossEdge(tile.hex, edge);
  return neighbor?.terrain === 'water' ? [neighbor] : [];
})))];
const beachArt: ReadonlyMap<HexId, 'pebble-patch' | 'dune-edge'> = new Map([
  ['1,7', 'pebble-patch'], ['1,11', 'dune-edge'],
  ['6,9', 'pebble-patch'], ['6,11', 'dune-edge'],
  ['10,5', 'pebble-patch'], ['12,8', 'dune-edge'],
]);

export function gameplayBeachArt(hex: Hex) {
  const variant = beachArt.get(hex.id);
  const inland = variant && HEX_CORNERS.map((_, edge) => hexAcrossEdge(hex, edge)).find(neighbor => neighbor?.terrain === 'land');
  if (!variant || !inland) return { variant: 'open-landing' as const };
  // Both decoration recipes sit on the tile's north edge before rotation.
  return { variant, rotation: Math.atan2(inland.y - hex.y, inland.x - hex.x) + Math.PI / 2 };
}

const boardTileArt = new Map<typeof geometry[number], { variant?: TerrainVariantId; rotation?: number }>(geometry.map(tile => {
  const { hex } = tile;
  if (hex.terrain === 'beach') return [tile, gameplayBeachArt(hex)] as const;
  const grass = hex.terrain === 'land' && !forestTileArt.has(hex.id) ? gameplayGrass(hex.col, hex.row) : undefined;
  const variant: TerrainVariantId | undefined = hex.terrain === 'mountain'
    ? terrainTileVariants.mountain[mountainRockVariant(hex.q, hex.r)].id
    : hex.terrain === 'land' ? forestTileArt.get(hex.id) ?? grass?.variant
    : undefined;
  return [tile, { variant, rotation: grass?.rotation }] as const;
}));

const bounds = geometry.flatMap(({ top }) => top.slice(1, -1).map((vertex, i) => ({
  vertices: [top[0], vertex, top[i + 2]], plane: 'top', level: 0,
} satisfies LandTriangle)));
const center = islandOrbitCenter(bounds);
const landVertices = geometry.flatMap(({ top, walls }) => [...top, ...walls.flat()]);
// Fit the land silhouette; the open-water grid can extend past the viewport.
const frame = islandOrbitViewport(bounds, 'oblique', { center, yaw: 0 }, { padding: 0, headroom: 0 });

export function gameplayView(width: number, usableHeight: number, yaw: number,
  rig?: { camera: ReturnType<typeof import('./camera').gameplayCamera>; targets: readonly Hex[];
    boat: Point; focus?: Point; now: number; immediate: boolean; hold: boolean; cruising: boolean }) {
  const padding = Math.min(14, width / 12, usableHeight / 12);
  const neutralScale = Math.min((width - padding * 2) / frame.width, (usableHeight - padding * 2) / frame.height);
  const camera = { center, yaw };
  const project = (point: LandVertex) => projectLandVertex(point, 'oblique', camera);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const vertex of landVertices) {
    const { x, y } = project(vertex);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const silhouetteX = (minX + maxX) / 2, silhouetteY = (minY + maxY) / 2;
  const framing = rig?.camera.frame({ x: silhouetteX, y: silhouetteY, scale: neutralScale },
    [...landVertices, ...rig.targets.flatMap(hex => hexTop(hex, hex.height)), ...hexTop(rig.boat, 0)].map(project),
    rig.focus && project({ ...rig.focus, z: 0 }), width, usableHeight, rig.now, rig.immediate, rig.hold, rig.cruising);
  const scale = framing?.scale ?? neutralScale;
  const position = (point: LandVertex) => ({
    x: (point.x - (framing?.x ?? silhouetteX)) * scale + width / 2,
    y: (point.y - (framing?.y ?? silhouetteY)) * scale + usableHeight / 2,
  });
  const point = (point: { x: number; y: number; height?: number }) => position(project({ ...point, z: point.height ?? 0 }));
  const origin = point({ x: 0, y: 0 });
  const east = point({ x: 1, y: 0 }), south = point({ x: 0, y: 1 });
  const xx = east.x - origin.x, xy = east.y - origin.y;
  const yx = south.x - origin.x, yy = south.y - origin.y;
  const determinant = xx * yy - xy * yx;
  return {
    scale, project, position, point,
    waterPoint(x: number, y: number) {
      const dx = x - origin.x, dy = y - origin.y;
      return { x: (dx * yy - dy * yx) / determinant, y: (dy * xx - dx * xy) / determinant };
    },
  };
}

type View = ReturnType<typeof gameplayView>;
type Point = { x: number; y: number };

function inside(point: Point, polygon: readonly Point[]) {
  return polygon.every((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    return (b.x - a.x) * (point.y - a.y) >= (b.y - a.y) * (point.x - a.x);
  });
}

export function sailTarget(view: View, point: Point, candidates: readonly Hex[]) {
  const project = (shape: LandVertex[]) => shape.map(v => view.position(view.project(v)));
  if (geometry.some(tile => inside(point, project(tile.top)) || tile.walls.some(face => {
    const projected = project(face);
    return projected[1].x < projected[0].x && inside(point, projected.slice().reverse());
  }))) return undefined;
  return candidates.find(hex => inside(point, project(hexTop(hex, hex.height))));
}

export function beachTarget(view: View, point: Point, candidates: readonly Hex[]) {
  const project = (shape: LandVertex[]) => shape.map(v => view.position(view.project(v)));
  const order = geometry.map(tile => ({ tile, depth: view.project({ ...tile.hex, z: 0 }).z }))
    .sort((a, b) => b.depth - a.depth);
  for (const { tile } of order) {
    if (inside(point, project(tile.top))) return candidates.includes(tile.hex) ? tile.hex : undefined;
    if (tile.walls.some(face => {
      const projected = project(face);
      return projected[1].x < projected[0].x && inside(point, projected.slice().reverse());
    })) return undefined;
  }
}

export function drawGameplayBoard(ctx: CanvasRenderingContext2D, width: number, height: number, view: View,
  targets: readonly Hex[], selected: Hex | undefined, course: readonly Point[] | undefined,
  rowboat: { at: Point; toward: Point; image: HTMLImageElement },
  crew: readonly Person[], landing: ReturnType<typeof landingTargets>,
  riders: ReadonlyMap<string, RiderArt>, elapsed: number, tileArt?: TerrainTileArt, foam?: WaterFoam) {
  ctx.fillStyle = HEX_TILE_TYPES.water.top;
  ctx.fillRect(0, 0, width, height);
  const { scale, project, position, point } = view;
  const toScreen = (vertex: LandVertex) => position(project(vertex));
  drawShallowWater(ctx, shallowCells, toScreen);
  function trace(points: readonly Point[]) {
    ctx.beginPath();
    appendHexPath(ctx, points);
  }
  function miniHex(at: Point, terrain: Hex['terrain'] = 'water', height: number = HEX_BASE_HEIGHT) {
    drawTerrainMarker(ctx, { ...at, z: height }, terrain, toScreen);
  }
  // Extend the visual grid, not the playable routing board.
  const visible = [view.waterPoint(0, 0), view.waterPoint(width, 0), view.waterPoint(0, height), view.waterPoint(width, height)];
  const firstRow = Math.floor(Math.min(...visible.map(p => p.y)) / HEX_ROW_HEIGHT) - 1;
  const lastRow = Math.ceil(Math.max(...visible.map(p => p.y)) / HEX_ROW_HEIGHT) + 1;
  const firstCol = Math.floor(Math.min(...visible.map(p => p.x)) / HEX_WIDTH) - 1;
  const lastCol = Math.ceil(Math.max(...visible.map(p => p.x)) / HEX_WIDTH) + 1;
  ctx.beginPath();
  for (let row = firstRow; row <= lastRow; row++) {
    const cy = row * HEX_ROW_HEIGHT;
    for (let col = firstCol; col <= lastCol; col++) {
      const cx = (col + (row & 1) / 2) * HEX_WIDTH;
      appendHexWaterGridCell(ctx, { x: cx, y: cy }, toScreen);
    }
  }
  ctx.strokeStyle = targets.length ? HEX_WATER_GRID.active : HEX_WATER_GRID.idle;
  ctx.lineWidth = 0.8;
  ctx.stroke();
  if (foam) for (const loop of coastline) {
    drawIslandShore(ctx, foam, loop.map(p => toScreen({ ...p, z: HEX_BASE_HEIGHT })), elapsed);
  }
  else for (const tile of geometry) drawHexCoast(ctx, tile, toScreen);
  for (const hex of targets) {
    drawTerrainTile(ctx, hexTileGeometry({ x: hex.x, y: hex.y, terrain: hex.terrain, height: hex.height }),
      project, position, { state: selected === hex ? 'hovered' : 'eligible' });
  }
  if (course) {
    ctx.save();
    trace(course.map(point));
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
    miniHex(course[0]);
    miniHex(course.at(-1)!);
  } else if (selected?.terrain === 'water') miniHex(selected);
  const order = geometry.map(tile => ({ tile, depth: project({ ...tile.hex, z: 0 }).z }));
  const a = point(rowboat.at), b = point(rowboat.toward);
  const heading = (Math.round(Math.atan2(b.x - a.x, a.y - b.y) / (Math.PI / 4)) + 8) % 8;
  const depth = project({ ...rowboat.at, z: 0 }).z;
  const aboard = crew.filter(person => !person.shore);
  let boatDrawn = false;
  function drawBoat() {
    boatDrawn = true;
    const person = aboard[0];
    const rider = person && riders.get(person.id);
    drawRowboat(ctx, [rowboat.image], { heading, x: a.x, y: a.y, size: scale * .015,
      crew: rider ? Array.from({ length: 3 }, () => (x, y, size, seat) => drawRider(rider, x, y, size, seat)) : undefined });
  }
  function drawRider({ unit, layers, idle }: RiderArt, x: number, y: number, size: number, seat: number) {
    const cycle = idle.durations.reduce((sum, duration) => sum + duration, 0);
    const frame = idle.frames[animationFrame(idle, crewIdleTime(elapsed, seat, cycle))];
    drawCharacter(ctx, unit, frame, layers, { x, y, size: size * boatRiderScale(unit.id) });
  }
  function drawPawns(person: Person, anchor: Point, spots: ReturnType<typeof boatPreviewDeck>['passengers']) {
    const rider = riders.get(person.id);
    if (rider) {
      const pixel = scale * .015;
      for (const spot of spots) {
        drawRider(rider, anchor.x + spot.x * pixel, anchor.y + spot.y * pixel, pixel, spot.index);
      }
    }
  }
  for (const entry of order.sort((a, b) => a.depth - b.depth)) {
    if (!boatDrawn && entry.depth > depth) drawBoat();
    const { tile } = entry;
    const hex = tile.hex;
    const target = landing.find(item => item.hex === hex);
    const { variant, rotation } = boardTileArt.get(tile)!;
    drawTerrainTile(ctx, tile, project, position, {
      state: target ? selected === hex ? 'hovered' : 'eligible' : 'normal',
      art: tileArt, scale, details: tileArt && variant ? { variant, rotation, elapsed } : undefined,
    });
  }
  if (!boatDrawn) drawBoat();
  if (selected && selected.terrain !== 'water') {
    const height = selected.height;
    const edge = {
      x: (selected.x + rowboat.at.x) / 2,
      y: (selected.y + rowboat.at.y) / 2,
      z: height,
    };
    ctx.save();
    trace([toScreen(edge), toScreen({ ...selected, z: height })]);
    ctx.strokeStyle = HEX_TILE_TYPES[selected.terrain].top;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    miniHex(selected, selected.terrain, height);
  }
  const shoreFormation = [{ x: 0, y: -7, index: 0 }, { x: -13, y: 5, index: 1 }, { x: 13, y: 5, index: 2 }];
  for (const person of crew) {
    const hex = geometry.find(tile => tile.hex.id === person.shore)?.hex;
    if (hex) drawPawns(person, point(hex), shoreFormation);
  }
}
