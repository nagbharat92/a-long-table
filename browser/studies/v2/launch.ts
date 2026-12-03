import './pilot/pilot.css';
import { createShell, el, type PilotController, type PilotShell } from './pilot/ui';
import { studyTitle } from './pilot/title';

type Loading = { replaceWith(node: HTMLElement): void };
type Mount = (shell: PilotShell, parameters: URLSearchParams, loading: Loading) =>
  PilotController | Promise<PilotController>;

declare global {
  interface Window {
    __pilot?: {
      route: string;
      snapshot: () => unknown;
      worldToScreen?: PilotController['worldToScreen'];
    };
  }
}

export function launch(defaultRoute: string, routes: Record<string, Mount>, defaultTitle?: string) {
  const root = document.querySelector<HTMLElement>('#app');
  if (!root) throw new Error('The pilot mount is missing.');
  const app = root;
  let lifetime = new AbortController();
  let controller: PilotController | undefined;

  async function route() {
    app.firstElementChild?.removeAttribute('data-ready');
    lifetime.abort();
    controller?.destroy();
    controller = undefined;
    delete window.__pilot;
    lifetime = new AbortController();
    const { signal } = lifetime;
    const [, routeName = '', query = ''] = /^#?\/?([^?]*)(?:\?(.*))?$/.exec(location.hash) ?? [];
    const id = routeName || defaultRoute;
    if (!routeName) history.replaceState(history.state, '', `#/${id}${query ? `?${query}` : ''}`);
    const mount = Object.hasOwn(routes, id) ? routes[id] : undefined;
    if (id === 'island' && !mount) {
      location.replace(`../../${location.hash}`);
      return;
    }

    let shell: (PilotShell & { opening?: (title: string) => HTMLElement }) | undefined;
    let opening: HTMLElement | undefined;
    try {
      shell = await createShell(mount ? id : 'unknown', signal);
      signal.throwIfAborted();
      const home = shell.root.querySelector<HTMLAnchorElement>('.p-route-nav a[href="#/"]');
      if (home) home.href = '../../#/';
      app.replaceChildren(shell.root);
      document.title = mount ? studyTitle(id, id === defaultRoute ? defaultTitle : undefined) : 'Study not found';
      if (!mount) {
        shell.subject.textContent = document.title;
        throw new Error('That study is not available here. Return Home and choose a study.');
      }

      opening = shell.opening?.(document.title) ?? el('p', 'p-loading', `Opening ${document.title}...`);
      opening.setAttribute('role', 'status');
      shell.stage.append(opening);
      const mounted = await mount(shell, new URLSearchParams(query), {
        replaceWith(node) {
          opening?.replaceWith(node);
          opening = node;
        },
      });
      if (signal.aborted) {
        mounted.destroy();
        return;
      }
      controller = mounted;
      window.__pilot = { route: id, snapshot: () => mounted.snapshot?.(), worldToScreen: mounted.worldToScreen };
      shell.root.dataset.ready = 'true';
    } catch (cause) {
      if (signal.aborted) return;
      if (shell) shell.showError(cause);
      else {
        const error = el('p', 'p-error', 'The study controls could not load. Reload to try again.');
        error.setAttribute('role', 'alert');
        app.replaceChildren(error);
        console.error('[UI pilot]', cause);
      }
    } finally {
      opening?.remove();
    }
  }

  window.addEventListener('hashchange', () => { void route(); });
  void route();
}
