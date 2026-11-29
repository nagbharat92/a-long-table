import { animationFrame, environmentLoopTime, ENVIRONMENT_LOOP_MS } from './animation';
import { loadPackArt, type LibraryAsset } from './pack-catalog';
import { HEX_WIDTH, type HexTileGeometry } from './hex-tile';

type Sprite = { image: HTMLImageElement; asset: LibraryAsset };
export type TilePropArt = ReadonlyMap<string, Sprite>;
type Crop = readonly [number, number, number, number];
type Prop = { id: string; crop: Crop; x: number; y: number; width: number };
type Variant = { id: string; label: string; props: readonly Prop[] };
type Ground = 'land' | 'beach' | 'water';

const tuft: Crop = [22, 23, 22, 23];
const bush: Crop = [11, 17, 42, 32];
const tallGrass: Crop = [20, 15, 32, 35];
const pebble: Crop = [24, 19, 20, 18];
const rock: Crop = [46, 54, 32, 23];
const pine = (x: number, y: number, width: number): Prop =>
  ({ id: 'resources-trees-tree-idle', crop: [42, 4, 112, 174], x, y, width });
export const treeTileVariants = [
  { id: 'lone-pine', label: 'Lone pine', props: [pine(-.12, -.04, 1.48)] },
  { id: 'pine-pair', label: 'Pine pair', props: [pine(-.44, -.13, 1.26), pine(.27, .13, 1.03)] },
  { id: 'pine-grove', label: 'Pine grove', props: [
    pine(-.34, -.56, 1.07), pine(.36, -.43, 1.22), pine(-.62, .08, .96),
    pine(.16, .15, 1.11), pine(-.19, .45, .90),
  ] },
] as const satisfies readonly Variant[];

export const tilePropVariants = {
  land: [
    { id: 'open-meadow', label: 'Open meadow', props: [
      { id: 'deco-10', crop: tuft, x: -.4, y: .20, width: .43 },
      { id: 'deco-10', crop: tuft, x: .30, y: -.22, width: .29 },
      { id: 'deco-10', crop: tuft, x: -.56, y: .02, width: .24 },
    ] },
    { id: 'brush-patch', label: 'Brush patch', props: [
      { id: 'deco-08', crop: bush, x: -.30, y: .15, width: .93 },
      { id: 'deco-07', crop: [16, 21, 31, 22], x: .32, y: -.24, width: .68 },
      { id: 'deco-07', crop: [16, 21, 31, 22], x: .19, y: .29, width: .48 },
      { id: 'deco-10', crop: tuft, x: -.52, y: -.25, width: .32 },
    ] },
    { id: 'tall-grass', label: 'Tall grass', props: [
      { id: 'deco-11', crop: tallGrass, x: -.37, y: -.12, width: .58 },
      { id: 'deco-11', crop: tallGrass, x: -.06, y: .09, width: .67 },
      { id: 'deco-11', crop: tallGrass, x: .48, y: .27, width: .50 },
      { id: 'deco-10', crop: tuft, x: .16, y: .49, width: .37 },
      { id: 'deco-10', crop: tuft, x: .30, y: -.32, width: .26 },
    ] },
  ],
  beach: [
    { id: 'open-landing', label: 'Open landing', props: [] },
    { id: 'pebble-patch', label: 'Pebble patch', props: [
      { id: 'deco-04', crop: pebble, x: -.30, y: -.45, width: .37 },
      { id: 'deco-04', crop: pebble, x: .03, y: -.32, width: .25 },
      { id: 'deco-04', crop: pebble, x: .34, y: -.42, width: .19 },
    ] },
    { id: 'dune-edge', label: 'Dune edge', props: [
      { id: 'deco-10', crop: tuft, x: -.26, y: -.47, width: .48 },
      { id: 'deco-10', crop: tuft, x: .22, y: -.44, width: .32 },
    ] },
  ],
  water: [
    { id: 'open-water', label: 'Deep water', props: [] },
    { id: 'shore-water', label: 'Shallows', props: [] },
    { id: 'rocky-shallows', label: 'Rocky shallows', props: [{ id: 'terrain-water-rocks-rocks-1', crop: rock, x: 0, y: 0, width: .85 }] },
  ],
} as const satisfies Record<Ground, readonly Variant[]>;

async function loadProps(variants: readonly Variant[], signal?: AbortSignal) {
  const pack = await loadPackArt(signal);
  const ids = new Set(variants.flatMap(variant => variant.props.map(prop => prop.id)));
  return new Map(await Promise.all([...ids].map(async id => {
    const asset = pack.get(id);
    const image = new Image();
    image.src = `${import.meta.env.BASE_URL}character-lab-art/${asset.file}`;
    await image.decode();
    signal?.throwIfAborted();
    return [id, { asset, image }] as const;
  })));
}

