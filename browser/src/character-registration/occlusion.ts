import type { LightingSettings, LitSprite } from './lighting';

type Bounds = { left: number; top: number; right: number; bottom: number };
type Projected = { x: number; y: number; across: number; down: number };
type Mask = Projected & { opacity: number; canvas: HTMLCanvasElement };

const stencilSize = 112;
const maskSize = 224;
const receiverBudget = 3_100_000; // The lab allocates up to 3M backing pixels at rest.

function bounds({ x, y, across, down }: Projected, width: number, height: number): Bounds {
  const end = x + width * across;
  return { left: Math.min(x, end), right: Math.max(x, end), top: y, bottom: y + height * down };
}

function intersect(a: Bounds, b: Bounds): Bounds {
  return { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
}

function nonempty(r: Bounds) { return r.right > r.left && r.bottom > r.top; }

function project(sprite: LitSprite, matrix: DOMMatrix): Projected {
  return {
    x: matrix.e + matrix.a * (sprite.anchor.x - sprite.pivot.x * sprite.across),
    y: matrix.f + matrix.d * (sprite.anchor.y - sprite.pivot.y * sprite.scale),
    across: matrix.a * sprite.across,
    down: matrix.d * sprite.scale,
  };
}

function draw(ctx: CanvasRenderingContext2D, image: CanvasImageSource, p: Projected) {
  ctx.setTransform(p.across, 0, 0, p.down, p.x, p.y);
  ctx.drawImage(image, 0, 0);
}

function boxBlur(input: Float32Array, output: Float32Array, width: number, height: number, reach: number, horizontal: boolean) {
  const stride = horizontal ? 1 : width;
  const length = horizontal ? width : height;
  const lines = horizontal ? height : width;
  const lineStride = horizontal ? width : 1;
  const divisor = reach * 2 + 1;
  for (let line = 0; line < lines; line++) {
    const start = line * lineStride;
    let sum = 0;
    for (let i = 0; i <= reach; i++) sum += input[start + i * stride];
    for (let i = 0; i < length; i++) {
      output[start + i * stride] = sum / divisor;
      if (i - reach >= 0) sum -= input[start + (i - reach) * stride];
      if (i + reach + 1 < length) sum += input[start + (i + reach + 1) * stride];
    }
  }
}

/** Projected ambient occlusion for the lab's axis-aligned CSS-to-device canvas transform. */
export function createCharacterOcclusion() {
  type Stencil = { blur: number; canvas: HTMLCanvasElement };
  const stencils = new WeakMap<ImageBitmap, Stencil[]>();
  let scratch: { receiver: CanvasRenderingContext2D; shade: CanvasRenderingContext2D } | undefined;

  function stencil(image: ImageBitmap, width: number, height: number, blur: number) {
    const entries = stencils.get(image) ?? [];
    const cached = entries.findIndex(entry => entry.blur === blur);
    if (cached >= 0) {
      const [entry] = entries.splice(cached, 1);
      entries.unshift(entry);
      return entry.canvas;
    }

    const pad = 2 * blur + 1;
    const canvas = document.createElement('canvas');
    const w = canvas.width = width + 2 * pad, h = canvas.height = height + 2 * pad;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, pad, pad, width, height);
    const rgba = ctx.getImageData(0, 0, w, h);
    const alpha = new Float32Array(w * h), work = new Float32Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = rgba.data[4 * i + 3];
    // Two box passes per axis give a soft tent with finite reach and no blur past the padding.
    for (let i = 0; i < 2; i++) {
      boxBlur(alpha, work, w, h, blur, true);
      boxBlur(work, alpha, w, h, blur, false);
    }
    rgba.data.fill(0);
    for (let i = 0; i < alpha.length; i++) rgba.data[4 * i + 3] = alpha[i];
    ctx.putImageData(rgba, 0, 0);
    entries.unshift({ blur, canvas });
    entries.length = Math.min(3, entries.length);
    stencils.set(image, entries);
    return canvas;
  }

  return (context: CanvasRenderingContext2D, receiver: LitSprite, sprites: readonly LitSprite[], pxPerUnit: number,
      settings: LightingSettings, draft: boolean): boolean => {
    const { enabled, intensity, radius, falloff, softness } = settings.occlusion;
    if (!settings.enabled || !enabled || !(intensity > 0) || !(pxPerUnit > 0) || !(radius > 0)) return false;
    const matrix = context.getTransform();
    if (matrix.b || matrix.c || matrix.a <= 0 || matrix.d <= 0) return false;
    const subject = project(receiver, matrix);
    const viewport = { left: 0, top: 0, right: context.canvas.width, bottom: context.canvas.height };
    if (viewport.right * viewport.bottom > receiverBudget) return false;
    const visible = intersect(bounds(subject, receiver.image.width, receiver.image.height), viewport);
    if (!nonempty(visible)) return false;

    const masks: Mask[] = [];
    const radiusSquared = radius * radius;
    const depthBand = Math.min(0.55, 0.48 * radius);
    const reach = Math.min(0.06 + 0.29 * softness, radius * 0.38) * pxPerUnit;
    let affected: Bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const blocker of sprites) {
      if (blocker === receiver || !blocker.image.width || !blocker.image.height || !(blocker.scale > 0)) continue;
      const dx = blocker.root.x - receiver.root.x, dy = blocker.root.y - receiver.root.y;
      const distanceSquared = dx * dx + dy * dy;
      if (distanceSquared >= radiusSquared) continue;

      // Positive depth is nearer. Crossfade through half strength at a tie rather than using draw order.
      const t = Math.max(0, Math.min(1, 0.5 + (blocker.depth - receiver.depth) / (2 * depthBand)));
      const opacity = t * t * (3 - 2 * t) * (1 - distanceSquared / radiusSquared) ** falloff;
      if (!(opacity > 1 / 255)) continue;
      const p = project(blocker, matrix);
      const { image } = blocker;
      const density = Math.min(1, stencilSize / Math.max(image.width, image.height));
      const width = Math.ceil(image.width * density), height = Math.ceil(image.height * density);
      const across = p.across * image.width / width, down = p.down * image.height / height;
      const cssTexelSize = Math.max(Math.abs(across) / matrix.a, down / matrix.d);
      const blur = Math.max(1, Math.min(16, Math.round(reach / (2 * cssTexelSize))));
      const pad = 2 * blur + 1;
      const stamp = { x: p.x - pad * across, y: p.y - pad * down, across, down };
      const support = bounds(stamp, width + 2 * pad, height + 2 * pad);
      const local = intersect(visible, support);
      if (!nonempty(local)) continue;
      const canvas = stencil(image, width, height, blur);
      if (!canvas) return false;
      masks.push({ ...stamp, opacity, canvas });
      affected = { left: Math.min(affected.left, local.left), top: Math.min(affected.top, local.top),
        right: Math.max(affected.right, local.right), bottom: Math.max(affected.bottom, local.bottom) };
    }
    if (!masks.length) return false;

    if (!scratch) {
      const base = document.createElement('canvas').getContext('2d', { colorSpace: context.getContextAttributes().colorSpace });
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = maskCanvas.height = maskSize;
      const shade = maskCanvas.getContext('2d');
      if (!base || !shade) return false;
      scratch = { receiver: base, shade };
    }
    const base = scratch.receiver, shade = scratch.shade;
    const left = Math.floor(affected.left), top = Math.floor(affected.top);
    const width = Math.ceil(affected.right) - left, height = Math.ceil(affected.bottom) - top;
    // Use the same absolute device coordinates and backing dimensions as the unlit draw.
    // Rebasing the bitmap to a smaller canvas can change interpolation at translucent edges.
    // Only the affected rectangle is cleared, redrawn and presented.
    if (base.canvas.width !== viewport.right || base.canvas.height !== viewport.bottom) {
      base.canvas.width = viewport.right;
      base.canvas.height = viewport.bottom;
    }

    const region = new Path2D();
    region.rect(left, top, width, height);
    base.save();
    base.clip(region);
    base.clearRect(left, top, width, height);
    base.imageSmoothingEnabled = context.imageSmoothingEnabled;
    base.imageSmoothingQuality = context.imageSmoothingQuality;
    draw(base, receiver.image, subject);
    base.resetTransform();

    // The mask is low-frequency: reduce its resolution independently without resampling the receiver.
    const density = Math.min(1, (draft ? 96 : maskSize) / Math.max(width, height));
    const mw = Math.ceil(width * density), mh = Math.ceil(height * density);
    const sx = mw / width, sy = mh / height;
    shade.clearRect(0, 0, mw, mh);
    for (const mask of masks) {
      shade.globalAlpha = mask.opacity;
      draw(shade, mask.canvas, { x: (mask.x - left) * sx, y: (mask.y - top) * sy,
        across: mask.across * sx, down: mask.down * sy });
    }
    shade.resetTransform();

    // Union the masks before capping strength; a crowd never stacks to black. Neutral black
    // only darkens, and source-atop preserves the receiver's alpha, including translucent edges.
    base.globalCompositeOperation = 'source-atop';
    base.globalAlpha = Math.min(1, intensity) * 0.66;
    base.drawImage(shade.canvas, 0, 0, mw, mh, left, top, width, height);
    base.restore();

    // Keep the original draw path outside the affected area. Present the replacement at 1:1.
    context.save();
    context.resetTransform();
    const outside = new Path2D();
    outside.rect(0, 0, viewport.right, viewport.bottom);
    outside.rect(left, top, width, height);
    context.clip(outside, 'evenodd');
    draw(context, receiver.image, subject);
    context.restore();

    context.save();
    context.resetTransform();
    context.drawImage(base.canvas, left, top, width, height, left, top, width, height);
    context.restore();
    return true;
  };
}
