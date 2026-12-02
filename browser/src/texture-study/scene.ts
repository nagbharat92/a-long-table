import { createStudyNavigation } from '../pilot/study-navigation';
import { el, type PilotShell } from '../pilot/ui';
import { createViewHud } from '../pilot/view-hud';
import { islandOrbitCenter, islandOrbitViewport, islandTurnProgress, islandViewFromParameters, QUARTER_TURN } from '../world-family/core/island-view';
import { DEFAULT_SUN } from '../world-family/render/island-sun';
import { createCoastGpu, createTextureLowlands, LOWLANDS_DEFAULTS } from './lowlands';
import type { BeachSettings, BeachStyle } from './beach-settings';
import type { SeabedSettings } from './seabed-settings';
import { DAYLIGHT_SUN, groundColorRgb, type GroundColorRgb, type TextureLighting } from './settings';
import type { CliffSettings } from './cliff-settings';
import type { WaterPlaneSettings } from './water-plane';

const ISLAND_SEED = 902479;

export function mountTextureScene(
  shell: PilotShell, parameters: URLSearchParams, groundColor: () => GroundColorRgb,
  ditherEnabled: () => boolean, cliffSettings: () => Readonly<CliffSettings> | undefined,
  seabedSettings: () => Readonly<SeabedSettings>,
  beachSettings: () => Readonly<BeachSettings>,
  waterSettings: () => Readonly<WaterPlaneSettings>,
  look: () => { lighting: TextureLighting; beachStyle: BeachStyle; edgeAccents: boolean },
  persistView: (view: number) => void, unavailable: () => void,
) {
  const { signal } = shell;
  const figure = el('figure', 'landform-figure view-hud-host texture-lowlands');
  const frame = el('div', 'landform-canvas-frame');
  const canvas = el('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Lowlands island and surrounding water');
  canvas.dataset.lowlandsRevision = 'v2';
  frame.tabIndex = 0;
  frame.append(canvas);
  figure.append(frame);
  shell.stage.append(figure);

  const proposed = createTextureLowlands(ISLAND_SEED);
  let view = islandViewFromParameters(parameters);
  const orbit = { center: islandOrbitCenter(proposed.triangles), yaw: view * QUARTER_TURN };
  const viewport = islandOrbitViewport(proposed.triangles, 'oblique', orbit);
  const navigation = createStudyNavigation(frame, canvas, signal, layout);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let animation = 0;
  let turning: { start: number; target: number; since?: number } | undefined;
  let cloudSeconds = 0;
  let lastCloudFrame: number | undefined;
  let background = '';
  let destroyed = false;
  let renderer: ReturnType<typeof createCoastGpu> | undefined;
  let failure: string | undefined;
  const hud = createViewHud(ISLAND_SEED, {
    rotateLeft: () => turn(-1),
    rotateRight: () => turn(1),
    zoomIn: () => navigation.zoom(1.25),
    zoomOut: () => navigation.zoom(0.8),
    fit: navigation.fit,
  }, signal);
  const bar = el('div', 'view-hud-row');
  bar.append(hud.controls);
  figure.append(hud.identity, bar);

  function layout(): void {
    if (!renderer) return;
    const scale = navigation.layout();
    canvas.style.width = `${canvas.width * scale}px`;
    canvas.style.height = `${canvas.height * scale}px`;
  }
  function redraw(): boolean {
    if (!renderer || failure || destroyed) return false;
    const seabed = seabedSettings();
    const water = waterSettings();
    const opacity = water.plane ? water.opacity / 100 : 0;
    const tint = groundColorRgb(water.color);
    const deep = groundColorRgb(seabed.colors[0]);
    const nextBackground = `rgb(${deep.map((v, i) => Math.round(v + (tint[i] - v) * opacity)).join(' ')})`;
    if (background !== nextBackground) {
      background = nextBackground;
      figure.style.backgroundColor = background;
    }
    const appearance = look();
    const sun = appearance.lighting === 'daylight' ? DAYLIGHT_SUN : DEFAULT_SUN;
    renderer.render(viewport, orbit, false, LOWLANDS_DEFAULTS, groundColor(), sun, true,
      proposed.strait, ditherEnabled(), cliffSettings(), seabed, beachSettings(), { ...water, seconds: cloudSeconds }, appearance);
    schedule();
    return true;
  }
  function cloudsMoving(): boolean {
    const settings = waterSettings();
    return settings.animate && !reducedMotion.matches &&
      (settings.shadows || settings.plane && settings.opacity > 0 && settings.reflections);
  }
  function schedule(): void {
    if (!cloudsMoving() || document.hidden) lastCloudFrame = undefined;
    if (!animation && !destroyed && !failure && !document.hidden && (turning || cloudsMoving())) {
      animation = requestAnimationFrame(tick);
    }
  }
  function tick(now: number): void {
    animation = 0;
    if (destroyed || failure || document.hidden) return;
    let dirty = false;
    if (cloudsMoving()) {
      lastCloudFrame ??= now;
      if (now - lastCloudFrame >= 1000 / 30 || turning) {
        cloudSeconds = (cloudSeconds + (now - lastCloudFrame) / 1000) % 4096;
        lastCloudFrame = now;
        dirty = true;
      }
    } else lastCloudFrame = undefined;
    if (turning) {
      turning.since ??= now;
      const progress = reducedMotion.matches ? 1 : islandTurnProgress(now - turning.since);
      orbit.yaw = turning.start + (turning.target - turning.start) * progress;
      if (progress === 1) {
        orbit.yaw = view * QUARTER_TURN;
        turning = undefined;
      }
      dirty = true;
    }
    if (dirty) redraw();
    else schedule();
  }
  function turn(direction: number): void {
    if (turning || failure) return;
    const start = orbit.yaw;
    view = (view + direction + 4) % 4;
    persistView(view);
    if (reducedMotion.matches || document.hidden) {
      orbit.yaw = view * QUARTER_TURN;
      redraw();
    } else {
      turning = { start, target: start + direction * QUARTER_TURN };
      schedule();
    }
  }
  function fail(message: string): void {
    failure = message;
    cancelAnimationFrame(animation);
    animation = 0;
    canvas.hidden = true;
    bar.hidden = true;
    const notice = el('p', 'p-muted texture-scene-notice', message);
    notice.setAttribute('role', 'status');
    frame.append(notice);
    unavailable();
  }
  frame.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    turn(event.key === 'ArrowLeft' ? -1 : 1);
  }, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(animation);
      animation = 0;
      lastCloudFrame = undefined;
      if (turning) {
        turning = undefined;
        orbit.yaw = view * QUARTER_TURN;
        redraw();
      }
    } else schedule();
  }, { signal });
  reducedMotion.addEventListener('change', schedule, { signal });
  if (!canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true })) {
    fail('Preview unavailable. This Lowlands preview requires WebGL 2.');
  } else {
    renderer = createCoastGpu(canvas, () => fail('GPU context lost. Reload to restore the preview and your texture settings.'), true, true);
    try {
      const { world, land, beachCells } = proposed;
      renderer.upload(land, world.width, world.height, world.tileSize, beachCells.keys(), world.seed);
      redraw();
      layout();
      canvas.dataset.textureRenderer = 'gpu';
    } catch (error) {
      renderer.destroy();
      throw error;
    }
  }
  const observer = new ResizeObserver(layout);
  observer.observe(frame);
  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    observer.disconnect();
    cancelAnimationFrame(animation);
    renderer?.destroy();
  }
  signal.addEventListener('abort', destroy, { once: true });
  return {
    redraw, destroy,
    snapshot: () => ({
      seed: ISLAND_SEED, view, lowlandsRevision: 'v2',
      triangles: proposed.triangles.length, grass: 0,
      windingChannel: Boolean(proposed.strait),
      textureRenderer: failure ? 'unsupported' : 'gpu',
    }),
  };
}