export function loadTileProps(signal?: AbortSignal) {
  return loadProps(Object.values(tilePropVariants).flat(), signal);
}

export function loadTreeTileArt(signal?: AbortSignal) {
  return loadProps(treeTileVariants, signal);
}

const cached = new WeakMap<HTMLImageElement, Map<string, HTMLCanvasElement>>();
function spriteFrame({ image, asset }: Sprite, crop: Crop, color: string | undefined, elapsed: number, paced = false) {
  const frames = asset.frames ?? [];
  const durations = frames.map(f => f.duration);
  const index = frames.length > 1
    ? animationFrame({ frames: frames.map((_, i) => i), durations }, paced ? environmentLoopTime(elapsed, durations) : elapsed)
    : 0;
  const frame = frames[index];
  const key = `${crop.join(',')}/${color ?? ''}/${index}`;
  let variants = cached.get(image);
  if (!variants) { variants = new Map(); cached.set(image, variants); }
  const existing = variants.get(key);
  if (existing) return existing;
  const [x, y, width, height] = crop;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, x + (frame?.x ?? 0), y + (frame?.y ?? 0), width, height, 0, 0, width, height);
  if (color) {
    const pixels = ctx.getImageData(0, 0, width, height);
    ctx.fillStyle = color;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillRect(0, 0, 1, 1);
    const base = ctx.getImageData(0, 0, 1, 1).data;
    for (let i = 0; i < pixels.data.length; i += 4) {
      if (!pixels.data[i + 3]) continue;
      const shade = (pixels.data[i] * .2126 + pixels.data[i + 1] * .7152 + pixels.data[i + 2] * .0722 - 125) * .68;
      for (let c = 0; c < 3; c++) pixels.data[i + c] = base[c] + shade;
    }
    ctx.putImageData(pixels, 0, 0);
  }
  variants.set(key, canvas);
  return canvas;
}

export function drawTileProps(
  ctx: CanvasRenderingContext2D, art: TilePropArt, tile: HexTileGeometry, variant: number,
  toScreen: (point: HexTileGeometry['mark']) => { x: number; y: number },
  scale: number, elapsed = 0, rotation = 0,
) {
  if (tile.terrain === 'mountain') return;
  const recipe = tilePropVariants[tile.terrain][variant];
  drawProps(ctx, art, tile, recipe, toScreen, scale, elapsed, rotation, recipe.id === 'pebble-patch');
}

export function drawTreeTileProps(
  ctx: CanvasRenderingContext2D, art: TilePropArt, tile: HexTileGeometry, variant: typeof treeTileVariants[number],
  toScreen: (point: HexTileGeometry['mark']) => { x: number; y: number }, scale: number, elapsed = 0, rotation = 0,
) {
  drawProps(ctx, art, tile, variant, toScreen, scale, elapsed, rotation, false, true);
}

export function treeWindPhase(x: number, y: number, index: number) {
  const offset = Math.round(x * 137 + y * 251) + index * 317;
  return ((offset % ENVIRONMENT_LOOP_MS) + ENVIRONMENT_LOOP_MS) % ENVIRONMENT_LOOP_MS;
}

function drawProps(ctx: CanvasRenderingContext2D, art: TilePropArt, tile: HexTileGeometry, recipe: Variant,
  toScreen: (point: HexTileGeometry['mark']) => { x: number; y: number }, scale: number, elapsed: number, rotation: number,
  tint: boolean, staggerTrees = false,
) {
  const center = tile.top.reduce((sum, p) => ({ x: sum.x + p.x / 6, y: sum.y + p.y / 6 }), { x: 0, y: 0 });
  const size = (tile.top[1].x - tile.top[5].x) / HEX_WIDTH;
  const cos = Math.cos(rotation), sin = Math.sin(rotation);
  const placements = recipe.props.map((prop, index) => ({
    prop, index, at: toScreen({ x: center.x + (prop.x * cos - prop.y * sin) * size,
      y: center.y + (prop.x * sin + prop.y * cos) * size, z: tile.top[0].z }),
  })).sort((a, b) => a.at.y - b.at.y);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (const { prop, at, index } of placements) {
    const time = staggerTrees ? elapsed + treeWindPhase(center.x, center.y, index) : elapsed;
    const image = spriteFrame(art.get(prop.id)!, prop.crop, tint ? tile.palette.top : undefined, time, staggerTrees);
    const w = Math.max(1, Math.round(prop.width * size * scale));
    const h = Math.max(1, Math.round(w * image.height / image.width));
    ctx.drawImage(image, Math.round(at.x - w / 2), Math.round(at.y - h * (tile.terrain === 'water' ? .5 : .87)), w, h);
  }
  ctx.restore();
}
