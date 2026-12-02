import { mountIslandExperience, type IslandExperience } from './ui/island-experience';
import type { GameView } from './render/game-view';
import { action, choices, counter, node, range, section, tabs, toggle } from './ui/components';

function mountLibrary(experience: IslandExperience, signal: AbortSignal): void {
  const { shell } = experience;
  const library = node('aside', 'game-workbench');
  library.id = 'ui-library';
  library.setAttribute('aria-label', 'UI library');
  library.hidden = window.matchMedia('(max-width: 640px)').matches;
  const trigger = action('Library', () => setOpen(Boolean(library.hidden)), signal, { label: 'Open UI library' });
  trigger.setAttribute('aria-controls', library.id);
  trigger.setAttribute('aria-expanded', String(!library.hidden));
  shell.topActions.prepend(trigger);
  const header = node('header', 'game-panel-heading');
  header.append(node('h2', '', 'UI library'), action('Close', () => setOpen(false), signal, { label: 'Close UI library', quiet: true }));
  const content = node('div', 'game-panel-content');
  const controls = node('div');
  const foundations = node('div');
  const layouts = node('div');

  const intro = section('The same components, in use', 'This library and Island Explorer use the same controls and game shell. Try them against the live scene.');
  const actions = section('Actions');
  const actionRow = node('div', 'game-row');
  actionRow.append(
    action('New island', experience.newIsland, signal, { primary: true, label: 'Generate a sample island' }),
    action('Unavailable', () => {}, signal, { disabled: true }),
  );
  actions.append(actionRow);
  const selection = section('Toggles', 'Selected states stay visible. These change the island behind the library.');
  const levelToggle = toggle('Levels', experience.getState().levels, experience.setLevels, signal);
  const pathToggle = toggle('Walkability', experience.getState().paths, experience.setPaths, signal);
  const pauseToggle = toggle('Paused', experience.getState().paused, experience.setPaused, signal);
  const toggleRow = node('div', 'game-row');
  toggleRow.append(levelToggle.element, pathToggle.element, pauseToggle.element);
  selection.append(toggleRow);
  experience.subscribe(state => {
    levelToggle.set(state.levels);
    pathToggle.set(state.paths);
    pauseToggle.set(state.paused);
  });
  const readouts = section('Counter and range', 'Sample berries only. This is not gameplay inventory.');
  const berries = counter('Sample berries', 3);
  readouts.append(berries.element, range('Sample count', { min: 0, max: 24, step: 1, value: 3 }, berries.set, signal));
  const keyboard = section('Interaction states', 'Hover or press an action to inspect its feedback. Tab through the controls to see keyboard focus. Unavailable actions remain disabled.');
  controls.append(intro, actions, selection, readouts, keyboard);

  const palette = section('Color', 'Shared semantic tokens. Scene colors remain part of the artwork.');
  const swatches = node('div', 'game-swatch-list');
  for (const [name, token] of [
    ['Surface', '--cp-bg-elevated'], ['Text', '--cp-text'],
    ['Muted', '--cp-text-muted'], ['Border', '--cp-border'],
    ['Accent', '--cp-accent'], ['Selected', '--cp-accent-soft'],
  ]) {
    const swatch = node('div', 'game-swatch');
    const chip = node('i');
    chip.setAttribute('aria-hidden', 'true');
    chip.style.background = `var(${token})`;
    const label = node('span', '', name);
    label.title = token;
    swatch.append(chip, label);
    swatches.append(swatch);
  }
  palette.append(swatches);
  const originalTheme = document.documentElement.getAttribute('data-theme');
  const theme = section('Appearance');
  theme.append(choices('Preview appearance', [
    { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' },
  ], originalTheme === 'dark' ? 'dark' : 'light', value => {
    document.documentElement.setAttribute('data-theme', value);
  }, signal).element);
  signal.addEventListener('abort', () => {
    if (originalTheme === null) document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', originalTheme);
  }, { once: true });
  const typography = section('Type');
  typography.append(
    node('p', 'game-type-title', 'The world comes first.'),
    node('p', '', 'Readable controls, quiet supporting text.'),
    node('p', 'game-meta', 'Segoe UI · 18 / 14 / 12 px'),
  );
  const spacing = section('Spacing', 'A 4 px base, 10 px control corners, and 16 px panel corners.');
  for (const value of [4, 8, 12, 16, 24]) {
    const row = node('div', 'game-space-row');
    const bar = node('i');
    bar.style.width = `${value * 3}px`;
    row.append(node('span', '', `${value} px`), bar);
    spacing.append(row);
  }
  foundations.append(palette, theme, typography, spacing);

  const arrangement = section('HUD arrangement', 'The scene always fills the viewport. Compact rearranges the same controls, without creating a separate mobile UI.');
  arrangement.append(choices('HUD arrangement', [
    { value: 'adaptive', label: 'Adaptive' }, { value: 'compact', label: 'Compact' },
  ], 'adaptive', value => {
    shell.element.dataset.layout = value;
  }, signal).element);
  const feedback = section('Context', 'Point at terrain or tap the scene. Information appears by the location you inspect, not in a page footer.');
  const tools = section('Developer tools', 'Seeds, reset and live diagnostics stay outside the player-facing HUD.');
  tools.append(action('Open tools', shell.tools.open, signal));
  const recipe = section('Composition rules');
  const rules = node('div', 'game-stack');
  for (const description of [
    'Menu and identity in one corner. Optional tools in the other.',
    'Activity controls at the bottom. Keep the middle clear.',
    'Panels overlay the world; they never resize its canvas.',
    'On narrow screens, drawers open as bottom sheets.',
  ]) rules.append(node('p', 'game-meta', description));
  recipe.append(rules);
  layouts.append(arrangement, feedback, tools, recipe);

  content.append(tabs('library', [
    { id: 'controls', label: 'Controls', content: controls },
    { id: 'foundations', label: 'Foundations', content: foundations },
    { id: 'layouts', label: 'Layouts', content: layouts },
  ], signal));
  library.append(header, content);
  shell.element.append(library);

  function setOpen(open: boolean): void {
    library.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) library.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus();
    else trigger.focus();
  }
  library.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    }
  }, { signal });
}

export function mountUiExplorer(
  root: HTMLElement,
  parameters: URLSearchParams,
  signal: AbortSignal,
): Promise<GameView | undefined> {
  return mountIslandExperience(root, parameters, signal, experience => mountLibrary(experience, signal));
}
