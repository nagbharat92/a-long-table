import { expect, test } from '@playwright/test';
import { reliefMeshLayout, reliefMeshVertex } from '../../src/shape-study/relief-mesh';
import { DEFAULT_CLIFF_SETTINGS } from '../../src/texture-study/cliff-settings';
import { SEABED_PALETTE } from '../../src/texture-study/palettes';

test('Base Shapes opens with authored Lowlands relief and an independent water plane', async ({ page }) => {
  await page.goto('/#/base?seed=902479&cloudMotion=still&clouds=0&cloudReflections=0');
  const canvas = page.locator('canvas[data-coast="proposed"]');
  await expect(canvas).toHaveAttribute('data-projection', 'oblique');
  const waterPanel = page.locator('details').filter({ has: page.getByText('Water', { exact: true }) });
  const cloudsPanel = page.locator('details').filter({ has: page.getByText('Clouds', { exact: true }) });
  await expect(waterPanel.getByRole('slider', { name: 'Water height' })).toHaveValue('2.5');
  await expect(cloudsPanel.getByRole('checkbox')).toHaveCount(3);
  await expect(waterPanel.getByRole('checkbox')).toHaveCount(1);
  await expect(page.getByText('Base relief', { exact: true })).toBeVisible();
  await expect(page.getByText('Coast reference', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'New cove profile' })).toHaveCount(0);
  const read = () => canvas.evaluate((el: HTMLCanvasElement) => ({
    frame: el.toDataURL(), bakes: el.dataset.terrainBakes, triangles: Number(el.dataset.reliefTriangles),
  }));
  const wet = await read();
  expect(wet.triangles).toBeGreaterThan(0);

  const water = waterPanel.getByRole('checkbox', { name: 'Show water plane' });
  const reflections = cloudsPanel.getByRole('checkbox', { name: 'Cloud reflections' });
  await expect(reflections).toBeEnabled();
  await expect(water).toBeChecked();
  await water.press('Space');
  await expect(page).toHaveURL(/waterPlane=0/);
  const dry = await read();
  await expect(reflections).toBeDisabled();
  await expect(cloudsPanel.getByRole('checkbox', { name: 'Cloud shadows' })).toBeEnabled();
  expect(dry.frame === wet.frame).toBe(false);
  expect(dry.bakes).toBe(wet.bakes);
  expect(dry.triangles).toBe(wet.triangles);
  await water.press('Space');
  await expect(page).not.toHaveURL(/waterPlane=0/);
  await expect(reflections).toBeEnabled();
  expect((await read()).frame === wet.frame).toBe(true);
});

test('Base Shapes renders the Textures palette and cliff preset without material controls', async ({ page }) => {
  await page.goto('/#/base?seed=902479&seaFog=off&waterPlane=0&cloudMotion=still&clouds=0&cloudReflections=0');
  const canvas = page.locator('canvas[data-coast="proposed"]');
  await expect(canvas).toHaveAttribute('data-projection', 'oblique');
  const cliff = await canvas.evaluate((el: HTMLCanvasElement) => {
    const gl = el.getContext('webgl2')!;
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    const read = (name: string) => gl.getUniform(program, gl.getUniformLocation(program, name)!);
    return { enabled: read('rockMaterialEnabled'), seed: read('u_rock_patternSeed'), rim: read('u_rock_rimReach') };
  });
  expect(cliff).toEqual({ enabled: true, seed: DEFAULT_CLIFF_SETTINGS.patternSeed, rim: 0 });
  await expect(page.getByText('Seabed material', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Cliff material', { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Top-down' }).click();
  await expect(canvas).toHaveAttribute('data-projection', 'plan');
  const missing = await canvas.evaluate((el: HTMLCanvasElement, palette) => {
    const copy = document.createElement('canvas');
    copy.width = el.width;
    copy.height = el.height;
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(el, 0, 0);
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height);
    const unseen = new Set<number>(palette.map(color => Number.parseInt(color.slice(1), 16)));
    for (let i = 0; i < data.length && unseen.size; i += 4) {
      unseen.delete(data[i] * 65536 + data[i + 1] * 256 + data[i + 2]);
    }
    return [...unseen];
  }, SEABED_PALETTE);
  expect(missing).toEqual([]);
});

