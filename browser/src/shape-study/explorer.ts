import '../pilot/world-family.css';
import '../pilot/study-side-panel.css';
import './base-coast.css';
import { mountRetainedStudy, type StudyViewController, type StudyViewOptions } from '../pilot/retained-study';
import { studyLayout } from '../pilot/study';
import { createStudyNavigation } from '../pilot/study-navigation';
import { createViewHud, viewBar, viewChoices, viewIconButton } from '../pilot/view-hud';
import { bindViewportNavigation } from '../pilot/viewport-camera';
import { el, slider, type PilotShell } from '../pilot/ui';
import { islandOrbitCenter, islandOrbitViewport, islandTurnProgress, islandViewFromParameters, QUARTER_TURN } from '../world-family/core/island-view';
import { generateIslandLandform } from '../world-family/core/island-landform';
import { drawLandform, type LandPalette } from '../world-family/render/landform-study';
import { DEFAULT_SUN, sunParameters, sunSettingsFromParameters, validateSunSettings, type SunSettings } from '../world-family/render/island-sun';
import { createSunControls } from '../world-family/sun-controls';
import { shapeMeshForIsland, type ShapeStudy } from './mesh';
import { carveBaseCoast } from './base-coast';
import { planCoastStrait } from './coast-strait';
import { createCoastGpu } from './coast-gpu';
import { allCoastFields, beachFields, cliffFields, coastFields, coastUnits, erosionFields, readCoastSettings, reliefFields, seabedFields } from './coast-settings';
import { baseFeedback, baseSeedForm, baseViewBar, baseViewControls, prepareBaseUi } from './base-ui';
import { accordion as kitAccordion, button as kitButton, checkbox, slider as kitSlider } from './ui-kit/ui-kit.js';
import { persistWaterPlane, waterBackdrop, waterPlaneFromParameters, type WaterPlaneSettings } from '../water-plane/surface';
import { createWaterPlaneControls } from '../water-plane/controls';
import { createWaterMotion } from '../water-plane/motion';
import type { WaveSettings } from '../water-plane/wave-settings';
import type { SeaFogSettings, SeaFogView } from '../texture-study/lowlands/sea-fog';

const palette: LandPalette = {
  water: [0, 0, 0],
  top: [208, 208, 204],
  light: [172, 172, 168],
  middle: [132, 132, 129],
  dark: [96, 96, 94],
  levels: [[208, 208, 204]],
};
const labels = { base: 'Base shapes', uplands: 'Upland shapes' };
type LowlandsTerrain = typeof import('../texture-study/terrain-surface');

