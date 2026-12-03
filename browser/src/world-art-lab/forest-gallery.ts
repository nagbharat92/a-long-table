import { placeWorldSprite } from '../components/world-sprite';
import { action, choices, el, type PilotShell } from '../pilot/ui';
import { forestFloors, woodlandTrees } from './forest-art/catalog';
import { densities, forestCluster, forestClusterCandidates, forestClusterCount, forestPresets, type ForestPreset } from './forest-compositions';
import { createWoodlandPainter, woodlandBounds, type WoodlandScene } from './forest-scene';

const trees = new Map(woodlandTrees.map(tree => [tree.id, tree]));
const labels = { sparse: 'Sparse', medium: 'Medium', dense: 'Dense' };

function woodlandScene(placements: readonly { x: number; y: number; preset: ForestPreset }[]): WoodlandScene {
  return {
    tiles: placements.map(({ x, y, preset }) => {
      const floor = forestFloors[preset.floor];
      if (!floor) throw new Error(`Unknown forest floor in ${preset.id}.`);
      return { x, y, floor };
    }),
    objects: placements.flatMap(({ x, y, preset }) => preset.trees.map(({ tree, x: localX, y: localY, scale, mirrored }) => {
      const asset = trees.get(tree);
      if (!asset) throw new Error(`Unknown tree ${tree} in ${preset.id}.`);
      return placeWorldSprite(asset, { x: x + localX, y: y + localY }, scale, mirrored);
    })),
  };
}

function frameFor(bounds: readonly ReturnType<typeof woodlandBounds>[]) {
  const left = Math.floor(Math.min(...bounds.map(bounds => bounds.left))) - 12;
  const top = Math.floor(Math.min(...bounds.map(bounds => bounds.top))) - 12;
  const width = Math.ceil(Math.max(...bounds.map(({ left, width }) => left + width))) - left + 12;
  const height = Math.ceil(Math.max(...bounds.map(({ top, height }) => top + height))) - top + 12;
  return { left, top, width, height };
}

export async function createForestGallery({ signal }: PilotShell) {
  const images = new Map(await Promise.all([...forestFloors, ...woodlandTrees].map(async ({ src, label }) => {
    const image = new Image();
    image.src = src;
    await image.decode().catch(() => { throw new Error(`Could not load ${label}.`); });
    return [src, image] as const;
  })));
  signal.throwIfAborted();

  const painter = createWoodlandPainter(images);
  const scenes = forestPresets.map(preset => ({ preset, scene: woodlandScene([{ x: 0, y: 0, preset }]) }));
  const singleFrame = frameFor(scenes.map(({ scene }) => woodlandBounds(scene)));
  const { width, height } = singleFrame;
  const artworks = scenes.map(({ preset, scene }) => ({ preset, canvas: paint(el('canvas'), scene, singleFrame) }));

  function paint(canvas: HTMLCanvasElement, scene: WoodlandScene, { left, top, width, height }: ReturnType<typeof frameFor>) {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Forest previews require Canvas 2D.');
    ctx.translate(-left, -top);
    ctx.imageSmoothingQuality = 'high';
    painter.prepareShadows(scene, 'cast');
    painter.draw(ctx, scene, 'cast');
    return canvas;
  }

  const element = el('div', 'forest-gallery');
  const groups = el('div', 'forest-gallery-groups');
  const preview = el('section', 'world-art-lab-preview forest-gallery-preview');
  preview.setAttribute('aria-label', 'Forest preview');
  const hero = el('div', 'forest-gallery-art');
  preview.append(hero);
  const clusterControls = el('div', 'forest-cluster-controls');
  const cluster = action('Forest cluster', showCluster, signal);
  const regenerate = action('Regenerate cluster', () => {
    const next = Math.floor(Math.random() * (forestClusterCount - 1));
    variant = next < variant ? next : next + 1;
    clusterRendered = false;
    showCluster();
  }, signal);
  clusterControls.append(cluster, regenerate);
  element.append(groups, clusterControls, preview);
  const clusterCanvas = el('canvas');
  clusterCanvas.setAttribute('role', 'img');
  clusterCanvas.setAttribute('aria-label', 'Six-tile forest cluster');
  let variant = 0;
  let clusterRendered = false;
  let clusterFrame: ReturnType<typeof frameFor> | undefined;

  const selections = densities.map(density => {
    const label = labels[density];
    const group = el('section');
    group.append(el('h2', '', label));
    const items = artworks.filter(({ preset }) => preset.density === density);
    const control = choices<string>(`${label} woodland`, items.map(({ preset }) => ({ value: preset.id, label: preset.name })),
      forestPresets[0].id, select, signal);
    control.element.classList.add('world-art-lab-tiles', 'forest-gallery-tiles');
    control.element.querySelectorAll('button').forEach((button, index) => {
      const { canvas } = items[index];
      const thumbnail = el('canvas');
      thumbnail.width = 120;
      thumbnail.height = Math.round(120 * height / width);
      thumbnail.setAttribute('aria-hidden', 'true');
      const ctx = thumbnail.getContext('2d');
      if (!ctx) throw new Error('Forest thumbnails require Canvas 2D.');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height);
      button.prepend(thumbnail);
    });
    group.append(control.element);
    groups.append(group);
    return control;
  });

  function capNativeWidth() {
    const canvas = hero.querySelector('canvas')!;
    hero.style.setProperty('--forest-native-width', `${canvas.width / Math.max(1, window.devicePixelRatio)}px`);
  }
  function show(canvas: HTMLCanvasElement) {
    hero.replaceChildren(canvas);
    hero.style.setProperty('--forest-aspect', String(canvas.width / canvas.height));
    capNativeWidth();
  }
  function showCluster() {
    if (!clusterRendered) {
      // Include every possible sprite at each slot so regeneration never shifts the framing.
      clusterFrame ??= frameFor([woodlandBounds(woodlandScene(forestClusterCandidates))]);
      paint(clusterCanvas, woodlandScene(forestCluster(variant)), clusterFrame);
      clusterRendered = true;
    }
    for (const control of selections) control.set('');
    cluster.setAttribute('aria-pressed', 'true');
    regenerate.hidden = false;
    show(clusterCanvas);
  }
  function select(id: string) {
    const art = artworks.find(({ preset }) => preset.id === id);
    if (!art) throw new Error(`Unknown forest preset: ${id}`);
    for (const control of selections) control.set(id);
    art.canvas.setAttribute('role', 'img');
    art.canvas.setAttribute('aria-label', `${labels[art.preset.density]} woodland: ${art.preset.name}`);
    cluster.setAttribute('aria-pressed', 'false');
    regenerate.hidden = true;
    show(art.canvas);
  }
  window.addEventListener('resize', capNativeWidth, { signal });
  select(forestPresets[0].id);
  return element;
}