test('the sand edge and submerged cliff base do not show grass color', async ({ page }) => {
  await page.goto('/#/base?seed=902479&seaFog=off&waterPlane=0&cloudMotion=still&clouds=0&cloudReflections=0');
  const canvas = page.locator('canvas[data-coast="proposed"]');
  await expect(canvas).toHaveAttribute('data-projection', 'oblique');
  const { sand, rock, inland } = await canvas.evaluate((el: HTMLCanvasElement) => {
    const gl = el.getContext('webgl2')!;
    const pixel = ([x, y]: number[]) => {
      const rgba = new Uint8Array(4);
      gl.readPixels(x, el.height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      return [...rgba.subarray(0, 3)];
    };
    return {
      sand: [[491, 324], [570, 356], [814, 387]].map(pixel),
      rock: [[827, 436], [803, 451], [780, 460]].map(pixel),
      inland: pixel([505, 315]),
    };
  });
  for (const [red, green] of sand) expect(red).toBeGreaterThan(green + 5);
  for (const rgb of rock) expect(Math.max(...rgb) - Math.min(...rgb)).toBeLessThan(18);
  expect(inland[1]).toBeGreaterThan(inland[0] + 5);
});

test('a full surf cycle covers real sand, uncovers a wet trace, then dries', async ({ page }) => {
  await page.addInitScript(() => {
    const { shaderSource, getUniformLocation, uniform4f } = WebGL2RenderingContext.prototype;
    const phases = new WeakSet<WebGLUniformLocation>();
    WebGL2RenderingContext.prototype.getUniformLocation = function (program, name) {
      const location = getUniformLocation.call(this, program, name);
      if (location && name === 'surfTuning') phases.add(location);
      return location;
    };
    const testWindow = window as Window & { sampleSurf?: [number, number, number, number] };
    WebGL2RenderingContext.prototype.uniform4f = function (location, x, y, z, w) {
      const sample = location && phases.has(location) && testWindow.sampleSurf;
      if (sample) uniform4f.call(this, location, ...sample);
      else uniform4f.call(this, location, x, y, z, w);
    };
    WebGL2RenderingContext.prototype.shaderSource = function (shader, source) {
      if (source.includes('uniform bool surfEnabled;')) {
        source = source.replace('uniform bool surfEnabled;', 'uniform bool surfEnabled; uniform int probeSurf;')
          .replace('color = vec4(tone/255.0,1.0);', `
            color = vec4(tone/255.0,1.0);
            if (probeSurf == 1) color = vec4(submerged ? 0.0 : mix(0.125,1.0,sandSurface),cover,foam,1.0);
            if (probeSurf == 2) {
              vec2 at = (wavePoint.xy-minPoint)/grid-0.5;
              vec4 f = coastCorners(ivec2(floor(at)));
              bool land = coastValue(f,fract(at),flipDiagonal(f)) > 0.0;
              bool beyond = land && (beachSample(at+0.5).x < 0.84 || wavePoint.z < elevationAt(at+0.5));
              color = vec4(beyond ? max(cover,foam) : 0.0,0.0,0.0,1.0);
            }
            if (probeSurf == 3) {
              float phase = 0.31+0.03*floor(gl_FragCoord.x);
              float front = beachProfile(0.0,phase).z;
              float encoded = floor((front+7.0)*(65535.0/22.0)+0.5);
              color = vec4(floor(encoded/256.0)/255.0,mod(encoded,256.0)/255.0,0.0,1.0);
            }
            if (probeSurf == 4) {
              float age = 0.05*floor(gl_FragCoord.x)/8.0;
              float nearFoam = surfFoamAt(vec3(0.0,1.0,surfCycle(age,8.0)),1.0,0.2);
              float farFoam = surfFoamAt(vec3(0.0,1.0,surfCycle(age,24.0)),1.0,0.2);
              color = vec4(nearFoam,farFoam,0.0,1.0);
            }`);
      }
      shaderSource.call(this, shader, source);
    };
  });
  await page.goto('/#/base?seed=902479&seaFog=off&clouds=0&cloudReflections=0&waveMotion=still&islandReflection=0&waterRefraction=0');
  const canvas = page.locator('canvas[data-coast="proposed"]');
  await expect(canvas).toHaveAttribute('data-surf-bakes', '1');
  await expect.poll(async () => Number(await canvas.getAttribute('data-surf-launches'))).toBeGreaterThan(2);
  await expect.poll(async () => Number(await canvas.getAttribute('data-surf-triangles'))).toBeGreaterThan(0);
  const stats = await canvas.evaluate((el: HTMLCanvasElement) => {
    const gl = el.getContext('webgl2')!;
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const heightControl = document.querySelector<HTMLInputElement>('[aria-label="Water height"]')!;
    const testWindow = window as Window & { sampleSurf?: [number, number, number, number] };
    const refresh = (seconds: number, reach: number, height: number, foam = 1, wet = 1) => {
      testWindow.sampleSurf = [seconds, reach, foam, wet];
      heightControl.value = String(height);
      heightControl.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const draw = (output: Uint8Array, diagnostics = 0) => {
      gl.uniform1i(uniform('probeSurf'), diagnostics);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, el.width, el.height, gl.RGBA, gl.UNSIGNED_BYTE, output);
    };
    const base = new Uint8Array(el.width * el.height * 4), rgba = base.slice(), mask = base.slice();
    const sequence = new Uint8Array(el.width * el.height);
    const sample = (height: number, reach: number) => {
      refresh(0, reach, height);
      gl.uniform1i(uniform('surfEnabled'), 0);
      draw(base);
      let anyFoam = 0, mostCovered = 0, protectedChanged = 0, darkExposed = 0, crestWithoutSand = 0, escaped = 0;
      sequence.fill(0);
      for (let frame = 0; frame < (height === 2.5 && reach > 0 ? 21 : 4); frame++) {
        refresh(frame * 0.8, reach, height);
        draw(rgba);
        draw(mask, 1);
        let nowCovered = 0;
        for (let i = 0; i < rgba.length; i += 4) {
          const r = base[i], g = base[i + 1], b = base[i + 2];
          const change = Math.max(Math.abs(rgba[i] - r), Math.abs(rgba[i + 1] - g), Math.abs(rgba[i + 2] - b));
          const warmSand = r > g + 5 && g > b + 8;
          if (mask[i + 2] > 170 && Math.min(rgba[i], rgba[i + 1], rgba[i + 2]) > 195) anyFoam++;
          if (mask[i] < 16 && mask[i + 1] > 170) crestWithoutSand++;
          if (mask[i] === 32 && change > 1) protectedChanged++;
          if (mask[i] < 200 || !warmSand) continue;
          const j = i / 4;
          if (mask[i + 1] > 160 && change >= 12) {
            nowCovered++;
            if (sequence[j] < 1) sequence[j] = 1;
          } else if (mask[i + 1] < 5) {
            if (rgba[i] < r - 6 && rgba[i + 1] < g - 6 && rgba[i + 2] < b - 6) {
              darkExposed++;
              if (sequence[j] === 1) sequence[j] = 2;
            } else if (sequence[j] === 2 && change === 0) sequence[j] = 3;
          }
        }
        if (height === 2.5 && reach > 0 && frame % 2 === 0) {
          draw(mask, 2);
          for (let i = 0; i < mask.length; i += 4) if (mask[i] > 4) escaped++;
        }
        gl.uniform1i(uniform('probeSurf'), 0);
        mostCovered = Math.max(mostCovered, nowCovered);
      }
      return { anyFoam, mostCovered, protectedChanged, darkExposed, crestWithoutSand, escaped,
        complete: sequence.reduce((sum, stage) => sum + Number(stage === 3), 0) };
    };
    const tide = sample(2.5, 8);
    const noReach = sample(2.5, 0);
    const lower = sample(0, 8);
    const higher = sample(6, 8);
    refresh(0, 8, 2.5, 0, 0);
    draw(rgba);
    gl.uniform1i(uniform('surfEnabled'), 0);
    draw(base);
    const pixel = (buffer: Uint8Array, x: number, y: number) => {
      const start = 4 * ((el.height - 1 - y) * el.width + x);
      return buffer.subarray(start, start + 3);
    };
    let blueBand = 0, activeWater = 0;
    const deepWater = pixel(rgba, 120, 470).every((v, i) => v === pixel(base, 120, 470)[i]);
    for (let i = 0; i < base.length; i += 4) {
      if (base[i + 2] <= base[i + 1] || base[i + 1] <= base[i] + 15) continue;
      const delta = Math.max(Math.abs(rgba[i] - base[i]), Math.abs(rgba[i + 1] - base[i + 1]), Math.abs(rgba[i + 2] - base[i + 2]));
      if (delta > 2) activeWater++;
      if (rgba[i + 2] - rgba[i] - (base[i + 2] - base[i]) > 14) blueBand++;
    }
    refresh(0, 8, 2.5);
    delete testWindow.sampleSurf;
    draw(mask, 3);
    const turn = Array.from({ length: 7 }, (_, i) => (mask[4 * i] * 256 + mask[4 * i + 1]) * 22 / 65535 - 7);
    draw(mask, 4);
    const foamOnset = [0, 1].map(channel =>
      Array.from({ length: 80 }, (_, i) => mask[4 * i + channel]).findIndex(value => value >= 64) * 0.05);
    draw(rgba);
    return { tide, noReach, lower, higher, blueBand, activeWater, deepWater, turn, foamOnset, error: gl.getError() };
  });
  expect(stats.error).toBe(0);
  expect(stats.tide.mostCovered).toBeGreaterThan(300);
  expect(stats.tide.anyFoam).toBeGreaterThan(100);
  expect(stats.tide.complete).toBeGreaterThan(100);
  expect(stats.tide.protectedChanged).toBe(0);
  expect(stats.tide.escaped).toBe(0);
  expect(stats.noReach.mostCovered).toBe(0);
  expect(stats.noReach.darkExposed).toBe(0);
  expect(stats.lower.mostCovered).toBe(0);
  expect(stats.lower.crestWithoutSand).toBeGreaterThan(100);
  expect(stats.higher.darkExposed).toBe(0);
  expect(stats.deepWater).toBe(true);
  expect(stats.activeWater).toBeGreaterThan(300);
  expect(stats.blueBand).toBeLessThan(60);
  expect(stats.foamOnset[0]).toBeGreaterThan(0.3);
  expect(stats.foamOnset[1] - stats.foamOnset[0]).toBeGreaterThan(1.3);
  const [approach, braking, nearing, apex, leaving, draining, retreat] = stats.turn;
  expect(apex).toBeCloseTo(-7, 3);
  expect(nearing - apex).toBeGreaterThan(0.1);
  expect(braking - nearing).toBeGreaterThan(nearing - apex);
  expect(approach - braking).toBeGreaterThan(braking - nearing);
  expect(leaving - apex).toBeGreaterThan(0.1);
  expect(draining - leaving).toBeGreaterThan(leaving - apex);
  expect(retreat - draining).toBeGreaterThan(draining - leaving);
  await expect(canvas).toHaveAttribute('data-surf-bakes', '1');
});

test('Waves compare in place and pause independently of clouds', async ({ page }) => {
  await page.goto('/#/base?seed=902479&cloudMotion=still&islandReflection=0&waterRefraction=0');
  const canvas = page.locator('canvas[data-coast="proposed"][data-projection]');
  const show = page.getByRole('checkbox', { name: 'Show waves', exact: true });
  const animate = page.getByRole('checkbox', { name: 'Animate waves', exact: true });
  const cloudMotion = page.getByRole('checkbox', { name: 'Animate clouds', exact: true });
  const read = () => canvas.evaluate((el: HTMLCanvasElement) => {
    const gl = el.getContext('webgl2')!;
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    const uniform = (name: string) => gl.getUniform(program, gl.getUniformLocation(program, name)!);
    return { wave: uniform('surfTuning')[0], enabled: uniform('surfEnabled'), cloud: uniform('cloudSeconds'),
      coast: el.dataset.terrainBakes, surf: el.dataset.surfBakes, source: el.dataset.sourceUploads };
  });
  const frame = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const camera = () => page.evaluate(() => window.__pilot!.snapshot());
  await expect(canvas).toHaveAttribute('data-surf-bakes', '1');
  await expect(animate).not.toBeChecked();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await canvas.locator('..').press('d');
  const original = await read(), view = await camera(), rendered = await frame();
  await show.press('Space');
  await expect(page).toHaveURL(/[?&]waves=0(?:&|$)/);
  await expect(animate).toBeDisabled();
  const flat = await frame();
  expect(flat === rendered).toBe(false);
  await show.press('Space');
  expect((await frame()) === rendered).toBe(true);

  await animate.press('Space');
  await expect.poll(async () => (await read()).wave).toBeGreaterThan(0.15);
  expect((await read()).cloud).toBe(original.cloud);
  await animate.press('Space');
  await expect(page).toHaveURL(/waveMotion=still/);
  const phase = (await read()).wave;
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await cloudMotion.press('Space');
  await expect.poll(async () => (await read()).cloud).toBeGreaterThan(0);
  expect((await read()).wave).toBe(phase);
  await cloudMotion.press('Space');

  const reach = page.getByRole('slider', { name: 'Run-up reach', exact: true });
  const speed = page.getByRole('slider', { name: 'Speed', exact: true });
  const foam = page.getByRole('slider', { name: 'Foam strength', exact: true });
  const wet = page.getByRole('slider', { name: 'Wet sand strength', exact: true });
  await reach.fill('4.5');
  await speed.fill('125');
  await foam.fill('63');
  await wet.fill('80');
  await expect(page).toHaveURL(/waveReach=4\.5/);
  await expect(page).toHaveURL(/waveSpeed=125/);
  await expect(page).toHaveURL(/waveFoam=63/);
  await expect(page).toHaveURL(/waveWet=80/);
  expect(await camera()).toEqual(view);
  expect(await read()).toMatchObject({ wave: phase, coast: original.coast, surf: original.surf, source: original.source });

  const water = page.getByRole('checkbox', { name: 'Show water plane', exact: true });
  await water.press('Space');
  await expect(show).toBeDisabled();
  expect((await read()).enabled).toBe(false);
  await water.press('Space');
  const opacity = page.getByRole('slider', { name: 'Opacity (%)', exact: true });
  await opacity.fill('0');
  await expect(show).toBeDisabled();
  expect((await read()).enabled).toBe(false);
  await opacity.fill('36');
  await page.getByRole('button', { name: 'Top-down', exact: true }).click();
  await expect(show).toBeDisabled();
  expect((await read()).enabled).toBe(false);
  await page.getByRole('button', { name: 'Oblique', exact: true }).click();
  expect((await read()).wave).toBe(phase);

  await page.reload();
  await expect(reach).toHaveValue('4.5');
  await expect(animate).not.toBeChecked();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Reset waves', exact: true }).click();
  await expect(reach).toHaveValue('8');
  await expect(speed).toHaveValue('100');
  await expect(foam).toHaveValue('100');
  await expect(wet).toHaveValue('100');
  await expect(page).not.toHaveURL(/[?&]wave(Reach|Speed|Foam|Wet|Motion)=/);
  await expect(page.getByRole('slider', { name: 'Water height' })).toHaveValue('2.5');
  await page.setViewportSize({ width: 390, height: 844 });
  await reach.focus();
  await reach.press('ArrowLeft');
  await expect(reach).toHaveValue('7.5');
});

test('arc spacing moves the launch and the surf without moving the catch, camera or clock', async ({ page }) => {
  await page.goto('/#/base?seed=902479&waveMotion=still&cloudMotion=still');
  const canvas = page.locator('canvas[data-coast="proposed"]');
  const guides = page.getByRole('checkbox', { name: 'Show wave arcs' });
  const spacing = page.getByRole('slider', { name: 'Arc spacing' });
  const read = () => canvas.evaluate((el: HTMLCanvasElement) => {
    const gl = el.getContext('webgl2')!;
    const pass = gl.getParameter(gl.CURRENT_PROGRAM);
    const pixels = new Uint8Array(el.width * el.height * 4);
    gl.readPixels(0, 0, el.width, el.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const yellow: number[] = [], blue: number[] = [];
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === 255 && pixels[i + 1] === 212 && pixels[i + 2] === 51) yellow.push(i / 4);
      if (pixels[i] === 84 && pixels[i + 1] === 199 && pixels[i + 2] === 255) blue.push(i / 4);
    }
    return { yellow, blue, surf: el.dataset.surfBakes, terrain: el.dataset.terrainBakes,
      phase: gl.getUniform(pass, gl.getUniformLocation(pass, 'surfTuning')!)[0] };
  });
  await expect(canvas).toHaveAttribute('data-surf-bakes', '1');
  await expect(guides).not.toBeChecked();
  await expect(spacing).toBeEnabled();
  const camera = await page.evaluate(() => window.__pilot!.snapshot());
  const frame = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const off = await frame(), before = await read();
  expect(before.yellow).toHaveLength(0);
  expect(before.blue).toHaveLength(0);

  await guides.press('Space');
  await expect(spacing).toHaveValue('18');
  await expect(canvas).toHaveAttribute('data-guide-bakes', '1');
  const original = await read();
  expect(original.yellow.length).toBeGreaterThan(100);
  expect(original.blue.length).toBeGreaterThan(100);
  await spacing.fill('10.5');
  await expect(page).toHaveURL(/[?&]arcSpacing=10\.5(?:&|$)/);
  const closer = await read();
  expect(closer.yellow).toEqual(original.yellow);
  expect(closer.blue).not.toEqual(original.blue);
  expect(closer).toMatchObject({ surf: '2', terrain: before.terrain, phase: before.phase });
  await expect(canvas).toHaveAttribute('data-guide-bakes', '1');
  expect(await page.evaluate(() => window.__pilot!.snapshot())).toEqual(camera);
  await guides.press('Space');
  const updated = await frame();
  expect(updated).not.toBe(off);
  await spacing.fill('18');
  expect(await frame()).toBe(off);
  await spacing.fill('10.5');
  expect(await frame()).toBe(updated);
  await guides.press('Space');

  await page.getByRole('checkbox', { name: 'Show waves', exact: true }).press('Space');
  expect((await read()).yellow).toEqual(original.yellow);
  await page.getByRole('button', { name: 'Top-down', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-projection', 'plan');
  await expect(page.getByRole('checkbox', { name: 'Show waves', exact: true })).toBeDisabled();
  await expect(guides).toBeChecked();
  const plan = await read();
  expect(plan.yellow.length).toBeGreaterThan(100);
  expect(plan.blue.length).toBeGreaterThan(100);
  await page.getByRole('button', { name: 'Rotate island right', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-view', '1');
  expect((await read()).yellow).not.toEqual(plan.yellow);
  await expect(canvas).toHaveAttribute('data-guide-bakes', '1');
  await page.reload();
  await expect(guides).toBeChecked();
  await expect(spacing).toHaveValue('10.5');
  await page.setViewportSize({ width: 390, height: 844 });
  await spacing.press('ArrowRight');
  await expect(spacing).toHaveValue('11');
});

test('island reflection and reef refraction move independently without touching dry land', async ({ page }) => {
  await page.addInitScript(() => {
    const compile = WebGL2RenderingContext.prototype.shaderSource;
    WebGL2RenderingContext.prototype.shaderSource = function (shader, source) {
      if (source.includes('uniform vec3 waterOptics;')) {
        source = source.replace('uniform vec3 waterOptics;', 'uniform vec3 waterOptics; uniform bool opticsProbe;')
          .replace('color = vec4(tone/255.0,1.0);', `color = opticsProbe
            ? vec4(submerged ? 0.0 : 1.0,wallSurface ? 1.0 : 0.0,0.0,1.0)
            : vec4(tone/255.0,1.0);`);
      }
      compile.call(this, shader, source);
    };
  });
  await page.goto('/#/base?seed=902479&seaFog=off&clouds=0&cloudReflections=0&cloudMotion=still&waveMotion=still&waves=0');
  const canvas = page.locator('canvas[data-coast="proposed"]');
  await expect(canvas).toHaveAttribute('data-reflection-bakes', '1');
  const sample = await canvas.evaluate((el: HTMLCanvasElement) => {
    const gl = el.getContext('webgl2')!;
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    const control = gl.getUniformLocation(program, 'waterOptics')!;
    const probe = gl.getUniformLocation(program, 'opticsProbe')!;
    const read = () => {
      const pixels = new Uint8Array(el.width * el.height * 4);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, el.width, el.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    };
    const render = (reflection: number, refraction: number, time: number) => {
      gl.uniform3f(control, reflection, refraction, time);
      return read();
    };
    gl.uniform1i(probe, 1);
    const protectedPixels = read();
    gl.uniform1i(probe, 0);
    const flat = render(0, 0, 0);
    const mirror0 = render(0.85, 0, 0);
    const mirror1 = render(0.85, 0, 1.3);
    const reef0 = render(0, 0.7, 0);
    const reef1 = render(0, 0.7, 1.3);
    const distance = (a: Uint8Array, b: Uint8Array, i: number) =>
      Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i+1] - b[i+1]), Math.abs(a[i+2] - b[i+2]));
    let reflection = 0, refraction = 0, mirrorMotion = 0, reefMotion = 0, dry = 0, refractedWalls = 0;
    for (let i = 0; i < flat.length; i += 4) {
      const mirror = distance(flat, mirror0, i), reef = distance(flat, reef0, i);
      if (mirror > 12) reflection++;
      if (reef > 7) refraction++;
      if (distance(mirror0, mirror1, i) > 9) mirrorMotion++;
      if (distance(reef0, reef1, i) > 7) reefMotion++;
      if (protectedPixels[i] && (mirror || reef)) dry++;
      if (protectedPixels[i+1] && reef) refractedWalls++;
    }
    const openWater = (el.width*38+52)*4;
    const distant = distance(flat, mirror0, openWater) + distance(flat, reef0, openWater);
    const reset = render(0, 0, 0);
    const exactOff = reset.every((value, i) => value === flat[i]);
    render(0.85, 0.7, 0);
    return { reflection, refraction, mirrorMotion, reefMotion, dry, refractedWalls, distant, exactOff, error: gl.getError() };
  });
  expect(sample).toMatchObject({ dry: 0, refractedWalls: 0, distant: 0, exactOff: true, error: 0 });
  expect(sample.reflection).toBeGreaterThan(4000);
  expect(sample.refraction).toBeGreaterThan(3000);
  expect(sample.mirrorMotion).toBeGreaterThan(1400);
  expect(sample.reefMotion).toBeGreaterThan(2400);
  await expect(canvas).toHaveAttribute('data-reflection-bakes', '1');
});

test('refraction rejects exposed shelf samples even through a passing crest', async ({ page }) => {
  await page.addInitScript(() => {
    const { shaderSource, getUniformLocation, uniform4f } = WebGL2RenderingContext.prototype;
    const phases = new WeakSet<WebGLUniformLocation>();
    const fixture = window as Window & { sampleOpticsWave?: number };
    WebGL2RenderingContext.prototype.getUniformLocation = function (program, name) {
      const location = getUniformLocation.call(this, program, name);
      if (location && name === 'surfTuning') phases.add(location);
      return location;
    };
    WebGL2RenderingContext.prototype.uniform4f = function (location, x, y, z, w) {
      uniform4f.call(this, location, location && phases.has(location) ? fixture.sampleOpticsWave ?? x : x, y, z, w);
    };
    WebGL2RenderingContext.prototype.shaderSource = function (shader, source) {
      shaderSource.call(this, shader, source.replace('vec3 moved = seabedTone(level)-riser*seabedRiserShade;',
        'if (height >= beachWaterline+waterHeightOffset-0.015) return vec3(255.0,0.0,255.0);\n'
        + '  vec3 moved = seabedTone(level)-riser*seabedRiserShade;'));
    };
  });
  await page.goto('/#/base?seed=902479&seaFog=off&clouds=0&cloudReflections=0&waveMotion=still&waveFoam=0&waveWet=0'
    + '&islandReflection=0&waterRefraction=100&waterPlaneHeight=0');
  const canvas = page.locator('canvas[data-coast="proposed"]');
  await expect(canvas).toHaveAttribute('data-surf-bakes', '1');
  const stats = await canvas.evaluate((el: HTMLCanvasElement) => {
    const gl = el.getContext('webgl2')!;
    const height = document.querySelector<HTMLInputElement>('[aria-label="Water height"]')!;
    const fixture = window as Window & { sampleOpticsWave?: number };
    const data = new Uint8Array(el.width * el.height * 4);
    let leaked = 0;
    for (const phase of [0, 0.8, 1.6, 2.4, 3.2, 4, 4.8, 5.6, 6.4, 7.2]) {
      fixture.sampleOpticsWave = phase;
      height.dispatchEvent(new Event('input', { bubbles: true }));
      gl.readPixels(0, 0, el.width, el.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 170 && data[i+2] > 170 && data[i] - data[i+1] > 40) leaked++;
      }
    }
    return { leaked, error: gl.getError() };
  });
  expect(stats).toEqual({ leaked: 0, error: 0 });
});

