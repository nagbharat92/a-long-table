import { afterEach, describe, expect, it, vi } from 'vitest';
import { openArtworkStorage, type StoredArtwork } from '../src/geometry-lab/artwork-storage';

afterEach(() => vi.unstubAllGlobals());

function mockOpen(database: object) {
  const request = { result: database, onblocked: undefined as (() => void) | undefined,
    onsuccess: undefined as (() => void) | undefined };
  vi.stubGlobal('indexedDB', { open: () => request });
  return request;
}

describe('Geometry Lab artwork storage', () => {
  it('rejects explicitly when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(openArtworkStorage()).rejects.toMatchObject({ name: 'NotSupportedError' });
  });

  it('rejects a blocked open and closes any connection delivered later', async () => {
    const close = vi.fn();
    const request = mockOpen({ close });
    const storage = openArtworkStorage();
    request.onblocked?.();
    await expect(storage).rejects.toThrow('blocked');
    request.onsuccess?.();
    expect(close).toHaveBeenCalledOnce();
  });

  it('waits for the write to commit and rejects aborts instead of reporting success', async () => {
    const put = vi.fn(() => ({ result: 'artwork-1' }));
    const transaction = { objectStore: () => ({ put }), oncomplete: undefined as (() => void) | undefined,
      onabort: undefined as (() => void) | undefined, error: null as DOMException | null };
    const request = mockOpen({ objectStoreNames: { contains: () => true }, transaction: () => transaction });
    const opened = openArtworkStorage();
    request.onsuccess?.();
    const storage = await opened;
    const correction = { points: [{ x: 12, y: 30 }], manual: true, mesh: {} };
    const entry = {
      id: 'artwork-1', name: 'Grass', source: new Blob(['source'], { type: 'image/png' }),
      values: { x: 0, y: 0, scale: 1 }, coverage: { enabled: true, distance: 4, showFilled: false },
      deformation: { method: 'existing', strength: 1 }, style: 'corrected',
      correction, viewport: { zoom: 2 }, assignments: { tile: 'artwork-1' },
    } satisfies StoredArtwork & { viewport: object; assignments: object };

    const committed = vi.fn();
    const saving = storage.put(entry).then(committed);
    await Promise.resolve();
    expect(committed).not.toHaveBeenCalled();
    const { viewport, assignments, ...asset } = entry;
    expect(put).toHaveBeenCalledWith({ ...asset, correction: { points: correction.points, manual: true } });
    transaction.oncomplete?.();
    await saving;
    expect(committed).toHaveBeenCalledOnce();

    transaction.error = new DOMException('Storage quota reached', 'QuotaExceededError');
    const failed = storage.put(entry);
    transaction.onabort?.();
    await expect(failed).rejects.toBe(transaction.error);
  });
});
