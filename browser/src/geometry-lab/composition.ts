import { makeReferenceGeometry, parseReferenceGeometry, type ReferenceGeometrySpec } from './artwork-registration';
import { artworkProjection, bindArtwork, meshAvailability, newArtworkStudy, prepareArtwork, validatePreparedArtwork, type LibraryArtwork } from './artwork-study';
import { openArtworkStorage, type StoredArtwork } from './artwork-storage';
import type { MeshView } from './mesh-controls';
import { addressId, type Scene, type Topology } from './geometry';
import type { ArtworkProjection } from './reference';
import { decodeArtwork } from './source-artwork';

export function createArtworkComposition(signal: AbortSignal, changed: () => void) {
  const library = new Map<string, LibraryArtwork>();
  const references = new Map<Topology, ReferenceGeometrySpec>();
  const assignments = new Map<Topology, Map<string, string>>([['square', new Map()], ['hex', new Map()]]);
  const originals = new Map<string, Blob>();
  const preparing = new Set<string>();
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

  function canPlace(entry: LibraryArtwork | undefined, topology: Topology, mesh?: MeshView) {
    return Boolean(entry && !entry.error && !preparing.has(entry.id) && entry.study.binding?.spec.topology === topology &&
      (entry.study.preparation?.status === 'ready' || (entry.study.deformation.method === 'mesh' && mesh?.canonicalView &&
        entry.study.binding.spec.referenceExtrusion === mesh.extrusion && !meshAvailability(entry.study))));
  }

  function ready(topology: Topology) {
    return [...library.values()].filter(entry => canPlace(entry, topology) && entry.study.preparation?.status === 'ready');
  }

  function field(topology: Topology) { return assignments.get(topology)!; }

  function ids(scene: Scene) { return scene.cells.map(cell => addressId(cell.address)); }

  function layoutPreview(scene: Scene, inspected?: LibraryArtwork) {
    const assigned = new Set(field(scene.topology).values());
    if (assigned.size > 1) return undefined;
    const artworkId = assigned.values().next().value;
    const entry = artworkId === undefined ? inspected : library.get(artworkId);
    if (!entry || entry.error || entry.study.binding?.spec.topology !== scene.topology ||
      (artworkId === undefined && entry.study.preparation?.status !== 'ready')) {
      return undefined;
    }
    return entry;
  }

  function canShuffle(scene: Scene) {
    const candidates = ready(scene.topology);
    return candidates.length > 1 || (candidates.length === 1 && ids(scene).some(id => field(scene.topology).get(id) !== candidates[0].id));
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
          const entry: LibraryArtwork = { id: record.id, name: record.name, url: '', study: newArtworkStudy(), error: record.error };
          try {
            const { image } = await decodeArtwork(record.source, false);
            if (signal.aborted) return;
            entry.study.image = image;
            entry.url = URL.createObjectURL(record.source);
            if (record.spec) bindArtwork(entry.study, parseReferenceGeometry(record.spec));
            if (entry.study.correction && record.correction) Object.assign(entry.study.correction, record.correction);
            Object.assign(entry.study, { values: record.values, landmarkRegistration: record.landmarkRegistration,
              coverage: record.coverage, deformation: record.deformation, style: record.style,
              quality: record.quality, preparation: record.preparation });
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
    async importFiles(files: readonly File[], topology: Topology, extrusion: number) {
      if (!files.length || busy) return;
      busy = true;
      status = undefined;
      const shared = makeReferenceGeometry(topology, extrusion);
      references.set(topology, shared);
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
            if (decoded.referenceError) throw new Error(`${decoded.referenceError} Load reference JSON or capture geometry in Advanced corrections.`);
            const spec = decoded.reference === undefined ? shared : parseReferenceGeometry(decoded.reference);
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
      for (const tiles of assignments.values()) {
        for (const [id, artwork] of tiles) if (artwork === entry.id) tiles.delete(id);
      }
      selected = library.keys().next().value;
      if (!library.size && !busy) references.clear();
      status = `Removed ${entry.name} from the library and its tiles.`;
      changed();
      return entry;
    },
    canPlace(scene: Scene, mesh?: MeshView) {
      return canPlace(this.selected, scene.topology, mesh);
    },
    place(scene: Scene, cellId: string, mesh?: MeshView) {
      const entry = this.selected;
      if (!entry || !canPlace(entry, scene.topology, mesh) || !ids(scene).includes(cellId)) return;
      field(scene.topology).set(cellId, entry.id);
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
      if (distribution.every(({ id, artwork }) => tiles.get(id) === artwork)) {
        const cell = distribution[Math.floor(Math.random() * distribution.length)];
        cell.artwork = pick(candidates.filter(id => id !== cell.artwork));
      }
      distribution.forEach(({ id, artwork }) => tiles.set(id, artwork));
      status = 'Artwork shuffled.';
      changed();
    },
    projections(scene: Scene, mesh: MeshView, inspected?: LibraryArtwork, inspecting = false) {
      const projections = new Map<string, ArtworkProjection>();
      const tiles = field(scene.topology);
      const current = ids(scene);
      const prepared = layoutPreview(scene, inspected);
      const previewCell = !prepared && inspecting && inspected && !current.some(id => tiles.get(id) === inspected.id)
        ? current.find(id => !tiles.has(id)) : undefined;
      for (const id of current) {
        const entryId = tiles.get(id);
        const entry = entryId === undefined ? undefined : library.get(entryId);
        const preview = entryId === undefined ? (id === previewCell ? inspected : prepared) : undefined;
        let projection: ArtworkProjection | undefined;
        if (preview) {
          projection = artworkProjection(preview.study, scene, id, preview.study.style, mesh);
        } else if (entry && !entry.error && entry.study.binding?.spec.topology === scene.topology) {
          const study = entry.study;
          if (study.quality?.validation.valid || !meshAvailability(study)) {
            const style = study.style === 'corrected' && !study.quality?.validation.valid ? 'registered' : study.style;
            projection = artworkProjection(study, scene, id, style, mesh);
          }
        }
        if (projection) projections.set(id, projection);
      }
      return projections;
    },
    view(scene: Scene, extrusion: number, mesh?: MeshView) {
      const spec = references.get(scene.topology);
      const reference = scene.topology === 'hex'
        ? 'Automatic correction is available for square artwork only.'
        : spec ? `Square reference: ${spec.referenceExtrusion.toFixed(2)} units`
          : `PNGs without a reference use the displayed extrusion (${extrusion.toFixed(2)} units).`;
      const entries = [...library.values()].map(entry => {
        const compatible = entry.study.binding?.spec.topology === scene.topology;
        const state = preparing.has(entry.id) ? 'preparing' as const : entry.error ? 'review' as const
          : entry.study.preparation?.status ?? 'review';
        return {
          id: entry.id, name: entry.name, url: entry.url, status: state,
          detail: entry.error ?? (!compatible && entry.study.binding ? 'Not compatible with the current tile shape.' :
            entry.study.preparation?.detail),
          inspectable: Boolean(entry.study.image), placeable: canPlace(entry, scene.topology, mesh),
        };
      });
      return { entries, selected, canShuffle: canShuffle(scene), reference, status: storageWarning ?? status, busy };
    },
    snapshot(scene: Scene) {
      return {
        reference: references.get(scene.topology),
        assignments: Object.fromEntries(ids(scene).flatMap(id => {
          const artwork = field(scene.topology).get(id);
          return artwork === undefined ? [] : [[id, artwork]];
        })),
        selected,
        entries: this.view(scene, 0).entries.map(({ id, name, status }) => ({ id, name, status })),
      };
    },
  };
}
