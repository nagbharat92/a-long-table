import { createCharacterArt, drawAtlasFrame, loadCatalog, type Character, type Animation } from '../components/characters';
import { el } from '../pilot/ui';
import { deployRules } from './deploy';

export type RiderArt = { unit: Character; layers: readonly HTMLImageElement[]; idle: Animation };

export async function loadCrewArt(signal: AbortSignal) {
  const artSource = createCharacterArt(await loadCatalog(signal));
  const riders = new Map<string, RiderArt>();
  const portraits = await Promise.all(deployRules.crew.map(async person => {
    const { unit, layers, animation: idle } = await artSource.load(person.sprite, { color: person.color });
    const frame = idle.frames[0];
    riders.set(person.id, { unit, layers, idle });

    const source = el('canvas');
    source.width = unit.width;
    source.height = unit.height;
    const context = source.getContext('2d')!;
    drawAtlasFrame(context, unit, frame, layers, 0, 0);
    const pixels = context.getImageData(0, 0, unit.width, unit.height).data;
    let left = unit.width, right = 0, top = unit.height, bottom = 0;
    for (let y = 0; y < unit.height; y++) for (let x = 0; x < unit.width; x++) {
      if (pixels[(y * unit.width + x) * 4 + 3] < 24) continue;
      left = Math.min(left, x); right = Math.max(right, x + 1);
      top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
    }
    if (left >= right || top >= bottom) throw new Error(`Empty Character Lab portrait for ${person.name}.`);
    const art = el('canvas');
    art.width = right - left;
    art.height = bottom - top;
    art.getContext('2d')!.drawImage(source, -left, -top);
    art.setAttribute('aria-hidden', 'true');
    return [person.id, art] as const;
  }));
  return { portraits: new Map(portraits), riders };
}