test('the Water controls tune both optics in place and pause ripples even with surf hidden', async ({ page }) => {
  await page.goto('/#/base?seed=902479&seaFog=off&waves=0&clouds=0&cloudReflections=0&cloudMotion=still');
  const canvas = page.locator('canvas[data-coast="proposed"]');
  const reflection = page.getByRole('slider', { name: 'Island reflection', exact: true });
  const refraction = page.getByRole('slider', { name: 'Refraction', exact: true });
  const motion = page.getByRole('checkbox', { name: 'Animate waves', exact: true });
  const seabed = page.getByRole('checkbox', { name: 'Show seabed', exact: true });
  const water = page.getByRole('checkbox', { name: 'Show water plane', exact: true });
  const read = () => canvas.evaluate((el: HTMLCanvasElement) => {
    const gl = el.getContext('webgl2')!;
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    return {
      optics: [...gl.getUniform(program, gl.getUniformLocation(program, 'waterOptics')!)] as number[],
      terrain: el.dataset.terrainBakes, mirror: el.dataset.reflectionBakes,
    };
  });
  await expect(reflection).toHaveValue('85');
  await expect(refraction).toHaveValue('70');
  await expect(motion).not.toBeChecked();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const camera = await page.evaluate(() => window.__pilot!.snapshot());
  const initial = await read();
  await reflection.fill('61');
  await refraction.fill('43');
  await expect(page).toHaveURL(/[?&]islandReflection=61(?:&|$)/);
  await expect(page).toHaveURL(/[?&]waterRefraction=43(?:&|$)/);
  expect(await page.evaluate(() => window.__pilot!.snapshot())).toEqual(camera);
  expect(await read()).toMatchObject({ terrain: initial.terrain, mirror: initial.mirror });
  await motion.press('Space');
  await expect.poll(async () => (await read()).optics[2]).toBeGreaterThan(0.16);
  await motion.press('Space');
  const paused = (await read()).optics[2];
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  expect((await read()).optics[2]).toBe(paused);
  expect((await read()).mirror).toBe(initial.mirror);
  await page.getByRole('button', { name: 'Rotate island right', exact: true }).click();
  const turned = await read();
  expect(Number(turned.mirror)).toBe(Number(initial.mirror) + 1);
  expect(turned.terrain).toBe(initial.terrain);

  await seabed.uncheck();
  await expect(refraction).toBeDisabled();
  expect((await read()).optics[1]).toBe(0);
  await expect(reflection).toBeEnabled();
  await seabed.check();
  await water.uncheck();
  await expect(reflection).toBeDisabled();
  await expect(refraction).toBeDisabled();
  expect((await read()).optics.slice(0,2)).toEqual([0,0]);
  await water.check();
  await page.getByRole('button', { name: 'Top-down', exact: true }).click();
  await expect(reflection).toBeDisabled();
  await expect(refraction).toBeDisabled();
  await page.getByRole('button', { name: 'Oblique', exact: true }).click();
  await page.reload();
  await expect(reflection).toHaveValue('61');
  await expect(refraction).toHaveValue('43');
  await expect(motion).not.toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  await reflection.press('ArrowLeft');
  await expect(reflection).toHaveValue('60');
});

test('sea fog frames the islands without tinting their shore or locking to the viewport', async ({ page }) => {
  const scene = '/#/base?seed=902479&cloudMotion=still&clouds=0&cloudReflections=0';
  const snapshot = (target: typeof page) => target.locator('canvas[data-coast="proposed"][data-projection]').evaluate((el: HTMLCanvasElement) => {
    const gl = el.getContext('webgl2')!;
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    const uniform = gl.getUniformLocation(program, 'fogView');
    const [ox, oy, , stride] = uniform ? gl.getUniform(program, uniform) : [0, 0, 0, 1];
    const pixel = (x: number, y: number) => {
      const at = new Uint8Array(4);
      gl.readPixels(x, el.height - y - 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, at);
      return Array.from(at.slice(0, 3));
    };
    const point = (x: number, y: number) => pixel(Math.floor((x - ox) / stride), Math.floor((y - oy) / stride));
    const frame = el.parentElement!.getBoundingClientRect(), drawn = el.getBoundingClientRect();
    return {
      fog: Boolean(uniform), x: ox, y: oy, bakes: el.dataset.terrainBakes,
      coversFrame: drawn.left <= frame.left + 0.5 && drawn.top <= frame.top + 0.5
        && drawn.right >= frame.right - 0.5 && drawn.bottom >= frame.bottom - 0.5,
      corner: pixel(4, 4), offshore: point(500, 30),
      protectedShore: [[450, 322], [488, 348], [693, 417], [778, 453]].map(([x, y]) => point(x, y)),
    };
  });
  const reference = await page.context().newPage();
  try {
    await reference.goto(`${scene}&seaFog=off`);
    const clear = await snapshot(reference);
    expect(clear.fog).toBe(false);
    await page.goto(`${scene}&seaFog=1`);
    const fog = await snapshot(page);
    expect(fog.fog).toBe(true);
    expect(fog.coversFrame).toBe(true);
    expect(fog.corner[0]).toBeGreaterThan(clear.corner[0] + 40);
    expect(fog.protectedShore).toEqual(clear.protectedShore);
    await expect(page.getByRole('slider', { name: 'Water height' })).toHaveValue('2.5');

    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    const zoomed = await snapshot(page);
    const viewport = page.locator('.landform-canvas-frame:has(> canvas[data-coast="proposed"])');
    await viewport.press('d');
    const panned = await snapshot(page);
    expect(panned.x).not.toBe(zoomed.x);
    expect(panned.coversFrame).toBe(true);
    expect(panned.offshore).toEqual(zoomed.offshore);
    expect(panned.bakes).toBe(fog.bakes);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => (await snapshot(page)).coversFrame).toBe(true);
  } finally { await reference.close(); }
});

test('the fog sidebar tunes and compares the same scene without reloading or rebaking', async ({ page }) => {
  await page.goto('/#/base?seed=902479&cloudMotion=still&clouds=0&cloudReflections=0');
  const canvas = page.locator('canvas[data-coast="proposed"]');
  const modes = page.getByRole('group', { name: 'Fog view' });
  const off = modes.getByRole('button', { name: 'Off', exact: true });
  const reference = modes.getByRole('button', { name: 'Pass 1', exact: true });
  const custom = modes.getByRole('button', { name: 'Custom', exact: true });
  const fields = ['Haze strength', 'Clear-water reach', 'Low mist strength']
    .map(name => page.getByRole('slider', { name, exact: true }));
  const image = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());

  await expect(custom).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas).toHaveAttribute('data-sea-fog-pass', '2');
  for (const [index, field] of fields.entries()) await expect(field).toHaveValue(['40', '88', '22'][index]);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByRole('button', { name: 'Rotate island right', exact: true }).click();
  await canvas.locator('..').press('d');
  const snapshot = () => page.evaluate(() => window.__pilot!.snapshot());
  const original = await snapshot();
  const bakes = await canvas.getAttribute('data-terrain-bakes');
  await reference.press('Space');
  await expect(canvas).toHaveAttribute('data-sea-fog-pass', '1');
  await expect(fields[0]).toBeDisabled();
  const referenceImage = await image();
  await custom.click();
  await expect(canvas).toHaveAttribute('data-sea-fog-pass', '2');
  for (const [index, field] of fields.entries()) {
    await expect(field).toBeEnabled();
    const before = await image();
    await field.fill(String(71 + index));
    expect((await image()) === before).toBe(false);
  }
  const tunedImage = await image();
  await reference.click();
  await expect(reference).toHaveAttribute('aria-pressed', 'true');
  expect((await image()) === referenceImage).toBe(true);
  await off.click();
  await expect(canvas).toHaveAttribute('data-sea-fog-pass', '0');
  await expect(page).toHaveURL(/[?&]seaFog=off(?:&|$)/);
  await custom.click();
  expect((await image()) === tunedImage).toBe(true);
  expect(await snapshot()).toEqual(original);
  expect(await canvas.getAttribute('data-terrain-bakes')).toBe(bakes);
  await expect(page.getByRole('slider', { name: 'Water height' })).toHaveValue('2.5');

  await page.reload();
  await expect(custom).toHaveAttribute('aria-pressed', 'true');
  for (const [index, field] of fields.entries()) await expect(field).toHaveValue(String(71 + index));
});

