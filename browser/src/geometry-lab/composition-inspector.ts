import { createLabFileInput } from '../pilot/lab-workspace';
import { action, el, section } from '../pilot/ui';
import './composition-inspector.css';

export type LibraryRow = {
  id: string;
  name: string;
  url: string;
  status: 'preparing' | 'ready' | 'review';
  detail?: string;
  inspectable: boolean;
  placeable: boolean;
};

const statusLabels = {
  preparing: 'Preparing',
  ready: 'Ready',
  review: 'Needs review',
} satisfies Record<LibraryRow['status'], string>;
let inspectorCount = 0;

export function createCompositionInspector(signal: AbortSignal, arrangement: HTMLElement | undefined, actions: {
  importFiles(files: readonly File[]): void;
  select(id: string): void;
  inspect?(): void;
  remove(): void;
  shuffle?(): void;
}): {
  sections: HTMLElement[];
  update(state: { entries: readonly LibraryRow[]; selected?: string; canShuffle: boolean; status?: string; busy: boolean }): void;
  helpId: string;
} {
  const id = `geometry-composition-${++inspectorCount}`;
  const arrangementSection = section('Layout');
  if (arrangement) arrangementSection.append(arrangement);

  const library = section('Artwork library');
  library.classList.add('geometry-composition-library');
  const heading = library.querySelector('h2')!;
  heading.id = `${id}-title`;
  heading.tabIndex = -1;

  const importer = createLabFileInput('Import PNGs', 'image/png,.png');
  importer.input.multiple = true;
  importer.input.addEventListener('change', () => {
    const files = Array.from(importer.input.files ?? []);
    importer.input.value = '';
    if (files.length && !importer.input.disabled) actions.importFiles(files);
  }, { signal });
  const empty = el('p', 'p-muted', 'No artwork imported.');
  const list = el('ul', 'geometry-composition-list');
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-labelledby', heading.id);

  const inspect = action('Open in Texturing', () => actions.inspect?.(), signal);
  const remove = action('Remove selected artwork', () => actions.remove(), signal);
  const entryActions = el('div', 'p-lab-control-row');
  if (actions.inspect) entryActions.append(inspect);
  entryActions.append(remove);

  const help = el('p', 'p-muted', 'Select an artwork, then click a tile to apply it.');
  help.id = `${id}-help`;
  const unavailable = el('p', 'p-muted', 'The selected artwork cannot be applied to tiles.');
  unavailable.id = `${id}-unavailable`;
  const shuffle = action('Shuffle artwork', () => actions.shuffle?.(), signal);
  const message = el('p', 'p-muted geometry-composition-message');
  message.setAttribute('role', 'status');
  library.append(importer.element, empty, list);
  if (arrangement) library.append(help, unavailable);
  const tools = el('details', 'geometry-debug');
  tools.append(el('summary', '', 'Artwork actions'), entryActions);
  if (arrangement) tools.append(shuffle);
  tools.hidden = true;
  library.append(tools);
  library.append(message);

  let nextOption = 0;
  function makeRow(entryId: string) {
    const rowId = `${id}-entry-${++nextOption}`;
    const item = el('li');
    item.setAttribute('role', 'none');
    const option = action('', () => actions.select(entryId), signal, 'geometry-composition-option');
    option.setAttribute('role', 'option');
    const thumb = el('span', 'geometry-composition-thumb');
    const image = el('img');
    image.alt = '';
    image.loading = 'lazy';
    thumb.append(image);
    const text = el('span', 'geometry-composition-entry-text');
    const name = el('span');
    name.id = `${rowId}-name`;
    const status = el('span', 'geometry-composition-entry-status');
    status.id = `${rowId}-status`;
    const detail = el('span', 'geometry-composition-entry-status');
    detail.id = `${rowId}-detail`;
    option.setAttribute('aria-labelledby', `${name.id} ${status.id}`);
    text.append(name, status, detail);
    option.append(thumb, text);
    item.append(option);
    return { item, option, image, name, status, detail };
  }

  const rows = new Map<string, ReturnType<typeof makeRow>>();
  let order: string[] = [];
  let selectedId: string | undefined;

  function setTabStop(entryId: string | undefined) {
    for (const [rowId, { option }] of rows) {
      const tabIndex = rowId === entryId ? 0 : -1;
      if (option.tabIndex !== tabIndex) option.tabIndex = tabIndex;
    }
  }

  list.addEventListener('keydown', event => {
    const current = order.findIndex(entryId => rows.get(entryId)?.option === event.target);
    if (current < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let next: number;
    switch (event.key) {
      case 'ArrowUp': next = Math.max(0, current - 1); break;
      case 'ArrowDown': next = Math.min(order.length - 1, current + 1); break;
      case 'Home': next = 0; break;
      case 'End': next = order.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const entryId = order[next];
    setTabStop(entryId);
    rows.get(entryId)?.option.focus();
    if (entryId !== selectedId) actions.select(entryId);
  }, { signal });

  list.addEventListener('focusout', event => {
    if (!(event.relatedTarget instanceof Node) || !list.contains(event.relatedTarget)) {
      setTabStop(selectedId ?? order[0]);
    }
  }, { signal });

  function setText(node: HTMLElement, text: string) {
    if (node.textContent !== text) node.textContent = text;
  }

  function setAttribute(node: HTMLElement, key: string, value: string) {
    if (node.getAttribute(key) !== value) node.setAttribute(key, value);
  }

  const update: ReturnType<typeof createCompositionInspector>['update'] = state => {
    const { entries, selected, busy } = state;
    tools.hidden = !entries.length;
    const active = library.ownerDocument.activeElement;
    const previousIndex = order.findIndex(entryId => rows.get(entryId)?.option === active);
    const focusedId = order[previousIndex];
    const selection = entries.find(entry => entry.id === selected);
    const wanted = new Set(entries.map(entry => entry.id));
    for (const [entryId, row] of rows) {
      if (wanted.has(entryId)) continue;
      row.item.remove();
      rows.delete(entryId);
    }

    // Keep existing option nodes in place unless library membership or order changed.
    let nextItem = list.firstElementChild;
    for (const entry of entries) {
      let row = rows.get(entry.id);
      if (!row) {
        row = makeRow(entry.id);
        rows.set(entry.id, row);
      }
      if (row.item === nextItem) nextItem = nextItem.nextElementSibling;
      else list.insertBefore(row.item, nextItem);
      if (entry.url) setAttribute(row.image, 'src', entry.url);
      else row.image.removeAttribute('src');
      row.image.hidden = !entry.url;
      setText(row.name, entry.name);
      setText(row.status, statusLabels[entry.status]);
      setText(row.detail, entry.detail ?? '');
      row.detail.hidden = !entry.detail;
      setAttribute(row.option, 'aria-selected', String(entry.id === selection?.id));
      const description = [
        entry.detail && row.detail.id,
        arrangement && entry.id === selection?.id && !entry.placeable && unavailable.id,
      ].filter(Boolean).join(' ');
      if (description) setAttribute(row.option, 'aria-describedby', description);
      else row.option.removeAttribute('aria-describedby');
    }

    order = entries.map(entry => entry.id);
    selectedId = selection?.id;
    list.hidden = !order.length;
    empty.hidden = !!order.length;
    unavailable.hidden = !selection || selection.placeable;
    importer.input.disabled = busy;
    inspect.disabled = busy || !selection?.inspectable;
    remove.disabled = busy || !selection;
    shuffle.disabled = busy || !state.canShuffle;
    setText(message, state.status ?? (busy ? 'Preparing artwork…' : ''));

    const firstOption = selectedId ?? order[0];
    const disabledControl = [importer.input, inspect, remove, shuffle].some(control => control === active && control.disabled);
    const restoreId = focusedId !== undefined
      ? (rows.has(focusedId) ? focusedId : selectedId ?? order[Math.min(previousIndex, order.length - 1)])
      : disabledControl ? firstOption : undefined;
    setTabStop(restoreId ?? firstOption);
    if ((focusedId !== undefined && library.ownerDocument.activeElement !== active) || disabledControl) {
      const fallback = restoreId === undefined ? undefined : rows.get(restoreId)?.option;
      (fallback ?? (importer.input.disabled ? heading : importer.input)).focus();
    }
  };

  update({ entries: [], canShuffle: false, busy: false });
  return { sections: arrangement ? [arrangementSection, library] : [library], update, helpId: help.id };
}
