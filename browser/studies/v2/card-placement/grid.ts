import { DEFAULT_CARD_GRID, type CardGridSettings } from './grid-settings';

export type Point = { x: number; y: number };
type Site = Point & { core: boolean };
type Candidate = Site & { sample: number; spacing: number };

const MIN_SPACING = 9;
const MAX_SPACING = 26;
// Terrain distances are in tenths of a world unit.
const MIN_SITE_CLEARANCE = 24;
const INLAND_CEILING = 160;
const MIN_TARGET_AREA = 28;
const MAX_SITES = 0xffff;
const BLOCKED = 0xffff;
const RASTER_TILE = 16;

function mainIsland(land: Uint8Array, width: number, channelCut?: Uint8Array) {
  const visited = new Uint8Array(land.length);
  const queue = new Int32Array(land.length);
  let largest = new Int32Array(0);
  let largestDry = 0;
  const belongs = (i: number) => land[i] || channelCut?.[i];
  for (let index = 0; index < land.length; index++) {
    if (!belongs(index) || visited[index]) continue;
    let end = 0, dry = 0;
    function enqueue(i: number) {
      if (!belongs(i) || visited[i]) return;
      visited[i] = 1;
      queue[end++] = i;
      dry += Number(Boolean(land[i]));
    }
    enqueue(index);
    for (let start = 0; start < end; start++) {
      const i = queue[start];
      if (i % width > 0) enqueue(i - 1);
      if (i % width < width - 1) enqueue(i + 1);
      if (i >= width) enqueue(i - width);
      if (i + width < land.length) enqueue(i + width);
    }
    if (dry > largestDry) { largestDry = dry; largest = queue.slice(0, end); }
  }
  const mainland = new Uint8Array(land.length);
  for (const i of largest) if (land[i]) mainland[i] = 1;
  return mainland;
}

function randomSource(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
}

function sweep(field: Uint16Array, width: number, height: number, step: number, axis: number, diagonal: number): void {
  const firstX = step === 1 ? 0 : width - 1;
  const firstY = step === 1 ? 0 : height - 1;
  for (let row = 0, y = firstY; row < height; row++, y += step) {
    for (let column = 0, x = firstX; column < width; column++, x += step) {
      const i = y * width + x;
      let value = field[i];
      if (value === 0 || value === BLOCKED) continue;
      if (column > 0) value = Math.min(value, field[i - step] + axis);
      if (row > 0) {
        const previous = i - step * width;
        value = Math.min(value, field[previous] + axis);
        if (column > 0 && (field[i - step] !== BLOCKED || field[previous] !== BLOCKED)) {
          value = Math.min(value, field[previous - step] + diagonal);
        }
        if (column + 1 < width && (field[i + step] !== BLOCKED || field[previous] !== BLOCKED)) {
          value = Math.min(value, field[previous + step] + diagonal);
        }
      }
      field[i] = value;
    }
  }
}

function terrainFields(land: Uint8Array, width: number, height: number) {
  const clearance = new Uint16Array(land.length);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (land[i]) clearance[i] = x === 0 || y === 0 || x === width - 1 || y === height - 1 ? 10 : BLOCKED - 1;
    }
  }
  sweep(clearance, width, height, 1, 10, 14);
  sweep(clearance, width, height, -1, 10, 14);

  // Let nearby deep land influence the shore, without propagating across water.
  // A broad beach keeps inland spacing while a genuinely thin neck gets smaller sites.
  const inlandCost = Uint16Array.from(clearance, depth => depth ? Math.max(0, INLAND_CEILING - depth) : BLOCKED);
  sweep(inlandCost, width, height, 1, 4, 6);
  sweep(inlandCost, width, height, -1, 4, 6);
  return { clearance, inlandCost };
}

function distanceSq(x: number, y: number, site: Site): number {
  return (x - site.x) ** 2 + (y - site.y) ** 2;
}

