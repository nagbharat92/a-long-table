import { loadPackArt } from './pack-catalog';
import { HEX_WIDTH, type HexTileGeometry } from './hex-tile';

const sprites = [
  { id: 'deco-04', crop: [24, 19, 20, 18] },
  { id: 'deco-05', crop: [18, 18, 29, 22] },
  { id: 'deco-06', crop: [12, 15, 44, 34] },
] as const;
export const mountainRockRecipes = [
  { id: 'large-boulder', label: 'Large boulder', rocks: [{ sprite: 2, x: 0.22, y: 0.18, width: 1.72 }] },
  { id: 'uneven-pair', label: 'Uneven pair', rocks: [
    { sprite: 2, x: -0.26, y: 0.25, width: 1.10 }, { sprite: 1, x: 0.62, y: -0.22, width: 0.76 },
  ] },
  { id: 'mixed-cluster', label: 'Mixed cluster', rocks: [
    { sprite: 1, x: -0.46, y: 0.21, width: 0.86 }, { sprite: 2, x: 0.41, y: -0.30, width: 0.96 },
    { sprite: 0, x: 0.40, y: 0.59, width: 0.46 }, { sprite: 0, x: 0.61, y: 0.10, width: 0.33 },
  ] },
] as const;

const tinted = new WeakMap<HTMLImageElement, Map<string, HTMLCanvasElement>>();

function rockSprite(image: HTMLImageElement, crop: readonly [number, number, number, number], color: string) {
  let colors = tinted.get(image);
  if (!colors) { colors = new Map(); tinted.set(image, colors); }
  const cached = colors.get(color);
  if (cached) return cached;
  const [x, y, width, height] = crop;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const base = ctx.getImageData(0, 0, 1, 1).data.slice(0, 3);
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(image, x, y, width, height, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    if (!pixels.data[i + 3]) continue;
    const luminance = pixels.data[i] * 0.2126 + pixels.data[i + 1] * 0.7152 + pixels.data[i + 2] * 0.0722;
    const shade = (luminance - 140) * 0.72;
    for (let channel = 0; channel < 3; channel++) pixels.data[i + channel] = base[channel] + shade;
  }
  ctx.putImageData(pixels, 0, 0);
  colors.set(color, canvas);
  return canvas;
}

export async function loadMountainRocks(signal?: AbortSignal) {
  const pack = await loadPackArt(signal);
  return Promise.all(sprites.map(async ({ id }) => {
    const image = new Image();
    image.src = `${import.meta.env.BASE_URL}character-lab-art/${pack.get(id).file}`;
    await image.decode();
    return image;
  }));
}

export function mountainRockVariant(q: number, r: number) {
  const count = mountainRockRecipes.length;
  return ((q - r) % count + count) % count;
}

export function drawMountainRocks<Point extends { x: number; y: number; z: number }>(
  ctx: CanvasRenderingContext2D, images: readonly HTMLImageElement[], tile: HexTileGeometry, variant: number,
  project: (point: HexTileGeometry['mark']) => Point, position: (point: Point) => { x: number; y: number },
  scale: number,
) {
  if (tile.terrain !== 'mountain') return;
  const center = tile.top.reduce((sum, p) => ({ x: sum.x + p.x / 6, y: sum.y + p.y / 6 }), { x: 0, y: 0 });
  const size = (tile.top[1].x - tile.top[5].x) / HEX_WIDTH;
  const rocks = mountainRockRecipes[variant].rocks.map(rock => ({
    ...rock, anchor: position(project({ x: center.x + rock.x * size, y: center.y + rock.y * size, z: tile.top[0].z })),
  })).sort((a, b) => a.anchor.y - b.anchor.y);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (const { sprite, width, anchor } of rocks) {
    const image = rockSprite(images[sprite], sprites[sprite].crop, tile.palette.top);
    const w = Math.max(1, Math.round(width * size * scale));
    const h = Math.max(1, Math.round(w * image.height / image.width));
    ctx.drawImage(image, Math.round(anchor.x - w / 2), Math.round(anchor.y - h * 0.8), w, h);
  }
  ctx.restore();
}
