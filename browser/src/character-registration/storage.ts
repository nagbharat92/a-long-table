import type { CharacterDefinition, PoseDraft } from './definition';
import type { LabSettings } from './formation';
import type { LightingSettings } from './lighting';
import type { TableSettings, WorldContext } from './contexts';
import type { SavedPerformancePreferences } from './performance-inspector';

export type StoredCharacter = {
  definition: CharacterDefinition;
  projectMaster?: CharacterDefinition;
  artwork?: Blob;
  localDefinition?: CharacterDefinition;
  poseDrafts?: Record<string, PoseDraft>;
  lab?: Omit<LabSettings, 'depthOffset' | 'neighbouringFormations'> &
    Partial<Pick<LabSettings, 'depthOffset' | 'neighbouringFormations'> & PoseViewSettings & {
      lighting: LightingSettings; context: WorldContext; table: Omit<TableSettings, 'depthOffset'> & Partial<Pick<TableSettings, 'depthOffset'>>;
      performance: SavedPerformancePreferences;
    }>;
};

export type PoseViewSettings = {
  activePose: string;
  worldPoses: Partial<Record<0 | 1 | 2, string>>;
  masterReference: boolean;
  referenceOpacity: number;
};

const DATABASE = 'a-long-table-character-registration';
const VERSION = 1;
const STORE = 'character';
const CURRENT = 'current';

async function openStorage(): Promise<IDBDatabase> {
  const factory = globalThis.indexedDB;
  if (!factory) throw new DOMException('IndexedDB is unavailable for character storage.', 'NotSupportedError');

  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE, VERSION);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new DOMException('Character storage is blocked by another open connection.', 'InvalidStateError'));
    };
    request.onsuccess = () => {
      const db = request.result;
      // An open that reported a block may still complete after the promise has rejected.
      if (blocked) {
        db.close();
        return;
      }
      if (!db.objectStoreNames.contains(STORE)) {
        db.close();
        reject(new DOMException('Character storage schema is missing.', 'InvalidStateError'));
        return;
      }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

async function run<T>(
  mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openStorage();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      transaction.onabort = () => reject(transaction.error ??
        new DOMException('Character storage transaction aborted.', 'AbortError'));
      const request = operation(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
    });
  } finally {
    db.close();
  }
}

/** Load the latest committed definition and artwork for this browser origin. */
export function loadCharacter(): Promise<StoredCharacter | undefined> {
  return run('readonly', store => store.get(CURRENT));
}

/** Replace the current record atomically; omitting artwork clears an older imported blob. */
export async function saveCharacter(record: StoredCharacter): Promise<void> {
  // Snapshot before opening IndexedDB so later edits cannot change the pending save.
  const snapshot = structuredClone(record);
  await run('readwrite', store => store.put(snapshot, CURRENT));
}
