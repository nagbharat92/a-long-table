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
import { LOWLANDS_BASELINE_REVISION, LOWLANDS_REVISION_PARAM, lowlands, readLowlandsPresentation, readLowlandsSettings } from '../terrain/lowlands';
import { publishLowlands, resolvePublishedLowlands } from '../terrain/lowlands-publication';
import { shapeMeshForIsland, type ShapeStudy } from './mesh';
import { createCoastGpu } from './coast-gpu';
import { allCoastFields, beachFields, cliffFields, coastFields, coastUnits, erosionFields, reliefFields, seabedFields } from './coast-settings';
import { baseViewBar, baseViewControls } from './base-ui';
import { accordion as kitAccordion, button as kitButton, checkbox, slider as kitSlider } from './ui-kit/ui-kit.js';
import { benchCliffFields, benchFields, benchShapeFields, benchShelfFields, readBenchSettings } from '../benches-study/terrain';

const palette: LandPalette = {
  water: [0, 0, 0],
  top: [208, 208, 204],
  light: [172, 172, 168],
  middle: [132, 132, 129],
  dark: [96, 96, 94],
  levels: [[208, 208, 204]],
};
const labels = { base: 'Lowlands', uplands: 'Upland shapes' };

export async function mountShapeStudy(shell: PilotShell, input: URLSearchParams, study: 'lowlands' | 'uplands' | 'hud', benchPanel?: HTMLElement) {
  const hudPreview = study === 'hud';
  const layer: ShapeStudy = study === 'uplands' ? 'uplands' : 'base';
  shell.root.querySelector('.p-route-nav')?.remove();
  // Keep the preview controller mounted so it can follow navigation to other explorers.
  shell.previewControls.closest('details')?.replaceWith(shell.previewControls);
  shell.previewControls.hidden = true;
  if (!hudPreview) shell.root.classList.add('has-study-side-panel');
  const parameters = new URLSearchParams();
  const panelPreview = shell.root.dataset.route === 'ui';
  const benches = shell.root.dataset.route === 'benches';
  const isLowlands = shell.root.dataset.route === 'lowlands' || benches;
  const useKit = shell.root.dataset.skin === undefined;
  if (useKit) shell.root.classList.add('alt-base');
  if (panelPreview) parameters.set('component', hudPreview ? 'view-hud' : 'side-panel');
  if (hudPreview) parameters.set('coastView', 'oblique');
  const strait = input.get('coastStrait');
  if (isLowlands && (strait === '0' || strait === '1')) parameters.set('coastStrait', strait);
  for (const key of ['seed', 'view', 'studyView', 'studySeeds',
    ...(layer === 'base' ? [LOWLANDS_REVISION_PARAM, 'coastView', ...(!benches ? ['coastSplit'] : []), 'shoreColors', 'coastSun', 'coastSeabed', ...allCoastFields.map(field => field.param),
      ...sunParameters(DEFAULT_SUN).keys()] : [])]) {
    const value = input.get(key);
    if (value !== null) parameters.set(key, value);
  }
  if (benches) {
    if (!parameters.has('view')) parameters.set('view', '1');
    const settings = readBenchSettings(input);
    for (const field of benchFields) if (input.has(field.param)) parameters.set(field.param, String(settings[field.key]));
  }
  if (!/^\d{1,6}$/.test(parameters.get('seed') ?? '902479')) {
    throw new Error('Island seed must be a whole number from 0 to 999999.');
  }
  islandViewFromParameters(parameters);
  const revision = layer === 'base' ? resolvePublishedLowlands(localStorage, parameters.get(LOWLANDS_REVISION_PARAM) ?? undefined) : undefined;
  if (revision) {
    const settings = readLowlandsSettings(parameters, revision);
    for (const field of allCoastFields) if (parameters.has(field.param)) parameters.set(field.param, String(settings[field.key]));
  }
  if (hudPreview || benches) shell.root.classList.add('p-world-family');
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
    target, next, options, layer, revision, isLowlands ? (eligible, checkbox) => {
      if (eligible) eligibleViews.add(target.stage);
      else eligibleViews.delete(target.stage);
      windingCheckbox ??= checkbox;
      if (windingCheckbox) windingCheckbox.disabled = eligibleViews.size === 0;
    } : undefined, benchPanel,
  ), { host, element: bar, layout: (...args) => {
    const layout = viewChoices(...args);
    if (useKit) baseViewControls(layout.element);
    return layout;
  } });
}

