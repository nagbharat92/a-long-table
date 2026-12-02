import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { treatmentFor } from '../../src/style-study/treatments';
import { presentationImage } from './island-presentation';

test.use({ reducedMotion: 'reduce' });
const styles = ['baseline', 'diorama', 'storybook', 'coastal'] as const;
const imageHash = async (canvas: Parameters<typeof presentationImage>[0]) =>
  createHash('sha256').update(await presentationImage(canvas)).digest('hex');

for (const seed of [902479, 902486]) {
  test(`four treatments retain paused scene state and restore exact baseline, seed ${seed}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`/#/style?seed=${seed}&water=still&cloudMotion=still`);
    const root = page.locator('[data-route="style"]');
    const canvas = page.locator('[data-island-surface]');
    await expect(root).toHaveAttribute('data-ready', 'true');
    const select = page.getByRole('combobox', { name: 'Visual style', exact: true });
    await expect(select.locator('option')).toHaveText(['Baseline', 'Patterned diorama', 'Soft storybook pixels', 'Graphic coastal']);
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await page.locator('.landform-canvas-frame').evaluate(node => { node.scrollLeft = 71; node.scrollTop = 39; });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const state = () => canvas.evaluate((node: HTMLCanvasElement) => {
      const frame = node.closest('.landform-canvas-frame')!;
      const { style, styleRecipe, styleRevisions, styleDraws, styleRenderer, ...snapshot } = window.__pilot!.snapshot() as Record<string, unknown>;
      return {
        snapshot, zoom: node.dataset.magnification, yaw: node.dataset.yaw,
        time: node.dataset.waterTime, cloudTime: node.dataset.cloudTime,
        left: frame.scrollLeft, top: frame.scrollTop,
      };
    });
    const baseline = await imageHash(canvas);
    const before = await state();
    const images = new Set([baseline]);
    for (const style of styles.slice(1)) {
      await select.selectOption(style);
      await expect(root).toHaveAttribute('data-style', style);
      expect(await state()).toEqual(before);
      expect(new URL(page.url()).hash).toContain(`style=${style}`);
      const image = await imageHash(canvas);
      images.add(image);
      await page.waitForTimeout(150);
      expect(await imageHash(canvas)).toBe(image);
    }
    expect(images.size).toBe(4);
    await select.selectOption('baseline');
    expect(await imageHash(canvas)).toBe(baseline);
    expect(await state()).toEqual(before);
    expect(new URL(page.url()).hash).toContain('style=baseline');
    expect(errors).toEqual([]);
  });
}

