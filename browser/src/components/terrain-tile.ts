import { appendHexPath, drawHexPolygon, drawHexTile, HEX_BASE_HEIGHT, HEX_TILE_TYPES, HEX_WIDTH, hexTop, type HexTileGeometry, type Terrain } from './hex-tile';
import { drawMountainRocks, loadMountainRocks, mountainRockRecipes } from './mountain-rocks';
import { drawTileProps, drawTreeTileProps, loadTileProps, tilePropVariants, treeTileVariants, type TilePropArt } from './tile-props';

export { hexTileGeometry, HEX_TILE_TYPES } from './hex-tile';
export { mountainRockVariant } from './mountain-rocks';
export { joinShoreEdges, drawJoinedShore } from './shore-joins';
export { loadWaterFoam } from './water-foam';
export { loadTreeTileArt, treeTileVariants } from './tile-props';
export const terrainTileVariants = { ...tilePropVariants, mountain: mountainRockRecipes };

export async function loadTerrainTileArt(signal?: AbortSignal) {
  const [props, rocks] = await Promise.all([loadTileProps(signal), loadMountainRocks(signal)]);
  return { props, rocks };
}

type Point = { x: number; y: number; z: number };
export type TerrainTileArt = { props?: TilePropArt; rocks?: readonly HTMLImageElement[]; trees?: TilePropArt };
type BaseVariantId = typeof terrainTileVariants[Terrain][number]['id'];
export type TreeTileVariantId = typeof treeTileVariants[number]['id'];
export type TerrainVariantId = BaseVariantId | TreeTileVariantId;
export type TileTargetState = 'normal' | 'eligible' | 'hovered';
type Details = { variant: TerrainVariantId; rotation?: number; elapsed?: number;
  treeHit?: (bounds: { x: number; y: number; width: number; height: number }) => void };
export const WATER_SURFACES = { deep: HEX_TILE_TYPES.water.top, shallow: '#42738f' } as const;

export function drawShallowWater(ctx: CanvasRenderingContext2D, cells: readonly { x: number; y: number }[],
  toScreen: (point: Point) => { x: number; y: number }) {
  if (!cells.length) return;
  ctx.beginPath();
  for (const cell of cells) {
    appendHexPath(ctx, hexTop(cell, HEX_BASE_HEIGHT).map(toScreen));
    ctx.closePath();
  }
  ctx.fillStyle = WATER_SURFACES.shallow;
  ctx.fill();
}

function brightness(color: string, factor: number) {
  if (factor === 1 || !/^#[\da-f]{6}$/i.test(color)) return color;
  return '#' + [1, 3, 5].map(i =>
    Math.min(255, Math.round(parseInt(color.slice(i, i + 2), 16) * factor)).toString(16).padStart(2, '0')).join('');
}

export function terrainVariantSurface(tile: HexTileGeometry, variant?: TerrainVariantId) {
  const { top, wall } = tile.palette;
  if (tile.terrain === 'water') {
    return { top: variant === 'shore-water' || variant === 'rocky-shallows' ? WATER_SURFACES.shallow : top, wall };
  }
  if (!variant) return { top, wall };
  const tree = tile.terrain === 'land' ? treeTileVariants.findIndex(recipe => recipe.id === variant) : -1;
  const index = terrainTileVariants[tile.terrain].findIndex(recipe => recipe.id === variant);
  const factor = tree >= 0 ? [0.94, 0.9, 0.86][tree] : [1, 0.965, 1.035][index] ?? 1;
  return { top: brightness(top, factor), wall: brightness(wall, factor) };
}

export function terrainVariantIndex(terrain: Terrain, variant: BaseVariantId) {
  const index = terrainTileVariants[terrain].findIndex(recipe => recipe.id === variant);
  if (index < 0) throw new RangeError(`Unknown ${terrain} tile variant ${variant}`);
  return index;
}

export function terrainTargetStyle(terrain: Terrain, state: TileTargetState) {
  if (state === 'normal') return undefined;
  const hovered = state === 'hovered';
  return { top: terrain === 'water' ? hovered ? '#ffffffa8' : '#ffffff45' : hovered ? '#ffffff' : '#eee9dc',
    outline: '#ffffff' };
}

export function drawTerrainMarker(ctx: CanvasRenderingContext2D, at: Point, terrain: Terrain,
  toScreen: (point: Point) => { x: number; y: number }) {
  drawHexPolygon(ctx, hexTop(at, at.z, HEX_WIDTH * .16).map(toScreen), HEX_TILE_TYPES[terrain].top, '#ffffff');
}

export function drawTerrainTileDetails<Projected extends Point>(
  ctx: CanvasRenderingContext2D, tile: HexTileGeometry, art: TerrainTileArt, project: (point: Point) => Projected,
  position: (point: Projected) => { x: number; y: number }, scale: number,
  { variant, rotation, elapsed, treeHit }: Details,
) {
  const tree = treeTileVariants.find(recipe => recipe.id === variant);
  if (tree) {
    if (tile.terrain !== 'land') throw new RangeError(`Unknown ${tile.terrain} tile variant ${variant}`);
    if (art.trees) drawTreeTileProps(ctx, art.trees, tile, tree, point => position(project(point)), scale, elapsed, rotation, treeHit);
    return;
  }
  const index = terrainTileVariants[tile.terrain].findIndex(recipe => recipe.id === variant);
  if (index < 0) throw new RangeError(`Unknown ${tile.terrain} tile variant ${variant}`);
  if (tile.terrain === 'mountain') {
    if (art.rocks) drawMountainRocks(ctx, art.rocks, tile, index, project, position, scale);
  } else if (art.props) {
    drawTileProps(ctx, art.props, tile, index, point => position(project(point)), scale, elapsed, rotation);
  }
}

export function drawTerrainTile<Projected extends Point>(
  ctx: CanvasRenderingContext2D, tile: HexTileGeometry, project: (point: Point) => Projected,
  position: (point: Projected) => { x: number; y: number },
  { art = {}, scale = 1, details, state = 'normal' }: {
    art?: TerrainTileArt; scale?: number; details?: Details; state?: TileTargetState;
  } = {},
) {
  const surface = terrainVariantSurface(tile, details?.variant);
  drawHexTile(ctx, tile, project, position, { ...surface, ...terrainTargetStyle(tile.terrain, state) });
  if (details && state === 'normal') {
    drawTerrainTileDetails(ctx, { ...tile, palette: { ...tile.palette, ...surface } }, art, project, position, scale, details);
  }
}
