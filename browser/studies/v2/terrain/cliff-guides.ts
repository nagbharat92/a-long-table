export type Point = { x: number; y: number };
export type Segment = { a: Point; b: Point };
export type CliffRun = { segments: Segment[]; length: number };
export type CoastSection = { start: number; sand: boolean };
type Coast = { sections: CoastSection[]; length: number; point: (s: number) => Point };
type BankAt = (point: Point) => number;

const sampleStep = 2;
const rimInset = 2.5;
const minimumLength = 14;
const outletClearance = 6;

function move(p: Point, x: number, y: number, d: number): Point {
  return { x: p.x + x * d, y: p.y + y * d };
}

function direction(a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  return { x: dx / (length || 1), y: dy / (length || 1), length };
}

function packRuns<T>(samples: (T | undefined)[], loop: boolean): T[][] {
  const runs: T[][] = [];
  let run: T[] | undefined;
  const gap = loop ? samples.indexOf(undefined) : -1;
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[(i + gap + 1) % samples.length];
    if (!sample) { run = undefined; continue; }
    if (!run) runs.push(run = []);
    run.push(sample);
  }
  return runs;
}

function cliffRun(segments: Segment[]): CliffRun {
  return { segments, length: segments.reduce((sum, { a, b }) => sum + direction(a, b).length, 0) };
}

/** Project cliff tops just inside supported rocky sections of the traced shore. */
export function placeCliffRuns(coast: Coast, dryBank: BankAt): Map<number, CliffRun[]> {
  const count = Math.ceil(coast.length / sampleStep), step = coast.length / count;
  const rims: ({ point: Point; bank: number } | undefined)[] = [];
  const sand = coast.sections.flatMap((part, i) => part.sand
    ? [{ start: part.start, end: coast.sections[i + 1]?.start ?? coast.length }] : []);
  for (let i = 0; i < count; i++) {
    const s = i * step;
    // Keep a small break on both sides of any sandy section, even one narrower than a sample.
    const nearSand = sand.some(({ start, end }) => (s + 3 >= start && s - 3 <= end)
      || (s < 3 && s + coast.length - 3 <= end) || (s + 3 > coast.length && s - coast.length + 3 >= start));
    const p = coast.point(s);
    const tangent = direction(coast.point(s - 3), coast.point(s + 3));
    let rim: (typeof rims)[number];
    if (!nearSand && tangent.length > 0) for (const sign of [-1, 1]) {
      const nx = -tangent.y * sign, ny = tangent.x * sign;
      const point = move(p, nx, ny, rimInset);
      const bank = dryBank(point);
      if (!bank || dryBank(move(p, nx, ny, -rimInset))) continue;
      // Check the dry strip to the top and the space for a broad shelf behind it.
      if (![1, 4, 6, 8, 10, 12].every(d => dryBank(move(p, nx, ny, d)) === bank)) continue;
      const back = move(p, nx, ny, 10);
      if (![-4, 4].every(d => dryBank(move(back, tangent.x, tangent.y, d)) === bank)) continue;
      rim = { point, bank };
      break;
    }
    rims.push(rim);
  }
  const sections = rims.map((a, i) => {
    const b = rims[(i + 1) % count];
    if (!a || !b || a.bank !== b.bank || direction(a.point, b.point).length > step * 2.5) return;
    const { x, y, length } = direction(a.point, b.point);
    for (let d = 0; d < length; d += 0.5) if (dryBank(move(a.point, x, y, d)) !== a.bank) return;
    return { a: a.point, b: b.point, bank: a.bank };
  });
  const banks = new Map<number, CliffRun[]>();
  for (const bank of new Set(sections.flatMap(section => section ? [section.bank] : []))) {
    const runs = packRuns(sections.map(section => section?.bank === bank ? section : undefined), true)
      .map(cliffRun).filter(run => run.length >= minimumLength);
    if (runs.length) banks.set(bank, runs);
  }
  return banks;
}

function pointDistance(p: Point, { a, b }: Segment) {
  const { x, y, length } = direction(a, b);
  const d = Math.max(0, Math.min(length, (p.x - a.x) * x + (p.y - a.y) * y));
  return Math.hypot(p.x - a.x - x * d, p.y - a.y - y * d);
}

export function cliffInfluence(p: Point, runs: CliffRun[]) {
  let distance = 30, axis: Point | undefined;
  for (const { segments } of runs) for (const [i, segment] of segments.entries()) {
    const d = pointDistance(p, segment);
    if (d >= distance) continue;
    distance = d;
    axis = direction(segments[Math.max(0, i - 2)].a, segments[Math.min(i + 2, segments.length - 1)].b);
  }
  return { axis, distance };
}

export function coastOutlet(route: { saddle: Point; outlet: Point }, onBank: (point: Point) => boolean): Segment {
  const heading = direction(route.saddle, route.outlet);
  let reach = 0;
  while (reach < 24 && onBank(move(route.outlet, heading.x, heading.y, reach))) reach++;
  return { a: route.saddle, b: move(route.outlet, heading.x, heading.y, reach) };
}

/** Keep the ridge layout's low outlet open all the way through the coastal rim. */
export function openCliffOutlet(runs: CliffRun[], route: { saddle: Point; outlet: Point }, onBank: (point: Point) => boolean) {
  const corridor = coastOutlet(route, onBank);
  return runs.flatMap(({ segments }) => packRuns(segments.map(segment => {
    const middle = { x: (segment.a.x + segment.b.x) / 2, y: (segment.a.y + segment.b.y) / 2 };
    return Math.min(pointDistance(segment.a, corridor), pointDistance(segment.b, corridor), pointDistance(middle, corridor))
      >= outletClearance ? segment : undefined;
  }), false).map(cliffRun).filter(run => run.length >= minimumLength));
}
