import { expect, test, type Page } from '@playwright/test';

test('Gameplay opens from Home, fits at every quarter-turn and keeps camera input out of the board data', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/');
  await page.getByRole('link', { name: 'Gameplay', exact: true }).click();
  await expect(page).toHaveURL(/#\/gameplay$/);
  const canvas = page.getByRole('img', { name: /Hex island/ });
  await expect(canvas).toBeVisible();
  await expect(page.locator('.p-panel')).toBeHidden();
  await expect(page.getByRole('link', { name: 'Home', exact: true })).toHaveCount(0);
  await expect(page.locator('aside[data-parallel-preview]')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Rotate island right' })).toHaveCount(0);
  const read = () => page.evaluate(() => window.__pilot?.snapshot() as { columns: number; rows: number; yaw: number; hexes: unknown[] });
  const start = await read();
  expect(start).toMatchObject({ columns: 14, rows: 16, yaw: 0 });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    for (let turn = 0; turn < 4; turn++) {
      const regions = await canvas.evaluate((node: HTMLCanvasElement) => {
        const { width, height } = node;
        const data = node.getContext('2d')!.getImageData(0, 0, width, height).data;
        let sand = 0, slate = 0, sail = 0, clipped = 0, waterGridEdges = 0, left = width, right = 0;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          const r = data[i], g = data[i + 1], b = data[i + 2];
          if (r === 0xd3 && g === 0xb7 && b === 0x80) sand++;
          if (r === 0x77 && g === 0x7d && b === 0x8e) slate++;
          if (r === 0xf0 && g === 0xe2 && b === 0xbf) sail++;
          const terrain = (r === 0xd3 && g === 0xb7 && b === 0x80) || (r === 0x77 && g === 0x7d && b === 0x8e)
            || (r === 0x79 && g === 0xa8 && b === 0x63);
          if (terrain) { left = Math.min(left, x); right = Math.max(right, x); }
          if (terrain && (x === 0 || y === 0 || x === width - 1 || y === height - 1)) clipped++;
          if (!terrain && (x === 0 || y === 0 || x === width - 1 || y === height - 1)
            && (r !== 0x37 || g !== 0x60 || b !== 0x77)) waterGridEdges++;
        }
        return { sand, slate, sail, clipped, waterGridEdges, marginDifference: Math.abs(left - (width - 1 - right)) };
      });

      expect(regions.sand).toBeGreaterThan(100);
      expect(regions.slate).toBeGreaterThan(100);
      expect(regions.sail).toBe(0);
      expect(regions.clipped).toBe(0);
      expect(regions.marginDifference).toBeLessThan(3);
      expect(regions.waterGridEdges).toBeGreaterThan(10);
      await page.keyboard.press('e');
    }
  }
  await expect.poll(async () => (await read()).yaw).toBeCloseTo(Math.PI * 4);
  expect((await read()).hexes).toEqual(start.hexes);
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Play', exact: true })).toHaveAttribute('href', '#/play?seed=42');
});

test('Gameplay ignores zoom input and blocks pinch gestures over the game', async ({ page }) => {
  await page.goto('/#/gameplay');
  const map = page.locator('.gameplay-map');
  await expect(map).toBeVisible();
  const before = await framing(page);
  await page.mouse.move(350, 350);
  await page.mouse.wheel(0, -180);
  await page.keyboard.press('+');
  expect(await framing(page)).toEqual(before);
  await page.keyboard.press('-');
  expect(await framing(page)).toEqual(before);
  const cancelled = await map.evaluate(node => [
    new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -120 }),
    new Event('gesturestart', { bubbles: true, cancelable: true }),
    new Event('gesturechange', { bubbles: true, cancelable: true }),
  ].map(event => !node.dispatchEvent(event)));
  expect(cancelled).toEqual([true, true, true]);
  await expect(page.locator('.p-gameplay .p-stage')).toHaveCSS('touch-action', 'none');
  expect(await framing(page)).toEqual(before);
});

function framing(page: Page) {
  return page.evaluate(() => [{ x: 0, y: 0 }, { x: 10, y: 10 }].map(point => window.__pilot!.worldToScreen!(point)));
}

