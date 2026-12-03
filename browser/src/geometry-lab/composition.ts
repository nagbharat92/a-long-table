import { makeReferenceGeometry, parseReferenceGeometry } from './artwork-registration';
import { bindArtwork, meshAvailability, newArtworkStudy, prepareArtwork, validatePreparedArtwork, type LibraryArtwork } from './artwork-study';
import { openArtworkStorage, type StoredArtwork } from './artwork-storage';
import { addressId, type Scene, type Topology } from './geometry';
import { decodeArtwork } from './source-artwork';
import { ARTWORK_DEPTH } from './modular-terrain';
import { islandColumns } from './island-preset';
import { loadTerrainSets, saveTerrainSets, terrainRole, TERRAIN_ROLES, type TerrainRole, type TerrainSet } from './terrain-set';

const grassSources = {
  top: 'Isometric Pixel Art Grass Terrain Block.png',
  middle: 'Exposed Earth Pixel Cube.png',
} as const;

export function createArtworkComposition(signal: AbortSignal, changed: () => void) {
  const library = new Map<string, LibraryArtwork>();
  const originals = new Map<string, Blob>();
  const preparing = new Set<string>();
  const assignments = new Map<Topology, Map<string, string>>([['square', new Map()], ['hex', new Map()]]);
  const islandAssignments = new Map<string, string>();
  const idleWaiters = new Set<() => void>();
  let islandActive = false;
  const sets = new Map<string, TerrainSet>([['grass', { id: 'grass', name: 'Grass', roles: {} }]]);
  let selectedSet = 'grass';
  let setStorageWritable = true;
  let setStorageWarning: string | undefined;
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

  function persistSets() {
    if (!setStorageWritable) return;
    try {
      saveTerrainSets({ selected: selectedSet, sets: [...sets.values()] });
      setStorageWarning = undefined;
    } catch (error) {
      setStorageWarning = `Terrain sets could not be saved: ${error instanceof Error ? error.message : String(error)}.`;
      console.error('[Geometry Lab]', error);
    }
  }

  function seedGrass() {
    const grass = sets.get('grass');
    if (!grass) return;
    let updated = false;
    for (const role of ['top', 'middle'] as const) {
      if (grass.roles[role] !== undefined) continue;
      const candidates = [...library.values()].filter(entry => entry.name === grassSources[role] &&
        entry.study.preparation?.status === 'ready' && canPlace(entry, 'square'));
      if (candidates.length === 1) {
        grass.roles[role] = candidates[0].id;
        updated = true;
      }
    }
    if (updated) persistSets();
  }

  function roleArtwork(set: TerrainSet | undefined, role: TerrainRole, topology: Topology) {
    const id = set?.roles[role];
    const entry = id ? library.get(id) : undefined;
    return canPlace(entry, topology) ? entry : undefined;
  }

  function complete(set: TerrainSet | undefined, topology: Topology) {
    return TERRAIN_ROLES.every(role => roleArtwork(set, role, topology));
  }

  function completeSets(topology: Topology) {
    return [...sets.values()].filter(set => complete(set, topology));
  }

  function field(topology: Topology) {
    return islandActive && topology === 'square' ? islandAssignments : assignments.get(topology)!;
  }

  function ids(scene: Scene) { return scene.cells.map(cell => addressId(cell.address)); }

  function notifyIdle() {
    for (const resolve of idleWaiters) resolve();
    idleWaiters.clear();
  }

  try {
    const saved = loadTerrainSets();
    sets.clear();
    for (const set of saved.sets) sets.set(set.id, set);
    selectedSet = saved.selected;
  } catch (error) {
    setStorageWritable = false;
    setStorageWarning = `Terrain sets could not be restored; changes will not be saved: ${error instanceof Error ? error.message : String(error)}.`;
    console.error('[Geometry Lab]', error);
  }

  signal.addEventListener('abort', () => {
    notifyIdle();
    for (const entry of library.values()) URL.revokeObjectURL(entry.url);
    library.clear();
    originals.clear();
    void pending.finally(() => storage?.close());
  }, { once: true });

  return {
    get selected() { return selected === undefined ? undefined : library.get(selected); },
    get currentSet() { return sets.get(selectedSet)!; },
    useIsland(active: boolean) { islandActive = active; },
    async waitForIdle() {
      while (busy && !signal.aborted) await new Promise<void>(resolve => idleWaiters.add(resolve));
    },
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
        notifyIdle();
        status = undefined;
        if (!signal.aborted) {
          seedGrass();
          changed();
        }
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
    async importFiles(files: readonly File[], topology: Topology, sample?: 'island') {
      if (!files.length || busy) return;
      busy = true;
      status = undefined;
      const shared = makeReferenceGeometry(topology, ARTWORK_DEPTH);
      changed();
      try {
        for (const file of files) {
          const id = sample ? `${sample}:${file.name}` : crypto.randomUUID();
          if (sample && library.has(id)) continue;
          const entry: LibraryArtwork = { id, name: file.name, study: newArtworkStudy(), url: '' };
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
          seedGrass();
          changed();
        }
      } finally {
        busy = false;
        notifyIdle();
        if (!signal.aborted) changed();
      }
    },
    applyIslandArtwork(names: readonly [string, string, string]) {
      const entries = names.map(name => library.get(`island:${name}`));
      const unavailable = names.filter((_, i) => !canPlace(entries[i], 'square'));
      if (unavailable.length) throw new Error(`Island artwork needs review: ${unavailable.join(', ')}.`);
      const [pale, golden, rock] = entries.map(entry => entry!.id);
      const presets = [
        { id: 'island-beach', name: 'Island beach', roles: { top: pale, middle: golden, bottom: rock } },
        { id: 'island-dune', name: 'Island dunes', roles: { top: golden, middle: golden, bottom: rock } },
        { id: 'island-rock', name: 'Island bedrock', roles: { top: rock, middle: rock, bottom: rock } },
      ];
      let added = false;
      for (const set of presets) if (!sets.has(set.id)) {
        sets.set(set.id, set);
        added = true;
      }
      if (added) persistSets();
      for (const { address, zone } of islandColumns) {
        const id = addressId(address);
        if (!islandAssignments.has(id)) islandAssignments.set(id, `island-${zone}`);
      }
      status = 'Island artwork applied.';
      changed();
    },
    remove(entryId: string) {
      const entry = library.get(entryId);
      if (!entry || busy) return;
      const order = [...library.keys()];
      const index = order.indexOf(entry.id);
      library.delete(entry.id);
      originals.delete(entry.id);
      const db = storage;
      if (db) pending = pending.then(() => db.remove(entry.id)).catch(storageFailed);
      URL.revokeObjectURL(entry.url);
      let updatedSets = false;
      for (const set of sets.values()) for (const role of TERRAIN_ROLES) {
        if (set.roles[role] !== entry.id) continue;
        set.roles[role] = null;
        updatedSets = true;
      }
      if (updatedSets) persistSets();
      if (selected === entry.id) selected = order[index + 1] ?? order[index - 1];
      status = `Removed ${entry.name} from the library.`;
      changed();
      return entry;
    },
    canPlace(scene: Scene) {
      return !busy && TERRAIN_ROLES.some(role => roleArtwork(this.currentSet, role, scene.topology));
    },
    selectSet(id: string) {
      if (busy || !sets.has(id) || id === selectedSet) return;
      selectedSet = id;
      status = undefined;
      persistSets();
      changed();
    },
    createSet(name: string) {
      if (busy || !name.trim()) return;
      const set = { id: crypto.randomUUID(), name: name.trim(), roles: {} };
      sets.set(set.id, set);
      selectedSet = set.id;
      status = undefined;
      persistSets();
      changed();
    },
    setRole(role: TerrainRole, id: string, topology: Topology) {
      if (busy || (id && !canPlace(library.get(id), topology))) return;
      this.currentSet.roles[role] = id || null;
      status = undefined;
      persistSets();
      changed();
    },
    place(scene: Scene, cellId: string) {
      if (!this.canPlace(scene) || !ids(scene).includes(cellId)) return;
      field(scene.topology).set(cellId, selectedSet);
      status = `Applied ${this.currentSet.name}.`;
      changed();
    },
    updateLayout(previous: Scene, scene: Scene) {
      const current = new Set(ids(scene));
      const tiles = field(scene.topology);
      for (const id of tiles.keys()) if (!current.has(id)) tiles.delete(id);
      if (previous.topology !== scene.topology) return;
      const existing = new Set(ids(previous));
      const incoming = [...current].filter(id => !existing.has(id));
      if (!incoming.length) return;
      if (!complete(this.currentSet, scene.topology)) return;
      for (const id of incoming) if (!tiles.has(id)) tiles.set(id, selectedSet);
    },
    distributeSets(scene: Scene) {
      if (busy) return;
      const tiles = field(scene.topology);
      const candidates = completeSets(scene.topology);
      if (!candidates.length) return;
      const cells = ids(scene);
      if (candidates.length === 1) {
        const [set] = candidates;
        cells.forEach(id => tiles.set(id, set.id));
        status = `Applied ${set.name} to all tiles.`;
        changed();
        return;
      }
      const setIds = candidates.map(set => set.id);
      const pick = (items: readonly string[]) => items[Math.floor(Math.random() * items.length)];
      const distribution = cells.map(id => ({ id, set: pick(setIds) }));
      if (distribution.every(({ id, set }) => tiles.get(id) === set)) {
        const cell = distribution[Math.floor(Math.random() * distribution.length)];
        cell.set = pick(setIds.filter(id => id !== cell.set));
      }
      distribution.forEach(({ id, set }) => tiles.set(id, set));
      status = 'Terrain sets shuffled.';
      changed();
    },
    layerArtwork(scene: Scene, inspecting: boolean) {
      const tiles = field(scene.topology);
      const selected = this.selected;
      const selectedArtwork = compatible(selected, scene.topology) && !selected?.error ? selected : undefined;
      const cache = new Map<string, Record<TerrainRole, LibraryArtwork | undefined>>();
      return (id: string, fromTop: number, count: number) => {
        const role = terrainRole(fromTop, count);
        const assigned = tiles.get(id);
        if (!assigned && inspecting) return role === 'top' ? selectedArtwork : undefined;
        const setId = assigned ?? selectedSet;
        let artwork = cache.get(setId);
        if (!artwork) {
          const set = sets.get(setId);
          const topology = scene.topology;
          artwork = { top: roleArtwork(set, 'top', topology), middle: roleArtwork(set, 'middle', topology),
            bottom: roleArtwork(set, 'bottom', topology) };
          cache.set(setId, artwork);
        }
        return artwork[role];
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
          placeable: canPlace(entry, scene.topology),
        };
      });
      const setRows = [...sets.values()].map(set => ({ ...set, roles: { ...set.roles }, complete: complete(set, scene.topology) }));
      return { entries, selected, selectedSet, sets: setRows,
        status: [storageWarning, setStorageWarning, status].filter(Boolean).join(' ') || undefined, busy };
    },
    snapshot(scene: Scene, blocks: readonly { cellId: string; fromTop: number; columnSize: number }[]) {
      const tiles = field(scene.topology);
      const layerAssignments: Record<string, Record<number, string>> = {};
      for (const { cellId, fromTop, columnSize } of blocks) {
        const setId = tiles.get(cellId);
        if (!setId) continue;
        const entry = roleArtwork(sets.get(setId), terrainRole(fromTop, columnSize), scene.topology);
        if (entry) (layerAssignments[cellId] ??= {})[fromTop] = entry.id;
      }
      const view = this.view(scene);
      return {
        assignments: Object.fromEntries(tiles), selected, selectedSet, sets: view.sets, layerAssignments,
        entries: view.entries.map(({ id, name, status }) => ({ id, name, status })),
      };
    },
  };
}
