import '../pilot/world-family.css';
import '../pilot/study-side-panel.css';
import { el, type PilotController, type PilotShell } from '../pilot/ui';
import { createStudyGrid, paintStudyLoading, studyLayout, studySeedForm } from '../pilot/study';
import { viewBar, viewChoices } from '../pilot/view-hud';
import { mountIslandLandform, type IslandLandformController } from '../world-family/island-landform';
import { randomWaterStudySeeds, waterStudyParameters, waterStudySeeds } from './settings';

export async function mountWaterStudy(shell: PilotShell, parameters: URLSearchParams): Promise<PilotController> {
  shell.root.querySelector('.p-route-nav')?.remove();
  shell.root.classList.add('has-study-side-panel');
  studyLayout(shell, 'Water study', 'Flat islands and open water.');
  let latest = waterStudyParameters(parameters);
  let seeds = waterStudySeeds(latest);
  let grid = latest.get('waterView') === 'grid';
  const view = viewChoices('Island layout', [
    { value: 'single', label: 'One island' }, { value: 'grid', label: 'Four islands' },
  ], grid ? 'grid' : 'single', value => {
    void switchLayout(value === 'grid');
  }, shell.signal);
  const dock = el('div', 'study-view-dock');
  const dockRow = el('div', 'view-hud-row');
  const dockBar = viewBar('View controls');
  dockBar.append(view.element);
  dockRow.append(dockBar);
  dock.append(dockRow);
  shell.stage.after(dock);
  shell.stage.classList.add('has-study-view-dock');
  let generating = false;
  let dockCamera: (() => void) | undefined;
  const session = createStudyGrid<IslandLandformController>(shell, {
    count: 4, grid, label: index => `Island ${index + 1}`,
    mount(target, index) {
      const next = new URLSearchParams(latest);
      next.set('seed', String(seeds[index]));
      return mountIslandLandform(target, next, target.signal, {
        waterStudy: true, embedded: index > 0,
        dockCamera: index === 0 ? (home, camera) => {
          dockCamera = () => (grid ? home : dockBar).append(camera);
          dockCamera();
        } : undefined,
        onStudyChange: index === 0 ? updated => {
          latest = updated;
          for (const peer of controllers.slice(1)) peer?.applyStudyParameters!(updated);
        } : undefined,
      });
    },
  });
  session.signal.addEventListener('abort', () => {
    dock.remove();
    shell.stage.classList.remove('has-study-view-dock');
  }, { once: true });
  const { cells, controllers } = session;
  cells.forEach(({ cell }, index) => { cell.dataset.waterIsland = String(seeds[index]); });
  function persistSeeds(): void {
    latest = new URLSearchParams(location.hash.split('?')[1] ?? '');
    latest.set('seed', String(seeds[0]));
    latest.set('waterSeeds', seeds.join(','));
    if (grid) latest.set('waterView', 'grid');
    else latest.delete('waterView');
    history.replaceState(null, '', `#/water?${latest}`);
  }
  const setSeedFormState = studySeedForm(shell, seed => { void regenerate(seed); });
  function setBusy(busy: boolean): void {
    generating = busy;
    setSeedFormState(busy || session.signal.aborted, grid, seeds[0]);
    view.element.querySelectorAll('button').forEach(button => { button.disabled = busy; });
  }
  async function regenerate(seed?: number): Promise<void> {
    if (generating || session.signal.aborted) return;
    setBusy(true);
    const active = cells.slice(0, grid && seed === undefined ? 4 : 1);
    const next = seed === undefined ? randomWaterStudySeeds(seeds, active.length) : [seed];
    active.forEach((_, index) => session.state(index, 'loading'));
    try {
      await session.ensure(active.length);
      for (const [index, { cell }] of active.entries()) {
        await paintStudyLoading();
        if (session.signal.aborted) return;
        if (!controllers[index]) continue;
        try {
          controllers[index]!.generateStudyIsland!(next[index]);
          seeds[index] = next[index];
          cell.dataset.waterIsland = String(seeds[index]);
          session.state(index, 'ready');
        } catch (cause) {
          session.state(index, 'error');
          shell.showError(cause);
        }
      }
      persistSeeds();
    } finally {
      setBusy(false);
    }
  }
  type SavedCamera = ReturnType<NonNullable<IslandLandformController['studyCamera']>>;
  const singleCameras: SavedCamera[] = [];
  const gridCameras: SavedCamera[] = [];
  async function switchLayout(nextGrid: boolean): Promise<void> {
    if (generating || session.signal.aborted || grid === nextGrid) { view.set(grid ? 'grid' : 'single'); return; }
    setBusy(true);
    const saved = grid ? gridCameras : singleCameras;
    controllers.forEach((controller, index) => { saved[index] = controller.studyCamera!(); });
    grid = nextGrid;
    session.setLayout(grid);
    dockCamera?.();
    const restored = grid ? gridCameras : singleCameras;
    try {
      controllers.forEach((controller, index) => {
        controller.setStudyVisible!(grid || index === 0);
        controller.restoreStudyCamera!(restored[index] ?? { zoom: 1, x: 0, y: 0, view: 0 });
      });
      persistSeeds();
      await session.ensure(grid ? 4 : 1);
    } catch (cause) {
      shell.showError(cause);
    } finally {
      setBusy(false);
    }
  }
  setBusy(true);
  await session.ensure(grid ? 4 : 1);
  setBusy(false);
  return {
    destroy: session.destroy,
    snapshot: () => {
      const islands = controllers.map(controller => controller.snapshot!() as { generationCount: number });
      return {
        ...islands[0], waterView: grid ? 'grid' : 'single',
        cachedIslands: islands.filter(Boolean).length,
        generationCount: islands.reduce((sum, island) => sum + island.generationCount, 0),
        islands,
      };
    },
  };
}
