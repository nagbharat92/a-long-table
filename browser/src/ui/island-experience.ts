import type { GameView } from '../render/game-view';
import type { Point } from '../core/contracts';
import { GameSimulation } from '../core/game';
import { Navigation } from '../core/navigation';
import { cellAt, generateWorld, terrainAt } from '../core/world';
import { createGameView } from '../render/game-view';
import { action, node, section, toggle } from './components';
import { createGameShell, type GameShell } from './game-shell';

export interface IslandState {
  seed: number;
  paused: boolean;
  levels: boolean;
  paths: boolean;
}

export interface IslandExperience {
  shell: GameShell;
  view: GameView;
  getState(): Readonly<IslandState>;
  subscribe(listener: (state: Readonly<IslandState>) => void): void;
  setPaused(paused: boolean): void;
  setLevels(levels: boolean): void;
  setPaths(paths: boolean): void;
  newIsland(): void;
  reset(): void;
}

function text(element: HTMLElement, value: string): void {
  if (element.textContent !== value) element.textContent = value;
}

export async function mountIslandExperience(
  root: HTMLElement,
  parameters: URLSearchParams,
  signal: AbortSignal,
  decorate?: (experience: IslandExperience) => void,
): Promise<GameView | undefined> {
  const mode = decorate ? 'ui' : 'island';
  const title = decorate ? 'UI Explorer' : 'Island Explorer';
  document.title = `${title} · a long table`;
  const shell = createGameShell(title, signal);
  shell.element.dataset.mode = mode;
  root.replaceChildren(shell.element);
  let createdView: GameView | undefined;
  function showError(cause: unknown): void {
    shell.error.textContent = cause instanceof Error ? cause.message : String(cause);
    shell.error.hidden = false;
    console.error('[a long table]', cause);
  }

  try {
    const rawSeed = parameters.get('seed') ?? '42';
    if (!/^\d{1,6}$/.test(rawSeed)) throw new Error('Seed must be a whole number from 0 to 999999. Return Home from Menu and choose an island again.');
    const state: IslandState = {
      seed: Number(rawSeed),
      paused: parameters.get('paused') === '1',
      levels: parameters.get('levels') === '1',
      paths: parameters.get('paths') === '1',
    };
    let world = generateWorld(state.seed, { relief: true });
    let simulation = new GameSimulation(world, new Navigation(world), { foraging: false, autoSelect: true });
    let hover: Point | null = null;
    const listeners = new Set<(state: Readonly<IslandState>) => void>();
    signal.addEventListener('abort', () => listeners.clear(), { once: true });
    const stats = node('dl', 'game-readouts');
    function readout(label: string): HTMLElement {
      const value = node('dd');
      stats.append(node('dt', '', label), value);
      return value;
    }
    const clock = readout('Simulation');
    const position = readout('Position');
    const route = readout('Waypoints');
    const source = node('p', 'game-meta');
    let view: GameView;

    function update(): void {
      if (shell.tools.element.open) {
        text(clock, `${simulation.elapsed.toFixed(1)} s`);
        text(position, `${simulation.character.position.x.toFixed(1)}, ${simulation.character.position.y.toFixed(1)}`);
        text(route, String(Math.max(0, simulation.character.route.length - simulation.character.routeIndex)));
      }
      if (shell.context.hidden !== !hover) shell.context.hidden = !hover;
      if (!hover) return;
      const cell = cellAt(world, hover);
      if (cell.x < 0 || cell.y < 0 || cell.x >= world.width || cell.y >= world.height) {
        if (!shell.context.hidden) shell.context.hidden = true;
        return;
      }
      const index = cell.y * world.width + cell.x;
      const level = world.elevations?.[index] ?? 0;
      const ramp = (world.rampIds?.[index] ?? -1) >= 0 ? ' · ramp' : '';
      text(shell.context, `${terrainAt(world, cell)} · ${['low', 'middle', 'high'][level] ?? level} · ${simulation.navigation.speedAt(hover) > 0 ? 'walkable' : 'blocked'}${ramp}`);
      const point = view.worldToScreen(hover);
      const bounds = shell.stage.getBoundingClientRect();
      const left = `${Math.max(Math.min(160, bounds.width / 2), Math.min(bounds.width - Math.min(160, bounds.width / 2), point.x))}px`;
      const top = `${Math.max(92, Math.min(bounds.height - 180, point.y + 24))}px`;
      if (shell.context.style.left !== left) shell.context.style.left = left;
      if (shell.context.style.top !== top) shell.context.style.top = top;
    }

    view = await createGameView(shell.stage, {
      mode: 'island',
      simulation,
      onGroundClick(point, pointer) {
        if (pointer.button !== 0) return;
        hover = point;
        simulation.click(point, view.getCameraState().zoom);
        update();
      },
      onHover(point) { hover = point; },
      onFrame: () => { if (view) update(); },
      onError: showError,
    });
    createdView = view;
    if (signal.aborted) {
      view.destroy();
      return;
    }
    shell.loading.remove();
    view.setPaused(state.paused);
    view.setInspection(state.levels);
    view.setNavigationOverlay(state.paths);
    const zoomOut = action('-', () => view.zoomBy(1 / 1.5), signal, { label: 'Zoom out' });
    const zoomIn = action('+', () => view.zoomBy(1.5), signal, { label: 'Zoom in' });
    shell.zoom.append(zoomOut, zoomIn, action('Fit', () => view.fit(), signal, { label: 'Fit view' }));

    function sync(): void {
      pause.textContent = state.paused ? 'Resume' : 'Pause';
      pause.setAttribute('aria-pressed', String(state.paused));
      levels.set(state.levels);
      paths.set(state.paths);
      seedInput.value = String(state.seed);
      shell.subtitle.textContent = decorate ? 'Shared game UI · live island' : `Island ${state.seed}`;
      source.textContent = `${world.provenance === 'captured-reference' ? 'Terrain reference' : `Browser generator ${world.generatorVersion}`} · seed ${state.seed}`;
      const next = new URLSearchParams();
      next.set('seed', String(state.seed));
      if (state.paused) next.set('paused', '1');
      if (state.levels) next.set('levels', '1');
      if (state.paths) next.set('paths', '1');
      history.replaceState(null, '', `#/${mode}?${next}`);
      if (import.meta.env.DEV) window.__longTable = { ready: true, mode, world, simulation, view };
      for (const listener of listeners) listener({ ...state });
    }
    function regenerate(seed: number): void {
      try {
        const nextWorld = generateWorld(seed, { relief: true });
        const next = new GameSimulation(nextWorld, new Navigation(nextWorld), { foraging: false, autoSelect: true });
        view.setSimulation(next);
        world = nextWorld;
        simulation = next;
        state.seed = seed;
        view.setInspection(state.levels);
        view.setNavigationOverlay(state.paths);
        hover = null;
        shell.error.hidden = true;
        sync();
        update();
      } catch (cause) {
        showError(cause);
      }
    }
    const experience: IslandExperience = {
      shell,
      view,
      getState: () => ({ ...state }),
      subscribe(listener) { listeners.add(listener); listener({ ...state }); },
      setPaused(paused) { state.paused = paused; view.setPaused(paused); sync(); },
      setLevels(enabled) { state.levels = enabled; view.setInspection(enabled); sync(); },
      setPaths(enabled) { state.paths = enabled; view.setNavigationOverlay(enabled); sync(); },
      newIsland() { regenerate(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000); },
      reset() { regenerate(state.seed); },
    };
    const levels = toggle('Levels', state.levels, experience.setLevels, signal);
    const paths = toggle('Walkability', state.paths, experience.setPaths, signal);
    const pause = action(state.paused ? 'Resume' : 'Pause', () => experience.setPaused(!state.paused), signal);
    const divider = node('span', 'game-divider');
    divider.setAttribute('aria-hidden', 'true');
    shell.dock.append(
      action('New island', experience.newIsland, signal, { primary: true, label: 'Generate a new island' }),
      levels.element, paths.element, divider, pause,
    );

    const island = section('Island seed', 'Reopen this island using the seed in its URL.');
    const form = node('form', 'game-seed');
    form.noValidate = true;
    const label = node('label', '', 'Seed');
    label.htmlFor = 'island-seed';
    const seedInput = node('input');
    seedInput.id = 'island-seed';
    seedInput.type = 'number';
    seedInput.min = '0';
    seedInput.max = '999999';
    seedInput.step = '1';
    seedInput.required = true;
    const go = action('Go', () => {}, signal);
    go.type = 'submit';
    form.append(label, seedInput, go);
    const seedError = node('p', 'game-seed-error');
    seedError.id = 'seed-error';
    seedError.setAttribute('role', 'alert');
    seedError.hidden = true;
    seedInput.setAttribute('aria-describedby', seedError.id);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!/^\d{1,6}$/.test(seedInput.value)) {
        seedError.textContent = 'Enter a whole-number seed from 0 to 999999. The current island has not changed.';
        seedError.hidden = false;
        seedInput.setAttribute('aria-invalid', 'true');
        seedInput.focus();
        return;
      }
      regenerate(Number(seedInput.value));
      seedError.hidden = true;
      seedInput.removeAttribute('aria-invalid');
    }, { signal });
    island.append(form, seedError);
    const session = section('This session');
    session.append(stats);
    const terrain = section('Terrain source');
    terrain.append(source);
    const reset = section('Start again', 'Reset keeps the current seed and view settings. Movement and simulation time start over.');
    reset.append(action('Reset island', experience.reset, signal, { label: 'Reset this explorer' }));
    const shortcuts = section('Keyboard');
    const keys = node('dl', 'game-shortcuts');
    for (const [key, description] of [['F', 'Fit island'], ['+ / -', 'Zoom'], ['Space', 'Pause or resume'], ['R', 'Next island']]) {
      keys.append(node('dt', '', key), node('dd', '', description));
    }
    shortcuts.append(keys);
    shell.tools.content.append(island, session, terrain, reset, shortcuts);
    shell.stage.addEventListener('wheel', event => {
      event.preventDefault();
      if (event.deltaY) view.zoomBy(event.deltaY < 0 ? 1.5 : 1 / 1.5);
    }, { passive: false, signal });
    window.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, button, a, [role="tab"], [role="tabpanel"]')) return;
      if (event.key.toLowerCase() === 'f') view.fit();
      else if (event.key === '+' || event.key === '=') view.zoomBy(1.5);
      else if (event.key === '-') view.zoomBy(1 / 1.5);
      else if (event.key === ' ') experience.setPaused(!state.paused);
      else if (event.key.toLowerCase() === 'r') regenerate((state.seed + 7919) % 1000000);
      else return;
      event.preventDefault();
    }, { signal });
    sync();
    decorate?.(experience);
    return view;
  } catch (cause) {
    createdView?.destroy();
    if (signal.aborted) return;
    shell.loading.remove();
    showError(cause);
    return;
  }
}
