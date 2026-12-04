export type ShadowMode = 'off' | 'contact' | 'cast';
type Point = { x: number; y: number };
export type SpriteContact = Point & { radiusX: number; radiusY: number };
type ShadowCaster = {
  image?: CanvasImageSource;
  width: number;
  pivot: Point;
  contacts?: readonly SpriteContact[];
  scale: number;
  anchor: Point;
  mirrored?: boolean;
};
type ShadowReceiver = { corners: readonly Point[] };
type ShadowLight = {
  direction: Point;
  color: readonly [red: number, green: number, blue: number];
  castOpacity: number;
  contactOpacity: number;
  softness: number;
};

export const softSpriteLight: ShadowLight = {
  direction: { x: 0.36, y: -0.21 },
  color: [40, 41, 29],
  castOpacity: 0.35,
  contactOpacity: 0.59,
  softness: 5,
};

function shade([red, green, blue]: ShadowLight['color'], opacity = 1) {
  return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
}

function paintCast(ctx: CanvasRenderingContext2D, caster: ShadowCaster, light: ShadowLight) {
  if (!caster.image) return;
  const { direction, softness, color, castOpacity } = light;
  const { scale, anchor, pivot, mirrored } = caster;
  const across = mirrored ? -scale : scale;
  ctx.save();
  ctx.filter = `blur(${softness}px)`;
  ctx.transform(across, 0, -direction.x * scale, -direction.y * scale,
    anchor.x - pivot.x * across + direction.x * pivot.y * scale, anchor.y + direction.y * pivot.y * scale);
  ctx.drawImage(caster.image, 0, 0);
  ctx.restore();

  // Tint just the projected alpha and fade the upper silhouette into the grass.
  ctx.save();
  ctx.globalCompositeOperation = 'source-in';
  const reach = pivot.y * scale * Math.hypot(direction.x, direction.y);
  if (reach > 0) {
    const fade = ctx.createLinearGradient(anchor.x, anchor.y,
      anchor.x + pivot.y * scale * direction.x, anchor.y + pivot.y * scale * direction.y);
    fade.addColorStop(0, shade(color));
    fade.addColorStop(1, shade(color, 0.25));
    ctx.fillStyle = fade;
  } else ctx.fillStyle = shade(color);
  ctx.globalAlpha = castOpacity;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

export function paintSpriteShadows(ctx: CanvasRenderingContext2D, receiver: ShadowReceiver | readonly ShadowReceiver[], caster: ShadowCaster,
  mode: ShadowMode, light = softSpriteLight) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (mode === 'off') return;

  ctx.save();
  ctx.beginPath();
  const surfaces = 'corners' in receiver ? [receiver] : receiver;
  for (const { corners } of surfaces) {
    for (const [index, corner] of corners.entries()) {
      if (index === 0) ctx.moveTo(corner.x, corner.y);
      else ctx.lineTo(corner.x, corner.y);
    }
    ctx.closePath();
  }
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  if (mode === 'cast') paintCast(ctx, caster, light);

  const { anchor, pivot, scale, width } = caster;
  const contacts = caster.contacts ?? [{ ...pivot, radiusX: width * 0.17, radiusY: width * 0.075 }];
  for (const contact of contacts) {
    ctx.save();
    ctx.translate(anchor.x + (contact.x - pivot.x) * scale * (caster.mirrored ? -1 : 1), anchor.y + (contact.y - pivot.y) * scale);
    ctx.scale(contact.radiusX * scale, contact.radiusY * scale);
    const falloff = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    falloff.addColorStop(0, shade(light.color));
    falloff.addColorStop(0.48, shade(light.color, 0.78));
    falloff.addColorStop(1, shade(light.color, 0));
    ctx.globalAlpha = light.contactOpacity;
    ctx.fillStyle = falloff;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  ctx.restore();
}
