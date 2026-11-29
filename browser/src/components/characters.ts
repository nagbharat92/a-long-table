import boatAtlasUrl from '../character-lab/art/boat-2-directions.png?url';
import { animationFrame } from './animation';
export { animationFrame } from './animation';

export type Animation = { id: string; label: string; frames: number[]; durations: number[] };
type Variant = { color: string; sheet: string; animations: Animation[] };
export type Character = {
  id: string; label: string; group: string; width: number; height: number;
  pivotX: number; pivotY: number; columns: number; variants: Variant[]; modularBow: boolean;
};

export async function loadCatalog(signal: AbortSignal): Promise<readonly Character[]> {
  const response = await fetch(new URL('../character-lab/catalog.json', import.meta.url), { signal });
  if (!response.ok) throw new Error(`Character Lab catalog could not be loaded (${response.status}).`);
  return response.json();
}
export const labelColor = (color: string) => color[0].toUpperCase() + color.slice(1);

export function animationAt(variant: Variant, id: string) {
  return variant.animations.find(animation => animation.id === id);
}

export function previewAnimation(variant: Variant) {
  return animationAt(variant, 'idle') ?? variant.animations[0];
}

const atlasUrls = import.meta.glob<string>(['../character-lab/art/*.png', '!../character-lab/art/boat-2-directions.png'], { eager: true, import: 'default', query: '?url' });

export function atlasUrl(sheet: string) {
  if (sheet === 'boat-2-directions') return boatAtlasUrl;
  const url = atlasUrls[`../character-lab/art/${sheet}.png`];
  if (!url) throw new Error(`Character Lab atlas is missing: ${sheet}.`);
  return url;
}

export function characterAppearance(unit: Character, options: { color?: string; clip?: string; bowColor?: string } = {}) {
  const variant = options.color === undefined ? unit.variants[0] : unit.variants.find(item => item.color === options.color);
  if (!variant) throw new Error(`Unknown color ${options.color} for ${unit.id}.`);
  const animation = options.clip === undefined ? previewAnimation(variant) : animationAt(variant, options.clip);
  if (!animation) throw new Error(`Unknown clip ${options.clip} for ${unit.id}.`);
  if (options.bowColor !== undefined && (!unit.modularBow || !unit.variants.some(item => item.color === options.bowColor)))
    throw new Error(`Unknown bow color ${options.bowColor} for ${unit.id}.`);
  return { unit, animation, sheets: unit.modularBow ? [variant.sheet, `${unit.id}-${options.bowColor ?? variant.color}-bow`] : [variant.sheet] };
}

export function drawAtlasFrame(ctx: CanvasRenderingContext2D, unit: Character, frame: number,
  images: readonly CanvasImageSource[], x: number, y: number, scale = 1) {
  const sx = (frame % unit.columns) * unit.width;
  const sy = Math.floor(frame / unit.columns) * unit.height;
  for (const image of images) ctx.drawImage(image, sx, sy, unit.width, unit.height, x, y, unit.width * scale, unit.height * scale);
}

export function drawCharacter(ctx: CanvasRenderingContext2D, unit: Character, frame: number,
  images: readonly CanvasImageSource[], options: { x: number; y: number; size?: number; hue?: number; mirrored?: boolean }) {
  const size = options.size ?? 1;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (options.hue) ctx.filter = `hue-rotate(${options.hue}deg)`;
  ctx.translate(options.x, options.y);
  if (options.mirrored) ctx.scale(-1, 1);
  drawAtlasFrame(ctx, unit, frame, images, -unit.pivotX * size, -unit.pivotY * size, size);
  ctx.restore();
}

export function createCharacterArt(catalog: readonly Character[]) {
  const units = new Map(catalog.map(unit => [unit.id, unit]));
  const images = new Map<string, Promise<HTMLImageElement>>();
  function loadSheet(sheet: string) {
    let request = images.get(sheet);
    if (!request) {
      const image = new Image();
      image.src = atlasUrl(sheet);
      request = image.decode().then(() => image, cause => { images.delete(sheet); throw cause; });
      images.set(sheet, request);
    }
    return request;
  }
  return {
    loadSheet,
    async load(id: string, appearance: Parameters<typeof characterAppearance>[1] = {}) {
      const unit = units.get(id);
      if (!unit) throw new Error(`Unknown character ${id}.`);
      const { animation, sheets } = characterAppearance(unit, appearance);
      const layers = await Promise.all(sheets.map(loadSheet));
      return {
        unit, animation, layers,
        draw(ctx: CanvasRenderingContext2D, options: Parameters<typeof drawCharacter>[4] & { elapsed?: number }) {
          drawCharacter(ctx, unit, animation.frames[animationFrame(animation, options.elapsed ?? 0)], layers, options);
        },
      };
    },
  };
}
