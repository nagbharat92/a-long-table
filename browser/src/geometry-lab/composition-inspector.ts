import { createLabField, createLabFileInput, labIcon } from '../pilot/lab-workspace';
import { action, el, section } from '../pilot/ui';
import { TERRAIN_ROLES, type TerrainRole, type TerrainSet } from './terrain-set';
import './composition-inspector.css';

export type LibraryRow = {
  id: string;
  name: string;
  url: string;
  status: 'preparing' | 'ready' | 'review';
  detail?: string;
  placeable: boolean;
};

const statusLabels = {
  preparing: 'Preparing',
  ready: 'Ready',
  review: 'Needs review',
} satisfies Record<LibraryRow['status'], string>;
let inspectorCount = 0;

function artworkThumbnail() {
  const thumb = el('span', 'geometry-composition-thumb');
  thumb.setAttribute('aria-hidden', 'true');
  const image = el('img');
  image.alt = '';
  image.loading = 'lazy';
  image.hidden = true;
  thumb.append(image);
  return { thumb, image };
}

function updateThumbnail(image: HTMLImageElement, url?: string) {
  if (url) {
    if (image.getAttribute('src') !== url) image.src = url;
  } else image.removeAttribute('src');
  image.hidden = !url;
}

export function createCompositionInspector(signal: AbortSignal, arrangement: HTMLElement | undefined, actions: {
  importFiles(files: readonly File[]): void;
  select(id: string): void;
  remove(id: string): void;
  distributeSets?(): void;
  selectSet?(id: string): void;
  createSet?(name: string): void;
  setRole?(role: TerrainRole, id: string): void;
}): {
  sections: HTMLElement[];
  update(state: { entries: readonly LibraryRow[]; selected?: string; selectedSet?: string;
    sets?: readonly (TerrainSet & { complete: boolean })[]; status?: string; busy: boolean }): void;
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
  list.setAttribute('role', 'list');
  list.setAttribute('aria-labelledby', heading.id);

  const help = el('p', 'p-muted', 'Choose a set, then click a tile to apply it.');
  help.id = `${id}-help`;
  const distribute = action('Apply to all', () => actions.distributeSets?.(), signal, 'p-primary geometry-composition-shuffle');
  distribute.setAttribute('aria-describedby', help.id);
  const message = el('p', 'p-muted geometry-composition-message');
  message.setAttribute('role', 'status');
  const libraryActions = el('div', 'p-lab-control-row');
  libraryActions.append(importer.element);
  library.append(libraryActions, empty, list);
  library.append(message);

  const setSection = section('Terrain sets');
  setSection.classList.add('geometry-terrain-sets');
  const setInput = el('select');
  setInput.setAttribute('aria-label', 'Terrain set');
  setInput.addEventListener('change', () => actions.selectSet?.(setInput.value), { signal });
  const create = action('New set', () => {
    const name = window.prompt('Name your terrain set');
    if (name?.trim()) actions.createSet?.(name);
  }, signal);
  const setActions = el('div', 'p-lab-control-row');
  setActions.append(create, distribute);
  const setStatus = el('p', 'p-muted');
  setStatus.id = `${id}-set-status`;
  setStatus.setAttribute('role', 'status');
  setInput.setAttribute('aria-describedby', setStatus.id);
  const roleControls = TERRAIN_ROLES.map(role => {
    const label = role[0].toUpperCase() + role.slice(1);
    const input = el('select');
    input.setAttribute('aria-label', label);
    input.addEventListener('change', () => actions.setRole?.(role, input.value), { signal });
    const field = createLabField(label, input);
    const picker = el('span', 'geometry-terrain-role-picker');
    const { thumb, image } = artworkThumbnail();
    picker.append(thumb, input);
    field.append(picker);
    return { role, label, input, field, image, signature: '' };
  });
  setSection.append(createLabField('Terrain set', setInput), ...roleControls.map(control => control.field),
    setStatus, help, setActions);
  let setSignature = '';

  let nextOption = 0;
  function makeRow(entryId: string) {
    const rowId = `${id}-entry-${++nextOption}`;
    const item = el('li', 'geometry-composition-row');
    const option = action('', () => actions.select(entryId), signal, 'geometry-composition-option');
    const remove = action('', () => actions.remove(entryId), signal, 'geometry-composition-remove');
    remove.append(labIcon('M3.5 5.5h13M7.5 5.5V3h5v2.5M5 5.5l.8 11.5h8.4L15 5.5M8.2 8.5v5.5m3.6-5.5v5.5'));
    const { thumb, image } = artworkThumbnail();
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
    item.append(option, remove);
    return { item, option, remove, image, name, status, detail };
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
    const active = library.ownerDocument.activeElement;
    const previousIndex = order.findIndex(entryId => rows.get(entryId)?.item.contains(active));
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
      updateThumbnail(row.image, entry.url);
      setText(row.name, entry.name);
      setText(row.status, statusLabels[entry.status]);
      setText(row.detail, entry.detail ?? '');
      row.detail.hidden = !entry.detail;
      setAttribute(row.option, 'aria-pressed', String(entry.id === selection?.id));
      const removeLabel = `Remove ${entry.name}`;
      setAttribute(row.remove, 'aria-label', removeLabel);
      setAttribute(row.remove, 'title', removeLabel);
      row.remove.disabled = busy;
      if (entry.detail) setAttribute(row.option, 'aria-describedby', row.detail.id);
      else row.option.removeAttribute('aria-describedby');
    }

    order = entries.map(entry => entry.id);
    selectedId = selection?.id;
    list.hidden = !order.length;
    empty.hidden = !!order.length;
    importer.input.disabled = busy;
    if (arrangement) {
      const sets = state.sets ?? [];
      const complete = sets.filter(set => set.complete);
      distribute.disabled = busy || !complete.length;
      setText(distribute, complete.length > 1 ? 'Shuffle sets' : 'Apply to all');
      setText(help, complete.length > 1 ? 'Shuffle complete sets across the layout, or click a tile to apply the selected set.'
        : complete.length === 1 ? `Apply ${complete[0].name} to every tile at once.`
          : 'Complete a compatible set to apply it to all tiles.');
      const options = sets.map(set => [set.id, `${set.name}${set.complete ? '' : ' (Incomplete)'}`] as const);
      const signature = JSON.stringify(options);
      if (signature !== setSignature) {
        setInput.replaceChildren(...options.map(([id, label]) => new Option(label, id)));
        setSignature = signature;
      }
      setInput.value = state.selectedSet ?? '';
      setInput.disabled = busy;
      setInput.title = setInput.selectedOptions[0]?.text ?? 'Terrain set';
      create.disabled = busy;
      const set = sets.find(candidate => candidate.id === state.selectedSet);
      const available = entries.filter(entry => entry.placeable);
      const missing: string[] = [];
      for (const control of roleControls) {
        const selected = set?.roles[control.role] ?? '';
        const artwork = entries.find(entry => entry.id === selected);
        updateThumbnail(control.image, artwork?.url);
        const options = available.map(entry => [entry.id, entry.name] as const);
        if (!options.some(([id]) => id === selected)) {
          missing.push(control.label);
          if (selected) options.unshift([selected, `${artwork?.name ?? 'Artwork'} (Unavailable)`]);
        }
        options.unshift(['', 'No artwork']);
        const signature = JSON.stringify(options);
        if (signature !== control.signature) {
          control.input.replaceChildren(...options.map(([id, label]) => new Option(label, id)));
          control.signature = signature;
        }
        control.input.value = selected;
        control.input.disabled = busy || (!selected && !available.length);
        control.input.title = control.input.selectedOptions[0]?.text ?? control.label;
      }
      setText(setStatus, missing.length ? `Incomplete: ${missing.join(', ')}. Missing roles show Clay.` : 'Complete');
    }
    setText(message, state.status ?? (busy ? 'Preparing artwork…' : ''));

    const firstOption = selectedId ?? order[0];
    const focusedRemove = focusedId === undefined ? undefined : rows.get(focusedId)?.remove;
    const disabledControl = [importer.input, distribute, focusedRemove].some(control => control === active && control?.disabled);
    const restoreId = focusedId !== undefined
      ? (rows.has(focusedId) ? focusedId : selectedId ?? order[Math.min(previousIndex, order.length - 1)])
      : disabledControl ? firstOption : undefined;
    setTabStop(restoreId ?? firstOption);
    if ((focusedId !== undefined && library.ownerDocument.activeElement !== active) || disabledControl) {
      const fallback = restoreId === undefined ? undefined : rows.get(restoreId)?.option;
      (fallback ?? (importer.input.disabled ? heading : importer.input)).focus();
    }
  };

  update({ entries: [], busy: false });
  return { sections: arrangement ? [arrangementSection, setSection, library] : [library], update, helpId: help.id };
}
