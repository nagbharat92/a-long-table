import { CAMERA_ELEVATION_DEGREES, project, TOLERANCE } from '../geometry-lab/geometry';
import type { Point } from './definition';
import type { LightingSettings, LitSprite } from './lighting';
import type { RoofReceiver } from './world';

type Extents = { left: number; top: number; right: number; bottom: number };
type Mask = { bounds: Extents; paint: (ctx: CanvasRenderingContext2D) => void; intensity: number };

const radians = Math.PI / 180;
const groundForeshortening = Math.sin(CAMERA_ELEVATION_DEGREES * radians);
const emptyExtents = (): Extents => ({ left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });

function include(bounds: Extents, x: number, y: number) {
  bounds.left = Math.min(bounds.left, x);
  bounds.top = Math.min(bounds.top, y);
  bounds.right = Math.max(bounds.right, x);
  bounds.bottom = Math.max(bounds.bottom, y);
}

const groundHeight = (sprite: LitSprite) => sprite.groundZ ?? sprite.root.z;
const airtimeHeight = (sprite: LitSprite) => Math.max(0, sprite.root.z - groundHeight(sprite));

function contacts(sprites: readonly LitSprite[], z: number, screen: (p: Point) => Point, pxPerUnit: number,
    settings: LightingSettings['contact']): Mask {
  const bounds = emptyExtents();
  const centers: (Point & { radius: number; radiusY: number; opacity: number; softness: number })[] = [];
  for (const sprite of sprites) {
    const { feet, pivot, across, anchor, scale, root } = sprite;
    if (Math.abs(groundHeight(sprite) - z) > TOLERANCE || root.z < z - TOLERANCE) continue;
    const height = airtimeHeight(sprite);
    const opacity = Math.max(0, 1 - height / 0.55) ** 2;
    if (!opacity) continue;
    const radius = settings.radius * pxPerUnit * (1 + height * 0.35);
    const radiusY = radius * groundForeshortening;
    const softness = height ? 1 - (1 - settings.softness) / (1 + 3 * height) : settings.softness;
    const shiftY = root.z === z ? 0 : screen(project({ ...root, z })).y - screen(project(root)).y;
    for (const foot of feet) {
      if (foot.active === false) continue;
      const x = anchor.x + (foot.x - pivot.x) * across;
      const y = anchor.y + (foot.y - pivot.y) * scale + shiftY;
      centers.push({ x, y, radius, radiusY, opacity, softness });
      include(bounds, x - radius, y - radiusY);
      include(bounds, x + radius, y + radiusY);
    }
  }
  return {
    bounds, intensity: settings.intensity,
    paint(ctx) {
      for (const { x, y, radius, radiusY, opacity, softness } of centers) {
        ctx.save();
        ctx.globalAlpha *= opacity;
        ctx.translate(x, y);
        ctx.scale(radius, radiusY);
        const falloff = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        // More softness moves the start of the feather inward, not the footprint outward.
        falloff.addColorStop(0.9 * (1 - softness), '#000');
        falloff.addColorStop(1, '#0000');
        ctx.fillStyle = falloff;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      }
    },
  };
}

function aboveReceiver(width: number, height: number, heightAt: (p: Point) => number) {
  const corners = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
  const clipped: Point[] = [];
  for (const [i, start] of corners.entries()) {
    const end = corners[(i + 1) % corners.length];
    const a = heightAt(start), b = heightAt(end);
    if (a >= 0) clipped.push(start);
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
      const t = a / (a - b);
      clipped.push({ x: start.x + t * (end.x - start.x), y: start.y + t * (end.y - start.y) });
    }
  }
  return clipped;
}

