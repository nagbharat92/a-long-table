import type { ReferenceGeometrySpec } from './artwork-registration';
import type { ArtworkStudy, Display } from './artwork-study';
import type { Point } from './geometry';
import type { LandmarkRegistration } from './landmark-registration';
import type { MeshDeformation } from './mesh-controls';
import type { Registration } from './projection';
import type { TextureCoverage } from './texture-coverage';

export type StoredArtwork = {
  id: string;
  name: string;
  source: Blob;
  spec?: ReferenceGeometrySpec;
  values: Registration;
  correction?: { points: readonly Point[]; manual: boolean };
  landmarkRegistration?: LandmarkRegistration;
  coverage: TextureCoverage;
  deformation: MeshDeformation;
  style: Display;
  quality?: ArtworkStudy['quality'];
  preparation?: { status: 'ready' | 'review'; detail?: string };
  error?: string;
};

const DATABASE = 'a-long-table-geometry-lab';
const VERSION = 1;
const STORE = 'artwork';

/** Committed library assets survive same-origin reloads unless the browser clears or evicts the data. */
export async function openArtworkStorage(): Promise<{
  load(): Promise<StoredArtwork[]>;
  put(record: StoredArtwork): Promise<void>;
  remove(id: string): Promise<void>;
  close(): void;
}> {
  const factory = globalThis.indexedDB;
  if (!factory) throw new DOMException('IndexedDB is unavailable for artwork storage.', 'NotSupportedError');

  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(DATABASE, VERSION);
    let blocked = false;
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new DOMException('Artwork storage is blocked by another open connection.', 'InvalidStateError'));
    };
    request.onsuccess = () => {
      const db = request.result;
      // IndexedDB cannot cancel an open request that has already reported a block.
      if (blocked) {
        db.close();
        return;
      }
      if (!db.objectStoreNames.contains(STORE)) {
        db.close();
        reject(new DOMException('Artwork storage schema is missing.', 'InvalidStateError'));
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });

  // Creating transactions immediately lets IndexedDB order overlapping writes (and subsequent reads).
  function run<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = operation(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ??
        new DOMException('Artwork storage transaction aborted.', 'AbortError'));
    });
  }

  return {
    load: () => run<StoredArtwork[]>('readonly', store => store.getAll()),
    async put({ id, name, source, spec, values, correction, landmarkRegistration, coverage,
      deformation, style, quality, preparation, error }) {
      const record: StoredArtwork = {
        id, name, source, values, coverage, deformation, style,
        ...(spec !== undefined && { spec }),
        ...(correction !== undefined && { correction: { points: correction.points, manual: correction.manual } }),
        ...(landmarkRegistration !== undefined && { landmarkRegistration }),
        ...(quality !== undefined && { quality }),
        ...(preparation !== undefined && { preparation }),
        ...(error !== undefined && { error }),
      };
      await run('readwrite', store => store.put(record));
    },
    async remove(id) {
      await run('readwrite', store => store.delete(id));
    },
    close: () => db.close(),
  };
}