async function mountView(
  shell: PilotShell, parameters: URLSearchParams, options: StudyViewOptions, layer: ShapeStudy,
  revision: ReturnType<typeof resolvePublishedLowlands> | undefined,
  updateWindingAvailability?: (eligible: boolean, checkbox?: HTMLInputElement) => void,
  benchPanel?: HTMLElement,
): Promise<StudyViewController> {
  const useKit = shell.root.classList.contains('alt-base');
  const compareCoast = shell.root.dataset.route !== 'benches';
  let seed = Number(parameters.get('seed'));
  let view = islandViewFromParameters(parameters);
  let yaw = view * QUARTER_TURN;
  let turnFrame = 0;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const presentation = revision && readLowlandsPresentation(parameters, revision.source);
  let projection = presentation?.projection ?? 'oblique';
  let split = compareCoast && !options.embedded && parameters.get('coastSplit') === '1';
  let showShore = parameters.get('shoreColors') !== '0';
  let sunEnabled = parameters.get('coastSun') === '1';
  let showSeabed = presentation?.showSeabed ?? false;
  const windingEnabled = (params: URLSearchParams) =>
    params.has('coastStrait') ? params.get('coastStrait') !== '0' : revision?.windingChannel ?? true;
  let windingChannel = windingEnabled(parameters);
  let sun = sunSettingsFromParameters(parameters);
  const generate = (value: number) => {
    if (revision) {
      const { triangles, ...proposed } = revision.generate(value);
      return { triangles, proposed };
    }
    return { triangles: shapeMeshForIsland(generateIslandLandform(value), layer), proposed: undefined };
  };
  let { triangles, proposed } = generate(seed);
  let settings = readLowlandsSettings(parameters, revision);
  let benchSettings = compareCoast ? undefined : readBenchSettings(parameters);
  let benchReadout: HTMLOutputElement | undefined;
  const changedFields = new Set<typeof allCoastFields[number]>();
  let pending = 0;
  const baseline = { ...lowlands.resolve(LOWLANDS_BASELINE_REVISION).defaults, grid: 4, variation: 0, channel: 0 };
  let generationCount = 1;
  let visible = true;
  let dirty = true;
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
  if (revision) nextCanvas.dataset.lowlandsRevision = revision.id;
  const [cameraFrame, cameraCanvas] = proposed ? [nextFrame, nextCanvas] : [frame, canvas];
  const camera = createStudyNavigation(cameraFrame, cameraCanvas, shell.signal, layout);
  cameraFrame.style.removeProperty('overflow');
  let meshReadout: HTMLOutputElement | undefined;
  let currentGpu: ReturnType<typeof createCoastGpu> | undefined;
  let proposedGpu: ReturnType<typeof createCoastGpu> | undefined;
  function upload() {
    if (!proposed) return;
    const { world, land, beachCells } = proposed;
    currentGpu?.upload(world.cells, world.width, world.height, world.tileSize, beachCells.keys());
    proposedGpu?.upload(land, world.width, world.height, world.tileSize, beachCells.keys(), world.seed);
  }
  if (layer === 'base') {
    nextFrame.tabIndex = 0;
    nextCanvas.setAttribute('role', 'img');
    nextCanvas.setAttribute('aria-label', compareCoast ? 'Proposed coastline' : 'Island coastline');
    nextCanvas.dataset.coast = 'proposed';
    nextFrame.append(nextCanvas);
    if (compareCoast) {
      frame.prepend(el('span', 'base-coast-label', 'Current'));
      canvas.dataset.coast = 'current';
      nextFrame.append(el('span', 'base-coast-label', 'Proposed'));
      comparison.append(frame);
      frame.setAttribute('aria-label', 'Current coastline viewport');
      bindViewportNavigation(frame, { signal: shell.signal, pan: camera.pan, zoom: camera.zoom, fit: camera.fit });
    }
    comparison.append(nextFrame);
    try {
      proposedGpu = createCoastGpu(nextCanvas, onLost, true, true);
      upload();
    } catch (error) {
      currentGpu?.destroy();
      proposedGpu?.destroy();
      throw error;
    }
  }

  function onLost() { shell.showError(new Error('The coastline GPU context was lost. Reload to restore the study.')); }
  let framing: { orbit: { center: ReturnType<typeof islandOrbitCenter>; yaw: number }; viewport: ReturnType<typeof islandOrbitViewport> } | undefined;
  function drawProposal() {
    if (!visible || !framing || !proposedGpu || !proposed) return;
    const strait = updateWindingAvailability && windingChannel ? proposed.strait : undefined;
    proposedGpu.render(framing.viewport, framing.orbit, projection === 'plan', settings, showShore,
      sunEnabled ? sun : undefined, showSeabed, strait, benchSettings);
    if (benchReadout) {
      const count = Number(nextCanvas.dataset.benchCount);
      const countText = count === 0 ? (benchSettings?.limit === 0 ? 'Off' : 'No suitable bench sites')
        : count === 1 ? '1 bench' : `${count} benches`;
      if (benchReadout.value !== countText) benchReadout.value = countText;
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
    if (proposedGpu) {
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
  function layout() {
    if (!visible || !cameraCanvas.width) return;
    const scale = camera.layout();
    cameraCanvas.style.width = `${cameraCanvas.width * scale}px`;
    cameraCanvas.style.height = `${cameraCanvas.height * scale}px`;
    if (proposed && split) {
      canvas.style.width = cameraCanvas.style.width;
      canvas.style.height = cameraCanvas.style.height;
      canvas.style.transform = cameraCanvas.style.transform;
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
    if (proposedGpu && proposed) {
      frame.hidden = !split;
      comparison.classList.toggle('is-split', split);
      if (split && !currentGpu) {
        currentGpu = createCoastGpu(canvas, onLost, true);
        const { world, beachCells } = proposed;
        currentGpu.upload(world.cells, world.width, world.height, world.tileSize, beachCells.keys());
      }
    }
    drawView();
    layout();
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
  for (const target of proposed && compareCoast ? [frame, nextFrame] : [cameraFrame]) target.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    turn(event.key === 'ArrowLeft' ? -1 : 1);
  }, { signal: shell.signal });
  const projectionChoice = proposed && options.navigation ? viewChoices('Coastline view', [
    { value: 'plan', label: 'Top-down' }, { value: 'oblique', label: 'Oblique' },
  ], projection, value => {
    projection = value === 'oblique' ? 'oblique' : 'plan';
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
  if (proposed && compareCoast) {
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
      ['Show seabed', 'coastSeabed', showSeabed, value => { showSeabed = value; }],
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
    for (const [title, fields] of [['Base relief', reliefFields], ['Beach shape', beachFields], ['Cliff shape', cliffFields], ['Seabed', seabedFields],
      ['Coastline shape', coastFields], ['Coastal breakup', erosionFields]] as const) {
      const panel = accordion(title, title === 'Base relief');
      for (const field of fields) {
        const { key, label, min, max, step } = field;
        const initial = key === 'grid' ? coastUnits.indexOf(settings.grid as typeof coastUnits[number]) : settings[key];
        const change = (value: number) => {
          settings = { ...settings, [key]: key === 'grid' ? coastUnits[value] : value };
          changedFields.add(field);
          if (key !== 'seed' && key !== 'coverage' && key !== 'spread') updateUnitLabel();
          if (pending) return;
          pending = requestAnimationFrame(() => {
            pending = 0;
            try {
              drawProposal();
              const next = new URLSearchParams(location.hash.split('?')[1]);
              for (const field of changedFields) next.set(field.param, String(settings[field.key]));
              changedFields.clear();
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
    if (updateWindingAvailability && revision) {
      const publishStatus = el('p', 'p-muted');
      publishStatus.setAttribute('role', 'status');
      const action = kitButton('Publish Lowlands settings', {
        signal: shell.signal,
        onClick() {
          try {
            const id = publishLowlands(localStorage, revision.source, settings, windingChannel);
            publishStatus.textContent = 'Published for demos opened or reloaded in this browser preview.';
            const link = el('a', '', 'Open pinned revision');
            const pinned = new URLSearchParams(location.hash.split('?')[1]);
            allCoastFields.forEach(field => pinned.delete(field.param));
            pinned.delete('coastStrait');
            pinned.set(LOWLANDS_REVISION_PARAM, id);
            link.href = `#/${shell.root.dataset.route}?${pinned}`;
            publishStatus.append(' ', link);
          } catch (error) {
            publishStatus.textContent = error instanceof Error ? error.message : 'Could not publish Lowlands settings.';
          }
        },
      });
      shell.toolsContent.append(action, publishStatus);
    }
  }
  if (benchPanel && benchSettings && !options.embedded) {
    let update = 0;
    benchReadout = el('output', 'benches-count p-muted');
    benchReadout.setAttribute('aria-live', 'polite');
    benchPanel.append(benchReadout);
    const changed = new Set<typeof benchFields[number]>();
    const changeBench = (field: typeof benchFields[number], value: number) => {
      benchSettings![field.key] = value;
      changed.add(field);
      if (update) return;
      update = requestAnimationFrame(() => {
        update = 0;
        try {
          drawProposal();
          const next = new URLSearchParams(location.hash.split('?')[1]);
          for (const field of changed) next.set(field.param, String(benchSettings![field.key]));
          changed.clear();
          options.change(next);
        } catch (error) { shell.showError(error); }
      });
    };
    for (const [title, fields] of [['Bench shape', benchShapeFields], ['Cliff shape', benchCliffFields], ['Seabed', benchShelfFields]] as const) {
      const details = kitAccordion(title, { open: title === 'Bench shape' }).root;
      const section = el('div', 'p-world-stack');
      for (const field of fields) {
        const { key, label, min, max, step } = field;
        const format = (value: number) => key === 'limit' ? (value ? String(value) : 'Off')
          : key === 'shelfCount' ? `${value} ${value === 1 ? 'shelf' : 'shelves'}`
          : key === 'breakup' || key === 'share' || key === 'shelfFlow' || key === 'shelfBreakup' || key === 'reefCoverage'
            ? (value ? `${value}%` : 'Off')
            : value === 0 ? 'Off' : `${value} world ${value === 1 ? 'unit' : 'units'}`;
        const control = kitSlider(label, { min, max, step, value: benchSettings[key], format, signal: shell.signal, onInput(value) {
          control.input.setAttribute('aria-valuetext', format(value));
          changeBench(field, value);
        } });
        control.input.setAttribute('aria-valuetext', format(benchSettings[key]));
        section.append(control.root);
      }
      details.append(section);
      benchPanel.append(details);
    }
    shell.signal.addEventListener('abort', () => cancelAnimationFrame(update), { once: true });
  }
  figure.append(proposed ? comparison : frame, row, hud.identity);
  options.dockCamera?.(hud.controls, hud.camera, local);
  shell.stage.append(figure);
  try { render(); }
  catch (error) { currentGpu?.destroy(); proposedGpu?.destroy(); throw error; }
  syncWindingAvailability();
  const observer = new ResizeObserver(layout);
  observer.observe(cameraFrame);
  let destroyed = false;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    updateWindingAvailability?.(false);
    cancelAnimationFrame(pending);
    finishTurn();
    observer.disconnect();
    currentGpu?.destroy();
    proposedGpu?.destroy();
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
      if (!proposed || !revision) return;
      settings = readLowlandsSettings(next, revision);
      if (!compareCoast) benchSettings = readBenchSettings(next);
      sun = sunSettingsFromParameters(next);
      sunEnabled = next.get('coastSun') === '1';
      const { projection: nextProjection, showSeabed: nextSeabed } = readLowlandsPresentation(next, revision.source);
      showSeabed = nextSeabed;
      windingChannel = windingEnabled(next);
      const nextShow = next.get('shoreColors') !== '0';
      const changed = projection !== nextProjection || showShore !== nextShow;
      projection = nextProjection;
      showShore = nextShow;
      projectionChoice?.set(projection);
      if (changed || !visible) render(); else drawProposal();
    },
    setStudyVisible(next) {
      visible = next;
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