export async function mountShapeStudy(shell: PilotShell, input: URLSearchParams, study: ShapeStudy | 'hud') {
  const hudPreview = study === 'hud';
  const layer = study === 'hud' ? 'base' : study;
  shell.root.querySelector('.p-route-nav')?.remove();
  // Keep the preview controller mounted so it can follow navigation to other explorers.
  shell.previewControls.closest('details')?.replaceWith(shell.previewControls);
  shell.previewControls.hidden = true;
  if (!hudPreview) shell.root.classList.add('has-study-side-panel');
  const parameters = new URLSearchParams();
  const panelPreview = shell.root.dataset.route === 'ui';
  const isBaseShapes = shell.root.dataset.route === 'base';
  const terrain = isBaseShapes ? await import('../texture-study/terrain-surface') : undefined;
  if (panelPreview) prepareBaseUi(shell);
  const useKit = isBaseShapes || panelPreview;
  if (panelPreview) parameters.set('component', hudPreview ? 'view-hud' : 'side-panel');
  if (hudPreview) parameters.set('coastView', 'oblique');
  const strait = input.get('coastStrait');
  if (isBaseShapes && (strait === '0' || strait === '1')) parameters.set('coastStrait', strait);
  for (const key of ['seed', 'view', 'studyView', 'studySeeds',
    ...(layer === 'base' ? ['coastView', 'coastSplit', 'shoreColors', 'coastSun', 'coastSeabed', ...allCoastFields.map(field => field.param),
      ...sunParameters(DEFAULT_SUN).keys()] : [])]) {
    const value = input.get(key);
    if (value !== null) parameters.set(key, value);
  }
  if (!/^\d{1,6}$/.test(parameters.get('seed') ?? '902479')) {
    throw new Error('Island seed must be a whole number from 0 to 999999.');
  }
  islandViewFromParameters(parameters);
  if (layer === 'base') {
    const settings = readCoastSettings(parameters, terrain?.LOWLANDS_DEFAULTS);
    for (const field of allCoastFields) if (parameters.has(field.param)) parameters.set(field.param, String(settings[field.key]));
  }
  if (terrain) {
    persistWaterPlane(parameters, waterPlaneFromParameters(input));
    terrain.persistSeaFog(parameters, terrain.readSeaFog(input));
    terrain.persistWaves(parameters, terrain.readWaves(input));
  }
  if (hudPreview) shell.root.classList.add('p-world-family');
  else studyLayout(shell, panelPreview ? 'Side panel' : labels[layer],
      layer === 'base' ? 'Shape the coastline and compare it with the original.' : 'Raised terrain only.');
  const host = el('div', 'study-view-dock');
  const bar = viewBar('View controls');
  if (useKit) baseViewBar(bar);
  const row = el('div', 'view-hud-row');
  row.append(bar);
  host.append(row);
  const eligibleViews = new Set<HTMLElement>();
  let windingCheckbox: HTMLInputElement | undefined;
  return mountRetainedStudy(shell, parameters, (target, next, options) => mountView(
    target, next, options, layer, isBaseShapes ? (eligible, checkbox) => {
      if (eligible) eligibleViews.add(target.stage);
      else eligibleViews.delete(target.stage);
      windingCheckbox ??= checkbox;
      if (windingCheckbox) windingCheckbox.disabled = eligibleViews.size === 0;
    } : undefined, terrain,
  ), { host, element: bar, layout: (...args) => {
    const layout = viewChoices(...args);
    if (useKit) baseViewControls(layout.element);
    return layout;
  } }, useKit ? { seedForm: baseSeedForm, feedback: baseFeedback } : undefined);
}

