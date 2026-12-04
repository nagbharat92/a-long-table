import { createCharacterArt, drawAtlasFrame, loadCatalog, type Animation } from '../components/characters';
import { animationFrame } from '../components/animation';
import { tileOccupant } from '../components/tile-recipes';
import entries from './art/catalog.generated';

type Anchor = readonly [x: number, y: number];
type Registration = { frame: number; crownY: number; chin: readonly number[] };
type SpriteManifest = {
  id: string;
  label: string;
  state: string;
  durationsMs?: readonly number[];
  headY: number;
  anchors: readonly (readonly number[])[];
  registration?: Registration;
};
type SpriteFrame = { url: string; anchor: Anchor };
export type LabSprite = {
  id: string; label: string; state: string; durationsMs?: readonly number[];
  standingHeight: number; frames: readonly SpriteFrame[]; registration?: Registration;
};
export type LabCharacter = { id: string; label: string; clips: LabSprite[] };
export const stateName = (state: string) => state.replace(/-/g, ' ').replace(/^./, first => first.toUpperCase());

const width = 543;
const height = 724;
const validId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function readSprite(manifest: SpriteManifest, urls: Readonly<Record<string, string>>): LabSprite {
  const { id, label, state, headY, anchors, durationsMs, registration } = manifest;
  if (!validId.test(id) || !validId.test(state) || typeof label !== 'string' || !label.trim()
    || !Array.isArray(anchors) || ![4, 5, 8].includes(anchors.length)
    || anchors.some(anchor => !Array.isArray(anchor) || anchor.length !== 2
      || !Number.isFinite(anchor[0]) || !Number.isFinite(anchor[1]) || anchor[0] < 0 || anchor[0] >= width || anchor[1] <= 0 || anchor[1] > height)
    || !Number.isFinite(headY) || headY < 0 || headY >= anchors[0][1]
    || (anchors.length !== 4 && durationsMs === undefined)
    || (durationsMs !== undefined && (!Array.isArray(durationsMs) || durationsMs.length !== anchors.length
      || durationsMs.some(ms => !Number.isSafeInteger(ms) || ms <= 0))))
    throw new Error(`Invalid Art Lab sprite metadata: ${id}-${state}.`);
  if (registration) {
    const { frame, crownY, chin } = registration;
    if (!Number.isInteger(frame) || frame < 1 || frame > anchors.length || !Array.isArray(chin) || chin.length !== 2
      || !Number.isFinite(crownY) || crownY < 0 || !Number.isFinite(chin[0]) || chin[0] < 0 || chin[0] >= width
      || !Number.isFinite(chin[1]) || chin[1] <= crownY || chin[1] >= anchors[frame - 1][1])
      throw new Error(`Invalid Art Lab registration landmarks: ${id}-${state}.`);
  }
  const frames = anchors.map((anchor, index) => {
    const path = `./art/${id}-${state}-${index + 1}.png`;
    const url = urls[path];
    if (!url) throw new Error(`Missing Art Lab sprite frame: ${path}.`);
    return { url, anchor: [anchor[0], anchor[1]] as const };
  });
  return { id, label, state, durationsMs, standingHeight: anchors[0][1] - headY, frames, registration };
}

export function spriteAlignment(sprite: LabSprite, reference: LabSprite) {
  const from = sprite.registration, target = reference.registration;
  if (sprite === reference || !from || !target) {
    return { pixelsPerHeight: 1 / sprite.standingHeight, offsetX: 0,
      warning: sprite !== reference && Boolean(target) ? 'This clip has no alignment landmarks.' : '' };
  }
  const fit = (target.chin[1] - target.crownY) / (from.chin[1] - from.crownY);
  const fromAnchor = sprite.frames[from.frame - 1].anchor;
  const targetAnchor = reference.frames[target.frame - 1].anchor;
  const offsetX = ((target.chin[0] - targetAnchor[0]) - (from.chin[0] - fromAnchor[0]) * fit) / reference.standingHeight;
  const verticalDifference = Math.abs((targetAnchor[1] - target.chin[1]) - (fromAnchor[1] - from.chin[1]) * fit);
  return {
    pixelsPerHeight: fit / reference.standingHeight,
    offsetX,
    warning: verticalDifference > reference.standingHeight * 0.08 ? 'Body proportions differ from Idle. Check the overlay.' : '',
  };
}