test('layered sea fog clips both height bands at the visible surface', async ({ page }) => {
  await page.goto('/#/base?seed=902479&seaFog=2&cloudMotion=still&clouds=0&cloudReflections=0');
  const canvas = page.locator('canvas[data-coast="proposed"]');
  await expect(canvas).toHaveAttribute('data-sea-fog-pass', '2');
  const rows = await canvas.evaluate((el: HTMLCanvasElement) => {
    const scene = el.getContext('webgl2')!;
    const shaders = scene.getAttachedShaders(scene.getParameter(scene.CURRENT_PROGRAM))!;
    const shaderSource = (type: number) => scene.getShaderSource(
      shaders.find(shader => scene.getShaderParameter(shader, scene.SHADER_TYPE) === type)!,
    )!;
    const probe = document.createElement('canvas');
    probe.width = 6;
    probe.height = 24;
    const gl = probe.getContext('webgl2')!;
    const program = gl.createProgram()!;
    const fragment = shaderSource(scene.FRAGMENT_SHADER);
    const sources = [
      [gl.VERTEX_SHADER, shaderSource(scene.VERTEX_SHADER)],
      [gl.FRAGMENT_SHADER, fragment.slice(0, fragment.lastIndexOf('void main()')) + `
        void main() {
          const float caps[6] = float[6](0.0,3.0,6.75,16.0,31.0,44.0);
          float hit = caps[int(gl_FragCoord.x)];
          float angle = gl_FragCoord.y*6.2831853/24.0;
          vec2 atSea = 96.0*vec2(cos(angle),sin(angle));
          vec2 up = vec2(1.0,-1.0);
          float low = fogBandDepth(atSea,up,hit,vec2(0.25,6.75),false);
          float high = fogBandDepth(atSea,up,hit,vec2(16.0,44.0),true);
          color = vec4(1.0-exp(-low),1.0-exp(-high),0.0,1.0);
        }`],
    ] as const;
    for (const [type, source] of sources) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Fog probe failed to compile');
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Fog probe failed to link');
    gl.useProgram(program);
    gl.viewport(0, 0, probe.width, probe.height);
    gl.uniform4f(gl.getUniformLocation(program, 'fogGroup'), 0, 0, 64, 64);
    gl.uniform1ui(gl.getUniformLocation(program, 'fogSeed'), 902479);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const bytes = new Uint8Array(probe.width * probe.height * 4);
    gl.readPixels(0, 0, probe.width, probe.height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    const error = gl.getError();
    if (error !== gl.NO_ERROR) throw new Error(`Fog probe WebGL error ${error}`);
    gl.deleteProgram(program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return Array.from({ length: probe.height }, (_, y) =>
      Array.from({ length: probe.width }, (_, x) => {
        const i = (y * probe.width + x) * 4;
        return [bytes[i], bytes[i + 1]];
      }));
  });
  expect(rows.some(([sea, low]) => sea[0] > low[0] && low[0] > 0)).toBe(true);
  expect(rows.some(([, , , a, b]) => a[1] > b[1] && b[1] > 0)).toBe(true);
  for (const row of rows) {
    expect(row[2][0]).toBe(0);
    expect(row[3][1]).toBe(row[0][1]);
    expect(row[5]).toEqual([0, 0]);
    for (let i = 1; i < row.length; i++) {
      for (let band = 0; band < 2; band++) expect(row[i][band]).toBeLessThanOrEqual(row[i - 1][band]);
    }
  }
});

test('Custom fog receives soft cloud shadows even with the water and reflections off', async ({ page }) => {
  await page.goto('/#/base?seed=902479&seaFog=custom&waterPlane=0&coastSeabed=0&clouds=0&cloudReflections=0&cloudMotion=still');
  const canvas = page.locator('canvas[data-coast="proposed"]');
  const shadows = page.getByRole('checkbox', { name: 'Cloud shadows', exact: true });
  await expect(canvas).toHaveAttribute('data-sea-fog-pass', '2');
  const offshore = await canvas.evaluateHandle((el: HTMLCanvasElement) => {
    const gl = el.getContext('webgl2')!;
    const { width, height } = el;
    const rows = Math.floor(height / 6);
    const stride = width * rows * 4;
    const read = () => {
      const pixels = new Uint8Array(stride * 2);
      gl.readPixels(0, 0, width, rows, gl.RGBA, gl.UNSIGNED_BYTE, pixels.subarray(0, stride));
      gl.readPixels(0, height - rows, width, rows, gl.RGBA, gl.UNSIGNED_BYTE, pixels.subarray(stride));
      return pixels;
    };
    const lit = read();
    return {
      brightness: () => read().reduce((sum, value) => sum + value, 0),
      shadow() {
        const shade = read();
        const loss = (i: number) => lit[4 * i + 1] - shade[4 * i + 1];
        let darkening = 0, strongestEdge = 0;
        // Isolate the lighting change from the fog's own pixel texture.
        for (let y = 0; y < 2 * rows; y++) for (let x = 0; x < width; x++) {
          const i = y * width + x;
          const value = loss(i);
          darkening += value;
          if (x > 0) strongestEdge = Math.max(strongestEdge, Math.abs(value - loss(i - 1)));
          if (y % rows > 0) strongestEdge = Math.max(strongestEdge, Math.abs(value - loss(i - width)));
        }
        return { darkening, strongestEdge };
      },
    };
  });
  await shadows.press('Space');
  await expect(shadows).toBeChecked();
  const { darkening, strongestEdge } = await offshore.evaluate(probe => probe.shadow());
  expect(darkening).toBeGreaterThan(0);
  expect(strongestEdge).toBeLessThanOrEqual(3);

  await page.getByRole('group', { name: 'Fog view' }).getByRole('button', { name: 'Pass 1', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-sea-fog-pass', '1');
  const reference = await offshore.evaluate(probe => probe.brightness());
  await shadows.press('Space');
  await expect(shadows).not.toBeChecked();
  expect(await offshore.evaluate(probe => probe.brightness())).toBe(reference);
  await offshore.dispose();
});

test('water height changes shoreline coverage without rebuilding Base Shapes terrain', async ({ page }) => {
  await page.goto('/#/base?seed=902479&seaFog=off&waterPlaneOpacity=100&cloudMotion=still&clouds=0&cloudReflections=0&islandReflection=0&waterRefraction=0');
  const canvas = page.locator('canvas[data-coast="proposed"]');
  await expect(canvas).toHaveAttribute('data-projection', 'oblique');
  const read = () => canvas.evaluate((el: HTMLCanvasElement) => {
    const copy = document.createElement('canvas');
    copy.width = el.width;
    copy.height = el.height;
    const context = copy.getContext('2d')!;
    context.drawImage(el, 0, 0);
    const { data } = context.getImageData(0, 0, copy.width, copy.height);
    let covered = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 71 && data[i + 1] === 141 && data[i + 2] === 164) covered++;
    }
    return { covered, bakes: el.dataset.terrainBakes };
  });
  const height = page.getByRole('slider', { name: 'Water height' });
  await expect(height).toHaveValue('2.5');
  const original = await read();
  await height.press('Home');
  await expect(page).toHaveURL(/waterPlaneHeight=-3/);
  const lowered = await read();
  await height.press('End');
  await expect(page).toHaveURL(/waterPlaneHeight=6/);
  const raised = await read();
  expect(lowered.covered).toBeLessThan(original.covered);
  expect(raised.covered).toBeGreaterThan(original.covered);
  expect(lowered.bakes).toBe(original.bakes);
  expect(raised.bakes).toBe(original.bakes);

  await height.fill('2.5');
  await expect(page).not.toHaveURL(/waterPlaneHeight=/);
  expect(await read()).toEqual(original);
  await height.fill('0');
  await expect(page).toHaveURL(/waterPlaneHeight=0(?:&|$)/);
  await page.reload();
  await expect(height).toHaveValue('0');
  await page.getByRole('checkbox', { name: 'Show water plane' }).uncheck();
  await expect(height).toBeDisabled();
});

test('adopts the UI kit on Base Shapes without changing the other Shapes skin', async ({ page }) => {
  await page.goto('/#/base?seed=236098&coastSun=0');
  await expect(page.locator('.pilot.alt-base')).toHaveAttribute('data-ready', 'true');
  const panel = page.getByRole('complementary', { name: 'Study controls' });
  await expect(panel).toHaveClass(/pixel-frame/);
  const sun = panel.getByRole('checkbox', { name: 'Sun lighting' });
  await panel.getByText('Sun', { exact: true }).click();
  const direction = panel.getByRole('slider', { name: 'Sun direction' });
  await expect(direction).toBeDisabled();
  await sun.press('Space');
  await expect(sun).toBeChecked();
  await expect(direction).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Fit', exact: true })).toHaveClass(/\bkey\b/);

  const started = await panel.locator('.study-seed-form').evaluate(form => new Promise(resolve => {
    const cell = document.querySelector('.study-cell')!;
    const overlay = cell.querySelector<HTMLElement>('.study-loading')!;
    const observer = new MutationObserver(() => {
      if (overlay.dataset.state !== 'loading') return;
      observer.disconnect();
      clearTimeout(timeout);
      resolve(cell.getAttribute('aria-busy') === 'true'
        && !overlay.hidden
        && overlay.querySelector<HTMLElement>('.ui-loader')?.hidden === false
        && form.querySelector('button')?.disabled === true);
    });
    const timeout = setTimeout(() => { observer.disconnect(); resolve(false); }, 3_000);
    observer.observe(overlay, { attributes: true, attributeFilter: ['data-state'] });
    form.querySelector('button')!.click();
  }));
  expect(started).toBe(true);
  await expect(page.locator('.study-cell').first().locator('.study-loading')).toBeHidden();
  await expect(panel.locator('.study-seed-form button')).toBeEnabled();

  await page.goto('/#/uplands?seed=236098');
  await expect(page.locator('.pilot')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.pilot')).not.toHaveClass(/alt-base/);
  await expect(page.locator('.study-cell').first().locator('.study-spinner')).toHaveCount(1);
});

test('keeps the seed field and action the same size', async ({ page }) => {
  await page.goto('/#/base?seed=784073');
  const form = page.locator('.study-seed-form');
  const seed = form.getByRole('textbox', { name: 'Seed', exact: true });
  const action = form.getByRole('button');
  const dimensions = () => form.evaluate(element => {
    const seedBounds = element.querySelector('input')!.getBoundingClientRect();
    const actionBounds = element.querySelector('button')!.getBoundingClientRect();
    return {
      width: seedBounds.width - actionBounds.width,
      height: seedBounds.height - actionBounds.height,
      top: seedBounds.top - actionBounds.top,
      gap: actionBounds.left - seedBounds.right,
    };
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 960 });
    await seed.fill('784073');
    await expect(action).toHaveText('Random');
    expect(await dimensions()).toEqual({ width: 0, height: 0, top: 0, gap: 8 });
    await seed.fill('123456');
    await expect(action).toHaveText('Generate');
    expect(await dimensions()).toEqual({ width: 0, height: 0, top: 0, gap: 8 });
  }
});

test('generates a typed seed in the first island or random seeds in the visible layout', async ({ page }) => {
  await page.goto('/#/base?seed=902479');
  const form = page.locator('.study-seed-form');
  const seed = form.getByRole('textbox');
  const generate = form.getByRole('button');
  const labels = page.locator('.view-hud-seed:visible');
  await expect(generate).toBeEnabled();
  await expect(seed).toHaveValue('902479');
  await expect(generate).toHaveText('Random');
  await expect(labels).toHaveCount(0);
  await seed.fill('1e3');
  await generate.click();
  expect(await seed.evaluate(input => (input as HTMLInputElement).validity.valid)).toBe(false);
  await expect(page).toHaveURL(/[?&]seed=902479(?:&|$)/);
  await seed.fill('0');
  await expect(generate).toHaveText('Generate');
  await seed.press('Enter');
  await expect(page).toHaveURL(/[?&]seed=0(?:&|$)/);
  await expect(seed).toHaveValue('0');
  await page.getByRole('button', { name: 'Four islands', exact: true }).click();
  await expect(generate).toBeEnabled();
  await expect(labels).toHaveCount(3);
  const peers = await labels.allTextContents();
  await seed.fill('902486');
  await generate.click();
  await expect(page).toHaveURL(/[?&]seed=902486(?:&|$)/);
  await expect(seed).toHaveValue('902486');
  await expect(labels).toHaveText(peers);
  await expect(generate).toHaveText('Random');
  await generate.click();
  await expect(generate).toBeEnabled();
  const random = [`Seed ${await seed.inputValue()}`, ...await labels.allTextContents()];
  expect(new Set(random).size).toBe(4);
  expect(random).not.toContain('Seed 902486');
});

test('compares both base coastlines at the same scale in plan and oblique views', async ({ page }) => {
  await page.goto('/#/base?seed=236098');
  const current = page.locator('canvas[data-coast="current"]');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  await expect(proposed).toBeVisible();
  const split = page.getByRole('button', { name: 'Split view' });
  await expect(split).toHaveAttribute('aria-pressed', 'false');
  await expect(current).toBeHidden();
  const fullWidth = (await proposed.boundingBox())!.width;
  await split.click();
  await expect(current).toBeVisible();
  expect((await proposed.boundingBox())!.width).toBeLessThan(fullWidth);
  await expect(current).toHaveAttribute('data-presentation', 'webgl2');
  await expect(proposed).toHaveAttribute('data-presentation', 'webgl2');
  await expect(proposed).toHaveAttribute('data-inlets', '1');
  await expect(proposed).toHaveAttribute('data-coast-character', 'carved-bay');
  for (const [view, name] of [['plan', 'Top-down'], ['oblique', 'Oblique']]) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(current).toHaveAttribute('data-projection', view);
    await expect(proposed).toHaveAttribute('data-projection', view);
    const images = await page.locator('canvas[data-coast]').evaluateAll(nodes => nodes.map(element => {
      const canvas = element as HTMLCanvasElement;
      return { width: canvas.width, height: canvas.height, scale: canvas.style.width, image: canvas.toDataURL() };
    }));
    expect(images[0]).toMatchObject({ width: images[1].width, height: images[1].height, scale: images[1].scale });
    expect(images[0].image).not.toEqual(images[1].image);
  }
  await page.reload();
  await expect(proposed).toHaveAttribute('data-projection', 'oblique');
  await expect(split).toHaveAttribute('aria-pressed', 'true');
  await split.click();
  await expect(current).toBeHidden();
  await expect(proposed).toHaveAttribute('data-projection', 'oblique');
});

test('Random respects the Winding channel checkbox and island eligibility', async ({ page }) => {
  await page.addInitScript(() => {
    const seeds = [381452, 270813, 381452, 270813, 381452];
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = array => {
      if (seeds.length && array instanceof Uint32Array && array.length === 1) {
        array[0] = seeds.shift()!;
        return array;
      }
      return random(array);
    };
  });
  await page.goto('/#/base?seed=381454');
  const form = page.locator('.study-seed-form');
  const random = form.getByRole('button', { name: 'Generate random island', exact: true });
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const winding = page.getByRole('checkbox', { name: 'Winding channel', exact: true });
  await expect(proposed).toHaveAttribute('data-coast-strait', 'off');
  await expect(winding).toBeDisabled();
  await expect(winding).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Highlight beaches', exact: true })).toBeEnabled();
  await page.getByText('Winding channel', { exact: true }).click({ force: true });
  await expect(winding).toBeChecked();
  await expect(page).not.toHaveURL(/[?&]coastStrait=/);
  for (const [seed, state] of [[381452, 'on'], [270813, 'off'], [381452, 'on']] as const) {
    await random.click();
    await expect(form.getByRole('textbox')).toHaveValue(String(seed));
    await expect(proposed).toHaveAttribute('data-coast-strait', state);
    await expect(page).toHaveURL(new RegExp(`[?&]seed=${seed}(?:&|$)`));
    if (state === 'on') await expect(winding).toBeEnabled();
    else await expect(winding).toBeDisabled();
  }
  await winding.uncheck();
  for (const seed of [270813, 381452]) {
    await random.click();
    await expect(form.getByRole('textbox')).toHaveValue(String(seed));
    await expect(proposed).toHaveAttribute('data-coast-strait', 'off');
    await expect(winding).not.toBeChecked();
    await expect(page).toHaveURL(/[?&]coastStrait=0(?:&|$)/);
    if (seed === 381452) await expect(winding).toBeEnabled();
    else await expect(winding).toBeDisabled();
  }
  await page.reload();
  await expect(winding).not.toBeChecked();
  await expect(proposed).toHaveAttribute('data-coast-strait', 'off');
  await winding.check();
  await expect(proposed).toHaveAttribute('data-coast-strait', 'on');
});

test('opens a winding channel only on a suitable neck and uses the existing coastline and relief controls', async ({ page }) => {
  await page.goto('/#/base?seed=381452&coastSplit=1&shoreColors=0&erosionChannel=0&coastStrait=cliff&coastRelief=0&view=2');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const original = page.locator('canvas[data-coast="current"]');
  const height = page.getByRole('slider', { name: 'Relief height' });
  const pixels = (canvas: typeof proposed) => canvas.evaluate(node => (node as HTMLCanvasElement).toDataURL());
  await expect(proposed).toHaveAttribute('data-coast-strait', 'on');
  await expect(page).not.toHaveURL(/[?&]coastStrait=/);
  await expect(proposed).toHaveAttribute('data-inlets', '0');
  await expect(proposed).toHaveAttribute('data-coast-character', 'neck');
  const baselinePlan = await pixels(original);
  const plan = await pixels(proposed);
  const landAreas = (canvas: typeof proposed) => canvas.evaluate(node => {
    const canvas = node as HTMLCanvasElement;
    const ctx = canvas.getContext('webgl2')!;
    const rgba = new Uint8Array(canvas.width * canvas.height * 4);
    ctx.readPixels(0, 0, canvas.width, canvas.height, ctx.RGBA, ctx.UNSIGNED_BYTE, rgba);
    const solid = Uint8Array.from({ length: rgba.length / 4 }, (_, i) => Number(rgba[i * 4] > 0));
    const areas: number[] = [];
    for (let i = 0; i < solid.length; i++) {
      if (!solid[i]) continue;
      const region = [i];
      solid[i] = 0;
      for (let j = 0; j < region.length; j++) {
        const k = region[j], x = k % canvas.width;
        const next = [k - canvas.width, k + canvas.width, x > 0 ? k - 1 : -1, x < canvas.width - 1 ? k + 1 : -1];
        for (const n of next) if (solid[n]) { region.push(n); solid[n] = 0; }
      }
      if (region.length > 16) areas.push(region.length);
    }
    return areas.sort((a, b) => b - a);
  });
  expect(await landAreas(original)).toHaveLength(1);
  const areas = await landAreas(proposed);
  expect(areas).toHaveLength(2);
  expect(areas[1] / areas[0]).toBeGreaterThan(0.13);
  expect(areas[1] / areas[0]).toBeLessThan(0.8);
  const winding = page.getByRole('checkbox', { name: 'Winding channel', exact: true });
  await winding.uncheck();
  expect(await landAreas(proposed)).toHaveLength(1);
  expect(await pixels(original)).toBe(baselinePlan);
  await winding.check();
  expect(await pixels(proposed)).toBe(plan);
  await page.getByText('Coastline shape', { exact: true }).click();
  const noise = page.getByRole('slider', { name: 'Noise seed' });
  await noise.fill('117');
  await expect(page).toHaveURL(/[?&]coastNoise=117(?:&|$)/);
  expect(await pixels(proposed)).not.toBe(plan);
  expect(await pixels(original)).toBe(baselinePlan);
  const channelFootprint = await landAreas(proposed);
  await page.getByRole('button', { name: 'Oblique', exact: true }).click();
  await expect(proposed).toHaveAttribute('data-projection', 'oblique');
  await expect(height).toHaveAttribute('aria-valuetext', 'Off');
  const flat = await pixels(proposed);
  const unexpectedShading = await proposed.evaluate(node => {
    const canvas = node as HTMLCanvasElement;
    const ctx = canvas.getContext('webgl2')!;
    const rgba = new Uint8Array(canvas.width * canvas.height * 4);
    ctx.readPixels(0, 0, canvas.width, canvas.height, ctx.RGBA, ctx.UNSIGNED_BYTE, rgba);
    // At zero relief the top is one flat tone and the foundation sides are grayscale.
    for (let i = 0; i < rgba.length; i += 4) {
      const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
      if (!(r === g && (r === b || (r === 208 && b === 204)))) return true;
    }
    return false;
  });
  expect(unexpectedShading).toBe(false);
  await height.fill('8');
  await expect(page).toHaveURL(/[?&]coastRelief=8(?:&|$)/);
  const raised = await pixels(proposed);
  expect(raised).not.toBe(flat);
  await page.getByRole('button', { name: 'Top-down', exact: true }).click();
  await expect(proposed).toHaveAttribute('data-projection', 'plan');
  expect(await landAreas(proposed)).toEqual(channelFootprint);
  await page.getByRole('button', { name: 'Oblique', exact: true }).click();
  await expect(proposed).toHaveAttribute('data-projection', 'oblique');
  await winding.uncheck();
  await expect(proposed).toHaveAttribute('data-coast-strait', 'off');
  await winding.check();
  await expect(proposed).toHaveAttribute('data-coast-strait', 'on');
  expect(await pixels(proposed)).toBe(raised);
  await page.getByRole('slider', { name: 'Height noise scale' }).fill('100');
  await expect(page).toHaveURL(/[?&]heightNoiseScale=100(?:&|$)/);
  expect(await pixels(proposed)).not.toBe(raised);
  await height.fill('0');
  await expect(page).toHaveURL(/[?&]coastRelief=0(?:&|$)/);
  expect(await pixels(proposed)).toBe(flat);
  await page.reload();
  await expect(proposed).toHaveAttribute('data-coast-strait', 'on');
});

test('changing the winding channel reuses the original relief and beach grading', async ({ page }) => {
  await page.addInitScript(() => {
    const glPrototype = WebGL2RenderingContext.prototype;
    const draw = glPrototype.drawArrays;
    glPrototype.drawArrays = function (this: WebGL2RenderingContext, ...args: Parameters<typeof draw>) {
      draw.apply(this, args);
      if (!(this.canvas instanceof HTMLCanvasElement)) return;
      const program: WebGLProgram | null = this.getParameter(this.CURRENT_PROGRAM);
      if (!program || !this.getUniformLocation(program, 'lowShore')) return;
      this.canvas.dataset.reliefBakes = String(Number(this.canvas.dataset.reliefBakes ?? 0) + 1);
      this.canvas.dataset.reliefUsesStrait = String(Boolean(this.getUniformLocation(program, 'straitShape')));
    };
  });
  await page.goto('/#/base?seed=381452&view=2&coastView=oblique&coastRelief=12&coastStrait=0&erosionChannel=0&shoreColors=1');
  const proposal = page.locator('canvas[data-coast="proposed"]');
  await expect(proposal).toHaveAttribute('data-coast-strait', 'off');
  await expect(proposal).toHaveAttribute('data-relief-bakes', '1');
  await page.getByRole('checkbox', { name: 'Winding channel', exact: true }).check();
  await expect(proposal).toHaveAttribute('data-coast-strait', 'on');
  await expect(proposal).toHaveAttribute('data-relief-bakes', '1');
  await expect(proposal).toHaveAttribute('data-relief-uses-strait', 'false');
  await page.getByRole('slider', { name: 'Height noise scale' }).fill('100');
  await expect(proposal).toHaveAttribute('data-relief-bakes', '2');
});

test('evaluates winding channels per island without requiring the neck label', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/#/base?seed=381454&studyView=grid&studySeeds=381454,381453,381452,270813&shoreColors=0&erosionChannel=0');
  const controls = page.locator('.base-coast-view-tools');
  await expect(controls.getByRole('checkbox')).toHaveCount(4);
  const winding = controls.getByRole('checkbox', { name: 'Winding channel', exact: true });
  const islands = page.locator('canvas[data-coast="proposed"]');
  await expect(islands).toHaveCount(4);
  await expect(islands.nth(1)).toHaveAttribute('data-coast-character', 'carved-bay');
  await expect(winding).toBeEnabled();
  await winding.focus();
  await expect(winding).toBeFocused();
  await winding.press('Space');
  await expect(winding).not.toBeChecked();
  for (const island of await islands.all()) await expect(island).toHaveAttribute('data-coast-strait', 'off');
  await winding.press('Space');
  await expect(winding).toBeChecked();
  for (const [index, state] of ['off', 'on', 'on', 'off'].entries()) {
    await expect(islands.nth(index)).toHaveAttribute('data-coast-strait', state);
  }
  await page.getByRole('button', { name: 'One island', exact: true }).click();
  await expect(winding).toBeDisabled();
  await expect(winding).toBeChecked();
  await page.getByRole('button', { name: 'Four islands', exact: true }).click();
  await expect(winding).toBeEnabled();
});