test('the character card drags, cancels cleanly, and follows the previewed route into landing', async ({ page }) => {
  await page.goto('/#/gameplay');
  const scene = page.locator('.p-gameplay');
  const sail = page.getByRole('button', { name: 'Warriors', exact: true });
  const hand = page.getByRole('group', { name: 'Hand' });
  const status = scene.locator('p.p-sr-only[role="status"]');
  await expect(hand.locator('.sail-slot')).toHaveCount(4);
  await expect(status).toHaveCSS('clip-path', 'inset(50%)');
  const filled = hand.locator('.sail-filled');
  const empty = hand.locator('.sail-empty').last();
  await expect(hand.locator('.sail-slot > .p-game-card.p-pixel-frame')).toHaveCount(4);
  const fan = await hand.locator('.sail-slot').evaluateAll(slots => slots.map(slot => {
    const box = slot.getBoundingClientRect();
    return { center: (box.left + box.right) / 2, top: box.top, tilt: new DOMMatrix(getComputedStyle(slot).transform).b };
  }));
  expect(fan[0].center + fan[3].center).toBeCloseTo(page.viewportSize()!.width, 1);
  expect(fan[1].center + fan[2].center).toBeCloseTo(page.viewportSize()!.width, 1);
  expect(fan[0].top).toBeCloseTo(fan[3].top, 1);
  expect(fan[1].top).toBeCloseTo(fan[2].top, 1);
  expect(fan[0].tilt).toBeCloseTo(-fan[3].tilt);
  const stowed = (await filled.boundingBox())!;
  expect(stowed.width).toBeGreaterThan(138);
  const screenHeight = page.viewportSize()!.height;
  expect((stowed.y + stowed.height - screenHeight) / stowed.height).toBeCloseTo(0.2, 1);
  await expect(empty.locator('.p-game-card')).toHaveCSS('background-color', 'rgb(23, 28, 45)');
  await empty.hover();
  await expect.poll(async () => {
    const box = (await empty.boundingBox())!;
    return Math.abs(box.y + box.height - screenHeight);
  }).toBeLessThan(3);
  const read = () => page.evaluate(() => window.__pilot?.snapshot() as {
    phase: string; boatAt: { id?: string }; eligible: string[]; route?: string[];
  });
  const start = (await read()).boatAt.id;
  const startFraming = await framing(page);
  await sail.hover();
  await expect.poll(async () => {
    const box = (await filled.boundingBox())!;
    return Math.abs(box.y + box.height - screenHeight);
  }).toBeLessThan(3);
  const pickup = async () => {
    const box = (await filled.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y - 20);
    await expect(scene).toHaveAttribute('data-sail', 'aiming');
    await expect.poll(async () => {
      const box = (await filled.boundingBox())!;
      return box.y + box.height;
    }).toBeLessThan(screenHeight - 8);
  };
  await pickup();
  await expect(hand.locator('.sail-empty').first()).toHaveCSS('filter', 'grayscale(1)');
  await page.mouse.move(2, 2);
  await page.mouse.up();
  await expect(scene).toHaveAttribute('data-sail', 'ready');
  expect((await read()).boatAt.id).toBe(start);
  await expect.poll(async () => Math.hypot(...(await framing(page)).flatMap((point, i) =>
    [point.x - startFraming[i].x, point.y - startFraming[i].y]))).toBeLessThan(1);

  await pickup();
  const target = await page.evaluate(() => {
    const board = window.__pilot!.snapshot() as { eligible: string[]; hexes: { id: string; x: number; y: number }[] };
    const hex = board.hexes.find(hex => hex.id === board.eligible[0])!;
    return { id: hex.id, ...window.__pilot!.worldToScreen!(hex) };
  });
  await page.mouse.move(target.x, target.y);
  await expect.poll(async () => (await read()).route?.at(-1)).toBe(target.id);
  await expect(status).toContainText('Beach approach:');
  const route = (await read()).route;
  await page.mouse.up();
  await expect(scene).toHaveAttribute('data-sail', 'sailing');
  await expect(sail).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(2, 2);
  await expect(sail).toHaveAttribute('aria-pressed', 'false');
  await expect(scene).toHaveAttribute('data-sail', 'landing', { timeout: 15_000 });
  expect(await read()).toMatchObject({ boatAt: { id: target.id }, route });
  await expect(sail).toBeEnabled();
  await expect(sail).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Done' })).toHaveCount(0);
  await expect(sail).toBeEnabled();
});

