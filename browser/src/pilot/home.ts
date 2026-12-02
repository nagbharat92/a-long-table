import { GameSimulation } from '../core/game';
import { Navigation } from '../core/navigation';
import { generateWorld } from '../core/world';
import { createGameView, type GameView } from '../render/game-view';
import { explorers } from './directory';
import { el, section, type PilotController, type PilotShell } from './ui';

async function backdrop(shell: PilotShell): Promise<{ view: GameView; simulation: GameSimulation }> {
  const world = generateWorld(42);
  const simulation = new GameSimulation(world, new Navigation(world), { foraging: true, autoSelect: false });
  const view = await createGameView(shell.stage, { mode: 'play', simulation, onError: shell.showError });
  if (shell.signal.aborted) view.destroy();
  return { view, simulation };
}

function controller(view: GameView, simulation: GameSimulation): PilotController {
  return {
    destroy: () => view.destroy(),
    snapshot: () => ({ seed: simulation.world.seed, camera: view.getCameraState() }),
  };
}

export async function mountHome(shell: PilotShell, _parameters: URLSearchParams): Promise<PilotController> {
  shell.stage.setAttribute('aria-label', 'Live island preview');
  shell.subject.append(
    el('h1', '', 'a long table'),
    el('p', 'p-muted', 'A small world, in progress.'),
  );
  const play = el('a', 'p-button p-primary', 'Play');
  play.href = '#/play?seed=42';
  shell.primary.append(play);
  const directory = section('Explorers');
  const navigation = el('nav', 'p-directory');
  navigation.setAttribute('aria-label', 'Explorers');
  for (const explorer of explorers) {
    const link = el('a', 'p-directory-link');
    link.href = `#/${explorer.id}`;
    link.append(el('strong', '', explorer.title), el('span', '', explorer.description), el('small', '', explorer.detail));
    navigation.append(link);
  }
  directory.append(navigation);
  const tooling = section('Development');
  const library = el('a', 'p-directory-link');
  library.href = '#/ui';
  library.append(el('strong', '', 'UI Explorer'), el('span', '', 'Shared controls and visual states'));
  const benches = el('a', 'p-directory-link');
  benches.href = '#/benches';
  benches.append(el('strong', '', 'Benches'), el('span', '', 'Terrain study'));
  const paths = el('a', 'p-directory-link');
  paths.href = '#/paths';
  paths.append(el('strong', '', 'Paths'), el('span', '', 'Cliff height study'));
  tooling.append(library, benches, paths);
  shell.toolsContent.append(directory, tooling);
  const { view, simulation } = await backdrop(shell);
  return controller(view, simulation);
}

