export const cliffHeight = { min: 1, max: 40, initial: 18 } as const;
export const frontages = [['short', 'Short edge'], ['long', 'Long edge']] as const;
export type Frontage = typeof frontages[number][0];
export const frontageFor = (value: string | null): Frontage => value === 'long' ? 'long' : 'short';

// Clockwise in plan, in world units. The shoreline is fixed.
export const islandRim = [
  [-49, -10], [-46, -19], [-38, -25], [-26, -28], [-13, -27],
  [-4, -30], [8, -31], [20, -28], [26, -23], [25, -18], [32, -15],
  [42, -15], [49, -10], [52, -2], [49, 6], [43, 11], [36, 12],
  [30, 21], [20, 27], [9, 29], [-4, 27], [-17, 26], [-28, 22],
  [-40, 20], [-47, 15], [-53, 7], [-54, -2],
] as const;

export type PlanPoint = readonly [x: number, y: number];

const upperRunWidth = 7;
const lowerRunWidth = 11;
const lipFlare = 1.8;
const shoreClearance = 1;
const openingWidth = (runWidth: number, inset: number, flare: number) =>
  Math.min(runWidth * flare, inset - shoreClearance);

// Rim vertex (or fraction to the next), cliff recess, ledge width.
// Offsets run toward the camera so the descent hugs the wall rather than crossing it.
const profile = [
  [16, 4, 0],
  [16.55, 11, openingWidth(upperRunWidth, 11, 1.35)],
  [17.35, 15, openingWidth(upperRunWidth, 15, lipFlare)],
  [18, 13, upperRunWidth],
  [19, 18, 9],
  [19.55, 22, 16],
  [20, 25, 14],
  [21, 20, lowerRunWidth],
  [21.55, 17, openingWidth(lowerRunWidth, 17, 1.25)],
  [22, 16, openingWidth(lowerRunWidth, 16, lipFlare)],
  [22.55, 9.4, openingWidth(lowerRunWidth, 9.4, 0.9)],
  [23, 4, 0],
] as const;

const viewSkew = 0.28;
export function project([x, y]: PlanPoint) {
  return { x: 64 + x + viewSkew * y, y: 62 + 0.62 * y + 0.09 * x };
}

export function unproject(x: number, y: number): PlanPoint {
  const worldY = (y - 62 - 0.09 * (x - 64)) / (0.62 - 0.09 * viewSkew);
  return [x - 64 - viewSkew * worldY, worldY];
}

type Section = { inner: PlanPoint; outer: PlanPoint };
type Station = Section & { level: number };
type PieceKind = 'entry' | 'traverse' | 'shelf' | 'wedge' | 'foot';
type Piece = { kind: PieceKind; stations: Station[] };

const referenceStations: Section[] = profile.map(([rim, inset, width]) => {
  const index = Math.floor(rim);
  const fraction = rim - index;
  const [ax, ay] = islandRim[index];
  const [bx, by] = islandRim[index + 1];
  const x = ax + fraction * (bx - ax);
  const y = ay + fraction * (by - ay);
  const offset = (distance: number): PlanPoint => [x - viewSkew * distance, y + distance];
  return { inner: offset(-inset), outer: offset(width - inset) };
});

const flat = (sections: Section[], level: number): Station[] => sections.map(section => ({ ...section, level }));
const entry: Piece = { kind: 'entry', stations: flat(referenceStations.slice(0, 3), 1) };
const foot: Piece = { kind: 'foot', stations: flat(referenceStations.slice(9), 0) };
const upperMouth = entry.stations[2];
const lowerMouth = foot.stations[0];
export const center = ({ inner, outer }: Section): PlanPoint => [
  (inner[0] + outer[0]) / 2, (inner[1] + outer[1]) / 2,
];
const distance = ([ax, ay]: PlanPoint, [bx, by]: PlanPoint) => Math.hypot(bx - ax, by - ay);
const section = (x: number, near: number, far: number): Section => ({
  inner: unproject(x, near), outer: unproject(x, far),
});

