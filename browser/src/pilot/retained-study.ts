import { el, type PilotController, type PilotShell } from './ui';
import { createStudyGrid, paintStudyLoading, studyChoices, studySeedForm } from './study';
import type { viewChoices } from './view-hud';
import type { ViewportCamera } from './viewport-camera';

export type StudyCamera = ViewportCamera & { view: number };
export interface StudyViewController extends PilotController {
  generateStudyIsland(seed: number): void;
  applySharedParameters(parameters: URLSearchParams): void;
  setStudyVisible(visible: boolean): void;
  studyCamera(): StudyCamera;
  restoreStudyCamera(camera: StudyCamera): void;
  redrawSurface?(): boolean;
  updateStudyParameters?(parameters: URLSearchParams): void;
}
export interface StudyViewOptions {
  embedded: boolean;
  change(parameters: URLSearchParams, local?: boolean): void;
  navigation?: HTMLDivElement;
  dockCamera?(home: HTMLElement, camera: HTMLElement, local?: HTMLElement): void;
}

export async function mountRetainedStudy(
  shell: PilotShell,
  parameters: URLSearchParams,
  mount: (shell: PilotShell, parameters: URLSearchParams, options: StudyViewOptions) => Promise<StudyViewController>,
  toolbar?: {
    host: HTMLElement;
    element: HTMLDivElement;
    layout: typeof viewChoices<'single' | 'grid'>;
  },
): Promise<StudyViewController> {
  const coastal = shell.root.dataset.skin === undefined;
  let latest = new URLSearchParams(parameters);
  let grid = latest.get('studyView') === 'grid';
  const first = Number(latest.get('seed') ?? 902479);
  const stored = latest.get('studySeeds')?.split(',').map(Number);
  const seeds = stored?.length === 4 && stored[0] === first && stored.every(seed => Number.isInteger(seed) && seed >= 0 && seed < 1000000)
    ? stored : Array.from({ length: 4 }, (_, i) => (first + i) % 1000000);
  seeds[0] = first;
  const path = location.hash.split('?')[0];
  let busy = false;
  let changing = false;
  function sharedKey(parameters: URLSearchParams): string {
    const shared = new URLSearchParams(parameters);
    for (const key of ['seed', 'view', 'studySeeds', 'studyView']) shared.delete(key);
    shared.sort();
    return shared.toString();
  }
  function persist(): void {
    latest.set('seed', String(seeds[0]));
    latest.set('studySeeds', seeds.join(','));
    if (grid) latest.set('studyView', 'grid'); else latest.delete('studyView');
    history.replaceState(null, '', `${path}?${latest}`);
  }
  const layoutChoices = [
    { value: 'single', label: 'One island' }, { value: 'grid', label: 'Four islands' },
  ] as const;
  const selected = grid ? 'grid' : 'single';
  const changeLayout = (value: 'single' | 'grid') => { void switchLayout(value === 'grid'); };
  const layout = toolbar ? toolbar.layout('Island layout', layoutChoices, selected, changeLayout, shell.signal)
    : studyChoices(shell, 'Island layout', layoutChoices, selected, changeLayout);
  if (toolbar) {
    toolbar.element.prepend(layout.element);
    shell.stage.after(toolbar.host);
    shell.stage.classList.add('has-study-view-dock');
  } else {
    layout.element.classList.add('study-layout-choice');
    shell.primary.append(layout.element);
  }
  const setSeedFormState = studySeedForm(shell, seed => { void regenerate(seed); });
  let dockCamera: (() => void) | undefined;
  const session = createStudyGrid<StudyViewController>(shell, {
    count: 4, grid, label: index => `Island ${index + 1}`,
    async mount(target, index) {
      const next = new URLSearchParams(latest);
      next.set('seed', String(seeds[index]));
      // Secondary views own their scene, never the sidebar or preview controls.
      const privateShell = index === 0 ? target : {
        ...target, subject: el('div'), primary: el('div'), sessionControls: el('div'),
        tray: el('div'), toolsContent: el('div'), previewControls: el('div'),
      };
      return mount(privateShell, next, {
        embedded: index > 0,
        navigation: index === 0 ? toolbar?.element : undefined,
        dockCamera(home, camera, local) {
          if (index !== 0 || !toolbar) return;
          dockCamera = () => {
            const bar = grid ? home : toolbar.element;
            bar.append(camera);
            if (local) bar.after(local);
          };
          dockCamera();
        },
        change(updated, local) {
          if (index > 0 || changing) return;
          const settingsChanged = !local && sharedKey(latest) !== sharedKey(updated);
          latest = new URLSearchParams(updated);
          seeds[0] = Number(updated.get('seed') ?? seeds[0]);
          persist();
          changing = true;
          try { if (settingsChanged) session.controllers.slice(1).forEach(peer => peer.applySharedParameters(latest)); }
          finally { changing = false; }
        },
      });
    },
  });
  const cameras: { single: StudyCamera[]; grid: StudyCamera[] } = { single: [], grid: [] };
  function setBusy(value: boolean): void {
    busy = value;
    setSeedFormState(value, grid, seeds[0]);
    layout.element.querySelectorAll('button').forEach(button => { button.disabled = value; });
    if (coastal) shell.status(value ? 'Generating preview…' : '');
  }
  async function switchLayout(next: boolean): Promise<void> {
    if (busy || session.signal.aborted || next === grid) { layout.set(grid ? 'grid' : 'single'); return; }
    setBusy(true);
    const saved = cameras[grid ? 'grid' : 'single'];
    session.controllers.forEach((controller, index) => { saved[index] = controller.studyCamera(); });
    grid = next;
    session.setLayout(grid);
    dockCamera?.();
    const restored = cameras[grid ? 'grid' : 'single'];
    try {
      session.controllers.forEach((controller, index) => {
        controller.restoreStudyCamera(restored[index] ?? { zoom: 1, x: 0, y: 0, view: controller.studyCamera().view });
        controller.setStudyVisible(grid || index === 0);
      });
      persist();
      await session.ensure(grid ? 4 : 1);
    } catch (cause) {
      shell.showError(cause);
    } finally { setBusy(false); }
  }
  async function regenerate(seed?: number): Promise<void> {
    if (busy || session.signal.aborted) return;
    setBusy(true);
    let activeIndex = -1;
    try {
      const count = grid && seed === undefined ? 4 : 1;
      await session.ensure(count);
      const used = new Set(seeds);
      for (let index = 0; index < count; index++) {
        activeIndex = index;
        let next = seed;
        if (next === undefined) {
          do { next = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000; } while (used.has(next));
        }
        used.add(next);
        session.state(index, 'loading');
        await paintStudyLoading();
        if (session.signal.aborted) return;
        session.controllers[index].generateStudyIsland(next);
        seeds[index] = next;
        session.state(index, 'ready');
      }
      persist();
    } catch (cause) {
      if (activeIndex >= 0) session.state(activeIndex, 'error');
      persist();
      shell.showError(cause);
    }
    finally { setBusy(false); }
  }
  setBusy(true);
  await session.ensure(grid ? 4 : 1);
  if (!session.controllers[0]) { session.destroy(); throw new Error('The island preview could not be created.'); }
  persist();
  setBusy(false);
  const primary = () => session.controllers[0];
  return {
    destroy: session.destroy,
    generateStudyIsland: seed => primary().generateStudyIsland(seed),
    applySharedParameters: next => session.controllers.forEach(controller => controller.applySharedParameters(next)),
    setStudyVisible: visible => session.controllers.forEach((controller, i) => controller.setStudyVisible(visible && (grid || i === 0))),
    studyCamera: () => primary().studyCamera(),
    restoreStudyCamera: camera => primary().restoreStudyCamera(camera),
    redrawSurface: () => session.controllers.map(controller => controller.redrawSurface?.() !== false).every(Boolean),
    updateStudyParameters(next) { latest = new URLSearchParams(next); persist(); },
    snapshot() {
      const islands = session.controllers.map(controller => controller.snapshot?.() as { generationCount: number });
      return {
        ...islands[0], islands, studyView: grid ? 'grid' : 'single', cachedIslands: islands.length,
        generationCount: islands.reduce((sum, island) => sum + island.generationCount, 0),
      };
    },
  };
}