test('disables the shared checkbox when all four islands are ineligible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/#/base?seed=381454&studyView=grid&studySeeds=381454,270813,270813,270813');
  const winding = page.getByRole('checkbox', { name: 'Winding channel', exact: true });
  const islands = page.locator('canvas[data-coast="proposed"]');
  const seed = page.getByRole('textbox', { name: 'Seed (first island)', exact: true });
  await expect(seed).toBeEnabled({ timeout: 90000 });
  await expect(islands).toHaveCount(4);
  for (const island of await islands.all()) await expect(island).toHaveAttribute('data-coast-strait', 'off');
  await expect(winding).toBeDisabled();
  await seed.fill('381452');
  await page.getByRole('button', { name: 'Generate from seed', exact: true }).click();
  await expect(winding).toBeEnabled();
  await expect(islands.first()).toHaveAttribute('data-coast-strait', 'on');
});

test('keeps winding channels out of the side panel preview', async ({ page }) => {
  await page.goto('/#/ui?component=side-panel&seed=381452&coastStrait=1');
  await expect(page.getByRole('checkbox', { name: 'Winding channel', exact: true })).toHaveCount(0);
  await expect(page.locator('canvas[data-coast="proposed"]')).toHaveAttribute('data-coast-strait', 'off');
});

test('animates the same quarter turn in both panes against a black viewport', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/#/base?seed=270813&coastView=oblique&coastSplit=1');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  await expect(proposed).toHaveAttribute('data-yaw', '0');
  const progress = await page.evaluate(async () => {
    const proposed = document.querySelector<HTMLCanvasElement>('canvas[data-coast="proposed"]')!;
    const current = document.querySelector<HTMLCanvasElement>('canvas[data-coast="current"]')!;
    const readouts: number[] = [];
    let synchronized = true;
    const observer = new MutationObserver(() => {
      if (proposed.dataset.turning !== 'true') return;
      const yaw = Number(proposed.dataset.yaw);
      readouts.push(yaw);
      synchronized &&= yaw === Number(current.dataset.yaw);
    });
    observer.observe(proposed, { attributeFilter: ['data-yaw'] });
    const complete = new Promise<void>(resolve => {
      const ending = new MutationObserver(() => {
        if (proposed.dataset.turning === 'false' && proposed.dataset.view === '1') {
          ending.disconnect();
          observer.disconnect();
          resolve();
        }
      });
      ending.observe(proposed, { attributeFilter: ['data-turning', 'data-view'] });
    });
    document.querySelector<HTMLButtonElement>('[aria-label="Rotate island right"]')!.click();
    await complete;
    return { readouts, synchronized };
  });
  expect(progress.readouts.filter(yaw => yaw > 0 && yaw < Math.PI / 2).length).toBeGreaterThan(1);
  expect(progress.synchronized).toBe(true);
  await expect(page).toHaveURL(/(?:\?|&)view=1(?:&|$)/);
  await expect(proposed).toHaveAttribute('data-yaw', String(Math.PI / 2));
  for (const frame of await page.locator('.base-coast-comparison .landform-canvas-frame').all()) {
    await expect(frame).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  }
});

