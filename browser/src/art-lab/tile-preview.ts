import { drawHexTile, hexTileGeometry } from '../components/hex-tile';
import { resolveTile } from '../components/tile-recipes';
import { projectLandVertex, type LandVertex } from '../world-family/core/landform-study';

export const tileSizes = [0.5, 0.75, 1, 1.5, 2] as const;
export const defaultTileSize = 1.5;

const tile = hexTileGeometry({ x: 0, y: 0, terrain: 'land' });
const project = (point: LandVertex) => projectLandVertex(point, 'oblique');
const z = tile.top[0].z;
const tileCenter = project({ x: 0, y: 0, z });
const tileWidth = Math.max(...tile.top.map(point => project(point).x)) * 2;
const tileBelowCenter = Math.max(...tile.walls.flat().map(point => project(point).y - tileCenter.y));
const garrison = resolveTile({ ground: 'land', recipe: 'guard-post' }).slots.get('garrison');
if (!garrison || garrison.slot.points.length !== 3) throw new Error('Art Lab needs the three guard-post placements.');
const formation = garrison.slot.points.map(({ x, y, phaseCycle }) => ({ ...project({ x, y, z }), phase: phaseCycle ?? 0 }))
  .sort((a, b) => a.z - b.z);
const topOffset = Math.min(0, ...formation.map(point => point.y - tileCenter.y));

export function tileFormation(count: number) {
  if (count === 1) return [{ ...tileCenter, phase: 0 }];
  if (count === 2) return formation.slice(1);
  if (count === 3) return formation;
  throw new RangeError(`Art Lab tile count must be 1, 2, or 3: ${count}`);
}

export function drawTilePreview(ctx: CanvasRenderingContext2D, width: number, height: number,
  standingHeightWorld: number, tileSize: number, placements: ReturnType<typeof tileFormation>,
  draw: (ctx: CanvasRenderingContext2D, x: number, y: number, height: number, index: number) => void,
) {
  const top = standingHeightWorld * Math.max(...tileSizes) - topOffset;
  const scale = Math.min(width * 0.78 / tileWidth, height * 0.83 / (top + tileBelowCenter));
  const x = width / 2, y = height / 2 + (top - tileBelowCenter) * scale / 2;
  const screen = (point: LandVertex) => ({ x: x + (point.x - tileCenter.x) * scale, y: y + (point.y - tileCenter.y) * scale });
  drawHexTile(ctx, tile, project, screen);
  placements.forEach((point, index) => {
    const at = screen(point);
    draw(ctx, at.x, at.y, standingHeightWorld * scale * tileSize, index);
  });
}
