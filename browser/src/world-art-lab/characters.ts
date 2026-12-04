import farmer from './characters/villager-farmer.png?url';
import type { WorldSpriteAsset } from '../components/world-sprite';

export const characters = [
  {
    id: 'villager', label: 'Villager', src: farmer, width: 841, height: 1415, pivot: { x: 463, y: 1370 }, displayHeight: 344,
    contacts: [{ x: 356, y: 1397, radiusX: 139, radiusY: 58 }, { x: 620, y: 1334, radiusX: 182, radiusY: 59 }],
  },
] satisfies readonly [WorldSpriteAsset, ...WorldSpriteAsset[]];