test('style and GPU finish survive rotation and reload without leaking to island', async ({ page }) => {
  await page.goto('/#/style?style=diorama&water=still&cloudMotion=still');
  const root = page.locator('[data-route="style"]');
  const canvas = page.locator('[data-island-surface]');
  const select = page.getByRole('combobox', { name: 'Visual style', exact: true });
  await expect(root).toHaveAttribute('data-ready', 'true');
  const persisted = async () => {
    expect(new URL(page.url()).hash).toContain('style=diorama');
    await expect(select).toHaveValue('diorama');
  };
  await page.getByRole('button', { name: 'Rotate island right', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-turning', 'false');
  await persisted();
  await page.getByRole('slider', { name: 'Contrast', exact: true }).fill('1.4');
  await expect(root).toHaveAttribute('data-style-revision', '1');
  await page.getByRole('button', { name: 'Rotate island right', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-turning', 'false');
  expect(new URL(page.url()).hash).toContain('styleContrast=1.4');
  await persisted();
  await page.reload();
  await expect(root).toHaveAttribute('data-ready', 'true');
  await persisted();
  await expect(page.getByRole('slider', { name: 'Contrast', exact: true })).toHaveValue('1.4');
  await page.goto('/#/island?seed=902479&style=diorama&water=still');
  await expect(page.locator('[data-route="island"]')).toHaveAttribute('data-ready', 'true');
  await expect(select).toHaveCount(0);
  expect(new URL(page.url()).hash).not.toContain('style=');
});

for (const cpu of [false, true]) {
  test(`URL diagnostic bypass remains read-only on ${cpu ? 'CPU fallback' : 'GPU'}`, async ({ page }) => {
    test.setTimeout(120000);
    if (cpu) await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        return type.includes('webgl') ? null : Reflect.apply(get, this, [type, ...args]);
      } as typeof get;
    });
    const canvas = page.locator('[data-island-surface]');
    for (const diagnostic of ['checker=1', 'wireframe=1', 'regions=1', 'groundMask=1', 'projection=plan', 'appearance=blockout']) {
      await page.goto(`/#/style?water=still&cloudMotion=still&${diagnostic}`);
      await expect(page.locator('[data-route="style"]')).toHaveAttribute('data-ready', 'true');
      const original = await imageHash(canvas);
      await page.goto(`/#/style?style=diorama&water=still&cloudMotion=still&${diagnostic}`);
      await expect(page.locator('[data-route="style"]')).toHaveAttribute('data-ready', 'true');
      expect(await imageHash(canvas)).toBe(original);
    }
  });
}

for (const query of ['style=unknown', 'style=', 'style=diorama&style=coastal']) {
  test(`invalid style URL is rejected: ${query}`, async ({ page }) => {
    await page.goto(`/#/style?${query}`);
    await expect(page.getByRole('alert')).toContainText(query.includes('&') ? 'Duplicate style.' : 'Unknown island style:');
    await expect(page.locator('[data-island-surface]')).toHaveCount(0);
  });
}

test.describe('live orbit style comparison', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('keeps the active turn and both paused clocks when switching styles', async ({ page }) => {
    await page.goto('/#/style?water=still&cloudMotion=still');
    const canvas = page.locator('[data-island-surface]');
    await expect(page.locator('[data-route="style"]')).toHaveAttribute('data-ready', 'true');
    const initial = await page.evaluate(() => window.__pilot!.snapshot());
    const during = await page.evaluate(() => {
      const surface = document.querySelector<HTMLElement>('[data-island-surface]')!;
      document.querySelector<HTMLButtonElement>('[aria-label="Rotate island right"]')!.click();
      const select = document.querySelector<HTMLSelectElement>('[aria-label="Visual style"]')!;
      select.value = 'diorama';
      select.dispatchEvent(new Event('change'));
      return { turning: surface.dataset.turning, time: surface.dataset.waterTime, cloudTime: surface.dataset.cloudTime };
    });
    expect(during).toEqual({ turning: 'true', time: '0.000', cloudTime: '0.000' });
    await expect(canvas).toHaveAttribute('data-turning', 'false');
    await expect(canvas).toHaveAttribute('data-view', '1');
    await expect(page.locator('[data-route="style"]')).toHaveAttribute('data-style', 'diorama');
    expect(new URL(page.url()).hash).toContain('style=diorama');
    const final = await page.evaluate(() => window.__pilot!.snapshot());
    expect(final).toMatchObject({ ...(initial as object), view: 1, style: 'diorama', styleRevisions: 1, styleDraws: 1 });
  });
});

test('water GLSL matches the generated CPU palette at world-anchored samples', async ({ page }) => {
  await page.goto('/');
  for (const style of ['diorama', 'storybook', 'coastal'] as const) {
    const treatment = treatmentFor(style)!;
    const samples = Array.from({ length: 80 }, (_, i) => ({
      color: [20 + i * 19 % 220, 30 + i * 23 % 210, 45 + i * 29 % 200] as const,
      x: (i * 3.17) - 117, y: i * 5.31 - 94,
    }));
    const actual = await page.evaluate(({ glsl, samples }) => {
      const gl = document.createElement('canvas').getContext('webgl')!;
      const program = gl.createProgram()!;
      for (const [type, source] of [
        [gl.VERTEX_SHADER, 'attribute vec2 p; void main(){gl_Position=vec4(p,0.,1.);}'],
        [gl.FRAGMENT_SHADER, `precision highp float; uniform vec3 c; uniform vec2 p; ${glsl} void main(){gl_FragColor=vec4(studyWater(c,p),1.);}`],
      ] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source); gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader)!);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program)!);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, 'p');
      gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      const result = samples.map(sample => {
        gl.uniform3f(gl.getUniformLocation(program, 'c'), ...sample.color.map(v => v / 255) as [number, number, number]);
        gl.uniform2f(gl.getUniformLocation(program, 'p'), sample.x, sample.y);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const pixel = new Uint8Array(4); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        return [...pixel].slice(0,3);
      });
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return result;
    }, { glsl: treatment.waterGLSL, samples });
    expect(actual).toEqual(samples.map(s => [...treatment.water(s.color, s.x, s.y)]));
  }
});
