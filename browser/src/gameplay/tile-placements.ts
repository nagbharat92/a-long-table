import { resolveTile, type ResolvedTileRecipe, type TileSpec } from '../components/tile-recipes';
import { getHex, isHexId, type HexId } from './board';
import { forestTileArt } from './forest-art';
import island from './island-tiles.json';

export const populatedTiles = new Map<HexId, { tile: ResolvedTileRecipe; phaseCycle?: number }>();
type Placement = Pick<TileSpec, 'recipe' | 'occupants'> & { hex: string; phaseCycle?: number };
const placements: readonly Placement[] = island.places;
for (const { hex, recipe, occupants, phaseCycle } of placements) {
  if (!isHexId(hex)) throw new Error(`Invalid tile coordinate: ${hex}`);
  const ground = getHex(hex);
  if (!ground || forestTileArt.has(hex) || populatedTiles.has(hex))
    throw new Error(`Tile ${hex} conflicts with ${recipe}.`);
  if (recipe === 'guard-post' && !ground.neighbors.some(id => getHex(id)?.terrain === 'beach'))
    throw new Error(`Guard post ${hex} must be beside a beach.`);
  populatedTiles.set(hex, { tile: resolveTile({ ground: ground.terrain, recipe, occupants }), phaseCycle });
}