test('the selected person card loops idle after the pointer leaves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/#/gameplay');
  await page.mouse.move(1, 1);
  const pick = page.getByRole('button', { name: 'Warriors', exact: true });
  const card = page.getByRole('article', { name: 'Warriors', exact: true });
  await expect(card).toBeVisible();
  await expect(card).not.toHaveAttribute('data-preview-clip', /.+/);
  await pick.hover();
  await expect(card).toHaveAttribute('data-preview-clip', 'idle');
  await pick.press('Enter');
  await page.mouse.move(1, 1);
  await expect(pick).toHaveAttribute('aria-pressed', 'true');
  await expect(card).toHaveAttribute('data-preview-clip', 'idle');
  await page.keyboard.press('Escape');
  await expect(pick).toHaveAttribute('aria-pressed', 'false');
  await expect(card).not.toHaveAttribute('data-preview-clip', /.+/);
});

test('the character card has a keyboard path and reduces movement when requested', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/gameplay');
  const sail = page.getByRole('button', { name: 'Warriors', exact: true });
  const status = page.locator('.p-gameplay p.p-sr-only[role="status"]');
  await sail.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await expect(status).toContainText('Beach approach:');
  await page.keyboard.press('Escape');
  await sail.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('.p-gameplay')).toHaveAttribute('data-sail', 'landing');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(sail).toHaveCount(0);
});

test('lands the Warriors, spends the card, and starts fresh on reload', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/gameplay');
  const card = page.getByRole('button', { name: 'Warriors', exact: true });
  const read = () => page.evaluate(() => window.__pilot!.snapshot() as {
    boatAt: { id: string }; crew: { id: string; shore?: string }[]; landing: { id: string; remaining: number }[];
  });

  test('inspects built tiles without changing sail targeting', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/gameplay');
    const map = page.getByRole('img', { name: /Hex island/ });
    await map.focus();
    await map.press('Enter');
    const card = page.getByRole('article', { name: 'Inspect' });
    await expect(card.getByRole('heading', { name: 'Pasture' })).toBeVisible();
    await card.getByRole('button', { name: 'Sheep', exact: true }).click();
    await expect(card.locator('dd')).toHaveText(['resource', 'villagers', '3', 'neutral', 'livestock', 'None']);
    await card.press('Escape');
    await expect(map).toBeFocused();
    const tower = await page.evaluate(() => {
      const board = window.__pilot!.snapshot() as { hexes: { id: string; x: number; y: number; height: number }[] };
      return window.__pilot!.worldToScreen!(board.hexes.find(hex => hex.id === '3,6')!);
    });
    await page.mouse.click(tower.x, tower.y);
    await expect(card.getByRole('heading', { name: 'Stone tower' })).toBeVisible();
    await page.getByRole('button', { name: 'Warriors', exact: true }).click();
    await expect(card).toBeHidden();
    await expect(page.locator('.p-gameplay')).toHaveAttribute('data-sail', 'aiming');
  });
  const tile = (id: string) => page.evaluate(id => {
    const board = window.__pilot!.snapshot() as { hexes: { id: string; x: number; y: number; height: number }[] };
    return window.__pilot!.worldToScreen!(board.hexes.find(hex => hex.id === id)!);
  }, id);
  await expect(page.locator('.gameplay-map')).toHaveCSS('cursor', /ui-pointers-01\.png/);
  await card.click();
  const cove = await tile('7,10');
  await page.mouse.click(cove.x, cove.y);
  await expect(page.locator('.p-gameplay')).toHaveAttribute('data-sail', 'landing');
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  const approach = await tile('13,8');
  await page.mouse.click(approach.x, approach.y);
  await expect.poll(async () => (await read()).boatAt.id).toBe('13,8');
  const [first] = (await read()).landing;
  await expect(page.getByRole('group', { name: 'Crew' })).toHaveCount(0);
  expect(first.remaining).toBe(3);
  const beach = await tile(first.id);
  await page.mouse.click(beach.x, beach.y);
  await expect(card).toHaveCount(0);
  await expect(page.locator('.sail-hand .sail-slot')).toHaveCount(3);
  expect(await read()).toMatchObject({ boatAt: { id: '13,8' }, crew: [{ id: 'warriors', shore: first.id }] });
  await expect(page.getByRole('button', { name: 'Reset', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(card).toBeEnabled();
  await expect(page.locator('.sail-hand .sail-slot')).toHaveCount(4);
  const reset = await read();
  expect(reset.boatAt.id).toBe('6,17');
  expect(reset.crew.every(person => !person.shore)).toBe(true);
});