function casts(sprites: readonly LitSprite[], z: number, screen: (p: Point) => Point, pxPerUnit: number,
    settings: LightingSettings): Mask & { softness: number } {
  const azimuth = settings.azimuth * radians;
  const tan = Math.tan(settings.elevation * radians);
  const awayX = -Math.cos(azimuth), awayY = -Math.sin(azimuth);
  const reach = settings.cast.length / tan;
  const { root } = sprites[0];
  const base = screen(project(root));
  const tip = screen(project({ ...root, x: root.x + awayX * reach, y: root.y + awayY * reach }));
  const rayX = (tip.x - base.x) / pxPerUnit, rayY = (tip.y - base.y) / pxPerUnit;
  const minCross = Math.abs(rayX) * 0.08;
  // Give an edge-on billboard a sliver of width. Shear across the sprite rather than
  // redirecting the ray: its centerline must still follow the selected world azimuth.
  const widthShear = Math.abs(rayY) < minCross ? (rayY - (rayY < -1e-10 ? -minCross : minCross)) / rayX : 0;
  const bounds = emptyExtents();
  let maxHeight = 0;
  const projected = sprites.flatMap(sprite => {
    const { root, anchor, across, pivot, scale, image, tilt = 0 } = sprite;
    const cos = Math.cos(tilt), sin = Math.sin(tilt);
    const drop = root.z - z;
    // Keep the existing stylized silhouette length, but advance the root itself along the world light ray.
    const from = drop === 0 ? anchor : screen(project(root));
    const to = drop === 0 ? anchor : screen(project({ x: root.x + awayX * drop / tan, y: root.y + awayY * drop / tan, z }));
    // An upper roof can receive shade from the head, not from art below that roof. Work in the tilted
    // source coordinates, using the same effective sprite height as the length-scaled projection.
    const clip = drop < -TOLERANCE ? aboveReceiver(image.width, image.height, ({ x, y }) =>
      drop - settings.cast.length * ((x - pivot.x) * across * sin + (y - pivot.y) * scale * cos) / pxPerUnit) : undefined;
    if (clip && clip.length < 3) return [];
    const a = across * (cos - rayX * sin), b = across * (widthShear * cos - rayY * sin);
    const c = scale * (-sin - rayX * cos), d = scale * (-widthShear * sin - rayY * cos);
    const e = anchor.x + (to.x - from.x) - a * pivot.x - c * pivot.y;
    const f = anchor.y + (to.y - from.y) - b * pivot.x - d * pivot.y;
    const source = clip ?? [{ x: 0, y: 0 }, { x: image.width, y: 0 }, { x: image.width, y: image.height }, { x: 0, y: image.height }];
    for (const { x, y } of source) include(bounds, e + a * x + c * y, f + b * x + d * y);
    const height = airtimeHeight(sprite);
    maxHeight = Math.max(maxHeight, height);
    return [{ image, a, b, c, d, e, f, clip, opacity: 1 / (1 + 0.9 * height) }];
  });
  return {
    bounds, intensity: settings.cast.intensity, softness: settings.cast.softness + Math.min(maxHeight, 1.5) * 0.11,
    paint(ctx) {
      for (const { image, a, b, c, d, e, f, clip, opacity } of projected) {
        ctx.save();
        ctx.globalAlpha *= opacity;
        ctx.transform(a, b, c, d, e, f);
        if (clip) {
          ctx.beginPath();
          ctx.moveTo(clip[0].x, clip[0].y);
          for (const { x, y } of clip.slice(1)) ctx.lineTo(x, y);
          ctx.closePath();
          ctx.clip();
        }
        ctx.drawImage(image, 0, 0);
        ctx.restore();
      }
    },
  };
}

function contactEnabled(settings: LightingSettings) {
  return settings.contact.enabled && settings.contact.intensity > 0 && settings.contact.radius > 0;
}

function castEnabled(settings: LightingSettings) {
  return settings.cast.enabled && settings.cast.intensity > 0 && settings.cast.length > 0
    && settings.elevation > 0 && settings.elevation < 90;
}

function receiverPlanes(receivers: readonly RoofReceiver[]) {
  const planes = new Map<number, RoofReceiver[]>();
  for (const roof of receivers) {
    const z = roof.z ?? 0;
    const plane = planes.get(z);
    if (plane) plane.push(roof);
    else planes.set(z, [roof]);
  }
  return planes;
}

/** Projected-unit bounds of the shadow masks after clipping to the receiver envelope. */
export function groundLightingBounds(sprites: readonly LitSprite[], receivers: readonly RoofReceiver[], settings: LightingSettings) {
  if (!settings.enabled || !sprites.length || !receivers.length) return undefined;
  const screen = (point: Point) => point;
  const bounds = emptyExtents();
  for (const [z, roofs] of receiverPlanes(receivers)) {
    const roof = emptyExtents();
    for (const { corners } of roofs) for (const point of corners) include(roof, point.x, point.y);
    function add(mask: Mask, margin: number) {
      const left = Math.max(roof.left, mask.bounds.left - margin), top = Math.max(roof.top, mask.bounds.top - margin);
      const right = Math.min(roof.right, mask.bounds.right + margin), bottom = Math.min(roof.bottom, mask.bounds.bottom + margin);
      if (left < right && top < bottom) { include(bounds, left, top); include(bounds, right, bottom); }
    }
    if (castEnabled(settings)) {
      const cast = casts(sprites, z, screen, 1, settings);
      add(cast, 4 * cast.softness);
    }
    if (contactEnabled(settings) && roofs.some(roof => !roof.castOnly)) add(contacts(sprites, z, screen, 1, settings.contact), 0);
  }
  return bounds.right > bounds.left && bounds.bottom > bounds.top ? bounds : undefined;
}

function receiverPath(receivers: readonly RoofReceiver[], screen: (p: Point) => Point, transform: DOMMatrix) {
  const path = new Path2D(), bounds = emptyExtents();
  const visiblePath = receivers[0].visiblePath;
  for (const { corners } of receivers) {
    if (corners.length < 3) continue;
    const points = corners.map((corner) => transform.transformPoint(screen(corner)));
    if (visiblePath) {
      for (const { x, y } of points) include(bounds, x, y);
      continue;
    }
    const area = points.reduce((sum, p, i) => {
      const next = points[(i + 1) % points.length];
      return sum + p.x * next.y - p.y * next.x;
    }, 0);
    if (area === 0) continue;
    // Consistent winding makes this a union even when receivers overlap.
    if (area < 0) points.reverse();
    path.moveTo(points[0].x, points[0].y);
    for (const { x, y } of points) {
      path.lineTo(x, y);
      include(bounds, x, y);
    }
    path.closePath();
  }
  return { path: visiblePath ?? path, bounds, projected: visiblePath !== undefined };
}