test('highlights only beaches without replacing the proposed canvas', async ({ page }) => {
  await page.goto('/#/base?seed=77574');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const highlight = page.getByRole('checkbox', { name: 'Highlight beaches' });
  await expect(highlight).toBeChecked();
  await expect(proposed).toHaveAttribute('data-projection', 'plan');
  const pixels = () => proposed.evaluate((node: HTMLCanvasElement) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.canvas.width = node.width;
    ctx.canvas.height = node.height;
    ctx.drawImage(node, 0, 0);
    const { data } = ctx.getImageData(0, 0, node.width, node.height);
    const colors = new Set<number>();
    for (let i = 0; i < data.length; i += 4) colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    return [...colors];
  });
  const highlighted = await pixels();
  expect(highlighted).toEqual(expect.arrayContaining([0xdebd79, 0, 0xd0d0cc]));
  expect(highlighted.every(color => color === 0 || (color >> 16) >= 208 && (color & 0xff) <= 204)).toBe(true);
  await highlight.uncheck();
  await expect.poll(pixels).toEqual(expect.arrayContaining([0, 0xd0d0cc]));
  expect((await pixels()).length).toBe(2);
  await expect(proposed).toHaveAttribute('data-source-uploads', '1');
});

test('shades the proposed wall from the contour instead of switching between grid-axis tones', async ({ page }) => {
  await page.goto('/#/base?seed=270813&view=3&coastView=oblique&coastGrid=1&coastVariation=3&coastSize=6&coastNoise=474&breakupCoverage=100&coastLobe=13&breakupReach=24&erosionChannel=0.5&coastSplit=1&shoreColors=0');
  const canvases = page.locator('canvas[data-coast]');
  await expect(canvases.last()).toHaveAttribute('data-projection', 'oblique');
  const [current, proposed] = await canvases.evaluateAll(nodes => nodes.map(node => {
    if (!(node instanceof HTMLCanvasElement)) throw new Error('Expected a coastline canvas.');
    const scratch = document.createElement('canvas');
    const { width, height } = node;
    scratch.width = width;
    scratch.height = height;
    const ctx = scratch.getContext('2d')!;
    ctx.drawImage(node, 0, 0);
    const { data } = ctx.getImageData(0, 0, width, height);
    const wall = (tone: number) => tone >= 90 && tone <= 175;
    const tones = new Set<number>();
    let pairs = 0, abrupt = 0;
    for (let y = 0; y < height; y++) for (let x = 1; x < width; x++) {
      const i = (y * width + x) * 4;
      if (!wall(data[i])) continue;
      tones.add(data[i]);
      if (!wall(data[i - 4])) continue;
      pairs++;
      abrupt += Number(Math.abs(data[i] - data[i - 4]) >= 30);
    }
    return { tones: tones.size, pairs, abrupt };
  }));
  expect(current.tones).toBeLessThanOrEqual(3);
  expect(proposed.tones).toBeGreaterThan(16);
  expect(current.pairs).toBeGreaterThan(100);
  expect(proposed.pairs).toBeGreaterThan(100);
  expect(proposed.abrupt / proposed.pairs).toBeLessThan(current.abrupt / current.pairs * 0.6);
});

test('cliff controls add rock below the rim without changing the plan or baseline', async ({ page }) => {
  await page.goto('/#/base?seed=270813&view=3&coastRelief=12&coastSplit=1');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const current = page.locator('canvas[data-coast="current"]');
  const image = (node: HTMLCanvasElement) => node.toDataURL();
  await expect(proposed).toHaveAttribute('data-projection', 'plan');
  const plan = await proposed.evaluate(image);
  const oblique = page.getByRole('button', { name: 'Oblique' });
  await oblique.click();
  const original = await proposed.evaluate(image);
  const baseline = await current.evaluate(image);
  const landArea = () => proposed.evaluate((node: HTMLCanvasElement) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.canvas.width = node.width;
    ctx.canvas.height = node.height;
    ctx.drawImage(node, 0, 0);
    const { data } = ctx.getImageData(0, 0, node.width, node.height);
    let area = 0;
    for (let i = 0; i < data.length; i += 4) area += Number(data[i] > 0);
    return area;
  });
  const initialArea = await landArea();
  await page.getByText('Cliff shape', { exact: true }).click();
  const taper = page.getByRole('slider', { name: 'Cliff taper' });
  const ledge = page.getByRole('slider', { name: 'Ledge depth' });
  await expect(taper).toHaveAttribute('aria-valuetext', 'Off');
  await expect(ledge).toHaveAttribute('aria-valuetext', 'Off');
  await taper.fill('4');
  await expect(page).toHaveURL(/cliffTaper=4(?:&|$)/);
  expect(await landArea()).toBeGreaterThan(initialArea);
  const tapered = await proposed.evaluate(image);
  await ledge.fill('3');
  await expect(page).toHaveURL(/cliffLedge=3(?:&|$)/);
  expect(await proposed.evaluate(image)).not.toBe(tapered);
  expect(await current.evaluate(image)).toBe(baseline);
  await expect(proposed).toHaveAttribute('data-source-uploads', '1');
  await page.getByRole('button', { name: 'Top-down' }).click();
  expect(await proposed.evaluate(image)).toBe(plan);
  await oblique.click();
  await taper.fill('0');
  await ledge.fill('0');
  await expect.poll(() => proposed.evaluate(image)).toBe(original);
});

test('beach grade lowers sandy ground in oblique without changing the plan or needing color', async ({ page }) => {
  await page.goto('/#/base?seed=270813&view=3&coastSplit=1&shoreColors=0');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const current = page.locator('canvas[data-coast="current"]');
  const image = (node: HTMLCanvasElement) => node.toDataURL();
  await expect(proposed).toHaveAttribute('data-projection', 'plan');
  const plan = await proposed.evaluate(image);
  const oblique = page.getByRole('button', { name: 'Oblique' });
  await oblique.click();
  const baseline = await current.evaluate(image);
  const original = await proposed.evaluate(image);
  await page.getByText('Beach shape', { exact: true }).click();
  const width = page.getByRole('slider', { name: 'Beach grade width' });
  await expect(width).toHaveAttribute('aria-valuetext', 'Off');
  await width.fill('12');
  await expect(page).toHaveURL(/beachGradeWidth=12(?:&|$)/);
  const change = await proposed.evaluate(async (node: HTMLCanvasElement, originalImage) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.canvas.width = node.width;
    ctx.canvas.height = node.height;
    const img = new Image();
    img.src = originalImage;
    await img.decode();
    ctx.drawImage(img, 0, 0);
    const before = ctx.getImageData(0, 0, node.width, node.height).data;
    ctx.drawImage(node, 0, 0);
    const after = ctx.getImageData(0, 0, node.width, node.height).data;
    let rimMovement = 0, colored = 0;
    for (let i = 0; i < before.length; i += 4) {
      rimMovement += Number((before[i] === 0) !== (after[i] === 0));
      colored += Number(after[i] !== after[i + 1]);
    }
    return { rimMovement, colored };
  }, original);
  expect(change.rimMovement).toBeGreaterThan(300);
  expect(change.colored).toBe(0);
  expect(await current.evaluate(image)).toBe(baseline);
  await page.getByRole('button', { name: 'Top-down' }).click();
  expect(await proposed.evaluate(image)).toBe(plan);
  await oblique.click();
  await width.fill('0');
  await expect.poll(() => proposed.evaluate(image)).toBe(original);
});

test('seabed adds stepped geometry offshore with an anchored lip and leaves the original land intact', async ({ page }) => {
  await page.goto('/#/base?seed=270813&coastSplit=1&shoreColors=0&beachGradeWidth=12&reefCoverage=0');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const current = page.locator('canvas[data-coast="current"]');
  const image = (node: HTMLCanvasElement) => node.toDataURL();
  await expect(proposed).toHaveAttribute('data-projection', 'plan');
  const original = await proposed.evaluate(image);
  const baseline = await current.evaluate(image);
  const seabed = page.getByRole('checkbox', { name: 'Show seabed' });
  await expect(seabed).not.toBeChecked();
  await seabed.check();
  await expect(page).toHaveURL(/coastSeabed=1(?:&|$)/);
  const measure = () => proposed.evaluate(async (node: HTMLCanvasElement, before) => {
    const scratch = document.createElement('canvas');
    const { width, height } = node;
    scratch.width = width;
    scratch.height = height;
    const ctx = scratch.getContext('2d')!;
    const image = new Image();
    image.src = before;
    await image.decode();
    ctx.drawImage(image, 0, 0);
    const land = ctx.getImageData(0, 0, width, height).data;
    ctx.drawImage(node, 0, 0);
    const preview = ctx.getImageData(0, 0, width, height).data;
    let unchangedLand = true, shelfPixels = 0, shoreline = 0, joined = 0;
    const tones = new Set<number>();
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      if (land[i] !== 0) { unchangedLand &&= land[i] === preview[i]; continue; }
      if (preview[i] !== 0) { shelfPixels++; tones.add(preview[i]); }
      if ([i - 4, i + 4, i - width * 4, i + width * 4].some(n => land[n] !== 0)) {
        shoreline++;
        if (preview[i] === 179) joined++;
      }
    }
    return { unchangedLand, shelfPixels, tones: tones.size, joined, shoreline };
  }, original);
  const metrics = await measure();
  expect(metrics.unchangedLand).toBe(true);
  expect(metrics.shelfPixels).toBeGreaterThan(1000);
  expect(metrics.tones).toBeGreaterThanOrEqual(4);
  expect(metrics.joined / metrics.shoreline).toBeGreaterThan(0.8);
  await page.getByText('Seabed', { exact: true }).click();
  const width = page.getByRole('slider', { name: 'Shelf width' });
  const depth = page.getByRole('slider', { name: 'Shelf depth' });
  const breakup = page.getByRole('slider', { name: 'Edge breakup' });
  const count = page.getByRole('slider', { name: 'Shelf count' });
  await expect(count).toHaveValue('5');
  await count.fill('1');
  await expect(page).toHaveURL(/shelfCount=1(?:&|$)/);
  const flatShelf = await measure();
  expect(flatShelf.tones).toBe(1);
  expect(flatShelf.shelfPixels).toBe(metrics.shelfPixels);
  await count.fill('8');
  await expect(page).toHaveURL(/shelfCount=8(?:&|$)/);
  const steppedShelf = await measure();
  expect(steppedShelf.tones).toBeGreaterThan(metrics.tones);
  expect(steppedShelf.shelfPixels).toBe(metrics.shelfPixels);
  expect(steppedShelf.joined).toBe(metrics.joined);
  await count.fill('5');
  await expect(page).toHaveURL(/shelfCount=5(?:&|$)/);
  await width.fill('24');
  await expect(page).toHaveURL(/shelfWidth=24(?:&|$)/);
  const wider = await measure();
  expect(wider.shelfPixels).toBeGreaterThan(metrics.shelfPixels);
  await breakup.fill('100');
  await expect(page).toHaveURL(/shelfBreakup=100(?:&|$)/);
  const broken = await measure();
  expect(broken.shelfPixels).toBeLessThan(wider.shelfPixels);
  expect(broken.joined).toBe(metrics.joined);
  expect(broken.unchangedLand).toBe(true);
  expect(await current.evaluate(image)).toBe(baseline);
  const editedPlan = await proposed.evaluate(image);
  await page.getByRole('button', { name: 'Oblique' }).click();
  await expect(proposed).toHaveAttribute('data-projection', 'oblique');
  const shallow = await proposed.evaluate(image);
  await depth.fill('8');
  await expect(page).toHaveURL(/shelfDepth=8(?:&|$)/);
  const withShelf = await proposed.evaluate(image);
  expect(withShelf).not.toBe(shallow);
  await page.getByRole('button', { name: 'Top-down' }).click();
  expect(await proposed.evaluate(image)).toBe(editedPlan);
  await page.getByRole('button', { name: 'Oblique' }).click();
  await seabed.uncheck();
  expect(await proposed.evaluate(image)).not.toBe(withShelf);
  await page.getByRole('button', { name: 'Top-down' }).click();
  expect(await proposed.evaluate(image)).toBe(original);
});