export async function mountUiLibrary(shell: PilotShell, parameters: URLSearchParams): Promise<PilotController> {
  const component = parameters.get('component');
  if (component === 'view-hud' || component === 'side-panel') {
    const [{ mountShapeStudy }, { routeLink }] = await Promise.all([
      import('../shape-study/explorer'), import('../shape-study/ui-kit/ui-kit.js'),
    ]);
    if (shell.signal.aborted) return { destroy() {} };
    shell.sessionControls.append(routeLink('All components', '#/ui'));
    if (component === 'view-hud') shell.subject.append(el('h1', '', 'View HUD'));
    return mountShapeStudy(shell, parameters, component === 'view-hud' ? 'hud' : 'lowlands');
  }
  const { button, group, routeLink, setPressed, slider } = await import('../shape-study/ui-kit/ui-kit.js');
  if (shell.signal.aborted) return { destroy() {} };
  shell.subject.append(el('h1', '', 'UI Explorer'), el('p', 'p-muted', 'The shared panel and controls, in use.'));
  const { view, simulation } = await backdrop(shell);
  if (shell.signal.aborted) return controller(view, simulation);
  let seed = 42;
  let count = 3;
  let levels = false;
  let paths = false;
  let paused = false;
  const generate = button('Generate island', { primary: true, signal: shell.signal, onClick: () => {
    try {
      const next = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
      seed = next === seed ? (next + 1) % 1000000 : next;
      const world = generateWorld(seed);
      view.setSimulation(new GameSimulation(world, new Navigation(world)));
      currentSeed.textContent = `Seed ${seed}`;
      shell.status(`Generated island ${seed}.`);
    } catch (cause) { shell.showError(cause); }
  } });
  const currentSeed = el('output', 'p-current-seed', 'Seed 42');
  shell.primary.append(generate, currentSeed);
  const sections = new Map<string, HTMLElement>();
  const content = el('div', 'p-ui-library');
  const selection = group('UI library');
  const choices = [
    { value: 'controls', label: 'Controls' },
    { value: 'foundations', label: 'Foundations' },
    { value: 'layout', label: 'Layout' },
  ].map(({ value, label }) => ({ value, control: button(label, {
    pressed: value === 'controls', signal: shell.signal,
    onClick: () => {
      for (const [id, node] of sections) node.hidden = id !== value;
      for (const item of choices) setPressed(item.control, item.value === value);
    },
  }) }));
  selection.append(...choices.map(item => item.control));
  const previews = el('div', 'p-row');
  for (const [id, label] of [['view-hud', 'View HUD'], ['side-panel', 'Side panel']]) {
    previews.append(routeLink(label, `#/ui?component=${id}`));
  }
  shell.sessionControls.append(selection, previews);
  const controls = el('div');
  const toggles = section('Scene toggles');
  for (const [label, initial, change] of [
    ['Levels', levels, (value: boolean) => { levels = value; view.setInspection(value); }],
    ['Walkability', paths, (value: boolean) => { paths = value; view.setNavigationOverlay(value); }],
    ['Paused', paused, (value: boolean) => { paused = value; view.setPaused(value); }],
  ] as const) {
    let selected: boolean = initial;
    const control = button(label, { pressed: selected, signal: shell.signal, onClick: () => {
      selected = !selected;
      change(selected);
      setPressed(control, selected);
    } });
    toggles.append(control);
  }
  const counters = section('Counter and range');
  const output = el('output', 'p-chip', `Sample berries ${count}`);
  counters.append(output, slider('Sample count', { max: 24, value: count, signal: shell.signal, onInput: value => {
    count = value;
    output.textContent = `Sample berries ${count}`;
  } }).root, el('p', 'p-muted', 'Sample only, not gameplay inventory.'));
  const states = section('Interaction states');
  const unavailable = button('Unavailable', { disabled: true });
  states.append(unavailable, el('p', 'p-muted', 'Hover, press and Tab through the controls to inspect feedback and focus.'));
  controls.append(toggles, counters, states);
  const foundations = el('div');
  const colors = section('Color');
  const swatches = el('div', 'p-swatch-list');
  for (const [name, token] of [
    ['Panel', '--game-ink'], ['Deep', '--game-deep'], ['Text', '--game-paper'],
    ['Muted', '--game-muted'], ['Border', '--game-edge'], ['Primary', '--coast-sand'],
  ]) {
    const row = el('div', 'p-swatch');
    const chip = el('span', 'p-swatch-chip');
    chip.style.background = `var(${token})`;
    chip.setAttribute('aria-hidden', 'true');
    row.append(chip, el('span', '', name), el('code', '', token));
    swatches.append(row);
  }
  colors.append(swatches);
  const type = section('Type');
  type.append(el('h3', '', 'The world comes first.'), el('p', 'p-muted', 'Quiet labels. Clear values. One primary action.'));
  foundations.append(colors, type);
  const layout = el('div');
  const composition = section('Composition');
  composition.append(el('p', 'p-muted', 'Scene on the left. One panel on the right. Home returns to the explorer directory. The primary action stays above the scroll area; editing, seeds and exports sit below it. On narrow screens the panel stacks below the scene.'));
  layout.append(composition);
  for (const [id, node] of [['controls', controls], ['foundations', foundations], ['layout', layout]] as const) {
    sections.set(id, node);
    node.hidden = id !== 'controls';
    content.append(node);
  }
  shell.tray.hidden = false;
  shell.tray.append(content);
  return {
    destroy: () => view.destroy(),
    snapshot: () => ({ seed, levels, paths, paused, sampleBerries: count, camera: view.getCameraState() }),
  };
}
