import { animationFrame, drawAtlasFrame, type Animation, type Character } from '../components/characters';
import { createGameCard, type GameCardOptions } from './game-card';
import { el } from './ui';

type Portrait = {
  unit: Character;
  layers: readonly CanvasImageSource[];
  animation: Animation;
  hue?: number;
  mirrored?: boolean;
};

export function createCharacterCard(options: Extract<GameCardOptions, { kind: 'person' }> & { art: HTMLCanvasElement }, signal: AbortSignal,
  { trigger, enabled = () => true, selected = () => false, traveling = () => false }: {
    trigger?: HTMLElement; enabled?: () => boolean; selected?: () => boolean; traveling?: () => boolean;
  } = {}) {
  const { art: frame } = options;
  frame.setAttribute('aria-hidden', 'true');
  const card = createGameCard(options);
  const host = trigger ?? card;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let portrait: Portrait | undefined;
  let visible = false, hovered = false, raf = 0;
  let start: number | undefined;
  let crop = { x: 0, y: 0 };

  function shouldAnimate() {
    return visible && !reduced.matches && !signal.aborted
      && (traveling() || (enabled() && (hovered || selected())));
  }

  function prepare(pose: Portrait) {
    const { unit, layers, animation } = pose;
    const sample = el('canvas');
    sample.width = unit.width;
    sample.height = unit.height;
    const raster = sample.getContext('2d', { willReadFrequently: true })!;
    let left = unit.width, top = unit.height, right = 0, bottom = 0;
    for (const index of new Set(animation.frames)) {
      raster.clearRect(0, 0, unit.width, unit.height);
      drawAtlasFrame(raster, unit, index, layers, 0, 0);
      const pixels = raster.getImageData(0, 0, unit.width, unit.height).data;
      for (let y = 0; y < unit.height; y++) for (let x = 0; x < unit.width; x++) {
        if (pixels[(y * unit.width + x) * 4 + 3] < 24) continue;
        left = Math.min(left, x); top = Math.min(top, y);
        right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
      }
    }
    crop = { x: left, y: top };
    frame.width = Math.max(1, right - left);
    frame.height = Math.max(1, bottom - top);
  }

  function stop() {
    const active = raf !== 0;
    cancelAnimationFrame(raf);
    raf = 0;
    start = undefined;
    delete card.dataset.previewClip;
    if (active && portrait) paint(portrait, portrait.animation.frames[0]);
  }

  function paint(portrait: Portrait, index: number) {
    const ctx = frame.getContext('2d')!;
    ctx.clearRect(0, 0, frame.width, frame.height);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (portrait.hue) ctx.filter = `hue-rotate(${portrait.hue}deg)`;
    if (portrait.mirrored) { ctx.translate(frame.width, 0); ctx.scale(-1, 1); }
    drawAtlasFrame(ctx, portrait.unit, index, portrait.layers, -crop.x, -crop.y);
    ctx.restore();
  }

  function tick(now: number) {
    if (!portrait || !shouldAnimate() || !card.isConnected) { stop(); return; }
    start ??= now;
    const { animation } = portrait;
    if (card.dataset.previewClip !== animation.id) card.dataset.previewClip = animation.id;
    paint(portrait, animation.frames[animationFrame(animation, now - start)]);
    raf = requestAnimationFrame(tick);
  }

  function sync() {
    card.toggleAttribute('data-traveling', traveling());
    if (!portrait || !shouldAnimate()) { stop(); return; }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  host.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch') return;
    hovered = true;
    sync();
  }, { signal });
  function leave() { hovered = false; sync(); }
  host.addEventListener('pointerleave', leave, { signal });
  host.addEventListener('pointercancel', leave, { signal });
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible) hovered = false;
    sync();
  });
  observer.observe(card);
  reduced.addEventListener('change', sync, { signal });
  signal.addEventListener('abort', () => { observer.disconnect(); stop(); }, { once: true });

  return {
    card,
    sync,
    setPortrait(next: Portrait) {
      const needsCrop = !portrait || portrait.unit !== next.unit || portrait.animation !== next.animation
        || portrait.layers.length !== next.layers.length || portrait.layers.some((layer, i) => layer !== next.layers[i]);
      if (needsCrop) stop();
      portrait = next;
      if (needsCrop) prepare(next);
      if (!raf) paint(next, next.animation.frames[0]);
      sync();
    },
  };
}
