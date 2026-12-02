import { treeTileVariants, type TreeTileVariantId } from '../components/terrain-tile';
import { tileOccupant, type TileFields } from '../components/tile-recipes';
import { isHexId } from './board';
import island from './island-tiles.json';

export const forestTileArt = new Map(Object.entries(island.forest).map(([id, name]) => {
  const variant = treeTileVariants.find(entry => entry.id === name);
  if (!isHexId(id) || !variant) throw new Error(`Invalid forest tile: ${id} (${name}).`);
  return [id, variant.id satisfies TreeTileVariantId] as const;
}));

export function forestOccupant(id: Parameters<typeof forestTileArt.get>[0]): TileFields | undefined {
  const trees = treeTileVariants.find(variant => variant.id === forestTileArt.get(id));
  if (trees) return { ...tileOccupant('pines'), count: trees.props.length };
}
