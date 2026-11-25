import type { Point } from '../core/contracts';
import type { SettlementCircle, SettlementSettings } from './island-settlements';

export interface SettlementLandBudget {
  usableArea: number;
  mainReservedArea: number;
  countrysideArea: number;
  allocationLimit: number;
  footprintArea: number;
  farmlandArea: number;
  committedArea: number;
  remainingArea: number;
  countrysideShortfall: number;
  candidateCount: number;
  opportunityCount: number;
  trials: number;
  stopReason: 'land budget' | 'supported opportunities exhausted' | 'safety ceiling' | 'disabled';
}
export interface SettlementOpportunity {
  id: string;
  center: Point;
  radius: number;
  roadside: boolean;
  status: 'selected' | 'land budget' | 'spacing' | 'farmland' | 'alternative';
}
interface Candidate {
  center: Point;
  clearance: number;
}
interface Site extends Candidate {
  index: number;
  group: number;
  pixels: number[];
  roadside: boolean;
}
const STEPS = [[0, -1], [-1, 0], [1, 0], [0, 1]] as const;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const squareDistance = (p: Point, x: number, y: number) =>
  Math.hypot(Math.max(x - p.x, p.x - x - 1, 0), Math.max(y - p.y, p.y - y - 1, 0));

function diskPixels(center: Point, radius: number, width: number, height: number) {
  const pixels: number[] = [];
  for (let y = Math.max(0, Math.ceil(center.y - radius) - 1); y <= Math.min(height - 1, Math.floor(center.y + radius)); y++) {
    for (let x = Math.max(0, Math.ceil(center.x - radius) - 1); x <= Math.min(width - 1, Math.floor(center.x + radius)); x++) {
      if (squareDistance(center, x, y) <= radius) pixels.push(y * width + x);
    }
  }
  return pixels;
}

