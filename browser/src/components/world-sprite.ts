import { paintSpriteShadows, type ShadowMode, type SpriteContact } from './sprite-shadows';
import './world-sprite.css';

type Point = { x: number; y: number };
type Size = { width: number; height: number };

export type WorldSpriteAsset = Size & {
  id: string;
  label: string;
  src: string;
  pivot: Point;
  displayHeight: number;
  contacts?: readonly SpriteContact[];
};

export function placeWorldSprite(asset: WorldSpriteAsset, anchor: Point, size = 1, mirrored = false) {
  const scale = asset.displayHeight / asset.height * size;
  return {
    asset, anchor, scale, mirrored,
    left: anchor.x - (mirrored ? asset.width - asset.pivot.x : asset.pivot.x) * scale,
    top: anchor.y - asset.pivot.y * scale,
    width: asset.width * scale,
  };
}

export function drawWorldSprite(ctx: CanvasRenderingContext2D, image: CanvasImageSource, placement: ReturnType<typeof placeWorldSprite>) {
  const { asset, left, top, width, scale, mirrored } = placement;
  ctx.save();
  ctx.translate(left + (mirrored ? width : 0), top);
  if (mirrored) ctx.scale(-1, 1);
  ctx.drawImage(image, 0, 0, width, asset.height * scale);
  ctx.restore();
}

type WorldSpriteView = {
  placement: ReturnType<typeof placeWorldSprite>;
  frame: Size;
  receiver: Size & { top: number; corners: readonly Point[] };
};

export function createWorldSprite(signal: AbortSignal, showError: (cause: Error) => void) {
  const element = document.createElement('div');
  element.className = 'world-sprite';
  element.hidden = true;
  const shadow = document.createElement('canvas');
  shadow.className = 'world-sprite-shadow';
  shadow.setAttribute('aria-hidden', 'true');
  const image = document.createElement('img');
  image.className = 'world-sprite-image';
  const context = shadow.getContext('2d');
  if (!context) throw new Error('A 2D context is required for sprite shadows.');
  const ctx = context;
  element.append(shadow, image);

  let view: WorldSpriteView | undefined;
  let mode: ShadowMode = 'off';
  function drawShadow() {
    shadow.hidden = !view || mode === 'off';
    if (!view || shadow.hidden) return;
    const { receiver, placement: { asset, anchor, scale, mirrored } } = view;
    if (shadow.width !== receiver.width) shadow.width = receiver.width;
    if (shadow.height !== receiver.height) shadow.height = receiver.height;
    paintSpriteShadows(ctx, receiver, {
      width: asset.width, pivot: asset.pivot, contacts: asset.contacts, anchor, scale, mirrored,
      image: image.complete && image.naturalWidth ? image : undefined,
    }, mode);
  }
  image.addEventListener('load', drawShadow, { signal });
  image.addEventListener('error', () => {
    if (view) showError(new Error(`Could not load ${view.placement.asset.label}.`));
  }, { signal });

  return {
    element,
    update(next: WorldSpriteView | undefined) {
      view = next;
      element.hidden = !next;
      if (next) {
        const { frame, receiver, placement: { asset, left, top, width, mirrored } } = next;
        image.alt = asset.label;
        image.width = asset.width;
        image.height = asset.height;
        image.style.width = `${100 * width / frame.width}%`;
        image.style.left = `${100 * left / frame.width}%`;
        image.style.top = `${100 * (receiver.top + top) / frame.height}%`;
        image.style.transform = mirrored ? 'scaleX(-1)' : '';
        shadow.style.width = `${100 * receiver.width / frame.width}%`;
        shadow.style.top = `${100 * receiver.top / frame.height}%`;
        if (image.getAttribute('src') !== asset.src) image.src = asset.src;
      }
      drawShadow();
    },
    setShadowMode(next: ShadowMode) {
      mode = next;
      drawShadow();
    },
  };
}
