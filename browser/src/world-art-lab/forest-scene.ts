import { paintSpriteShadows, softSpriteLight, type ShadowMode } from '../components/sprite-shadows';
import { drawWorldSprite, placeWorldSprite } from '../components/world-sprite';
import { grassTop } from '../components/world-tile-surface';

type Point = { x: number; y: number };
type Floor = { src: string; width: number; height: number };
type Placed = ReturnType<typeof placeWorldSprite>;
type Tile = Point & { floor: Floor };
export type WoodlandScene = { tiles: readonly Tile[]; objects: readonly Placed[] };
type Images = ReadonlyMap<string, HTMLImageElement>;

export function woodlandBounds({ tiles, objects }: WoodlandScene) {
  const left = Math.min(...tiles.map(t => t.x), ...objects.map(o => o.left));
  const top = Math.min(...tiles.map(t => t.y), ...objects.map(o => o.top));
  const right = Math.max(...tiles.map(t => t.x + t.floor.width), ...objects.map(o => o.left + o.width));
  const bottom = Math.max(...tiles.map(t => t.y + t.floor.height), ...objects.map(o => o.top + o.asset.height * o.scale));
  return { left, top, width: right - left, height: bottom - top };
}

function surface() {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Forest previews require Canvas 2D.');
  return context;
}

export function createWoodlandPainter(images: Images) {
  const shadows = surface();
  const scratch = surface();
  let shadowScale = 1;
  const light = { ...softSpriteLight, castOpacity: 0.26, contactOpacity: 0.46 };
  const imageFor = (src: string) => {
    const image = images.get(src);
    if (!image) throw new Error(`Missing woodland artwork: ${src}`);
    return image;
  };

  function prepareShadows(scene: WoodlandScene, mode: ShadowMode) {
    const bounds = woodlandBounds(scene);
    const { left, top, width, height } = bounds;
    shadowScale = Math.min(1, 1500 / Math.max(width, height));
    shadows.canvas.width = Math.ceil(width * shadowScale);
    shadows.canvas.height = Math.ceil(height * shadowScale);
    if (mode === 'off') return;
    const layer = shadows.createImageData(shadows.canvas.width, shadows.canvas.height);
    const scale = shadowScale;
    const point = (p: Point) => ({ x: (p.x - left) * scale, y: (p.y - top) * scale });
    const receivers = scene.tiles.map(tile => ({
      corners: grassTop.corners.map(p => point({ x: tile.x + p.x, y: tile.y + p.y })),
      a: point({ x: tile.x, y: tile.y }),
      b: point({ x: tile.x + tile.floor.width, y: tile.y + tile.floor.height }),
    }));
    for (const object of scene.objects) {
      const { asset, anchor } = object;
      const reach = mode === 'cast' ? asset.height * object.scale : 0;
      const a = point({ x: Math.min(object.left, anchor.x) - Math.abs(light.direction.x) * reach - 24,
        y: anchor.y - Math.abs(light.direction.y) * reach - 38 });
      const b = point({ x: Math.max(object.left + object.width, anchor.x) + Math.abs(light.direction.x) * reach + 24,
        y: anchor.y + Math.abs(light.direction.y) * reach + 38 });
      const x = Math.max(0, Math.floor(a.x)), y = Math.max(0, Math.floor(a.y));
      const w = Math.min(layer.width, Math.ceil(b.x)) - x, h = Math.min(layer.height, Math.ceil(b.y)) - y;
      if (w <= 0 || h <= 0) continue;
      scratch.canvas.width = w;
      scratch.canvas.height = h;
      const receiving = receivers.filter(({ a, b }) => b.x >= x && a.x <= x + w && b.y >= y && a.y <= y + h);
      paintSpriteShadows(scratch, receiving.map(({ corners }) => ({ corners: corners.map(p => ({ x: p.x - x, y: p.y - y })) })), {
        image: mode === 'cast' ? imageFor(asset.src) : undefined, width: asset.width, pivot: asset.pivot, contacts: asset.contacts,
        anchor: { x: point(anchor).x - x, y: point(anchor).y - y }, scale: object.scale * scale, mirrored: object.mirrored,
      }, mode, { ...light, softness: light.softness * scale });
      const alpha = scratch.getImageData(0, 0, w, h).data;
      for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) {
        const opacity = alpha[(row * w + col) * 4 + 3];
        const index = ((y + row) * layer.width + x + col) * 4;
        if (opacity <= layer.data[index + 3]) continue;
        // Take the darkest caster here rather than multiplying shadows in dense stands.
        layer.data[index] = light.color[0];
        layer.data[index + 1] = light.color[1];
        layer.data[index + 2] = light.color[2];
        layer.data[index + 3] = opacity;
      }
    }
    shadows.putImageData(layer, 0, 0);
  }

  return {
    prepareShadows,
    draw(ctx: CanvasRenderingContext2D, scene: WoodlandScene, mode: ShadowMode) {
      for (const tile of [...scene.tiles].sort((a, b) => a.y - b.y || a.x - b.x)) {
        ctx.drawImage(imageFor(tile.floor.src), tile.x, tile.y);
      }
      if (mode !== 'off') {
        const { left, top } = woodlandBounds(scene);
        ctx.drawImage(shadows.canvas, left, top, shadows.canvas.width / shadowScale, shadows.canvas.height / shadowScale);
      }
      const order = [...scene.objects].sort((a, b) => a.anchor.y - b.anchor.y || a.anchor.x - b.anchor.x);
      for (const object of order) drawWorldSprite(ctx, imageFor(object.asset.src), object);
    },
  };
}
