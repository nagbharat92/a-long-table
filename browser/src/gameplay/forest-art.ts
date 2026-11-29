import type { TreeTileVariantId } from '../components/terrain-tile';
import type { HexId } from './board';

export const forestTileArt: ReadonlyMap<HexId, TreeTileVariantId> = new Map([
  ['6,2', 'pine-pair'],
  ['5,3', 'pine-pair'],
  ['6,3', 'pine-grove'],
  ['6,4', 'pine-grove'],
  ['7,4', 'lone-pine'],

  ['3,12', 'pine-grove'],
  ['4,12', 'pine-pair'],
  ['3,13', 'pine-pair'],
  ['4,13', 'lone-pine'],

  ['9,7', 'lone-pine'],
  ['10,9', 'lone-pine'],
]);
