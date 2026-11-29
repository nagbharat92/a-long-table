import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASELINE = '4634835236d169141f4983d344750c959e79348c';
const browser = fileURLToPath(new URL('../', import.meta.url));
const project = resolve(browser, '..');
const source = join(browser, 'studies/v2');
const terrainOverlays = ['coastal', 'materials', 'study-panel', 'terrain'];
const lightingOverlays = ['lighting', 'lighting-shadow', 'lighting-contact', 'lighting-cliff-shadow', 'lighting-color', 'lighting-ao', 'lighting-bounce'];
// Apply only the runtime source needed by each entry, with shared deltas kept once.
const studies = {
  terrain: [...lightingOverlays, 'terrain-session'],
  'base-shapes-v4': [...lightingOverlays, 'camera-v2', 'base-shapes-v4-graph'],
  contours: [...lightingOverlays, 'terrain-session', 'contours-study'],
  'cloud-shapes': [...lightingOverlays, 'terrain-session', 'cloud-shapes'],
  lighting: [...lightingOverlays, 'lighting-panel'],
  textures: ['materials', 'study-navigation', 'study-title', 'textures'],
  benches: ['coastal', 'study-navigation', 'study-panel', 'benches'],
  style: ['study-navigation', 'study-panel', 'study-title', 'style'],
};
const cliffMaterialFiles = ['src/texture-study/cliff-material.ts', 'src/texture-study/cliff-settings.ts'];

function command(program, args, options) {
  return execFileSync(program, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
}

function checkDirectory(path) {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (entry && !entry.isDirectory()) throw new Error(`Not a directory: ${path}`);
}

async function build(output, names) {
  const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  try {
    command('git', ['cat-file', '-e', `${BASELINE}^{commit}`], { cwd: project, env: gitEnv });
  } catch {
    throw new Error(`V2 baseline ${BASELINE} is unavailable. Use a Git checkout with the baseline in its history (fetch-depth: 0 in CI).`);
  }
  if (!existsSync(join(browser, 'node_modules/vite/package.json'))) {
    throw new Error('Run npm ci in browser/ before building the V2 studies.');
  }
  const { build: viteBuild } = await import('vite');

  const destination = join(output, 'studies');
  checkDirectory(destination);
  for (const name of names) checkDirectory(join(destination, name));

  const staging = join(browser, '.cache', `v2-studies-${randomUUID()}`);
  const archive = join(staging, 'baseline.tar');
  mkdirSync(staging, { recursive: true });
  try {
    command('git', ['archive', '--format=tar', `--output=${archive}`, BASELINE,
      'browser/index.html', 'browser/public', 'browser/src'], { cwd: project, env: gitEnv });

    for (const name of names) {
      const assembly = join(staging, name);
      mkdirSync(assembly);
      command('tar', ['-xf', archive], { cwd: assembly });
      const root = join(assembly, 'browser');
      // Apply without discovering the enclosing repository or touching its index.
      const options = { cwd: root, env: { ...gitEnv, GIT_CEILING_DIRECTORIES: dirname(root) } };
      function apply(overlays, selectors = []) {
        const patches = overlays.map(overlay => join(source, 'patches', `${overlay}.patch`));
        command('git', ['apply', '--whitespace=nowarn', ...selectors, '--', ...patches], options);
      }
      if (studies[name].includes('lighting-bounce')) {
        // Use the same Lighting and Textures sources as the Card Placement and Camera studies.
        apply(['viewport', ...terrainOverlays], cliffMaterialFiles.map(path => `--exclude=${path}`));
        apply(['textures'], cliffMaterialFiles.map(path => `--include=${path}`));
        for (const overlay of studies[name]) apply([overlay]);
        cpSync(join(browser, 'src/lighting-v2'), join(root, 'src/lighting-v2'), { recursive: true });
        copyFileSync(join(source, 'components/lighting-terrain.ts'), join(root, 'src/texture-study/lighting-terrain.ts'));
        cpSync(join(source, 'components/lighting'), join(root, 'src/shape-study'), { recursive: true });
        if (studies[name].includes('camera-v2')) {
          cpSync(join(source, 'components/camera-v2'), join(root, 'src/shape-study/camera-v2'), { recursive: true });
        }
      } else {
        apply(['viewport', ...studies[name]]);
      }
      if (name === 'contours' || name === 'base-shapes-v4') {
        for (const file of ['base-elevation-shapes.ts', 'base-shape.ts', 'cliff-guides.ts', 'guide-field-gpu.ts', 'highlands.ts', 'lowland-relief.ts',
          'erosion-2.ts', 'pre-erosion.ts', 'ridged-noise.ts', 'terrain-output.ts', 'topography.ts'])
          copyFileSync(join(source, 'contours', file), join(root, 'src/texture-study/lowlands', file));
        for (const file of ['node-editor.ts', 'node-editor.css', 'node-parameters.ts'])
          copyFileSync(join(source, 'contours', file), join(root, 'src/shape-study', file));
      }
      if (name === 'base-shapes-v4') {
        apply(['contours-study'], ['--include=src/pilot/view-hud.ts']);
        cpSync(join(source, 'components/base-shapes-v4'), join(root, 'src/shape-study/base-shapes-v4'), { recursive: true });
      }
      if (name === 'cloud-shapes') {
        cpSync(join(source, 'cloud-shapes'), join(root, 'src/cloud-shapes'), { recursive: true });
      }
      copyFileSync(join(source, 'launch.ts'), join(root, 'src/launch-study.ts'));
      copyFileSync(join(source, 'entries', `${name}.ts`), join(root, 'src/main.ts'));

      console.log(`Building V2 ${name}…`);
      await viteBuild({
        configFile: false,
        envDir: false,
        root,
        base: './',
        logLevel: 'warn',
        cacheDir: join(assembly, 'vite-cache'),
        build: {
          outDir: join(staging, 'built', name),
          emptyOutDir: true,
          chunkSizeWarningLimit: 1500,
        },
      });
    }

    // Keep previously published output intact if any assembly or bundle fails.
    mkdirSync(destination, { recursive: true });
    for (const name of names) {
      const target = join(destination, name);
      rmSync(target, { recursive: true, force: true });
      cpSync(join(staging, 'built', name), target, { recursive: true });
      console.log(`Built ${relative(process.cwd(), target)}/`);
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

const [, , output, only, study, ...extra] = process.argv;
if (!output || output.startsWith('-') || extra.length || (only !== undefined && (only !== '--only' || !study || !Object.hasOwn(studies, study)))) {
  console.error('Usage: node browser/scripts/build-v2-studies.mjs <site-output-directory> [--only <study>]');
  process.exitCode = 1;
} else {
  try {
    await build(resolve(output), study ? [study] : Object.keys(studies));
  } catch (error) {
    console.error(error.stderr?.toString().trim() || error.message);
    process.exitCode = 1;
  }
}