async function mountView(
  shell: PilotShell, parameters: URLSearchParams, options: StudyViewOptions, layer: ShapeStudy,
  updateWindingAvailability?: (eligible: boolean, checkbox?: HTMLInputElement) => void,
  terrain?: LowlandsTerrain,
): Promise<StudyViewController> {
  const useKit = shell.root.classList.contains('alt-base');
  let seed = Number(parameters.get('seed'));
  let view = islandViewFromParameters(parameters);
  let yaw = view * QUARTER_TURN;
  let turnFrame = 0;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const readProjection = (params: URLSearchParams): 'plan' | 'oblique' =>
    layer === 'base' && (params.get('coastView') ?? (terrain ? 'oblique' : 'plan')) !== 'oblique' ? 'plan' : 'oblique';
  const readToggle = (params: URLSearchParams, key: string) => (params.get(key) ?? (terrain ? '1' : '0')) === '1';
  let projection = readProjection(parameters);
  let split = !options.embedded && parameters.get('coastSplit') === '1';
  let showShore = parameters.get('shoreColors') !== '0';
  let sunEnabled = readToggle(parameters, 'coastSun');
  let showSeabed = readToggle(parameters, 'coastSeabed');
  let windingChannel = parameters.get('coastStrait') !== '0';
  let sun = sunSettingsFromParameters(parameters);
  let water = terrain ? waterPlaneFromParameters(parameters) : undefined;
  let seaFog = terrain?.readSeaFog(parameters);
  let waves = terrain?.readWaves(parameters);
  let waveControls: ReturnType<LowlandsTerrain['createWaveControls']> | undefined;
  let waterControls: ReturnType<typeof createWaterPlaneControls> | undefined;
  const canShowWaves = () => projection === 'oblique' && Boolean(water?.plane && water.opacity > 0);
  const ripples = () => Boolean(water && (water.islandReflection > 0 || (showSeabed && water.opacity < 100 && water.refraction > 0)));
  function syncWaves() {
    waterControls?.setView(projection === 'oblique', showSeabed);
    if (waves) waveControls?.set(waves, canShowWaves(), reducedMotion.matches, ripples());
    waterMotion?.sync();
  }
  const fogPass = () => seaFog?.mode === 'custom' ? 2 : seaFog?.mode === 'reference' ? 1 : undefined;
  const generate = (value: number) => {
    if (terrain) {
      const proposed = terrain.createTextureLowlands(value);
      return { triangles: proposed.triangles, proposed };
    }
    const island = generateIslandLandform(value);
    const coast = layer === 'base' ? carveBaseCoast(island.world) : undefined;
    return {
      triangles: shapeMeshForIsland(island, layer),
      proposed: coast && {
        ...coast,
        world: island.world,
        beachCells: island.beach.landSurfaces,
        strait: updateWindingAvailability ? planCoastStrait({ ...island.world, cells: coast.land }) : undefined,
      },
    };
  };
  let { triangles, proposed } = generate(seed);
  let settings = readCoastSettings(parameters, terrain?.LOWLANDS_DEFAULTS);
  let pending = 0;
  const baseline = { ...readCoastSettings(new URLSearchParams()), grid: 4, variation: 0, channel: 0 };
  let generationCount = 1;
  let visible = true;
  let dirty = true;
  let destroyed = false;
  let contextLost = false;
  let windingCheckbox: HTMLInputElement | undefined;
  function syncWindingAvailability() {
    updateWindingAvailability?.(visible && Boolean(proposed?.strait), windingCheckbox);
  }
  const figure = el('figure', 'landform-figure shape-study-figure view-hud-host');
  const frame = el('div', 'landform-canvas-frame');
  frame.style.position = 'relative';
  frame.tabIndex = 0;
  const canvas = el('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', labels[layer]);
  canvas.dataset.shapeLayer = layer;
  const empty = el('p', 'p-muted', 'No upland shapes on this seed.');
  empty.style.margin = 'auto';
  frame.append(canvas, empty);
  const comparison = el('div', 'base-coast-comparison');
  const nextFrame = el('div', 'landform-canvas-frame');
  const nextCanvas = el('canvas');
  const [cameraFrame, cameraCanvas] = proposed ? [nextFrame, nextCanvas] : [frame, canvas];
  const camera = createStudyNavigation(cameraFrame, cameraCanvas, shell.signal, layout);
  cameraFrame.style.removeProperty('overflow');
  const proposedLabel = el('span', 'base-coast-label', 'Proposed');
  let meshReadout: HTMLOutputElement | undefined;
  let currentGpu: ReturnType<typeof createCoastGpu> | undefined;
  let proposedGpu: ReturnType<typeof createCoastGpu> | undefined;
  let lowlandsGpu: ReturnType<LowlandsTerrain['createFlatLowlandsTerrain']> | undefined;
  const waterMotion = water && createWaterMotion(shell.signal, () => water!,
    () => visible && !destroyed && !contextLost, () => {
      try { drawProposal(); }
      catch (error) {
        contextLost = true;
        waterMotion?.stop();
        shell.showError(error);
      }
    }, reduced => canShowWaves() && waves && (waves.show || ripples()) && terrain?.wavesAnimating(waves, reduced) ? waves.speed / 100 : 0);
  reducedMotion.addEventListener('change', syncWaves, { signal: shell.signal });
  function upload() {
    if (!proposed) return;
    const { world, land, beachCells } = proposed;
    currentGpu?.upload(world.cells, world.width, world.height, world.tileSize, beachCells.keys());
    proposedGpu?.upload(land, world.width, world.height, world.tileSize, beachCells.keys(), world.seed);
    lowlandsGpu?.upload(land, world.width, world.height, world.tileSize, beachCells.keys(), world.seed);
  }
  if (layer === 'base') {
    frame.prepend(el('span', 'base-coast-label', 'Current'));
    canvas.dataset.coast = 'current';
    nextFrame.tabIndex = 0;
    nextCanvas.setAttribute('role', 'img');
    nextCanvas.setAttribute('aria-label', 'Proposed coastline');
    nextCanvas.dataset.coast = 'proposed';
    nextFrame.append(nextCanvas, proposedLabel);
    comparison.append(frame, nextFrame);
    frame.setAttribute('aria-label', 'Current coastline viewport');
    bindViewportNavigation(frame, { signal: shell.signal, pan: camera.pan, zoom: camera.zoom, fit: camera.fit });
    try {
      if (terrain) lowlandsGpu = terrain.createFlatLowlandsTerrain(nextCanvas, onLost);
      else proposedGpu = createCoastGpu(nextCanvas, onLost, true, true);
      upload();
    } catch (error) {
      currentGpu?.destroy();
      proposedGpu?.destroy();
      lowlandsGpu?.destroy();
      throw error;
    }
  }

  function onLost() {
    contextLost = true;
    waterMotion?.stop();
    shell.showError(new Error('The coastline GPU context was lost. Reload to restore the study.'));
  }
  let framing: { orbit: { center: ReturnType<typeof islandOrbitCenter>; yaw: number }; viewport: ReturnType<typeof islandOrbitViewport> } | undefined;
  let fogView: SeaFogView | undefined;
  let fogControls: ReturnType<LowlandsTerrain['createSeaFogControls']> | undefined;
  function drawProposal() {
    const pass = fogPass();
    if (!visible || !framing || !proposed || contextLost || (pass && !fogView)) return;
    const strait = windingChannel ? proposed.strait : undefined;
    const light = sunEnabled ? sun : undefined;
    if (lowlandsGpu) {
      const waterFrame = water && { ...water, seconds: waterMotion?.seconds() ?? 0 };
      const waveFrame = waves && { ...waves, seconds: waterMotion?.waveSeconds() ?? 0 };
      lowlandsGpu.render(framing.viewport, framing.orbit, projection === 'plan', settings, light,
        showSeabed, strait, showShore, waterFrame, fogView && pass && seaFog ? { view: fogView, pass, tuning: seaFog } : undefined,
        waveFrame);
    } else {
      proposedGpu?.render(framing.viewport, framing.orbit, projection === 'plan', settings, showShore,
        light, showSeabed, strait);
    }
    nextCanvas.dataset.coastStrait = strait ? 'on' : 'off';
    if (meshReadout) {
      const count = Number(nextCanvas.dataset.reliefTriangles);
      const text = count > 0 ? `${count.toLocaleString()} triangles` : 'Height field';
      meshReadout.value = text;
      meshReadout.closest('label')?.querySelector('input')?.setAttribute('aria-valuetext', text);
    }
    nextCanvas.dataset.inlets = String(proposed.inlets.length);
    nextCanvas.dataset.coastCharacter = proposed.character;
    nextCanvas.dataset.view = String(view);
  }
  function drawView() {
    if (!framing) return;
    const { viewport, orbit } = framing;
    orbit.yaw = yaw;
    cameraCanvas.dataset.yaw = String(yaw);
    cameraCanvas.dataset.turning = String(Boolean(turnFrame));
    if (proposedGpu || lowlandsGpu) {
      if (split) {
        canvas.dataset.yaw = cameraCanvas.dataset.yaw;
        currentGpu?.render(viewport, orbit, projection === 'plan', baseline, showShore);
      }
      drawProposal();
    } else {
      drawLandform(canvas, projection, palette, undefined, false, [], [], undefined, {
        triangles, viewport, camera: orbit,
      });
    }
  }
  function layout(redrawFog = true) {
    if (!visible) return;
    const viewport = framing?.viewport;
    const fog = fogPass();
    const reference = fog && terrain && viewport ? {
      width: viewport.width * terrain.COAST_BUFFER_SCALE, height: viewport.height * terrain.COAST_BUFFER_SCALE,
    } : cameraCanvas;
    if (!reference.width) return;
    const scale = camera.layout(0, reference);
    const width = `${reference.width * scale}px`, height = `${reference.height * scale}px`;
    if (proposed && split) {
      canvas.style.width = width;
      canvas.style.height = height;
      canvas.style.transform = cameraCanvas.style.transform;
    }
    if (fog && terrain && viewport) {
      const frame = { width: cameraFrame.clientWidth, height: cameraFrame.clientHeight };
      if (!frame.width || !frame.height) { fogView = undefined; return; }
      const bounds = cameraFrame.getBoundingClientRect(), root = shell.root.getBoundingClientRect();
      const style = getComputedStyle(cameraFrame);
      const bleed = {
        x: parseFloat(style.getPropertyValue('--shape-bleed-right')) > 0 ? Math.max(0, root.right - bounds.right) : 0,
        y: parseFloat(style.getPropertyValue('--shape-bleed-bottom')) > 0 ? Math.max(0, root.bottom - bounds.bottom) : 0,
      };
      const fit = terrain.fitSeaFogView(reference, frame, camera.get(), scale, bleed);
      fogView = fit.view;
      cameraCanvas.style.left = `${fit.left}px`;
      cameraCanvas.style.top = `${fit.top}px`;
      cameraCanvas.style.transform = 'none';
      cameraCanvas.style.width = `${fogView.width * fit.scale}px`;
      cameraCanvas.style.height = `${fogView.height * fit.scale}px`;
      if (redrawFog) drawProposal();
    } else {
      fogView = undefined;
      cameraCanvas.style.width = width;
      cameraCanvas.style.height = height;
    }
  }
  function render() {
    if (!visible) { dirty = true; return; }
    dirty = false;
    canvas.style.display = triangles.length ? '' : 'none';
    empty.hidden = Boolean(triangles.length);
    canvas.dataset.view = String(view);
    canvas.dataset.triangles = String(triangles.length);
    if (!triangles.length) return;
    const orbit = { center: islandOrbitCenter(triangles), yaw };
    const viewport = islandOrbitViewport(triangles, projection, orbit);
    framing = { orbit, viewport };
    if (proposed && (proposedGpu || lowlandsGpu)) {
      frame.hidden = !split;
      comparison.classList.toggle('is-split', split);
      if (split && !currentGpu) {
        currentGpu = createCoastGpu(canvas, onLost, true);
        const { world, beachCells } = proposed;
        currentGpu.upload(world.cells, world.width, world.height, world.tileSize, beachCells.keys());
      }
    }
    const fog = fogPass();
    if (fog) layout(false);
    drawView();
    if (!fog) layout();
  }
  function finishTurn() {
    cancelAnimationFrame(turnFrame);
    turnFrame = 0;
    yaw = view * QUARTER_TURN;
  }
  function turn(direction: number) {
    if (turnFrame) return;
    const start = yaw, target = start + direction * QUARTER_TURN;
    view = (view + direction + 4) % 4;
    if (!options.embedded) {
      const next = new URLSearchParams(location.hash.split('?')[1]);
      next.set('view', String(view));
      options.change(next);
    }
    if (reducedMotion.matches || document.hidden || !framing) {
      finishTurn();
      render();
      return;
    }
    let started: number | undefined;
    const tick = (now: number) => {
      started ??= now;
      const progress = reducedMotion.matches || document.hidden ? 1 : islandTurnProgress(now - started);
      try {
        if (progress === 1) {
          finishTurn();
          render();
        } else {
          yaw = start + (target - start) * progress;
          drawView();
          turnFrame = requestAnimationFrame(tick);
        }
      } catch (error) {
        finishTurn();
        shell.showError(error);
      }
    };
    turnFrame = requestAnimationFrame(tick);
  }
  const hud = createViewHud(seed, {
    rotateLeft: () => turn(-1),
    rotateRight: () => turn(1),
    zoomOut: () => camera.zoom(0.8),
    zoomIn: () => camera.zoom(1.25),
    fit: camera.fit,
  }, shell.signal);
  for (const target of proposed ? [frame, nextFrame] : [frame]) target.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    turn(event.key === 'ArrowLeft' ? -1 : 1);
  }, { signal: shell.signal });
  const projectionChoice = proposed && options.navigation ? viewChoices('Coastline view', [
    { value: 'plan', label: 'Top-down' }, { value: 'oblique', label: 'Oblique' },
  ], projection, value => {
    projection = value === 'oblique' ? 'oblique' : 'plan';
    syncWaves();
    render();
    const next = new URLSearchParams(location.hash.split('?')[1]);
    next.set('coastView', projection);
    options.change(next);
  }, shell.signal) : undefined;
  if (projectionChoice) {
    if (useKit) baseViewControls(projectionChoice.element);
    options.navigation?.append(projectionChoice.element);
  }
  if (useKit) baseViewBar(hud.controls);
  const row = el('div', 'view-hud-row');
  row.append(hud.controls);
  let local: HTMLElement | undefined;
  if (proposed) {
    local = viewBar('Local view controls');
    local.classList.add('view-hud-local');
    const control = viewIconButton('Split view', 'split', () => {
      try {
        split = !split;
        control.ariaPressed = String(split);
        render();
        if (!options.embedded) {
          const next = new URLSearchParams(location.hash.split('?')[1]);
          next.set('coastSplit', split ? '1' : '0');
          options.change(next, true);
        }
      } catch (error) { shell.showError(error); }
    }, shell.signal);
    control.ariaPressed = String(split);
    local.append(control);
    if (useKit) baseViewBar(local);
    row.append(local);
  }
  if (proposed && !options.embedded) {
    const viewTools = el('div', 'base-coast-view-tools');
    const sunControls = createSunControls(sun, changeSun, shell.signal, useKit ? { uiKit: {
      slider: (label, min, max, step, onInput) => kitSlider(label, { min, max, step, onInput, signal: shell.signal }).root,
      button: (label, onClick) => {
        const action = kitButton(label, { onClick, signal: shell.signal });
        action.classList.add('alt-base-reset-sun');
        return action;
      },
    } } : undefined);
    function changeSun(next: SunSettings) {
      try {
        sun = validateSunSettings(next);
        sunControls.update(sun, !sunEnabled);
        drawProposal();
        const url = new URLSearchParams(location.hash.split('?')[1]);
        sunParameters(sun).forEach((value, key) => url.set(key, value));
        options.change(url);
      } catch (error) { shell.showError(error); }
    }
    sunControls.update(sun, !sunEnabled);
    const checks: [label: string, param: string, checked: boolean, onValue: (value: boolean) => void][] = [
      ['Highlight beaches', 'shoreColors', showShore, value => { showShore = value; }],
      ['Show seabed', 'coastSeabed', showSeabed, value => { showSeabed = value; syncWaves(); }],
      ['Sun lighting', 'coastSun', sunEnabled, value => {
        sunEnabled = value;
        sunControls.update(sun, !sunEnabled);
      }],
    ];
    if (updateWindingAvailability) checks.push(['Winding channel', 'coastStrait', windingChannel, value => { windingChannel = value; }]);
    for (const [label, param, checked, onValue] of checks) {
      const styled = useKit ? checkbox(label, { checked }) : undefined;
      const row = styled?.root ?? el('label', 'landform-checkbox');
      const check = styled?.input ?? el('input');
      check.type = 'checkbox';
      check.checked = checked;
      if (param === 'coastStrait') {
        windingCheckbox = check;
        check.disabled = true;
      }
      check.addEventListener('change', () => {
        try {
          onValue(check.checked);
          render();
          const next = new URLSearchParams(location.hash.split('?')[1]);
          next.set(param, check.checked ? '1' : '0');
          options.change(next);
        } catch (error) { shell.showError(error); }
      }, { signal: shell.signal });
      if (!styled) row.append(check, label);
      viewTools.append(row);
    }
    shell.sessionControls.append(viewTools);
    function accordion(title: string, open = false) {
      const details = useKit ? kitAccordion(title, { open }).root : el('details', 'base-coast-controls');
      const body = el('div', 'p-world-stack');
      if (!useKit) {
        details.open = open;
        details.append(el('summary', '', title));
      }
      details.append(body);
      shell.toolsContent.append(details);
      return body;
    }
    if (terrain && seaFog) {
      fogControls = terrain.createSeaFogControls(seaFog, changeFog, shell.signal);
      accordion('Sea fog', true).append(fogControls.root);
    }
    if (water) {
      waterControls = createWaterPlaneControls(water, shell.signal, changeWater, useKit ? {
        checkbox: (label, checked) => checkbox(label, { checked }),
        range: (label, min, max, step, value, onInput) => kitSlider(label, {
          min, max, step, value, onInput, signal: shell.signal,
        }).root,
      } : undefined);
      const waterPanel = el('div', 'water-plane-controls');
      waterPanel.append(...waterControls.water);
      accordion('Water', true).append(waterPanel);
      if (terrain) {
        waveControls = terrain.createWaveControls(shell.signal, changeWaves);
        accordion('Waves', true).append(waveControls.root);
      }
      const cloudControls = el('div', 'cloud-controls');
      cloudControls.append(...waterControls.clouds);
      accordion('Clouds', true).append(cloudControls);
    }
    for (const [title, fields] of [['Base relief', reliefFields], ['Beach shape', beachFields], ['Cliff shape', cliffFields], ['Seabed', seabedFields],
      ['Coastline shape', coastFields], ['Coastal breakup', erosionFields]] as const) {
      const panel = accordion(title, title === 'Base relief');
      for (const { key, label, min, max, step } of fields) {
        const initial = key === 'grid' ? coastUnits.indexOf(settings.grid as typeof coastUnits[number]) : settings[key];
        const change = (value: number) => {
          settings = { ...settings, [key]: key === 'grid' ? coastUnits[value] : value };
          if (key !== 'seed' && key !== 'coverage' && key !== 'spread') updateUnitLabel();
          if (pending) return;
          pending = requestAnimationFrame(() => {
            pending = 0;
            try {
              drawProposal();
              const next = new URLSearchParams(location.hash.split('?')[1]);
              for (const field of allCoastFields) next.set(field.param, String(settings[field.key]));
              options.change(next);
            } catch (error) { shell.showError(error); }
          });
        };
        const row = useKit ? kitSlider(label, { min, max, step, value: initial, onInput: change, signal: shell.signal }).root
          : slider(label, min, max, step, initial, change, shell.signal);
        function updateUnitLabel() {
          if (key === 'mesh') return;
          const text = key === 'pixel' ? (settings.pixel === 0 ? 'Smooth' : settings.pixel === 100 ? 'Pixelated' : `${settings.pixel}%`)
            : key === 'shelfCount' ? `${settings.shelfCount} ${settings.shelfCount === 1 ? 'shelf' : 'shelves'}`
            : key === 'beach' || key === 'shelfBreakup' || key === 'shelfFlow' || key === 'reefCoverage'
              ? (settings[key] ? `${settings[key]}%` : 'Off')
            : (key === 'channel' || key === 'relief' || key === 'taper' || key === 'ledge' || key === 'beachWidth') && settings[key] === 0 ? 'Off'
            : `${settings[key]} world ${settings[key] === 1 ? 'unit' : 'units'}`;
          row.querySelector('input')!.setAttribute('aria-valuetext', text);
          row.querySelector('output')!.value = text;
        }
        if (key === 'mesh') meshReadout = row.querySelector('output')!;
        if (key !== 'seed' && key !== 'coverage' && key !== 'spread') updateUnitLabel();
        panel.append(row);
      }
    }
    accordion('Sun').replaceWith(sunControls.content);
  }
  figure.append(proposed ? comparison : frame, row, hud.identity);
  options.dockCamera?.(hud.controls, hud.camera, local);
  shell.stage.append(figure);
  function refreshWater() {
    if (!water || !terrain) return;
    const floor = terrain.LOWLANDS_FLOOR;
    nextFrame.style.backgroundColor = waterBackdrop(water, floor) || `rgb(${floor.join(' ')})`;
    syncWaves();
  }
  function changeWaves(next: WaveSettings) {
    if (!terrain) return;
    waves = next;
    try {
      syncWaves();
      drawProposal();
      const url = new URLSearchParams(location.hash.split('?')[1]);
      terrain.persistWaves(url, next);
      options.change(url);
    } catch (error) { shell.showError(error); }
  }
  function changeWater(next: WaterPlaneSettings) {
    water = next;
    try {
      refreshWater();
      drawProposal();
      const url = new URLSearchParams(location.hash.split('?')[1]);
      persistWaterPlane(url, next);
      options.change(url);
    } catch (error) { shell.showError(error); }
  }
  function changeFog(next: SeaFogSettings) {
    if (!terrain) return;
    const wasOn = Boolean(fogPass());
    seaFog = next;
    try {
      if (wasOn !== Boolean(fogPass())) render(); else drawProposal();
      const url = new URLSearchParams(location.hash.split('?')[1]);
      terrain.persistSeaFog(url, next);
      options.change(url);
    } catch (error) { shell.showError(error); }
  }
  try { render(); refreshWater(); }
  catch (error) { currentGpu?.destroy(); proposedGpu?.destroy(); lowlandsGpu?.destroy(); throw error; }
  syncWindingAvailability();
  const observer = new ResizeObserver(() => layout());
  observer.observe(cameraFrame);
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    waterMotion?.stop();
    updateWindingAvailability?.(false);
    cancelAnimationFrame(pending);
    finishTurn();
    observer.disconnect();
    currentGpu?.destroy();
    proposedGpu?.destroy();
    lowlandsGpu?.destroy();
  }
  shell.signal.addEventListener('abort', destroy, { once: true });
  return {
    destroy,
    generateStudyIsland(next) {
      finishTurn();
      ({ triangles, proposed } = generate(next));
      upload();
      seed = next;
      hud.setSeed(seed);
      generationCount++;
      camera.fit();
      render();
      syncWindingAvailability();
    },
    applySharedParameters(next) {
      if (!proposed) return;
      const fogWasOn = Boolean(fogPass());
      settings = readCoastSettings(next, terrain?.LOWLANDS_DEFAULTS);
      sun = sunSettingsFromParameters(next);
      sunEnabled = readToggle(next, 'coastSun');
      showSeabed = readToggle(next, 'coastSeabed');
      windingChannel = next.get('coastStrait') !== '0';
      if (terrain) {
        water = waterPlaneFromParameters(next);
        waves = terrain.readWaves(next);
        seaFog = terrain.readSeaFog(next);
        fogControls?.set(seaFog);
        refreshWater();
      }
      const nextProjection = readProjection(next);
      const nextShow = next.get('shoreColors') !== '0';
      const changed = projection !== nextProjection || showShore !== nextShow || fogWasOn !== Boolean(fogPass());
      projection = nextProjection;
      syncWaves();
      showShore = nextShow;
      projectionChoice?.set(projection);
      if (changed || !visible) render(); else drawProposal();
    },
    setStudyVisible(next) {
      visible = next;
      waterMotion?.sync();
      syncWindingAvailability();
      if (!visible && turnFrame) { finishTurn(); dirty = true; }
      if (visible) { if (dirty) render(); else layout(); }
    },
    studyCamera: () => ({ ...camera.get(), view }),
    restoreStudyCamera(next) {
      const rotated = view !== next.view || Boolean(turnFrame);
      view = next.view;
      finishTurn();
      camera.set(next);
      if (rotated || dirty) render(); else layout();
    },
    snapshot: () => ({ seed, view, layer, visible, generationCount, triangles: triangles.length, camera: camera.get() }),
  };
}
