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
const textureEntry = manifest['src/texture-study/explorer.ts'];
const texture = chunks.find(chunk => `assets/${chunk.name}` === textureEntry?.file);
if (!texture || texture.initial || !textureEntry.isDynamicEntry) throw new Error('Textures must have its own lazy route bundle.');
const shared = chunks.filter(chunk => chunk !== texture);
const budgets = [
  ['Home JavaScript', sum(home, 'raw'), 35_000],
  ['Home JavaScript (gzip)', sum(home, 'gzip'), 12_000],
  // Allow 4 KB raw / 1.5 KB gzip for the beach shader and controls over the measured 75 KB / 26 KB baseline.
  // The cached beach-edge field and its controls add at most 3.5 KB raw / 750 bytes gzip.
  // Restoring the original distortion and detail recipe adds at most 2.1 KB raw / 750 bytes gzip.
  // The flat plane and its cloud controls add a 2 KB raw / 750 byte gzip allowance.
  ['Textures route JavaScript', texture.raw, 79_000 + 3_500 + 2_100 + 2_000],
  ['Textures route JavaScript (gzip)', texture.gzip, 27_500 + 750 + 750 + 750],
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
  // Water-study shelf settings, validation and live controls add 6 KB raw / 2 KB gzip.
  // Cached shelf gradients and the GPU coverage pass add 8 KB raw / 3 KB gzip.
  // The lazy isolated texture recipe, cached inputs and sidebar add 14 KB / 6 KB gzip,
  // including 2 KB / 1 KB for exact authored albedo, crevice and chromatic-light preservation.
  ['JavaScript outside the Textures route bundle', sum(shared, 'raw'), 2_848_000 + 1_000 + 2_000 + 3_000 + 11_000 + 4_000 + 2_000 + 2_000 + 12_000 + 6_000 + 4_000 + 6_000 + 8_000 + 14_000],
  ['JavaScript outside the Textures route bundle (gzip)', sum(shared, 'gzip'), 974_768 + 512 + 1_024 + 3_072 + 1_536 + 1_024 + 768 + 3_000 + 2_000 + 2_000 + 2_000 + 3_000 + 6_000],
];
for (const [label, actual, limit] of budgets) {
  console.log(`${label}: ${actual} / ${limit} bytes`);
  if (actual > limit) throw new Error(`${label} exceeds its build budget.`);
}
if (home.some(chunk => /^(phaser|reference-data|world|game-view)-/.test(chunk.name))) {
  throw new Error('Home must not eagerly load the game engine or world data.');
}
