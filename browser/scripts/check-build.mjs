import { readdir, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const dist = new URL(process.env.STUDY_BUILD_DIR ?? '../dist/', import.meta.url);
const files = await readdir(dist, { recursive: true });
const retired = files.filter(path => /^(?:world-family\/v1|versions\/island-v1|previews)(?:\/|$)/.test(path));
if (retired.length) {
  throw new Error(`Build contains retired standalone UI artifacts: ${retired.join(', ')}`);
}
const manifest = JSON.parse(await readFile(new URL('.vite/manifest.json', dist), 'utf8'));
const entry = Object.values(manifest).find(chunk => chunk.isEntry);
if (!entry) throw new Error('Build manifest has no application entry.');
const initial = new Set();
function visit(chunk) {
  if (initial.has(chunk.file)) return;
  initial.add(chunk.file);
  for (const dependency of chunk.imports ?? []) visit(manifest[dependency]);
}
visit(entry);
const chunks = await Promise.all(
  (await readdir(new URL('assets/', dist))).filter(name => name.endsWith('.js')).map(async name => {
    const bytes = await readFile(new URL(`assets/${name}`, dist));
    return { name, raw: bytes.length, gzip: gzipSync(bytes).length, initial: initial.has(`assets/${name}`) };
  }),
);
const sum = (items, field) => items.reduce((total, chunk) => total + chunk[field], 0);
const home = chunks.filter(chunk => chunk.initial);
const sharedUiAllowance = { raw: 7_000, gzip: 3_000 };
const benchesAllowance = { raw: 19_000, gzip: 6_200 }; // Lazy demo, seeded placement, and contour tracing for the tier walls and shelf risers.
const budgets = [
  ['Home JavaScript', sum(home, 'raw'), 35_000],
  ['Home JavaScript (gzip)', sum(home, 'gzip'), 12_000],
  // Includes a bounded 26 KB / 12 KB gzip allowance for the lazy bush-patch demo.
  // Wall-path patch anchoring adds at most 1 KB raw / 512 bytes gzip; Home is unchanged.
  // Rounded beach-mask filtering has a separate 2 KB raw / 1 KB gzip allowance.
  // Optional tree outlines add at most 3 KB raw; Home and gzip budgets are unchanged.
  // The opt-in beach-road network and controls add at most 11 KB raw / 3 KB gzip,
  // including 2 KB / 1 KB for shared junctions and bounded broad curves.
  // Boundary-aware beach mouths and their dry-sand fade add 4 KB / 1.5 KB gzip.
  // Full-footprint entrance fitting and unified junction outlines add 2 KB / 1 KB gzip.
  // Beach continuity and shared pixel-mask distances add at most 2 KB raw / 768 bytes gzip.
  // Cloud-field CPU/GLSL, lighting and independent controls add 12 KB raw / 3 KB gzip.
  // Opt-in cloud reflection CPU/GLSL and comparison controls add 6 KB raw / 2 KB gzip.
  // Water absorption, caustics and fine refraction have a 4 KB raw / 2 KB gzip allowance.
  // The study-only world-space cliff field and comparison add 8 KB raw / 3 KB gzip.
  // Live GPU volume/tile generation, material controls and URL validation add 22 KB / 8 KB gzip.
  // The lazy shape-study viewer adds up to 4 KB raw / 2 KB gzip.
  // The GPU coastline study adds up to 9 KB raw / 4 KB gzip without changing Home's limits.
  // Rounded nearshore fragments and GPU cleanup add up to 3 KB raw / 1 KB gzip.
  // Shore color diagnostics and the optional comparison add up to 2.5 KB raw / 1 KB gzip.
  // Sub-cell shoreline reconstruction and oblique wall tracing add up to 4 KB raw / 1.5 KB gzip.
  // Cached GPU base relief and shared cliff-rim tracing add up to 4.5 KB raw / 1.5 KB gzip.
  // Faceted relief and world-space dither add up to 2 KB raw / 0.75 KB gzip.
  // Anchored relief, height noise scale, and accordions add up to 2 KB raw / 0.8 KB gzip.
  // Animated shape-study quarter turns add up to 0.75 KB raw / 0.3 KB gzip.
  // Cliff-profile distance field and live wall shaping add up to 6 KB raw / 2 KB gzip.
  // Beach grading and inland distance sampling add up to 3 KB raw / 1 KB gzip.
  // Shared irregular facets and adaptive diagonals add up to 3 KB raw / 1 KB gzip.
  // The dry seabed preview adds up to 6.5 KB raw / 2.5 KB gzip.
  // Flowing shelf contours and detached reef geometry add up to 3 KB raw / 1 KB gzip.
  // Seabed footprint cleanup and reef clearance add up to 1.5 KB raw / 0.75 KB gzip.
  // Base silhouette recognition and the adaptive bay add up to 2 KB raw / 0.85 KB gzip.
  // The opt-in winding channel and bank profiles add up to 5 KB raw / 2 KB gzip.
  // The Lowlands UI kit adds up to 7.5 KB raw / 3 KB gzip; Home limits stay fixed.
  ['All JavaScript', sum(chunks, 'raw'), 2_848_000 + 1_000 + 2_000 + 3_000 + 11_000 + 4_000 + 2_000 + 2_000 + 12_000 + 6_000 + 4_000 + 8_000 + 22_000 + 4_000 + 9_000 + 3_000 + 2_500 + 4_000 + 4_500 + 2_000 + 2_000 + 750 + 6_000 + 3_000 + 3_000 + 6_500 + 3_000 + 1_500 + 2_000 + 5_000 + 7_500 + sharedUiAllowance.raw + benchesAllowance.raw],
  ['All JavaScript (gzip)', sum(chunks, 'gzip'), 974_768 + 512 + 1_024 + 3_072 + 1_536 + 1_024 + 768 + 3_000 + 2_000 + 2_000 + 3_000 + 8_000 + 2_000 + 4_000 + 1_000 + 1_000 + 1_500 + 1_500 + 750 + 800 + 300 + 2_000 + 1_000 + 1_000 + 2_500 + 1_000 + 750 + 850 + 2_000 + 3_000 + sharedUiAllowance.gzip + benchesAllowance.gzip],
];
for (const [label, actual, limit] of budgets) {
  console.log(`${label}: ${actual} / ${limit} bytes`);
  if (actual > limit) throw new Error(`${label} exceeds its build budget.`);
}
if (home.some(chunk => /^(phaser|reference-data|world|game-view)-/.test(chunk.name))) {
  throw new Error('Home must not eagerly load the game engine or world data.');
}
