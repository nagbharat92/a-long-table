import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStudyGrid, studyLayout, viewportStrip } from '../src/pilot/study';
import type { PilotController, PilotShell } from '../src/pilot/ui';

class Node {
  children: Node[] = [];
  parent?: Node;
  className = '';
  classList = {
    add: (..._names: string[]) => {},
    remove: (..._names: string[]) => {},
    toggle: (_name: string, _on: boolean) => {},
  };
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  hidden = false;
  textContent = '';
  append(...nodes: Node[]) { nodes.forEach(node => { node.remove(); node.parent = this; this.children.push(node); }); }
  replaceChildren(...nodes: Node[]) { this.children.forEach(node => { node.parent = undefined; }); this.children = []; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); this.parent = undefined; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  querySelector() { return null; }
}

function fixture() {
  const lifetime = new AbortController();
  const shell = {
    root: new Node(), stage: new Node(), subject: new Node(), signal: lifetime.signal, showError: vi.fn(),
  } as unknown as PilotShell;
  return { shell, lifetime };
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => new Node() });
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { run(0); return 1; });
});
afterEach(() => vi.unstubAllGlobals());

describe('shared study shell lifecycle', () => {
  it('keeps stable cells and mounts only missing controllers through One / Four / One / Four', async () => {
    const { shell, lifetime } = fixture();
    const destroy = vi.fn();
    const mount = vi.fn(async () => ({ destroy }));
    const grid = createStudyGrid(shell, { count: 4, label: index => `Preview ${index + 1}`, mount });
    const cells = grid.cells.map(({ cell }) => cell);
    await grid.ensure(1);
    expect(mount).toHaveBeenCalledTimes(1);
    expect(grid.cells.map(({ cell }) => cell.hidden)).toEqual([false, true, true, true]);
    grid.setLayout(true);
    await Promise.all([grid.ensure(4), grid.ensure(4)]);
    expect(mount).toHaveBeenCalledTimes(4);
    grid.setLayout(false);
    grid.setLayout(true);
    await grid.ensure(4);
    expect(grid.cells.map(({ cell }) => cell)).toEqual(cells);
    expect(grid.controllers).toHaveLength(4);
    expect(grid.cells.every(({ loading }) => loading.hidden)).toBe(true);
    lifetime.abort();
    grid.destroy();
    expect(destroy).toHaveBeenCalledTimes(4);
    expect(shell.stage.children).toHaveLength(0);
    await grid.ensure(4);
    expect(mount).toHaveBeenCalledTimes(4);
  });

  it('isolates a failed cell and retries only missing renderers', async () => {
    const { shell } = fixture();
    let failed = false;
    const mount = vi.fn(async (_target: PilotShell, index: number) => {
      if (index === 1 && !failed) { failed = true; throw new Error('GPU unavailable'); }
      return { destroy: vi.fn() };
    });
    const grid = createStudyGrid(shell, { count: 4, grid: true, label: index => `Preview ${index}`, mount });
    await grid.ensure(4);
    expect(mount).toHaveBeenCalledTimes(4);
    expect(grid.cells[1].loading.dataset.state).toBe('error');
    expect((grid.cells[1].cell as unknown as Node).attributes['aria-busy']).toBe('false');
    expect(grid.controllers[2]).toBeDefined();
    expect(shell.showError).toHaveBeenCalledOnce();
    await grid.ensure(4);
    expect(mount).toHaveBeenCalledTimes(5);
    expect(grid.cells[1].loading.hidden).toBe(true);
    grid.destroy();
  });

  it('disposes late async mounts after route abort without publishing them', async () => {
    const { shell, lifetime } = fixture();
    let finish!: (controller: PilotController) => void;
    const destroy = vi.fn();
    const mount = vi.fn(() => new Promise<PilotController>(resolve => { finish = resolve; }));
    const grid = createStudyGrid(shell, { count: 1, label: () => 'Material', mount });
    const pending = grid.ensure(1);
    await vi.waitFor(() => expect(mount).toHaveBeenCalledOnce());
    lifetime.abort();
    finish({ destroy });
    await pending;
    expect(destroy).toHaveBeenCalledOnce();
    expect(grid.controllers).toHaveLength(0);
    expect(shell.stage.children).toHaveLength(0);
  });

  it('adapts content and bottom identity / camera slots without owning a renderer', () => {
    const { shell } = fixture();
    studyLayout(shell, 'Materials', 'Compare finishes.');
    expect(shell.subject.children).toHaveLength(2);
    const identity = document.createElement('figcaption');
    const camera = document.createElement('div');
    const strip = viewportStrip(identity, camera);
    expect(strip.children).toEqual([identity, camera]);
  });
});