export function labCatalog() {
  const characters = new Map<string, LabCharacter>();
  for (const { manifest, urls } of entries) {
    const clip = readSprite(manifest, Object.fromEntries(urls.map((url, index) =>
      [`./art/${manifest.id}-${manifest.state}-${index + 1}.png`, url])));
    const character = characters.get(clip.id) ?? { id: clip.id, label: clip.label, clips: [] };
    if (character.label !== clip.label) throw new Error(`Art Lab clips disagree on the name for ${clip.id}.`);
    character.clips.push(clip);
    characters.set(clip.id, character);
  }
  const stateOrder = (state: string) => state === 'idle' ? 0 : state === 'walk' ? 1 : 2;
  for (const { clips } of characters.values()) {
    clips.sort((a, b) => stateOrder(a.state) - stateOrder(b.state) || a.state.localeCompare(b.state));
  }
  return [...characters.values()]
    .sort((a, b) => Number(b.id === 'villager') - Number(a.id === 'villager') || a.label.localeCompare(b.label));
}

export function spriteTiming(sprite: LabSprite, idle: Animation) {
  const durations = sprite.durationsMs ?? idle.durations;
  return { durations, cycleMs: durations.reduce((sum, duration) => sum + duration, 0) };
}

export function spritePose(sprite: LabSprite, idle: Animation, elapsed: number) {
  if (sprite.durationsMs) {
    const entry = (sprite.registration?.frame ?? 1) - 1;
    const offset = sprite.durationsMs.slice(0, entry).reduce((sum, duration) => sum + duration, 0);
    return animationFrame({ frames: sprite.frames.map((_, index) => index), durations: sprite.durationsMs }, elapsed + offset);
  }
  const step = animationFrame(idle, elapsed);
  return Math.round(step * (sprite.frames.length - 1) / Math.max(1, idle.frames.length - 1));
}

export function createSpriteLoader() {
  const cache = new Map<string, Promise<HTMLImageElement>>();
  return function loadFrame({ url }: SpriteFrame) {
    let task = cache.get(url);
    if (!task) {
      const image = new Image();
      image.src = url;
      task = image.decode().then(() => {
        if (image.naturalWidth !== width || image.naturalHeight !== height)
          throw new Error(`Art Lab sprite frames must be ${width} × ${height}: ${url}`);
        return image;
      }).catch((cause: unknown) => {
        cache.delete(url);
        throw new Error(`Could not load Art Lab sprite frame: ${url}`, { cause });
      });
      cache.set(url, task);
    }
    return task;
  };
}

export function drawSprite(ctx: CanvasRenderingContext2D, image: HTMLImageElement, [footX, footY]: Anchor,
  x: number, y: number, scale: number, mirrored: boolean) {
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(x, y);
  if (mirrored) ctx.scale(-1, 1);
  ctx.drawImage(image, -footX * scale, -footY * scale, image.naturalWidth * scale, image.naturalHeight * scale);
  ctx.restore();
}

export async function pawnIdleReference(signal: AbortSignal) {
  const reference = tileOccupant('villager').actor;
  if (!reference) throw new Error('Art Lab needs the existing Pawn as a scale and timing reference.');
  const pawn = await createCharacterArt(await loadCatalog(signal)).load(reference.sprite, reference);
  signal.throwIfAborted();
  const probe = document.createElement('canvas');
  probe.width = pawn.unit.width;
  probe.height = pawn.unit.height;
  const pixels = probe.getContext('2d');
  if (!pixels) throw new Error('Art Lab needs a 2D canvas.');
  drawAtlasFrame(pixels, pawn.unit, pawn.animation.frames[0], pawn.layers, 0, 0);
  const rgba = pixels.getImageData(0, 0, probe.width, probe.height).data;
  const firstVisible = rgba.findIndex((value, i) => i % 4 === 3 && value >= 128);
  if (firstVisible < 0) throw new Error('The reference Pawn idle starts with a blank frame.');
  const standingHeightWorld = (pawn.unit.pivotY - Math.floor(firstVisible / (4 * probe.width))) * reference.size;
  return { idle: pawn.animation, standingHeightWorld };
}
