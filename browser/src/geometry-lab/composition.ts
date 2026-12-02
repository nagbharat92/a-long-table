import { makeReferenceGeometry, parseReferenceGeometry } from './artwork-registration';
import { bindArtwork, meshAvailability, newArtworkStudy, prepareArtwork, validatePreparedArtwork, type LibraryArtwork } from './artwork-study';
import { openArtworkStorage, type StoredArtwork } from './artwork-storage';
import { addressId, type Scene, type Topology } from './geometry';
import { decodeArtwork } from './source-artwork';
import { ARTWORK_DEPTH } from './modular-terrain';

export function createArtworkComposition(signal: AbortSignal, changed: () => void) {
  const library = new Map<string, LibraryArtwork>();
  const originals = new Map<string, Blob>();
  const preparing = new Set<string>();
  const assignments = new Map<Topology, Map<string, Map<number, string>>>([['square', new Map()], ['hex', new Map()]]);
  let selected: string | undefined;
  let busy = false;
  let status: string | undefined;
  let storageWarning: string | undefined;
  let storage: Awaited<ReturnType<typeof openArtworkStorage>> | undefined;
  let pending = Promise.resolve();

  function storageFailed(error: unknown) {
    storageWarning = `Artwork could not be saved or restored in this browser: ${error instanceof Error ? error.message : String(error)}.`;
    if (!signal.aborted) changed();
  }

  function store(entry: LibraryArtwork) {
    const source = originals.get(entry.id);
    if (!storage || !source) return;
    const { binding, values, correction, landmarkRegistration, coverage, deformation, style, quality, preparation } = entry.study;
    const record = structuredClone<StoredArtwork>({ id: entry.id, name: entry.name, source, spec: binding?.spec, values,
      correction: correction && { points: correction.points, manual: correction.manual },
      landmarkRegistration, coverage, deformation, style, quality, preparation, error: entry.error });
    const db = storage;
    pending = pending.then(() => db.put(record)).catch(storageFailed);
  }

  const compatible = (entry: LibraryArtwork | undefined, topology: Topology) =>
    entry?.study.binding?.spec.topology === topology && entry.study.binding.spec.referenceExtrusion === ARTWORK_DEPTH;
  function canPlace(entry: LibraryArtwork | undefined, topology: Topology) {
    return Boolean(entry && compatible(entry, topology) && !entry.error && !preparing.has(entry.id) &&
      (entry.study.preparation?.status === 'ready' ||
        (entry.study.deformation.method === 'mesh' && !meshAvailability(entry.study))));
  }

  function ready(topology: Topology) {
    return [...library.values()].filter(entry => canPlace(entry, topology) && entry.study.preparation?.status === 'ready');
  }

  function field(topology: Topology) { return assignments.get(topology)!; }

  function ids(scene: Scene) { return scene.cells.map(cell => addressId(cell.address)); }

  function canShuffle(scene: Scene) {
    const candidates = ready(scene.topology);
    return candidates.length > 1 || (candidates.length === 1 && ids(scene).some(id => field(scene.topology).get(id)?.get(0) !== candidates[0].id));
  }

  signal.addEventListener('abort', () => {
    for (const entry of library.values()) URL.revokeObjectURL(entry.url);
    library.clear();
    originals.clear();
    void pending.finally(() => storage?.close());
  }, { once: true });

  return {
    get selected() { return selected === undefined ? undefined : library.get(selected); },
    async restore() {
      busy = true;
      status = 'Restoring saved artwork…';
      changed();
      try {
        const db = await openArtworkStorage();
        if (signal.aborted) { db.close(); return; }
        storage = db;
        const records = await db.load();
        for (const record of records) {
          if (signal.aborted) return;
          const entry: LibraryArtwork = { id: record.id, name: record.name, url: '', study: newArtworkStudy(),
            error: record.error };
          try {
            const { image } = await decodeArtwork(record.source, false);
            if (signal.aborted) return;
            entry.study.image = image;
            entry.url = URL.createObjectURL(record.source);
            if (record.spec?.referenceExtrusion === ARTWORK_DEPTH) {
              bindArtwork(entry.study, parseReferenceGeometry(record.spec));
              if (entry.study.correction && record.correction) Object.assign(entry.study.correction, record.correction);
              Object.assign(entry.study, { values: record.values, landmarkRegistration: record.landmarkRegistration,
                coverage: record.coverage, deformation: record.deformation, style: record.style,
                quality: record.quality, preparation: record.preparation });
            } else if (record.spec) entry.error ??= 'Saved artwork has different proportions and cannot be placed.';
          } catch (error) {
            if (signal.aborted) return;
            entry.error ??= `Could not restore ${entry.name}: ${error instanceof Error ? error.message : String(error)}`;
          }
          originals.set(entry.id, record.source);
          library.set(entry.id, entry);
          selected ??= entry.id;
        }
      } catch (error) {
        if (!signal.aborted) storageFailed(error);
      } finally {
        busy = false;
        status = undefined;
        if (!signal.aborted) changed();
      }
    },
    save(entry: LibraryArtwork, validate = false) {
      if (library.get(entry.id) !== entry || preparing.has(entry.id)) return;
      if (validate) entry.study.preparation = validatePreparedArtwork(entry.study);
      store(entry);
      changed();
    },
    select(id: string) {
      if (!library.has(id)) return;
      selected = id;
      status = undefined;
      changed();
    },
    async importFiles(files: readonly File[], topology: Topology) {
      if (!files.length || busy) return;
      busy = true;
      status = undefined;
      const shared = makeReferenceGeometry(topology, ARTWORK_DEPTH);
      changed();
      try {
        for (const file of files) {
          const entry: LibraryArtwork = { id: crypto.randomUUID(), name: file.name, study: newArtworkStudy(), url: '' };
          originals.set(entry.id, file);
          library.set(entry.id, entry);
          selected ??= entry.id;
          preparing.add(entry.id);
          changed();
          try {
            const decoded = await decodeArtwork(file);
            if (signal.aborted) return;
            entry.url = URL.createObjectURL(file);
            entry.study.image = decoded.image;
            entry.study.style = 'registered';
            if (decoded.referenceError) throw new Error(decoded.referenceError);
            const spec = decoded.reference === undefined ? shared : parseReferenceGeometry(decoded.reference);
            if (spec.referenceExtrusion !== ARTWORK_DEPTH) {
              throw new Error('This PNG has an incompatible embedded reference and cannot be placed.');
            }
            prepareArtwork(entry.study, spec);
          } catch (error) {
            if (signal.aborted) return;
            entry.error = error instanceof Error ? error.message : 'Could not register this PNG.';
          }
          preparing.delete(entry.id);
          store(entry);
          changed();
        }
      } finally {
        busy = false;
        if (!signal.aborted) changed();
      }
    },
    remove() {
      if (selected === undefined) return;
      const entry = library.get(selected);
      if (!entry) return;
      library.delete(entry.id);
      originals.delete(entry.id);
      const db = storage;
      if (db) pending = pending.then(() => db.remove(entry.id)).catch(storageFailed);
      URL.revokeObjectURL(entry.url);
      for (const tiles of assignments.values()) for (const [id, paints] of tiles) {
        for (const [layer, artwork] of paints) if (artwork === entry.id) paints.delete(layer);
        if (!paints.size) tiles.delete(id);
      }
      selected = library.keys().next().value;
      status = `Removed ${entry.name} from the library and its tiles.`;
      changed();
      return entry;
    },
    canPlace(scene: Scene) {
      return canPlace(this.selected, scene.topology);
    },
    reportMissingLayer(layer: number) {
      status = `This tile has no layer ${layer + 1} from the top.`;
      changed();
    },
    place(scene: Scene, cellId: string, layer = 0) {
      const entry = this.selected;
      if (!entry || !canPlace(entry, scene.topology) || !ids(scene).includes(cellId)) return;
      const tiles = field(scene.topology);
      let paints = tiles.get(cellId);
      if (!paints) tiles.set(cellId, paints = new Map());
      paints.set(layer, entry.id);
      status = `Applied ${entry.name}.`;
      changed();
    },
    retain(scene: Scene) {
      const current = new Set(ids(scene));
      const tiles = field(scene.topology);
      for (const id of tiles.keys()) if (!current.has(id)) tiles.delete(id);
    },
    shuffle(scene: Scene) {
      if (!canShuffle(scene)) return;
      const tiles = field(scene.topology);
      const candidates = ready(scene.topology).map(entry => entry.id);
      const pick = (items: readonly string[]) => items[Math.floor(Math.random() * items.length)];
      const distribution = ids(scene).map(id => ({ id, artwork: pick(candidates) }));
      if (distribution.every(({ id, artwork }) => tiles.get(id)?.get(0) === artwork)) {
        const cell = distribution[Math.floor(Math.random() * distribution.length)];
        cell.artwork = pick(candidates.filter(id => id !== cell.artwork));
      }
      distribution.forEach(({ id, artwork }) => {
        let paints = tiles.get(id);
        if (!paints) tiles.set(id, paints = new Map());
        paints.set(0, artwork);
      });
      status = 'Artwork shuffled.';
      changed();
    },
    layerArtwork(scene: Scene, inspecting: boolean) {
      const tiles = field(scene.topology);
      const topPaints = new Set([...tiles.values()].flatMap(paints => {
        const top = paints.get(0);
        return top ? [top] : [];
      }));
      const single = topPaints.size === 1 ? library.get(topPaints.values().next().value!) : undefined;
      const selected = this.selected;
      const preview = single ?? (!topPaints.size && selected?.study.preparation?.status === 'ready' ? selected : undefined);
      const previewCell = inspecting && !preview ? ids(scene).find(id => !tiles.has(id)) : undefined;
      return (id: string, layer: number) => {
        const paints = tiles.get(id);
        const assigned = paints?.get(layer) ?? paints?.get(0);
        if (!assigned && id === previewCell && compatible(selected, scene.topology) && !selected?.error) return selected;
        const entry = assigned ? library.get(assigned) : preview;
        return canPlace(entry, scene.topology) ? entry : undefined;
      };
    },
    view(scene: Scene) {
      const entries = [...library.values()].map(entry => {
        const compatible = entry.study.binding?.spec.topology === scene.topology;
        const state = preparing.has(entry.id) ? 'preparing' as const : entry.error ? 'review' as const
          : entry.study.preparation?.status ?? 'review';
        return {
          id: entry.id, name: entry.name, url: entry.url, status: state,
          detail: entry.error ?? (!compatible && entry.study.binding ? 'Not compatible with the current tile shape.' :
            entry.study.preparation?.detail),
          inspectable: Boolean(entry.study.image), placeable: canPlace(entry, scene.topology),
        };
      });
      return { entries, selected, canShuffle: canShuffle(scene), status: storageWarning ?? status, busy };
    },
    snapshot(scene: Scene) {
      return {
        assignments: Object.fromEntries(ids(scene).flatMap(id => {
          const artwork = field(scene.topology).get(id)?.get(0);
          return artwork === undefined ? [] : [[id, artwork]];
        })),
        selected,
        layerAssignments: Object.fromEntries([...field(scene.topology)].map(([id, paints]) => [id, Object.fromEntries(paints)])),
        entries: this.view(scene).entries.map(({ id, name, status }) => ({ id, name, status })),
      };
    },
  };
}
