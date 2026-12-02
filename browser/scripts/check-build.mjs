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
  // Full-climb circular bend fitting adds 2 KB raw / 1 KB gzip; Home is unchanged.
  // The isolated style-study adapter adds 2 KB raw / 1.5 KB gzip; Home limits stay fixed.
  // Style-only deterministic foliage, existing-art reuse and CPU/GPU depth integration:
  // a separate bounded 10 KB raw / 4 KB gzip feature allowance. Home stays unchanged.
  // Dense typed pockets and world-space tree shadows reuse the tree study filters:
  // bounded follow-up allowance of 4 KB raw / 2 KB gzip, never on Home.
  // Four-style comparison: material ramps, generated CPU/GLSL water and native selector.
  // The study entry including foliage measures ~14.8 KB raw / 7 KB gzip.
  // Comparison follow-up is bounded at 10 KB / 4 KB gzip. Home stays fixed.
  ['All JavaScript', sum(chunks, 'raw'), 2_848_000 + 1_000 + 2_000 + 3_000 + 11_000 + 4_000 + 2_000 + 2_000 + 12_000 + 6_000 + 4_000 + 2_000 + 2_000 + 10_000 + 4_000 + 10_000],
  ['All JavaScript (gzip)', sum(chunks, 'gzip'), 974_768 + 512 + 1_024 + 3_072 + 1_536 + 1_024 + 768 + 3_000 + 2_000 + 2_000 + 1_024 + 1_536 + 4_000 + 2_000 + 4_000],
];
for (const [label, actual, limit] of budgets) {
  console.log(`${label}: ${actual} / ${limit} bytes`);
  if (actual > limit) throw new Error(`${label} exceeds its build budget.`);
}
if (home.some(chunk => /^(phaser|reference-data|world|game-view)-/.test(chunk.name))) {
  throw new Error('Home must not eagerly load the game engine or world data.');
}