function chooseSites(clearance: Uint16Array, inlandCost: Uint16Array, width: number, height: number, seed: number,
  settings: Readonly<CardGridSettings>): Candidate[] {
  const random = randomSource(seed);
  const scale = Math.sqrt(100 / settings.density);
  const variation = 0.55; // Full size variation, independent of overall density.
  const noiseStep = 45;
  const noiseWidth = Math.ceil(width / noiseStep) + 1;
  const noiseDepth = Math.ceil(height / noiseStep) + 1;
  const noise = Float32Array.from({ length: noiseWidth * noiseDepth }, randomSource(seed ^ 0xca3847));
  const fade = (t: number) => t * t * (3 - 2 * t);
  function noiseAt(x: number, y: number) {
    const bx = Math.floor(x / noiseStep), by = Math.floor(y / noiseStep);
    const u = fade(x / noiseStep - bx), v = fade(y / noiseStep - by);
    const i = by * noiseWidth + bx;
    return (noise[i] * (1 - u) + noise[i + 1] * u) * (1 - v)
      + (noise[i + noiseWidth] * (1 - u) + noise[i + noiseWidth + 1] * u) * v;
  }
  const eligible: number[] = [];
  for (let i = 0; i < clearance.length; i++) {
    if (clearance[i] >= MIN_SITE_CLEARANCE) eligible.push(i);
  }
  for (let i = eligible.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
  }
  if (!eligible.length) return [];

  let deepest = eligible[0];
  for (const i of eligible) {
    if (clearance[i] > clearance[deepest]) deepest = i;
  }

  const sites: Candidate[] = [];
  const binSize = MAX_SPACING * scale * (1 + variation);
  const columns = Math.ceil(width / binSize);
  const rows = Math.ceil(height / binSize);
  const bins: Candidate[][] = Array.from({ length: columns * rows }, () => []);
  function add(site: Candidate): void {
    sites.push(site);
    bins[Math.floor(site.y / binSize) * columns + Math.floor(site.x / binSize)].push(site);
  }

  const centerX = deepest % width + 0.5;
  const centerY = Math.floor(deepest / width) + 0.5;
  let pocketRadius = 0;
  const angle = random() * Math.PI / 3;
  const pocketSpacing = Math.min(21 * scale, clearance[deepest] / 10 - 9);
  if (clearance[deepest] >= 240) {
    const spacing = pocketSpacing;
    const ring: Candidate[] = [];
    for (let k = 0; k < 6; k++) {
      const direction = angle + k * Math.PI / 3;
      const x = centerX + spacing * Math.cos(direction);
      const y = centerY + spacing * Math.sin(direction);
      const col = Math.floor(x);
      const row = Math.floor(y);
      if (col < 0 || col >= width || row < 0 || row >= height) break;
      const sample = row * width + col;
      if (clearance[sample] < 80) break;
      ring.push({ x, y, core: true, sample, spacing });
    }
    if (ring.length === 6) {
      add({ x: centerX, y: centerY, core: true, sample: deepest, spacing });
      for (const site of ring) add(site);
      pocketRadius = spacing * 1.4;
    }
  }

  function trySite(x: number, y: number, sample: number, lattice = false) {
    if (sites.length === MAX_SITES || (pocketRadius && (x - centerX) ** 2 + (y - centerY) ** 2 < pocketRadius ** 2)) return;
    const inlandDepth = (INLAND_CEILING - inlandCost[sample]) / 10;
    const blend = Math.max(0, Math.min(1, (inlandDepth - 3) / 8));
    if (lattice && blend < 0.66) return;
    const base = MIN_SPACING + (MAX_SPACING - MIN_SPACING) * blend;
    const spacing = base * scale * (1 + variation * (2 * noiseAt(x, y) - 1));
    const bx = Math.floor(x / binSize);
    const by = Math.floor(y / binSize);
    for (let ny = Math.max(0, by - 1); ny <= Math.min(rows - 1, by + 1); ny++) {
      for (let nx = Math.max(0, bx - 1); nx <= Math.min(columns - 1, bx + 1); nx++) {
        for (const other of bins[ny * columns + nx]) {
          const separation = (spacing + other.spacing) / 2 * (lattice ? 0.82 : 1);
          if (distanceSq(x, y, other) < separation ** 2) return;
        }
      }
    }
    add({ x, y, core: false, sample, spacing });
  }

  // Place staggered rows in open land first. Baseline spacing remains regular
  // there, while the noise and adaptive pass can add cells between those rows.
  const pitch = pocketRadius ? pocketSpacing : 21 * scale;
  const rowPitch = pitch * Math.sqrt(3) / 2;
  const bound = Math.ceil(Math.hypot(width, height) / rowPitch);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const jitter = randomSource(seed ^ 0x759d11);
  for (let row = -bound; row <= bound; row++) for (let col = -bound; col <= bound; col++) {
    const u = (col + (row & 1) * 0.5 + (jitter() - 0.5) * 0.13) * pitch;
    const v = (row + (jitter() - 0.5) * 0.13) * rowPitch;
    const x = centerX + cos * u - sin * v, y = centerY + sin * u + cos * v;
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const sample = Math.floor(y) * width + Math.floor(x);
    if (clearance[sample] >= 55) trySite(x, y, sample, true);
  }
  for (const sample of eligible) {
    const x = sample % width + 0.5 + (random() - 0.5) * 0.6;
    const y = Math.floor(sample / width) + 0.5 + (random() - 0.5) * 0.6;
    trySite(x, y, sample);
  }
  return sites;
}

