import './game-ui.css';
import { destinations } from '../destinations';
import { action, drawer, node } from './components';

export interface GameShell {
  element: HTMLElement;
  stage: HTMLDivElement;
  loading: HTMLDivElement;
  error: HTMLDivElement;
  dock: HTMLDivElement;
  zoom: HTMLDivElement;
  tools: ReturnType<typeof drawer>;
  toolsTrigger: HTMLButtonElement;
  topActions: HTMLDivElement;
  context: HTMLOutputElement;
  hint: HTMLParagraphElement;
  subtitle: HTMLParagraphElement;
}

export function createGameShell(title: string, signal: AbortSignal): GameShell {
  const element = node('main', 'game-shell');
  const stage = node('div', 'stage game-stage');
  stage.tabIndex = 0;
  stage.setAttribute('role', 'region');
  stage.setAttribute('aria-label', 'Island scene');
  stage.setAttribute('aria-describedby', 'game-hint');
  const loading = node('div', 'stage-loading', 'Opening the island…');
  loading.setAttribute('role', 'status');
  stage.append(loading);
  const hud = node('div', 'game-hud');
  const top = node('div', 'game-hud-top');
  const identity = node('div', 'game-identity');
  const menuTrigger = action('Menu', () => {}, signal, { label: 'Open game menu' });
  const titleGroup = node('div', 'game-title');
  const subtitle = node('p', 'game-meta', 'a long table');
  titleGroup.append(node('h1', '', title), subtitle);
  identity.append(menuTrigger, titleGroup);
  const topActions = node('div', 'game-top-actions');
  const toolsTrigger = action('Tools', () => {}, signal, { label: 'Open developer tools' });
  topActions.append(toolsTrigger);
  top.append(identity, topActions);
  const bottom = node('div', 'game-hud-bottom');
  const zoom = node('div', 'game-cluster game-zoom');
  zoom.setAttribute('role', 'group');
  zoom.setAttribute('aria-label', 'Camera controls');
  const dock = node('div', 'game-cluster game-dock');
  dock.setAttribute('role', 'group');
  dock.setAttribute('aria-label', 'Island controls');
  const hint = node('p', 'game-hint', 'Click to walk · Scroll to zoom · F to fit');
  hint.id = 'game-hint';
  const context = node('output', 'game-context');
  context.setAttribute('aria-label', 'Terrain details');
  context.setAttribute('aria-live', 'off');
  context.hidden = true;
  bottom.append(zoom, dock, hint);
  hud.append(top, context, bottom);
  const error = node('div', 'game-error');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  element.append(stage, hud, error);
  const menu = drawer('game-menu', 'Menu', menuTrigger, element, signal);
  const navigation = node('nav', 'game-menu-links');
  navigation.setAttribute('aria-label', 'Game destinations');
  for (const entry of [{ id: '', title: 'Home' }, ...destinations]) {
    const link = node('a', 'game-action', entry.title);
    link.href = `#/${entry.id}`;
    if (entry.title === title) link.setAttribute('aria-current', 'page');
    link.addEventListener('click', menu.close, { signal });
    navigation.append(link);
  }
  menu.content.append(navigation, node('p', 'game-meta', 'Leaving starts a fresh session. Your current session is not saved.'));
  const tools = drawer('game-tools', 'Developer tools', toolsTrigger, element, signal);
  stage.addEventListener('pointerdown', () => stage.focus({ preventScroll: true }), { signal });
  return { element, stage, loading, error, dock, zoom, tools, toolsTrigger, topActions, context, hint, subtitle };
}
