import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const [outputRoot, ...extra] = process.argv.slice(2);
if (!outputRoot || extra.length) {
  console.error('Usage: node scripts/build-v3-study.mjs <static-output-root>');
  process.exitCode = 1;
} else {
  for (const [source, destination] of [['v3', 'sculpting'], ['v3-wrapping', 'wrapping-banks']]) {
    await build({
      root: fileURLToPath(new URL(`../studies/${source}/`, import.meta.url)),
      configFile: false,
      publicDir: false,
      base: './',
      build: {
        outDir: resolve(outputRoot, 'studies', destination),
        emptyOutDir: false,
      },
    });
  }
}