function rasterize(land: Uint8Array, inlandCost: Uint16Array, width: number, height: number, sites: Candidate[]) {
  const labels = new Uint16Array(land.length);
  for (let top = 0; top < height; top += RASTER_TILE) {
    for (let left = 0; left < width; left += RASTER_TILE) {
      const right = Math.min(width, left + RASTER_TILE);
      const bottom = Math.min(height, top + RASTER_TILE);
      const cx = (left + right) / 2;
      const cy = (top + bottom) / 2;
      let closest = sites[0];
      let centerDistance = distanceSq(cx, cy, closest);
      for (let j = 1; j < sites.length; j++) {
        const d = distanceSq(cx, cy, sites[j]);
        if (d < centerDistance) { centerDistance = d; closest = sites[j]; }
      }
      // The center's closest site bounds the distance any pixel in this tile
      // needs to search. Pruning by the tile box still gives exact nearest sites.
      const limit = Math.max(Math.abs(closest.x - (left + 0.5)), Math.abs(closest.x - (right - 0.5))) ** 2
        + Math.max(Math.abs(closest.y - (top + 0.5)), Math.abs(closest.y - (bottom - 0.5))) ** 2;
      const eligible: number[] = [];
      for (let j = 0; j < sites.length; j++) {
        const site = sites[j];
        const dx = Math.max(left + 0.5 - site.x, site.x - (right - 0.5), 0);
        const dy = Math.max(top + 0.5 - site.y, site.y - (bottom - 0.5), 0);
        if (dx * dx + dy * dy <= limit) eligible.push(j);
      }

      for (let y = top; y < bottom; y++) {
        for (let x = left, i = y * width + left; x < right; x++, i++) {
          if (!land[i]) continue;
          let nearest = 0;
          let distance = Infinity;
          for (const j of eligible) {
            const d = distanceSq(x + 0.5, y + 0.5, sites[j]);
            if (d < distance) { distance = d; nearest = j; }
          }
          // A distant thin tail is not a target just because it has a nearest site.
          if (inlandCost[i] <= INLAND_CEILING - 60 || distance <= (sites[nearest].spacing + 8) ** 2) {
            labels[i] = nearest + 1;
          }
        }
      }
    }
  }
  return labels;
}

function retainSiteFootprints(raw: Uint16Array, width: number, sites: Candidate[], minArea: number) {
  const labels = new Uint16Array(raw.length);
  const queue = new Int32Array(raw.length);
  const retained: Site[] = [];
  for (let j = 0; j < sites.length; j++) {
    const { x, y, core, sample } = sites[j];
    const label = j + 1;
    if (raw[sample] !== label) continue;
    let end = 0;
    function visit(i: number): void {
      if (raw[i] !== label) return;
      raw[i] = 0;
      queue[end++] = i;
    }
    visit(sample);
    for (let start = 0; start < end; start++) {
      const i = queue[start];
      const column = i % width;
      if (column > 0) visit(i - 1);
      if (column + 1 < width) visit(i + 1);
      if (i >= width) visit(i - width);
      if (i + width < raw.length) visit(i + width);
    }
    if (end < minArea) continue;
    retained.push({ x, y, core });
    for (let i = 0; i < end; i++) labels[queue[i]] = retained.length;
  }
  return { labels, sites: retained };
}

function countInteriorPinholes(labels: Uint16Array, clearance: Uint16Array, width: number, height: number): number {
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1, i = y * width + 1; x < width - 1; x++, i++) {
      if (!labels[i] && clearance[i] >= 80 &&
        labels[i - 1] && labels[i + 1] && labels[i - width] && labels[i + width]) count++;
    }
  }
  return count;
}

/**
 * Samples land at local (x + 0.5, y + 0.5). Zero means water or unsupported land;
 * each positive label indexes `sites` one-based and owns one edge-connected footprint.
 */
export function createCardGrid(land: Uint8Array, width: number, height: number, seed: number,
  settings: Readonly<CardGridSettings> = DEFAULT_CARD_GRID, channelCut?: Uint8Array): {
  labels: Uint16Array;
  sites: readonly Site[];
  mainland: Uint8Array;
} {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 0 || height < 0 || land.length !== width * height ||
    (channelCut && channelCut.length !== land.length)) {
    throw new RangeError('Card grid dimensions must match the land raster');
  }
  const mainland = mainIsland(land, width, channelCut);
  const { clearance, inlandCost } = terrainFields(mainland, width, height);
  const sites = chooseSites(clearance, inlandCost, width, height, seed, settings);
  if (!sites.length) return { labels: new Uint16Array(land.length), sites: [], mainland };
  const minArea = Math.min(MIN_TARGET_AREA, Math.ceil(MIN_TARGET_AREA * 100 / settings.density));
  const raster = () => retainSiteFootprints(rasterize(mainland, inlandCost, width, height, sites), width, sites, minArea);
  let best = raster();
  let pinholes = countInteriorPinholes(best.labels, clearance, width, height);
  // An acute Voronoi corner can leave an isolated texel behind after the flood.
  // Try equivalent sub-texel offsets rather than painting it with a non-nearest label.
  for (let attempt = 0; pinholes && attempt < 8; attempt++) {
    const offset = randomSource(seed ^ Math.imul(attempt + 1, 0x9e3779b9));
    for (const site of sites) {
      if (site.core) continue;
      const x = site.sample % width + 0.5;
      const y = Math.floor(site.sample / width) + 0.5;
      site.x = x + (offset() - 0.5) * 0.82;
      site.y = y + (offset() - 0.5) * 0.82;
    }
    const candidate = raster();
    const count = countInteriorPinholes(candidate.labels, clearance, width, height);
    if (count < pinholes) { best = candidate; pinholes = count; }
  }
  return { ...best, mainland };
}