export function selectIslandSettlementSites(
  width: number, height: number, blocked: Uint8Array, reachable: Uint8Array, roads: Uint8Array,
  main: Pick<SettlementCircle, 'center' | 'radius'>, settings: Readonly<SettlementSettings>,
  candidates: readonly Candidate[], roadWidth: number,
): { circles: SettlementCircle[]; opportunities: SettlementOpportunity[]; budget: SettlementLandBudget } {
  const count = width * height, radius = settings.hamletRadius + settings.margin;
  const usable = Uint8Array.from(blocked, (value, i) => Number(!value && reachable[i] && !roads[i]));
  const usableArea = usable.reduce((sum, value) => sum + value, 0);
  const mainPixels = diskPixels(main.center, main.radius + settings.margin, width, height);
  const mainReservedArea = mainPixels.reduce((sum, i) => sum + usable[i], 0);
  const countrysideArea = Math.ceil(usableArea * settings.countrysidePercent / 100);
  const allocationLimit = usableArea - countrysideArea;
  const groups: Site[][] = [], sites: Site[] = [];
  const sameClearing = (a: Point, b: Point) => {
    const steps = Math.max(1, Math.ceil(distance(a, b)));
    for (let step = 0; step <= steps; step++) {
      const x = Math.floor(a.x + (b.x - a.x) * step / steps);
      const y = Math.floor(a.y + (b.y - a.y) * step / steps);
      if (blocked[y * width + x] || !reachable[y * width + x]) return false;
    }
    return true;
  };
  for (const candidate of candidates) {
    let group = groups.findIndex(items => distance(items[0].center, candidate.center) < settings.hamletRadius * 2 + settings.gap
      && sameClearing(items[0].center, candidate.center));
    if (group < 0) { group = groups.length; groups.push([]); }
    const items = groups[group];
    const pixels = diskPixels(candidate.center, radius, width, height);
    const roadside = pixels.some(i => roads[i] && distance(candidate.center,
      { x: i % width + 0.5, y: Math.floor(i / width) + 0.5 }) <= settings.hamletRadius);
    const additionalRoadside = roadside && !items.some(site => site.roadside);
    if (!additionalRoadside && (items.length >= 8
      || items.some(site => distance(site.center, candidate.center) < settings.hamletRadius / 2))) continue;
    const site = { ...candidate, index: sites.length, group, pixels, roadside };
    sites.push(site);
    items.push(site);
  }
  const score = (site: Site, chosen: readonly Site[]) => {
    const separation = Math.min(distance(site.center, main.center) - main.radius,
      ...chosen.map(other => distance(site.center, other.center) - settings.hamletRadius));
    return Math.min(1, separation / (settings.hamletRadius * 8)) * 0.65
      + Math.min(1, site.clearance / (settings.hamletRadius * 2)) * 0.25
      + Number(site.roadside) * 0.1;
  };
  const ranked = [...sites].sort((a, b) => score(b, []) - score(a, []) || a.index - b.index);
  const starts = [...new Set([ranked[0], ranked.find(site => site.roadside),
    [...ranked].sort((a, b) => distance(b.center, main.center) - distance(a.center, main.center) || a.index - b.index)[0]]
    .filter((site): site is Site => site !== undefined))];
  const run = (first?: Site) => {
    const reserved = new Uint8Array(count), occupied = new Uint8Array(count), seen = new Uint32Array(count);
    for (const i of mainPixels) occupied[i] = 1;
    const chosen: Site[] = [], circles: SettlementCircle[] = [];
    const removed = new Set<number>(), reasons = new Map<number, SettlementOpportunity['status']>();
    let committedArea = mainReservedArea, footprintArea = 0, farmlandArea = 0, stamp = 0;
    const fieldFor = (site: Site): number[] | undefined => {
      const reach = Math.min(Math.hypot(width, height), settings.hamletRadius + Math.max(settings.hamletRadius * 3, settings.gap));
      const { center } = site;
      const left = Math.max(0, Math.floor(center.x - reach)), right = Math.min(width - 1, Math.ceil(center.x + reach));
      const top = Math.max(0, Math.floor(center.y - reach)), bottom = Math.min(height - 1, Math.ceil(center.y + reach));
      const eligible = (i: number, x: number, y: number) => usable[i] && !occupied[i] && !reserved[i]
        && Math.hypot(Math.abs(x + 0.5 - center.x) + 0.5, Math.abs(y + 0.5 - center.y) + 0.5) <= reach
        && squareDistance(center, x, y) > radius;
      stamp++;
      for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
        const start = y * width + x;
        if (seen[start] === stamp || squareDistance(center, x, y) > radius + roadWidth + 2 || !eligible(start, x, y)) continue;
        const field = [start];
        seen[start] = stamp;
        for (let cursor = 0; cursor < field.length; cursor++) {
          if (field.length >= settings.minFarmlandArea) return field.slice(0, Math.ceil(settings.minFarmlandArea));
          const i = field[cursor], px = i % width, py = Math.floor(i / width);
          for (const [dx, dy] of STEPS) {
            const nx = px + dx, ny = py + dy, next = ny * width + nx;
            if (nx < left || ny < top || nx > right || ny > bottom || seen[next] === stamp || !eligible(next, nx, ny)) continue;
            seen[next] = stamp;
            field.push(next);
          }
        }
      }
      return undefined;
    };
    while (chosen.length < settings.maxHamlets) {
      const remaining = sites.filter(site => !removed.has(site.index) && !chosen.some(other => other.group === site.group))
        .sort((a, b) => score(b, chosen) - score(a, chosen) || a.index - b.index);
      if (!chosen.length && first) {
        const index = remaining.indexOf(first);
        if (index >= 0) remaining.unshift(...remaining.splice(index, 1));
      }
      let accepted = false;
      for (const site of remaining) {
        removed.add(site.index);
        if ([main, ...chosen.map(other => ({ center: other.center, radius: settings.hamletRadius }))]
          .some(other => distance(site.center, other.center) < other.radius + settings.hamletRadius + settings.gap)) {
          reasons.set(site.index, 'spacing'); continue;
        }
        if (site.pixels.some(i => reserved[i])) { reasons.set(site.index, 'farmland'); continue; }
        const cost = site.pixels.reduce((sum, i) => sum + Number(usable[i] && !occupied[i]), 0);
        if (committedArea + cost + Math.ceil(settings.minFarmlandArea) > allocationLimit) {
          reasons.set(site.index, 'land budget'); continue;
        }
        const field = fieldFor(site);
        if (!field) { reasons.set(site.index, 'farmland'); continue; }
        chosen.push(site);
        for (const i of site.pixels) occupied[i] = 1;
        for (const i of field) reserved[i] = 1;
        footprintArea += cost;
        farmlandArea += field.length;
        committedArea += cost + field.length;
        circles.push({ id: `hamlet-${circles.length + 1}`, kind: 'hamlet', center: site.center,
          radius: settings.hamletRadius, farmlandArea: field.length, farmlandPixels: field, roadside: site.roadside });
        accepted = true;
        break;
      }
      if (!accepted) break;
    }
    const opportunities: SettlementOpportunity[] = groups.map((items, i) => {
      const selected = chosen.find(site => site.group === i), representative = selected ?? items[0];
      const status = selected ? 'selected' : items.some(site => reasons.get(site.index) === 'land budget') ? 'land budget'
        : items.some(site => reasons.get(site.index) === 'farmland') ? 'farmland'
          : items.every(site => reasons.get(site.index) === 'spacing') ? 'spacing' : 'alternative';
      return { id: `opportunity-${i + 1}`, center: representative.center, radius: settings.hamletRadius,
        roadside: representative.roadside, status };
    });
    const remainingArea = usableArea - committedArea;
    const stopReason: SettlementLandBudget['stopReason'] = !settings.maxHamlets ? 'disabled'
      : chosen.length === settings.maxHamlets ? 'safety ceiling'
        : opportunities.some(site => site.status === 'land budget') ? 'land budget' : 'supported opportunities exhausted';
    const budget: SettlementLandBudget = { usableArea, mainReservedArea, countrysideArea, allocationLimit,
      footprintArea, farmlandArea, committedArea, remainingArea,
      countrysideShortfall: Math.max(0, countrysideArea - remainingArea),
      candidateCount: candidates.length, opportunityCount: groups.length, trials: 0, stopReason };
    const quality = chosen.length * 1000 + chosen.reduce((sum, site) => sum + score(site, chosen.filter(other => other !== site)), 0);
    return { circles, opportunities, budget, quality };
  };
  const trials = (settings.maxHamlets && starts.length ? starts : [undefined]).map(first => run(first));
  const best = trials.reduce((a, b) => b.quality > a.quality ? b : a);
  best.budget.trials = trials.length;
  return { circles: best.circles, opportunities: best.opportunities, budget: best.budget };
}