function runLengths(sections: Section[]) {
  const lengths = [0];
  for (let i = 1; i < sections.length; i++) {
    lengths.push(lengths[i - 1] + distance(center(sections[i - 1]), center(sections[i])));
  }
  return lengths;
}

// Keep complete cells on the guide; only the last cell is clipped at the growth front.
function prefix(sections: Section[], extent: number): Section[] {
  const start = project(sections[0].inner).x;
  const lengths = sections.map(({ inner }) => Math.abs(project(inner).x - start));
  const limit = extent * lengths.at(-1)!;
  const next = lengths.findIndex(length => length > limit);
  if (next < 0) return sections;
  const a = sections[next - 1];
  if (limit === lengths[next - 1]) return sections.slice(0, next);
  const b = sections[next];
  const t = (limit - lengths[next - 1]) / (lengths[next] - lengths[next - 1]);
  const lerp = ([x, y]: PlanPoint, [u, v]: PlanPoint): PlanPoint =>
    [x + (u - x) * t, y + (v - y) * t];
  return [...sections.slice(0, next), { inner: lerp(a.inner, b.inner), outer: lerp(a.outer, b.outer) }];
}

function grade(sections: Section[], lengths: number[], start: number, end: number): Station[] {
  return sections.map((station, i) => ({
    ...station,
    level: i === 0 ? start : i === sections.length - 1 ? end
      : start + (end - start) * lengths[i] / lengths.at(-1)!,
  }));
}

const shelfSections = referenceStations.slice(4, 7);
const upperGuide = [upperMouth, section(94.4, 71.8, 77.9), referenceStations[3], section(87.5, 73.5, 78)];
const lowerGuide = [lowerMouth, referenceStations[8], referenceStations[7], section(59.3, 66.3, 76)];

// Calibrated to retain the short study's 29/30 transition. Grade is rise / plan run.
export const frontageLimits = { grade: 0.585, turn: 70 * Math.PI / 180, width: 7 };
const longEdgeBend = [[80, 0], [81.3, -0.6], [87.5, 2.2], [91.56, 1.65], [94.4, 1], [97, 0]];
function longPlan(point: PlanPoint): PlanPoint {
  const { x, y } = project(point);
  const next = longEdgeBend.findIndex(([station]) => station > x);
  const [a, b] = [longEdgeBend[next - 1], longEdgeBend[next]];
  const bend = next > 0 ? a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]) : 0;
  return unproject(64 + (x - 64) * 1.25, y + bend);
}

function usableGuide(guide: Section[]) {
  for (let i = 1; i < guide.length; i++) {
    const b = center(guide[i - 1]);
    const c = center(guide[i]);
    if (i > 1) {
      const a = center(guide[i - 2]);
      const [ux, uy] = [b[0] - a[0], b[1] - a[1]];
      const [vx, vy] = [c[0] - b[0], c[1] - b[1]];
      const turn = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
      if (turn > frontageLimits.turn) return { sections: guide.slice(0, i), limit: 'corner' } as const;
    }
    if (distance(guide[i].inner, guide[i].outer) < frontageLimits.width) {
      return { sections: guide.slice(0, i), limit: 'width' } as const;
    }
  }
  return { sections: guide, limit: 'end' } as const;
}

const foldedUpper = [
  upperMouth, section(90.5, 68, 72.8), section(80.8, 65, 69.8), section(66.2, 60.7, 65.1),
  section(54.1, 57.4, 61.5), section(43.2, 55.8, 59.9),
  section(31, 54.9, 59), section(28.5, 54.8, 58.8), section(23.8, 54.7, 58.6),
];
const foldedLower = [
  section(31, 60.9, 65.5), section(28.5, 60.7, 65.3), section(23.8, 60.6, 64.9),
];
const landingNose = section(16.7, 58.9, 63);
const landingShoulder = section(20.5, 55.5, 65.1);
const sideOfFoot = { inner: lowerMouth.inner, outer: foot.stations[1].inner };
export const backRim = [islandRim[26], ...islandRim.slice(0, 14)];

