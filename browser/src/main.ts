import './pilot/pilot.css';
import { createShell, el, type PilotController } from './pilot/ui';
import { resolveRoute, routeTitle, type PilotRoute } from './pilot/directory';

declare global {
  interface Window {
    __pilot?: {
      route: string;
      snapshot: () => unknown;
      worldToScreen?: (point: { x: number; y: number }) => { x: number; y: number };
    };
  }
}

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('The pilot mount is missing.');
let controller: PilotController | undefined;
let lifetime = new AbortController();
let revision = 0;
const legacyRoutes = new Set<PilotRoute>([
  'home', 'play', 'character', 'bush-patch', 'foliage', 'island', 'navigation', 'uplands', 'uplands-material',
]);
const findPreview = () => document.querySelector<HTMLElement>('aside[data-parallel-preview]');

async function route(): Promise<void> {
  const current = ++revision;
  lifetime.abort();
  controller?.destroy();
  controller = undefined;
  delete window.__pilot;
  lifetime = new AbortController();
  const signal = lifetime.signal;
  const hash = location.hash.slice(1);
  const queryStart = hash.indexOf('?');
  const path = queryStart === -1 ? hash : hash.slice(0, queryStart);
  const query = queryStart === -1 ? '' : hash.slice(queryStart);
  const parameters = new URLSearchParams(query);
  let id: PilotRoute;
  try {
    id = resolveRoute(path, parameters);
  } catch (cause) {
    const shell = await createShell('unknown', signal, 'legacy');
    if (signal.aborted) return;
    const preview = findPreview();
    root!.replaceChildren(shell.root);
    if (preview) shell.previewControls.append(preview);
    document.title = 'Explorer not found';
    shell.subject.textContent = 'Explorer not found';
    shell.showError(cause);
    return;
  }
  if (path === '/trees' || path === '/foraging') {
    history.replaceState(null, '', `#/foliage?${parameters}`);
  }
  if (id === 'bush-patch' && path !== '/bush-patch') history.replaceState(null, '', `#/bush-patch?${parameters}`);
  if (id === 'lowlands' && path !== '/lowlands') history.replaceState(null, '', `#/lowlands${query}`);
  let shell: Awaited<ReturnType<typeof createShell>>;
  try {
    shell = await createShell(id, signal, legacyRoutes.has(id) ? 'legacy' : undefined);
  } catch (cause) {
    if (signal.aborted) return;
    const error = el('p', 'p-error', 'The study controls could not load. Reload to try again.');
    error.setAttribute('role', 'alert');
    root!.replaceChildren(error);
    console.error('[UI pilot]', cause);
    return;
  }
  if (signal.aborted) return;
  const preview = findPreview();
  root!.replaceChildren(shell.root);
  if (preview) shell.previewControls.append(preview);
  else if (document.querySelector('meta[name="parallel-preview-version"]')) {
    const observer = new MutationObserver(() => {
      const controls = findPreview();
      if (controls) {
        shell.previewControls.append(controls);
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true });
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  }
  document.title = routeTitle(id);
  const loading = shell.opening(id === 'home' ? 'the island' : routeTitle(id));
  shell.stage.append(loading);
  try {
    let mounted: PilotController;
    if (id === 'home' || id === 'ui') {
      const { mountHome, mountUiLibrary } = await import('./pilot/home');
      if (current !== revision) return;
      mounted = id === 'home' ? await mountHome(shell, parameters) : await mountUiLibrary(shell, parameters);
    } else if (id === 'character') {
      const { mountCharacterFamily } = await import('./pilot/character-family');
      if (current !== revision) return;
      mounted = await mountCharacterFamily(shell, parameters);
    } else if (id === 'benches') {
      const { mountBenches } = await import('./benches-study/explorer');
      if (current !== revision) return;
      mounted = await mountBenches(shell, parameters);
    } else if (id === 'paths') {
      const { mountPathsStudy } = await import('./paths-study/explorer');
      if (current !== revision) return;
      mounted = mountPathsStudy(shell, parameters);
    } else if (id === 'lowlands' || id === 'uplands') {
      const { mountShapeStudy } = await import('./shape-study/explorer');
      if (current !== revision) return;
      mounted = await mountShapeStudy(shell, parameters, id);
    } else if (id === 'uplands-material') {
      const { mountUplandsStudy } = await import('./uplands-study/explorer');
      if (current !== revision) return;
      mounted = await mountUplandsStudy(shell, parameters);
    } else if (id === 'bush-patch') {
      const { mountBushPatch } = await import('./bush-patch/explorer');
      if (current !== revision) return;
      mounted = mountBushPatch(shell, parameters);
    } else if (id === 'foliage') {
      const { mountFoliageFamily } = await import('./pilot/foliage-family');
      if (current !== revision) return;
      mounted = await mountFoliageFamily(shell, parameters);
    } else if (id === 'island' || id === 'navigation') {
      const { mountWorldFamily } = await import('./pilot/world-family');
      if (current !== revision) return;
      mounted = await mountWorldFamily(shell, parameters, id);
    } else {
      const { mountPlay } = await import('./pilot/play');
      if (current !== revision) return;
      mounted = await mountPlay(shell, parameters);
    }
    if (current !== revision) { mounted.destroy(); return; }
    loading.remove();
    controller = mounted;
    window.__pilot = { route: id, snapshot: () => mounted.snapshot?.(), worldToScreen: mounted.worldToScreen };
    shell.root.dataset.ready = 'true';
  } catch (cause) {
    if (current === revision) {
      loading.remove();
      shell.showError(cause);
    }
  }
}

window.addEventListener('hashchange', () => { void route(); });
void route();
