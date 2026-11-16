import { GROUND_ART_FACINGS, GROUND_ART_SIZES, groundArtSeed } from './core/ground-pixel-art';
import { drawTree, drawTreeLayers, generateTree, LAYER_TREES, TREE_ASSET, TREE_BASELINE, TREE_BRANCHES, TREE_GROWTH, TREE_LAYER_SIZE, TREE_OUTLINE_COLORS, TREE_SIZE, treeOutlinePixels, treeTones, type TreeAppearance } from './core/tree-assets';
import { DEFAULT_TREE_WIND, prepareTreeMotion, TREE_MOTION_MODES, TREE_WIND_PRESETS, type TreeWind } from './core/tree-motion';
import { prepareTreeShadowStudy, TREE_SHADOW_HEIGHT } from './core/tree-shadow-study';
import { mountGroundAssetExplorer } from './ground-asset-explorer';
import type { SunSettings } from '../world-family/render/island-sun';

export function mountTreeExplorer(root: HTMLElement, parameters: URLSearchParams, signal: AbortSignal): void {
  const cache = new Map<string, ReturnType<typeof prepareTreeMotion>>();
  const shadowCache = new Map<string, [ReturnType<typeof prepareTreeShadowStudy>, ReturnType<typeof prepareTreeShadowStudy>]>();
  function drawMotion(context: CanvasRenderingContext2D, appearance: TreeAppearance, seconds: number, wind: TreeWind, offsetX = 0, offsetY = 0): void {
    const key = JSON.stringify(appearance);
    let frame = cache.get(key);
    if (!frame) {
      frame = prepareTreeMotion(appearance);
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(key, frame);
    }
    const pixels = treeOutlinePixels(frame(seconds, wind), appearance);
    const tones = treeTones(appearance);
    pixels.forEach((row, y) => row.forEach((tone, x) => {
      if (!tone) return;
      context.fillStyle = tones[tone];
      context.fillRect(x + offsetX, y + offsetY, 1, 1);
    }));
  }
  signal.addEventListener('abort', () => { cache.clear(); shadowCache.clear(); }, { once: true });
  mountGroundAssetExplorer(root, parameters, signal, {
    tab: 'trees', name: TREE_ASSET.name, title: TREE_ASSET.title,
    paletteLabel: TREE_ASSET.paletteLabel, intro: TREE_ASSET.intro,
    dimensions: TREE_SIZE, shapes: TREE_ASSET.shapes, palettes: TREE_ASSET.palettes,
    sizes: GROUND_ART_SIZES, facings: GROUND_ART_FACINGS,
    defaultSeed: 9,
    seed: value => groundArtSeed(value, 'Tree'),
    generate: generateTree,
    draw: drawTree,
    companion: { label: 'Layered color study', dimensions: TREE_LAYER_SIZE, draw: drawTreeLayers },
    shadowStudy: {
      height: TREE_SHADOW_HEIGHT,
      groundStart: TREE_BASELINE - 4,
      draw(single, layered, appearance, seconds, wind, groundColor, sun: SunSettings) {
        const components = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(groundColor);
        if (!components || components.slice(1).some(value => Number(value) > 255)) {
          throw new Error(`Unsupported tree ground color: ${groundColor}`);
        }
        const ground = components.slice(1).map(Number) as [number, number, number];
        const key = `${JSON.stringify(appearance)}:${groundColor}`;
        let frames = shadowCache.get(key);
        if (!frames) {
          frames = [prepareTreeShadowStudy(appearance, false, ground), prepareTreeShadowStudy(appearance, true, ground)];
          if (shadowCache.size >= 24) shadowCache.delete(shadowCache.keys().next().value!);
          shadowCache.set(key, frames);
        }
        for (const [context, frame] of [[single, frames[0]], [layered, frames[1]]] as const) {
          const image = context.createImageData(context.canvas.width, context.canvas.height);
          image.data.set(frame(seconds, wind, sun).pixels);
          context.putImageData(image, 0, 0);
        }
      },
    },
    motion: {
      modes: TREE_MOTION_MODES, presets: TREE_WIND_PRESETS, defaults: DEFAULT_TREE_WIND,
      draw(context, appearance, seconds, wind) {
        context.clearRect(0, 0, TREE_SIZE.width, TREE_SIZE.height);
        drawMotion(context, appearance, seconds, wind);
      },
      drawCompanion(context, appearance, seconds, wind) {
        context.clearRect(0, 0, TREE_LAYER_SIZE.width, TREE_LAYER_SIZE.height);
        LAYER_TREES.forEach((layer, index) => {
          drawMotion(context, { ...appearance, ...layer, seed: (appearance.seed + index * 73) >>> 0 }, seconds, wind, layer.x, layer.y);
        });
        drawMotion(context, appearance, seconds, wind, 76, 5);
      },
    },
    extraToggles: [{
      title: 'Outline',
      selected: appearance => appearance.outline ?? false,
      set: (appearance, checked) => { appearance.outline = checked; },
    }],
    extraChoices: [{
      title: 'Outline color', names: TREE_OUTLINE_COLORS,
      selected: appearance => appearance.outlineColor ?? 0,
      enabled: appearance => appearance.outline ?? false,
      set: (appearance, index) => { appearance.outlineColor = index; },
    }, {
      title: 'Growth', names: TREE_GROWTH,
      selected: appearance => appearance.growth,
      set: (appearance, index) => { appearance.growth = index; },
    }, {
      title: 'Branches', names: TREE_BRANCHES,
      selected: appearance => appearance.branches ?? 0,
      set: (appearance, index) => { appearance.branches = index; },
    }],
  });
}