test('shelf flow reshapes interior treads and reefs form detached clusters offshore', async ({ page }) => {
  await page.goto('/#/base?seed=236098&view=2&coastSeabed=1&shelfWidth=22&shelfCount=5&shelfFlow=0&reefCoverage=0');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  await expect(proposed).toHaveAttribute('data-projection', 'plan');
  await page.getByText('Seabed', { exact: true }).click();
  const capture = () => proposed.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  const compare = (prior: string) => proposed.evaluate(async (node: HTMLCanvasElement, prior) => {
    const scratch = document.createElement('canvas');
    const { width, height } = node;
    scratch.width = width;
    scratch.height = height;
    const context = scratch.getContext('2d')!;
    const image = new Image();
    image.src = prior;
    await image.decode();
    context.drawImage(image, 0, 0);
    const old = context.getImageData(0, 0, width, height).data;
    context.drawImage(node, 0, 0);
    const next = context.getImageData(0, 0, width, height).data;
    const added = new Uint8Array(width * height);
    const quadrants = new Set<number>();
    let existingChanges = 0, lipChanges = 0, removed = 0, newPixels = 0, touching = 0;
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      const a = old[p * 4], b = next[p * 4];
      if (a === b) continue;
      if (a !== 0) {
        existingChanges++;
        if (b === 0) removed++;
        if (a === 179 && [p - 1, p + 1, p - width, p + width].some(n => old[n * 4] > 179)) lipChanges++;
        continue;
      }
      added[p] = 1;
      newPixels++;
      quadrants.add(Number(x >= width / 2) + 2 * Number(y >= height / 2));
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (old[(p + dy * width + dx) * 4] !== 0) touching++;
      }
    }
    let clusters = 0;
    for (let p = 0; p < added.length; p++) {
      if (!added[p]) continue;
      const queue = [p];
      added[p] = 0;
      for (let i = 0; i < queue.length; i++) {
        const q = queue[i];
        for (const n of [q - 1, q + 1, q - width, q + width]) {
          if (!added[n]) continue;
          added[n] = 0;
          queue.push(n);
        }
      }
      if (queue.length >= 24) clusters++;
    }
    return { existingChanges, lipChanges, removed, newPixels, touching, clusters, regions: quadrants.size };
  }, prior);
  const parallelShelves = await capture();
  const flow = page.getByRole('slider', { name: 'Shelf flow' });
  const reefs = page.getByRole('slider', { name: 'Reef coverage' });
  await flow.fill('65');
  await expect(page).toHaveURL(/shelfFlow=65(?:&|$)/);
  const bent = await compare(parallelShelves);
  expect(bent).toMatchObject({ removed: 0, newPixels: 0, lipChanges: 0 });
  expect(bent.existingChanges).toBeGreaterThan(1000);
  const flowingShelves = await capture();
  await reefs.fill('45');
  await expect(page).toHaveURL(/reefCoverage=45(?:&|$)/);
  const scattered = await compare(flowingShelves);
  expect(scattered).toMatchObject({ existingChanges: 0, touching: 0 });
  expect(scattered.clusters).toBeGreaterThanOrEqual(4);
  expect(scattered.regions).toBeGreaterThanOrEqual(3);
  await reefs.fill('100');
  await expect(page).toHaveURL(/reefCoverage=100(?:&|$)/);
  const defaultGap = await compare(flowingShelves);
  expect(defaultGap.newPixels).toBeGreaterThan(scattered.newPixels);
  const gap = page.getByRole('slider', { name: 'Reef gap' });
  await expect(gap).toHaveValue('2.5');
  await gap.fill('10');
  await expect(page).toHaveURL(/reefGap=10(?:&|$)/);
  const widerGap = await compare(flowingShelves);
  expect(widerGap).toMatchObject({ existingChanges: 0, touching: 0 });
  expect(widerGap.newPixels).toBeLessThan(defaultGap.newPixels);
  expect(widerGap.newPixels).toBeGreaterThan(0);
  await page.reload();
  await page.getByText('Seabed', { exact: true }).click();
  await expect(gap).toHaveValue('10');
  expect(await compare(flowingShelves)).toEqual(widerGap);
  await page.getByRole('button', { name: 'Oblique' }).click();
  await expect(proposed).toHaveAttribute('data-projection', 'oblique');
  const reefGeometry = await capture();
  await reefs.fill('0');
  await expect(page).toHaveURL(/reefCoverage=0(?:&|$)/);
  expect(await capture()).not.toBe(reefGeometry);
  await page.getByRole('button', { name: 'Top-down' }).click();
  expect(await capture()).toBe(flowingShelves);
});

test('relief raises the proposed surface without moving its plan footprint or lifting beach interiors', async ({ page }) => {
  await page.goto('/#/base?seed=270813&view=3&coastSplit=1');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const current = page.locator('canvas[data-coast="current"]');
  const height = page.getByRole('slider', { name: 'Relief height' });
  const image = (node: HTMLCanvasElement) => node.toDataURL();
  await expect(proposed).toHaveAttribute('data-projection', 'plan');
  const baseline = await current.evaluate(image);
  const flat = await proposed.evaluate(image);
  const compare = (before: string) => proposed.evaluate(async (node: HTMLCanvasElement, original) => {
    const scratch = document.createElement('canvas');
    const { width, height } = node;
    scratch.width = width;
    scratch.height = height;
    const ctx = scratch.getContext('2d')!;
    const img = new Image();
    img.src = original;
    await img.decode();
    ctx.drawImage(img, 0, 0);
    const a = ctx.getImageData(0, 0, width, height).data;
    ctx.drawImage(node, 0, 0);
    const b = ctx.getImageData(0, 0, width, height).data;
    let silhouette = 0, beachPixels = 0, unchangedBeach = 0, changedGround = 0;
    for (let i = 0; i < a.length; i += 4) {
      silhouette += Number((a[i] === 0) !== (b[i] === 0));
      const same = a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2];
      if (a[i] === 222 && a[i + 1] === 189 && a[i + 2] === 121) {
        beachPixels++;
        unchangedBeach += Number(same);
      }
      if (a[i] === 208 && !same) changedGround++;
    }
    return { silhouette, beachPixels, unchangedBeach, changedGround };
  }, before);
  await expect(height).toHaveAttribute('aria-valuetext', 'Off');
  await height.fill('3');
  await expect(page).toHaveURL(/coastRelief=3(?:&|$)/);
  const plan = await compare(flat);
  expect(plan.silhouette).toBe(0);
  expect(plan.changedGround).toBeGreaterThan(1000);
  expect(plan.beachPixels).toBeGreaterThan(100);
  expect(plan.unchangedBeach / plan.beachPixels).toBeGreaterThan(0.9);
  expect(await current.evaluate(image)).toBe(baseline);
  const raised = await proposed.evaluate(image);
  await page.getByRole('slider', { name: 'Height noise scale' }).fill('100');
  await expect(page).toHaveURL(/heightNoiseScale=100(?:&|$)/);
  expect(await proposed.evaluate(image)).not.toBe(raised);
  expect((await compare(flat)).silhouette).toBe(0);
  const scaled = await proposed.evaluate(image);
  await page.getByRole('slider', { name: 'Hill spread' }).fill('80');
  await expect(page).toHaveURL(/hillSpread=80(?:&|$)/);
  expect(await proposed.evaluate(image)).not.toBe(scaled);
  await page.getByRole('button', { name: 'Oblique' }).click();
  const oblique = await proposed.evaluate(image);
  await expect(height).toHaveAttribute('max', '12');
  await height.fill('12');
  await expect(page).toHaveURL(/coastRelief=12(?:&|$)/);
  expect((await compare(oblique)).silhouette).toBeGreaterThan(100);
  await page.reload();
  await expect(height).toHaveValue('12');
  await expect(page.getByRole('slider', { name: 'Height noise scale' })).toHaveValue('100');
  await page.getByRole('button', { name: 'Top-down' }).click();
  expect((await compare(flat)).silhouette).toBe(0);
  await page.getByRole('button', { name: 'Oblique' }).click();
  await height.fill('0');
  await expect(page).toHaveURL(/coastRelief=0(?:&|$)/);
  expect((await compare(oblique)).silhouette).toBeGreaterThan(0);
  await expect(proposed).toHaveAttribute('data-source-uploads', '1');
  await page.getByRole('button', { name: 'Top-down' }).click();
  expect(await proposed.evaluate(image)).toBe(flat);
});

test('pixel style changes relief and dithers between discrete tones without moving the plan footprint', async ({ page }) => {
  await page.goto('/#/base?seed=270813&coastRelief=9&hillSpread=65&shoreColors=0');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const style = page.getByRole('slider', { name: 'Pixel style' });
  const image = (node: HTMLCanvasElement) => node.toDataURL();
  await expect(proposed).toHaveAttribute('data-projection', 'plan');
  const smooth = await proposed.evaluate(image);
  await expect(style).toHaveAttribute('aria-valuetext', 'Smooth');
  await style.fill('50');
  await expect(page).toHaveURL(/reliefPixel=50(?:&|$)/);
  const middle = await proposed.evaluate(image);
  expect(middle).not.toBe(smooth);
  await style.fill('100');
  await expect(page).toHaveURL(/reliefPixel=100(?:&|$)/);
  await expect(style).toHaveAttribute('aria-valuetext', 'Pixelated');
  const pixelated = await proposed.evaluate(image);
  expect(pixelated).not.toBe(middle);
  const metrics = await proposed.evaluate(async (node: HTMLCanvasElement, original) => {
    const scratch = document.createElement('canvas');
    const { width, height } = node;
    scratch.width = width;
    scratch.height = height;
    const ctx = scratch.getContext('2d')!;
    const img = new Image();
    img.src = original;
    await img.decode();
    ctx.drawImage(img, 0, 0);
    const before = ctx.getImageData(0, 0, width, height).data;
    ctx.drawImage(node, 0, 0);
    const after = ctx.getImageData(0, 0, width, height).data;
    const tones = new Set<number>();
    let footprintChanges = 0, neighboringTones = 0;
    let offPalette = 0;
    for (let i = 0; i < after.length; i += 4) {
      footprintChanges += Number((before[i] === 0) !== (after[i] === 0));
      if (after[i] === 0) continue;
      const tone = after[i];
      tones.add(tone);
      offPalette += Number(Math.min(tone % 12, 12 - (tone % 12)) > 2);
      if (i % (width * 4) && after[i - 4] !== 0 && Math.abs(tone - after[i - 4]) === 12) neighboringTones++;
    }
    return { footprintChanges, tones: tones.size, offPalette, neighboringTones };
  }, smooth);
  expect(metrics.footprintChanges).toBe(0);
  expect(metrics.tones).toBeGreaterThan(2);
  expect(metrics.offPalette).toBe(0);
  expect(metrics.neighboringTones).toBeGreaterThan(100);
  await expect(proposed).toHaveAttribute('data-source-uploads', '1');
  await page.reload();
  await expect(style).toHaveValue('100');
  await style.fill('0');
  await expect.poll(() => proposed.evaluate(image)).toBe(smooth);
});

test('irregular relief triangles share corners, keep the grid perimeter, and use both diagonals', async ({ page }) => {
  const mesh = reliefMeshLayout(80, 80, 10);
  const positions = await page.evaluate(({ source, columns, rows, triangles }) => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) throw new Error('WebGL 2 is required.');
    const program = gl.createProgram();
    for (const [type, code] of [
      [gl.VERTEX_SHADER, source],
      [gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;\nout vec4 color;\nvoid main(){color=vec4(0.0);}'],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader compilation failed.');
      gl.attachShader(program, shader);
    }
    gl.transformFeedbackVaryings(program, ['at'], gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Shader link failed.');
    gl.useProgram(program);
    gl.uniform2i(gl.getUniformLocation(program, 'cells'), columns, rows);
    gl.uniform1ui(gl.getUniformLocation(program, 'islandSeed'), 270813);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 255, 255]));
    const feedback = gl.createBuffer();
    gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, feedback);
    const result = new Float32Array(triangles * 3 * 2);
    gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, result.byteLength, gl.STATIC_READ);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, feedback);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.TRIANGLES);
    gl.drawArrays(gl.TRIANGLES, 0, triangles * 3);
    gl.endTransformFeedback();
    gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, result);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('Could not read the generated relief vertices.');
    return Array.from(result);
  }, { source: reliefMeshVertex, ...mesh });
  const corners = new Map<string, number[]>();
  const diagonals = new Set<boolean>();
  for (let offset = 0; offset < positions.length; offset += 12) {
    const points = Array.from({ length: 6 }, (_, index) =>
      [positions[offset + index * 2] * mesh.columns, positions[offset + index * 2 + 1] * mesh.rows]);
    diagonals.add(points[0][0] === points[3][0] && points[0][1] === points[3][1]);
    for (const point of points) {
      const key = point.map(Math.round);
      const previous = corners.get(key.join(','));
      if (previous) expect(point).toEqual(previous);
      else corners.set(key.join(','), point);
      if (key.some((value, axis) => value === 0 || value === [mesh.columns, mesh.rows][axis])) {
        expect(point).toEqual(key);
      }
    }
  }
  expect(corners.size).toBe((mesh.columns + 1) * (mesh.rows + 1));
  expect(diagonals.size).toBe(2);
  expect(corners.get('4,4')).not.toEqual([4, 4]);
});

test('reduce polygons renders progressively fewer height mesh triangles', async ({ page }) => {
  await page.goto('/#/base?seed=270813&coastRelief=12&coastView=oblique&coastSplit=1');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const current = page.locator('canvas[data-coast="current"]');
  const slider = page.getByRole('slider', { name: 'Reduce polygons' });
  const image = (node: HTMLCanvasElement) => node.toDataURL();
  await expect(proposed).toHaveAttribute('data-relief-triangles', '0');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Height field');
  const original = await proposed.evaluate(image);
  const baseline = await current.evaluate(image);
  await slider.fill('1');
  await expect(page).toHaveURL(/reliefMesh=1(?:&|$)/);
  const fineCount = Number(await proposed.getAttribute('data-relief-triangles'));
  expect(fineCount).toBeGreaterThan(1000);
  const fine = await proposed.evaluate(image);
  expect(fine).not.toBe(original);
  await slider.fill('7');
  await expect(page).toHaveURL(/reliefMesh=7(?:&|$)/);
  const coarseCount = Number(await proposed.getAttribute('data-relief-triangles'));
  expect(coarseCount).toBeGreaterThan(0);
  expect(coarseCount).toBeLessThan(fineCount / 10);
  expect(await proposed.evaluate(image)).not.toBe(fine);
  expect(await current.evaluate(image)).toBe(baseline);
  await expect(proposed).toHaveAttribute('data-source-uploads', '1');
  await page.reload();
  await expect(slider).toHaveValue('7');
  await expect(proposed).toHaveAttribute('data-relief-triangles', String(coarseCount));
  await slider.fill('0');
  await expect.poll(() => proposed.evaluate(image)).toBe(original);
});