function makeSite(frontage: Frontage) {
  const plan = frontage === 'long' ? longPlan : (point: PlanPoint) => point;
  const mapSection = <T extends Section>(s: T): T => ({ ...s, inner: plan(s.inner), outer: plan(s.outer) });
  const mappedShelf = shelfSections.map(mapSection);
  // The long shoulder continues inward here, but the sloping run must not follow that turn.
  const candidates = frontage === 'long' ? [...upperGuide, section(84.6, 67.5, 73)] : upperGuide;
  const above = usableGuide(candidates.map(mapSection));
  const below = usableGuide(lowerGuide.map(mapSection));
  const maxRun = runLengths([...above.sections, mappedShelf[0]]).at(-1)!
    + runLengths([...below.sections, mappedShelf.at(-1)!]).at(-1)!;
  return {
    plan, mapSection,
    rim: islandRim.map(plan), back: backRim.map(plan),
    viewBox: frontage === 'long' ? '-8 0 144 100' : '0 0 128 100',
    entry: { ...entry, stations: entry.stations.map(mapSection) },
    foot: { ...foot, stations: foot.stations.map(mapSection) },
    shelf: mappedShelf, above, below, maxRun,
  };
}

export const pathsSites = { short: makeSite('short'), long: makeSite('long') };

export function descentForHeight(height: number, frontage: Frontage = 'short') {
  const site = pathsSites[frontage];
  const { entry, foot, above, below, shelf, mapSection, rim } = site;
  const lastDiagonal = Math.floor(site.maxRun * frontageLimits.grade);
  const switchback = height > lastDiagonal;
  let upper: Section[];
  let landing: Section[];
  let lower: Section[];
  if (!switchback) {
    const extent = (height - cliffHeight.min) / (lastDiagonal - cliffHeight.min);
    upper = [...prefix(above.sections, extent), shelf[0]];
    landing = shelf;
    lower = [shelf.at(-1)!, ...prefix(below.sections, extent).slice().reverse()];
  } else {
    const extent = (height - lastDiagonal - 1) / Math.max(1, cliffHeight.max - lastDiagonal - 1);
    upper = [...foldedUpper.slice(0, 6).map(mapSection), ...prefix(foldedUpper.slice(6).map(mapSection), extent)];
    lower = [...prefix(foldedLower.map(mapSection), extent).slice().reverse(), mapSection(sideOfFoot)];
    landing = [{ inner: upper.at(-1)!.inner, outer: lower[0].outer }, mapSection(landingShoulder), mapSection(landingNose)];
  }
  const upperLengths = runLengths(upper);
  const lowerLengths = runLengths(lower);
  const level = lowerLengths.at(-1)! / (upperLengths.at(-1)! + lowerLengths.at(-1)!);
  const pieces: Piece[] = [
    entry,
    { kind: 'traverse', stations: grade(upper, upperLengths, 1, level) },
    { kind: 'shelf', stations: flat(landing, level) },
    { kind: 'wedge', stations: grade(lower, lowerLengths, level, 0) },
    foot,
  ];

  const cliffFront = switchback
    ? [...upper, ...landing.slice(1)].map(({ inner }) => inner)
    : [...upper, ...landing.slice(1), ...lower.slice(1), ...foot.stations.slice(1)].map(({ inner }) => inner);
  const cap = [
    ...rim.slice(0, 16),
    ...entry.stations.slice(0, -1).map(({ inner }) => inner),
    ...cliffFront,
    ...rim.slice(switchback ? 25 : 24),
  ];
  return { switchback, pieces, cap };
}

export function readCliffHeight(parameters: URLSearchParams): number {
  const raw = parameters.get('height');
  if (!raw?.trim()) return cliffHeight.initial;
  const height = Number(raw);
  return Number.isFinite(height)
    ? Math.max(cliffHeight.min, Math.min(cliffHeight.max, Math.round(height)))
    : cliffHeight.initial;
}