/**
 * Render the roof overlay before painting billboards. Placement inputs are in CSS pixels.
 * Receiver coverage handles camera occlusion; this billboard approximation does not trace light through terrain.
 */
export function createGroundLighting() {
  let scratch: CanvasRenderingContext2D | undefined;
  return (ctx: CanvasRenderingContext2D, sprites: readonly LitSprite[], receivers: readonly RoofReceiver[],
      screen: (p: Point) => Point, pxPerUnit: number, settings: LightingSettings, draft: boolean): void => {
    if (!settings.enabled || !sprites.length || !receivers.length || !(pxPerUnit > 0)) return;
    const useContact = contactEnabled(settings);
    const useCast = castEnabled(settings);
    if (!useContact && !useCast) return;

    const transform = ctx.getTransform();
    const deviceScale = Math.sqrt(Math.abs(transform.a * transform.d - transform.b * transform.c));

    function blend({ bounds, paint, intensity }: Mask, blur: number, density: number, surface: Extents) {
      if (bounds.right <= bounds.left || bounds.bottom <= bounds.top) return;
      const left = Math.max(0, surface.left), top = Math.max(0, surface.top);
      const right = Math.min(ctx.canvas.width, surface.right), bottom = Math.min(ctx.canvas.height, surface.bottom);
      if (right <= left || bottom <= top) return;
      const box = emptyExtents();
      for (const x of [bounds.left, bounds.right]) {
        for (const y of [bounds.top, bounds.bottom]) {
          const point = transform.transformPoint({ x, y });
          include(box, point.x, point.y);
        }
      }
      // Include contributions just outside the viewport or a receiver, then clip after blur.
      const bleed = Math.ceil(blur * 4) + 2;
      const x = Math.max(Math.floor(box.left) - 2, Math.floor(left) - bleed);
      const y = Math.max(Math.floor(box.top) - 2, Math.floor(top) - bleed);
      const w = Math.min(Math.ceil(box.right) + 2, Math.ceil(right) + bleed) - x;
      const h = Math.min(Math.ceil(box.bottom) + 2, Math.ceil(bottom) + bleed) - y;
      if (w <= 0 || h <= 0) return;
      const sw = Math.ceil(w * density), sh = Math.ceil(h * density);
      scratch ??= document.createElement('canvas').getContext('2d') ?? undefined;
      if (!scratch) throw new Error('Character Lab requires Canvas 2D for ground shadows.');
      const { canvas } = scratch;
      // Grow in blocks so a drag doesn't reallocate on each pixel of movement.
      if (canvas.width < sw) canvas.width = Math.ceil(sw / 64) * 64;
      if (canvas.height < sh) canvas.height = Math.ceil(sh / 64) * 64;
      scratch.resetTransform();
      scratch.clearRect(0, 0, sw, sh);
      const sx = sw / w, sy = sh / h;
      scratch.save();
      scratch.setTransform(transform.a * sx, transform.b * sy, transform.c * sx, transform.d * sy,
        (transform.e - x) * sx, (transform.f - y) * sy);
      paint(scratch);
      scratch.restore();

      scratch.save();
      scratch.globalCompositeOperation = 'source-in';
      scratch.fillStyle = settings.tint;
      scratch.fillRect(0, 0, sw, sh);
      scratch.restore();

      // Coverage unions before opacity; each layer is bounded by its own intensity.
      // Where layers meet the absolute ceiling is 1 - (1 - cast) * (1 - contact).
      ctx.globalAlpha = intensity;
      ctx.filter = blur > 0 ? `blur(${blur}px)` : 'none';
      ctx.drawImage(canvas, 0, 0, sw, sh, x, y, w, h);
    }

    ctx.save();
    try {
      ctx.resetTransform();
      ctx.globalCompositeOperation = 'source-over';
      ctx.shadowColor = 'transparent';
      ctx.imageSmoothingEnabled = true;
      for (const [z, roofs] of receiverPlanes(receivers)) {
        const { path, bounds, projected } = receiverPath(roofs, screen, transform);
        ctx.save();
        try {
          if (projected) {
            const origin = screen({ x: 0, y: 0 });
            ctx.setTransform(transform);
            ctx.translate(origin.x, origin.y);
            ctx.scale(pxPerUnit, pxPerUnit);
          }
          ctx.clip(path);
          if (projected) ctx.resetTransform();
          if (useCast) {
            const cast = casts(sprites, z, screen, pxPerUnit, settings);
            blend(cast, cast.softness * pxPerUnit * deviceScale, draft ? 0.7 : 1, bounds);
          }
          if (useContact && roofs.some(roof => !roof.castOnly)) {
            blend(contacts(sprites, z, screen, pxPerUnit, settings.contact), 0, 1, bounds);
          }
        } finally {
          ctx.restore();
        }
      }
    } finally {
      ctx.restore();
    }
  };
}
