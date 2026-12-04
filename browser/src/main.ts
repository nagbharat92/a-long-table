import './pilot/pilot.css';
import { createShell, type PilotController } from './pilot/ui';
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

async function route(): Promise<void> {
  const current = ++revision;
  const preview = document.querySelector<HTMLElement>('aside[data-parallel-preview]');
  lifetime.abort();
  controller?.destroy();
  controller = undefined;
  delete window.__pilot;
  lifetime = new AbortController();
  let [path, query = ''] = location.hash.slice(1).split('?');
  let parameters = new URLSearchParams(query);
  let id: PilotRoute;
  try {
    if (path === '/demo') {
      const { legacyDemoHref } = await import('./pilot/demo-catalog');
      if (current !== revision) return;
      const target = legacyDemoHref(parameters.get('id'), import.meta.env.BASE_URL);
      if (!target) throw new Error('That demo is not available here. Return Home and choose a demo.');
      if (!target.startsWith('#')) {
        location.replace(target);
        return;
      }
      history.replaceState(history.state, '', target);
      [path, query = ''] = target.slice(1).split('?');
      parameters = new URLSearchParams(query);
    }
    id = resolveRoute(path, parameters);
  } catch (cause) {
    const shell = createShell('unknown', lifetime.signal);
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
  const shell = createShell(id, lifetime.signal, { stageOnly: id === 'geometry-lab' || id === 'surface-lab' || id === 'character-registration' });
  root!.replaceChildren(shell.root);
  if (preview) shell.previewControls.append(preview);
  else if (document.querySelector('meta[name="parallel-preview-version"]')) {
    const observer = new MutationObserver(() => {
      const controls = document.querySelector<HTMLElement>('aside[data-parallel-preview]');
      if (controls) {
        shell.previewControls.append(controls);
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true });
    lifetime.signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  }
  document.title = routeTitle(id);
  const loading = document.createElement('p');
  loading.className = 'p-loading';
  loading.setAttribute('role', 'status');
  loading.textContent = `Opening ${id === 'home' ? 'the island' : routeTitle(id)}...`;
  shell.stage.append(loading);
  try {
    let mounted: PilotController;
    if (id === 'home') {
      const { mountHomeGallery } = await import('./pilot/home-gallery');
      if (current !== revision) return;
      mounted = mountHomeGallery(shell, parameters);
    } else if (id === 'ui') {
      const { mountUiLibrary } = await import('./pilot/home');
      if (current !== revision) return;
      mounted = await mountUiLibrary(shell, parameters);
    } else if (id === 'character') {
      const { mountCharacterFamily } = await import('./pilot/character-family');
      if (current !== revision) return;
      mounted = await mountCharacterFamily(shell, parameters);
    } else if (id === 'character-lab') {
      const { mountCharacterLab } = await import('./character-lab/explorer');
      if (current !== revision) return;
      mounted = await mountCharacterLab(shell);
    } else if (id === 'character-registration') {
      const { mountCharacterRegistration } = await import('./character-registration/explorer');
      if (current !== revision) return;
      mounted = mountCharacterRegistration(shell);
    } else if (id === 'art-lab') {
      const { mountArtLab } = await import('./art-lab/explorer');
      if (current !== revision) return;
      mounted = await mountArtLab(shell);
    } else if (id === 'world-art-lab') {
      const { mountWorldArtLab } = await import('./world-art-lab/explorer');
      if (current !== revision) return;
      mounted = mountWorldArtLab(shell);
    } else if (id === 'bush-patch') {
      const { mountBushPatch } = await import('./bush-patch/explorer');
      if (current !== revision) return;
      mounted = mountBushPatch(shell, parameters);
    } else if (id === 'gameplay') {
      const { mountGameplay } = await import('./gameplay/explorer');
      if (current !== revision) return;
      mounted = await mountGameplay(shell);
    } else if (id === 'gameplay-tiles') {
      const { mountGameplayTiles } = await import('./gameplay-tiles/explorer');
      if (current !== revision) return;
      mounted = await mountGameplayTiles(shell);
    } else if (id === 'geometry-lab') {
      const { mountGeometryLab } = await import('./geometry-lab/explorer');
      if (current !== revision) return;
      mounted = mountGeometryLab(shell, parameters);
    } else if (id === 'surface-lab') {
      const { mountSurfaceLab } = await import('./surface-lab/explorer');
      if (current !== revision) return;
      mounted = await mountSurfaceLab(shell);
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
