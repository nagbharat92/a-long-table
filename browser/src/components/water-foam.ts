import { animationFrame } from './animation';
import { loadPackArt, type LibraryAsset } from './pack-catalog';

type Point = { x: number; y: number };
export type WaterFoam = { image: HTMLImageElement; asset: LibraryAsset; timing: { frames: number[]; durations: number[] } };
let source: Promise<WaterFoam> | undefined;

export function loadWaterFoam() {
  return source ??= loadPackArt().then(async pack => {
    const asset = pack.get('terrain-water-foam-foam');
    const image = new Image();
    image.src = `${import.meta.env.BASE_URL}character-lab-art/${asset.file}`;
    await image.decode();
    const frames = asset.frames;
    if (!frames?.length) throw new Error('Tiny Swords Water Foam has no animation frames.');
    return { image, asset, timing: { frames: frames.map((_, i) => i), durations: frames.map(frame => frame.duration) } };
  }).catch(error => { source = undefined; throw error; });
}

export function foamPhase(index: number, stagger: boolean) {
  return stagger ? ((index * 3) % 8) * 100 : 0;
}

export function drawWaterFoamEdge(ctx: CanvasRenderingContext2D, foam: WaterFoam, a: Point, b: Point,
  { elapsed, phase = 0, depth = 5, opacity = 0.65 }: { elapsed: number; phase?: number; depth?: number; opacity?: number }) {
  const frames = foam.asset.frames!;
  const index = animationFrame(foam.timing, elapsed + phase);
  const frame = frames[index];
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (!length || depth <= 0) return;
  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
  ctx.globalAlpha *= opacity;
  ctx.imageSmoothingEnabled = false;
  // Sample the top fringe, omitting the filled center hidden beneath the original square tile.
  ctx.drawImage(foam.image, frame.x + 64, frame.y + 52, 64, 13, 0, -depth, length, depth + 1);
  ctx.restore();
}
