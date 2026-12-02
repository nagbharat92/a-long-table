import { expect, test } from '@playwright/test';
import { reliefMeshLayout, reliefMeshVertex } from '../../src/shape-study/relief-mesh';

test('uses the Lowlands UI kit without changing the Upland shapes skin', async ({ page }) => {
  await page.goto('/#/lowlands?seed=236098');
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
  await page.goto('/#/lowlands?seed=784073');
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
  await page.goto('/#/lowlands?seed=902479');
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

test('compares both Lowlands coastlines at the same scale in plan and oblique views', async ({ page }) => {
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=236098');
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
  await page.goto('/#/lowlands?seed=381454');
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=381452&coastSplit=1&shoreColors=0&erosionChannel=0&coastStrait=cliff&coastRelief=0&view=2');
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=381452&view=2&coastView=oblique&coastRelief=12&coastStrait=0&erosionChannel=0&shoreColors=1');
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
  await page.goto('/#/lowlands?seed=381454&studyView=grid&studySeeds=381454,381453,381452,270813&shoreColors=0&erosionChannel=0');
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
  await page.goto('/#/lowlands?seed=381454&studyView=grid&studySeeds=381454,270813,270813,270813');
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
  await page.goto('/#/lowlands?seed=270813&coastView=oblique&coastSplit=1');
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
  await page.goto('/#/lowlands?seed=77574');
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=270813&view=3&coastView=oblique&coastGrid=1&coastVariation=3&coastSize=6&coastNoise=474&breakupCoverage=100&coastLobe=13&breakupReach=24&erosionChannel=0.5&coastSplit=1&shoreColors=0');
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=270813&view=3&coastRelief=12&coastSplit=1');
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=270813&view=3&coastSplit=1&shoreColors=0');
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=270813&coastSplit=1&shoreColors=0&beachGradeWidth=12&reefCoverage=0');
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=236098&view=2&coastSeabed=1&shelfWidth=22&shelfCount=5&shelfFlow=0&reefCoverage=0');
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=270813&view=3&coastSplit=1');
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=270813&coastRelief=9&hillSpread=65&shoreColors=0');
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=270813&coastRelief=12&coastView=oblique&coastSplit=1');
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=270813&coastView=oblique&coastRelief=3&coastSplit=1');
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
  await page.goto('/#/lowlands?seed=902479&coastSplit=1');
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

test('retired Lowlands parameters do not change the proposal', async ({ page }) => {
  const url = '/#/lowlands?seed=902479&coastVariation=0';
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=77574&coastVariation=3&coastSize=6&coastNoise=474&erosionChannel=0&beachProtection=0&coastSplit=1&shoreColors=0');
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
  await page.goto('/#/lowlands?lowlandsRevision=v1&seed=77574&coastVariation=3&coastSize=6&coastNoise=474&coastLobe=26&breakupReach=25&erosionChannel=6&breakupCoverage=100&beachProtection=0&coastSplit=1&shoreColors=0');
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
  await expect(panel.getByRole('link', { name: 'Lowlands', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('slider')).toHaveCount(0);
  await expect(panel.getByText(/Cliff material|Wrapping|Texture/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Rotate island right' }).click();
  await expect(uplands).toHaveAttribute('data-view', '1');
  await page.goto('/#/lowlands?seed=902486&view=1');
  const lowlands = page.getByRole('img', { name: 'Proposed coastline', exact: true });
  await expect(lowlands).toBeVisible();
  await expect(lowlands).toHaveAttribute('data-view', '1');
  await expect(uplands).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Seed', exact: true })).toHaveValue('902486');
  await expect(page).toHaveTitle('Lowlands');
  await expect(panel.getByRole('heading', { name: 'Lowlands', exact: true })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Upland shapes', exact: true })).toHaveCount(0);
  expect(new URL(page.url()).hash).not.toContain('cliffMaterial');
});

test('opens old Base URLs on the canonical Lowlands route without losing settings', async ({ page }) => {
  await page.goto('/#/base?seed=902486&view=1&coastView=oblique&coastSplit=1');
  await expect(page.locator('[data-route="lowlands"][data-ready="true"]')).toBeVisible();
  await expect(page).toHaveTitle('Lowlands');
  const [path, query] = new URL(page.url()).hash.split('?');
  expect(path).toBe('#/lowlands');
  const parameters = new URLSearchParams(query);
  expect(Object.fromEntries(parameters)).toMatchObject({
    seed: '902486', view: '1', coastView: 'oblique', coastSplit: '1',
  });
  await expect(page.getByRole('textbox', { name: 'Seed', exact: true })).toHaveValue('902486');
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
