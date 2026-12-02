import type { Point } from './cliff-guides';
import type { Surface, Topography, TopographyBank } from './topography';

export const RIDGE_PLAN_SEED = 129547;
type Station = Point & { height: number };
type Path = readonly Station[];

const crest = [
  { x: 280.5, y: 243.5, height: 12 },
  { x: 296.5, y: 241.5, height: 31 },
  { x: 309.5, y: 255.5, height: 45 },
  { x: 331.5, y: 266.5, height: 33 },
  { x: 342.5, y: 282.5, height: 27 },
  { x: 333.5, y: 303.5, height: 16 },
  { x: 331.5, y: 327.5, height: 26 },
  { x: 325.5, y: 347.5, height: 9 },
] as const satisfies Path;
const spur = [
  crest[3], { x: 314.5, y: 276.5, height: 21 }, { x: 295.5, y: 274.5, height: 7 },
] as const satisfies Path;
const valley = [
  { x: 323.5, y: 283.5, height: 13 },
  { x: 319.5, y: 293.5, height: 7 },
  { x: 314.5, y: 303.5, height: 3 },
  { x: 312.5, y: 307.5, height: 1 },
] as const satisfies Path;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const unit = (value: number) => Math.min(1, Math.max(0, value));
const ease = (value: number) => { const t = unit(value); return t * t * (3 - 2 * t); };
const lerp = (a: Point, b: Point, t: number) => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) });

function segments(path: Path) {
  return path.slice(1).map((b, i) => {
    const a = path[i], dx = b.x - a.x, dy = b.y - a.y;
    return { a, b, dx, dy, length: Math.hypot(dx, dy), i };
  });
}

function nearest(line: ReturnType<typeof segments>, { x, y }: Point) {
  let best = { distance: Infinity, side: 0, height: 0, progress: 0 };
  for (const { a, b, dx, dy, length, i } of line) {
    const t = unit(((x - a.x) * dx + (y - a.y) * dy) / (length * length));
    const distance = Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
    if (distance < best.distance) best = {
      distance, side: ((y - a.y) * dx - (x - a.x) * dy) / length,
      height: mix(a.height, b.height, t), progress: (i + t) / line.length,
    };
  }
  return best;
}

function lines(path: Path, dashed = false) {
  const points: number[] = [];
  for (const { a, b, length } of segments(path)) {
    const count = dashed ? Math.ceil(length / 3.5) : 1;
    for (let i = 0; i < count; i++) {
      const start = lerp(a, b, i / count), end = lerp(a, b, (i + (dashed ? 0.6 : 1)) / count);
      points.push(start.x, start.y, end.x, end.y);
    }
  }
  return Float32Array.from(points);
}

export function createRidgePlan(bank: TopographyBank, isDryBank: (point: Point) => boolean, seed: number) {
  if (seed !== RIDGE_PLAN_SEED) return;
  const { clearance, origin, step, width } = bank;
  function room(x: number, y: number) {
    const col = Math.floor((x - origin.x) / step), row = Math.floor((y - origin.y) / step);
    return col < 0 || col >= width || row < 0 || row >= clearance.length / width ? 0 : clearance[row * width + col] * step;
  }
  const [crestSegments, spurSegments, valleySegments] = [segments(crest), segments(spur), segments(valley)];
  for (const [line, setback] of [[crestSegments, 9], [spurSegments, 9], [valleySegments, 6]] as const) {
    for (const { a, b, length } of line) {
      const count = Math.ceil(length / (step / 2));
      for (let i = 0; i <= count; i++) {
        const point = lerp(a, b, i / count);
        if (room(point.x, point.y) < setback || !isDryBank(point)) return;
      }
    }
  }

  let saved: { height: number; run: number; surface: Surface } | undefined;
  return {
    crest: lines(crest), spur: lines(spur), valley: lines(valley, true),
    markers: [
      { ...crest[2], label: 'H1' }, { ...crest[5], label: 'Saddle' }, { ...crest[6], label: 'H2' },
      { ...valley[valley.length - 1], label: 'Outlet' },
    ],
    surface({ topoHeight: height, topoSlope: run }: Topography) {
      if (saved?.height === height && saved.run === run) return saved.surface;
      const heights = new Float32Array(clearance.length);
      for (let i = 0; i < heights.length; i++) {
        const distanceToShore = clearance[i] * step;
        if (distanceToShore <= 5) continue;
        const point = { x: origin.x + (i % width + 0.5) * step, y: origin.y + (Math.floor(i / width) + 0.5) * step };
        const spine = nearest(crestSegments, point), branch = nearest(spurSegments, point);
        // The narrow face drops quickly near the crest; the wider face retains a gentler shoulder.
        const steep = spine.side < 0;
        const flank = (1 - unit(spine.distance / (run * (steep ? 0.9 : 1.65)))) ** (steep ? 1.45 : 1.12);
        const raised = Math.max(spine.height * flank, branch.height * (1 - unit(branch.distance / (run * 0.69))) ** 1.45);
        const floor = nearest(valleySegments, point);
        const corridor = 1 - ease(floor.distance / mix(7, 11, floor.progress));
        const clipped = raised - Math.max(0, raised - floor.height) * corridor;
        heights[i] = clipped * ease((distanceToShore - 5) / 10) * height / 45;
      }
      const surface = { heights, width, step, origin };
      saved = { height, run, surface };
      return surface;
    },
  };
}