test('shared Sun changes only proposed lighting and can restore the geometry view', async ({ page }) => {
  await page.goto('/#/base?seed=270813&coastView=oblique&coastRelief=3&coastSplit=1');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const current = page.locator('canvas[data-coast="current"]');
  const image = (node: HTMLCanvasElement) => node.toDataURL();
  await expect(proposed).toHaveAttribute('data-projection', 'oblique');
  const geometry = await proposed.evaluate(image);
  const baseline = await current.evaluate(image);
  const lighting = page.getByRole('checkbox', { name: 'Sun lighting' });
  const direction = page.getByRole('slider', { name: 'Sun direction' });
  const sunPanel = page.locator('summary').getByText('Sun', { exact: true });
  await expect(direction).toBeHidden();
  await sunPanel.click();
  await expect(direction).toBeDisabled();
  await lighting.check();
  await expect(direction).toHaveValue('230');
  const defaultLit = await proposed.evaluate(image);
  expect(defaultLit).not.toBe(geometry);
  await direction.fill('60');
  await expect(page).toHaveURL(/sunAzimuth=60(?:&|$)/);
  expect(await proposed.evaluate(image)).not.toBe(defaultLit);
  await expect(proposed).toHaveAttribute('data-source-uploads', '1');
  expect(await current.evaluate(image)).toBe(baseline);
  await page.reload();
  await expect(lighting).toBeChecked();
  await expect(direction).toBeHidden();
  await sunPanel.click();
  await expect(direction).toHaveValue('60');
  await page.getByRole('button', { name: 'Reset sun' }).click();
  expect(await proposed.evaluate(image)).toBe(defaultLit);
  await lighting.uncheck();
  expect(await proposed.evaluate(image)).toBe(geometry);
});

test('GPU coast controls change only the proposal without uploading a new island', async ({ page }) => {
  await page.goto('/#/base?seed=902479&coastSplit=1');
  await page.locator('summary').getByText('Coastline shape', { exact: true }).click();
  const current = page.locator('canvas[data-coast="current"]');
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const image = (node: HTMLCanvasElement) => node.toDataURL();
  await expect(proposed).toHaveAttribute('data-grid-unit', '1');
  const baseline = await current.evaluate(image);
  const initial = await proposed.evaluate(image);
  const grid = page.getByRole('slider', { name: 'Grid unit' });
  for (const [label, value, param] of [
    ['Grid unit', '3', 'coastGrid=0.5'],
    ['Edge variation', '4', 'coastVariation=4'],
    ['Feature size', '8', 'coastSize=8'],
    ['Noise seed', '57', 'coastNoise=57'],
  ]) {
    const before = await proposed.evaluate(image);
    await page.getByRole('slider', { name: label }).fill(value);
    await expect.poll(() => proposed.evaluate(image)).not.toBe(before);
    await expect.poll(() => new URL(page.url()).hash).toContain(param);
  }
  await expect(grid).toHaveAttribute('aria-valuetext', '0.5 world units');
  await expect(current).toHaveAttribute('data-source-uploads', '1');
  await expect(proposed).toHaveAttribute('data-source-uploads', '1');
  expect(await current.evaluate(image)).toBe(baseline);
  const edited = await proposed.evaluate(image);
  expect(edited).not.toBe(initial);
  await page.reload();
  await expect(proposed).toHaveAttribute('data-grid-unit', '0.5');
  expect(await proposed.evaluate(image)).toBe(edited);
});

test('retired base-shape parameters do not change the proposal', async ({ page }) => {
  const url = '/#/base?seed=902479&coastVariation=0';
  await page.goto(url);
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const image = (node: HTMLCanvasElement) => node.toDataURL();
  await expect(proposed).toHaveAttribute('data-grid-unit', '1');
  const initial = await proposed.evaluate(image);
  await page.goto(`${url}&baseElongation=100&baseBroadVariation=12`);
  await expect(page.getByRole('slider')).toHaveCount(5);
  await expect(page).not.toHaveURL(/baseElongation|baseBroadVariation/);
  await expect.poll(() => proposed.evaluate(image)).toBe(initial);
});

test('coastal breakup forms rounded nearby fragments with no enclosed cuts on the review seed', async ({ page }) => {
  await page.goto('/#/base?seed=77574&coastVariation=3&coastSize=6&coastNoise=474&erosionChannel=0&beachProtection=0&coastSplit=1&shoreColors=0');
  await page.locator('summary').getByText('Coastal breakup', { exact: true }).click();
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const current = page.locator('canvas[data-coast="current"]');
  const image = (node: HTMLCanvasElement) => node.toDataURL();
  await expect(proposed).toHaveAttribute('data-projection', 'plan');
  const intact = await proposed.evaluate(image);
  const baseline = await current.evaluate(image);
  const width = page.getByRole('slider', { name: 'Channel width' });
  await expect(width).toHaveAttribute('aria-valuetext', 'Off');
  await width.fill('4');
  await expect(page).toHaveURL(/erosionChannel=4(?:&|$)/);
  const measure = () => proposed.evaluate(async (canvas, before) => {
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Expected the proposed coastline canvas.');
    const original = new Image();
    original.src = before;
    await original.decode();
    const w = canvas.width, h = canvas.height;
    const scratch = document.createElement('canvas');
    scratch.width = w;
    scratch.height = h;
    const ctx = scratch.getContext('2d')!;
    ctx.drawImage(original, 0, 0);
    const source = ctx.getImageData(0, 0, w, h).data;
    ctx.drawImage(canvas, 0, 0);
    const rendered = ctx.getImageData(0, 0, w, h).data;
    let added = 0, originalArea = 0;
    const land = new Uint8Array(w * h);
    for (let i = 0; i < land.length; i++) {
      const existed = source[i * 4] === 208;
      land[i] = Number(rendered[i * 4] === 208);
      added += Number(!existed && land[i] !== 0);
      originalArea += Number(existed);
    }
    const regions: number[] = [], water: number[] = [];
    for (let i = 0; i < land.length; i++) land[i]++;
    for (let i = 0; i < land.length; i++) {
      const kind = land[i];
      if (!kind) continue;
      const queue = [i];
      land[i] = 0;
      for (let j = 0; j < queue.length; j++) {
        const p = queue[j];
        for (const n of [p % w ? p - 1 : -1, p % w < w - 1 ? p + 1 : -1, p - w, p + w]) {
          if (land[n] !== kind) continue;
          land[n] = 0;
          queue.push(n);
        }
      }
      (kind === 2 ? regions : water).push(queue.length);
    }
    regions.sort((a, b) => b - a);
    return { added, mainland: regions[0] / originalArea, fragments: regions.slice(1),
      enclosedWater: water.length - 1 };
  }, intact);
  const normal = await measure();
  expect(normal.added).toBeGreaterThan(150);
  expect(normal.mainland).toBeGreaterThan(0.96);
  expect(normal.enclosedWater).toBe(0);
  expect(normal.fragments.length).toBeGreaterThan(0);
  expect(normal.fragments.every(area => area >= 48)).toBe(true);
  await page.getByRole('slider', { name: 'Fragment size' }).fill('26');
  await expect(page).toHaveURL(/coastLobe=26(?:&|$)/);
  const large = await measure();
  expect(large.added).toBeGreaterThan(normal.added);
  expect(large.mainland).toBe(normal.mainland);
  const defaultCoverage = await proposed.evaluate(image);
  const coverage = page.getByRole('slider', { name: 'Coast coverage' });
  await expect(coverage).toHaveValue('50');
  await coverage.fill('100');
  await expect(page).toHaveURL(/breakupCoverage=100(?:&|$)/);
  const wideCoverage = await measure();
  expect(wideCoverage.fragments.filter(area => area >= 48).length)
    .toBeGreaterThan(large.fragments.filter(area => area >= 48).length);
  expect(wideCoverage.mainland).toBe(large.mainland);
  await expect(page.getByRole('slider', { name: 'Fragment size' })).toHaveValue('26');
  await coverage.fill('50');
  await expect.poll(() => proposed.evaluate(image)).toBe(defaultCoverage);
  const beforeReach = await proposed.evaluate(image);
  await page.getByRole('slider', { name: 'Nearshore reach' }).fill('16');
  await expect(page).toHaveURL(/breakupReach=16(?:&|$)/);
  expect(await proposed.evaluate(image)).not.toBe(beforeReach);
  await expect(proposed).toHaveAttribute('data-source-uploads', '1');
  expect(await current.evaluate(image)).toBe(baseline);
  await width.fill('0');
  await expect.poll(() => proposed.evaluate(image)).toBe(intact);
});

test('beach protection grades retreat and fragment area without removing all rocky islets', async ({ page }) => {
  await page.goto('/#/base?seed=77574&coastVariation=3&coastSize=6&coastNoise=474&coastLobe=26&breakupReach=25&erosionChannel=6&breakupCoverage=100&beachProtection=0&coastSplit=1&shoreColors=0');
  await page.locator('summary').getByText('Coastal breakup', { exact: true }).click();
  const proposed = page.locator('canvas[data-coast="proposed"]');
  const current = page.locator('canvas[data-coast="current"]');
  const slider = page.getByRole('slider', { name: 'Beach protection' });
  const image = (node: HTMLCanvasElement) => node.toDataURL();
  await expect(proposed).toHaveAttribute('data-projection', 'plan');
  const intact = await current.evaluate(image);
  const unprotected = await proposed.evaluate(image);
  const area = () => proposed.evaluate((node: HTMLCanvasElement) => {
    const scratch = document.createElement('canvas');
    const { width, height } = node;
    scratch.width = width;
    scratch.height = height;
    const ctx = scratch.getContext('2d')!;
    ctx.drawImage(node, 0, 0);
    const { data } = ctx.getImageData(0, 0, width, height);
    const land = Uint8Array.from({ length: width * height }, (_, i) => Number(data[i * 4] === 208));
    const regions: number[] = [];
    for (let i = 0; i < land.length; i++) {
      if (!land[i]) continue;
      const queue = [i];
      land[i] = 0;
      for (let j = 0; j < queue.length; j++) {
        const p = queue[j];
        for (const n of [p % width ? p - 1 : -1, p % width < width - 1 ? p + 1 : -1, p - width, p + width]) {
          if (!land[n]) continue;
          land[n] = 0;
          queue.push(n);
        }
      }
      regions.push(queue.length);
    }
    regions.sort((a, b) => b - a);
    return { mainland: regions[0], fragments: regions.slice(1).reduce((a, b) => a + b, 0) };
  });
  const off = await area();
  await slider.fill('50');
  await expect(page).toHaveURL(/beachProtection=50(?:&|$)/);
  const half = await area();
  await slider.fill('100');
  await expect(page).toHaveURL(/beachProtection=100(?:&|$)/);
  const full = await area();
  expect(off.mainland).toBeLessThan(half.mainland);
  expect(half.mainland).toBeLessThan(full.mainland);
  expect(off.fragments).toBeGreaterThan(half.fragments);
  expect(half.fragments).toBeGreaterThan(full.fragments);
  expect(full.fragments).toBeGreaterThan(400);
  await expect(proposed).toHaveAttribute('data-source-uploads', '1');
  expect(await current.evaluate(image)).toBe(intact);
  await slider.fill('0');
  await expect.poll(() => proposed.evaluate(image)).toBe(unprotected);
});

test('opens the two geometry demos directly without sidebar navigation between them', async ({ page }) => {
  await page.goto('/#/uplands?seed=902486&cliffMaterial=1&checker=1&water=animated');
  const uplands = page.getByRole('img', { name: 'Upland shapes', exact: true });
  await expect(uplands).toBeVisible();
  await expect(page).toHaveTitle('Upland shapes');
  await expect(uplands).toHaveAttribute('data-shape-layer', 'uplands');
  await expect(uplands).toHaveAttribute('data-checker', 'false');
  const panel = page.getByRole('complementary', { name: 'Study controls' });
  await expect(panel.getByRole('link', { name: 'Base shapes', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('slider')).toHaveCount(0);
  await expect(panel.getByText(/Cliff material|Wrapping|Texture/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Rotate island right' }).click();
  await expect(uplands).toHaveAttribute('data-view', '1');
  await page.goto('/#/base?seed=902486&view=1');
  const base = page.getByRole('img', { name: 'Proposed coastline', exact: true });
  await expect(base).toBeVisible();
  await expect(base).toHaveAttribute('data-view', '1');
  await expect(uplands).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Seed', exact: true })).toHaveValue('902486');
  await expect(page).toHaveTitle('Base shapes');
  await expect(panel.getByRole('link', { name: 'Upland shapes', exact: true })).toHaveCount(0);
  expect(new URL(page.url()).hash).not.toContain('cliffMaterial');
});

test('retains the upland canvas when switching layouts at narrow width', async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 900 });
  await page.goto('/#/uplands?seed=902479');
  const first = page.locator('[data-shape-layer="uplands"]').first();
  await expect(first).toBeVisible();
  await first.evaluate(node => node.setAttribute('data-retained-test', 'first'));
  await page.getByRole('button', { name: 'Four islands' }).click();
  await expect(page.locator('[data-shape-layer="uplands"]')).toHaveCount(4);
  await page.getByRole('button', { name: 'One island' }).click();
  await expect(first).toHaveAttribute('data-retained-test', 'first');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
