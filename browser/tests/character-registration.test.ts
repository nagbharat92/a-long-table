import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assemblePose, characterAsset, clampRegistration, defaultArtworkUrl, defaultCharacter,
  exportCharacter, poseUnitScale, restoreMasterDraft, suggestRegistration, type Registration,
} from '../src/character-registration/definition';
import { loadCharacter, saveCharacter } from '../src/character-registration/storage';
import { backToFront, defaultLab, depthOffsetRange, effectiveDepthOffset,
  offsetFormationCenter, placeFormation, previewAddresses } from '../src/character-registration/formation';
import { SQUARE_SIDE } from '../src/geometry-lab/geometry';
import { tableAddresses } from '../src/character-registration/contexts';

function sprite(width: number, height: number) {
  // Node has no canvas, but the suggestion code only reads ImageData's pixels and dimensions.
  const image = { width, height, data: new Uint8ClampedArray(width * height * 4) } as ImageData;
  return {
    image,
    fill(left: number, top: number, right: number, bottom: number, alpha = 255) {
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) image.data[4 * (y * width + x) + 3] = alpha;
      }
    },
  };
}

describe('Character Lab registration', () => {
  it.each([3, 6] as const)('uses deterministic one-per-tile populations on the %i-wide Table', size => {
    const first = -Math.floor(size / 2);
    for (const [preset, count] of [['single', 1], ['adjacent', 2], ['scattered', 5], ['dense', 9]] as const) {
      const tiles = tableAddresses(size, preset);
      expect(tiles).toEqual(tableAddresses(size, preset));
      expect(new Set(tiles.map(({ i, j }) => `${i},${j}`)).size).toBe(count);
      expect(tiles.every(({ i, j }) => i >= first && i < first + size && j >= first && j < first + size)).toBe(true);
    }
  });

  it('uses the unchanged RGBA production master and the provisional three-unit image height', () => {
    const png = readFileSync(new URL('../src/character-registration/assets/young-farmer-idle.png', import.meta.url));
    const { pose, offset, worldScale, mirrored } = defaultCharacter;
    expect(createHash('sha256').update(png).digest('hex')).toBe(
      'd9b0913baf36046c2d4942995bef1ab6453203c62474e0063b03ffa65cad670e',
    );
    expect(defaultArtworkUrl).toContain(pose.source);
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([pose.width, pose.height, 6]);
    expect(clampRegistration(pose.registration, pose.width, pose.height)).toEqual(pose.registration);
    expect({ offset, worldScale, mirrored }).toEqual({ offset: { x: 0, y: 0 }, worldScale: 1, mirrored: false });
    const { root, leftFoot, rightFoot } = pose.registration;
    expect(root).toEqual({ x: (leftFoot.x + rightFoot.x) / 2, y: (leftFoot.y + rightFoot.y) / 2 });
    expect(pose.height * worldScale / pose.pixelsPerUnit).toBe(3);
  });

  it('keeps canonical calibration separate from correction and preserves only edited master fields', () => {
    const project = structuredClone(defaultCharacter);
    const older = { ...project, worldScale: 1.5, offset: { x: 0.1, y: 0 } };
    const draft = { ...older, offset: { x: 0.2, y: 0 } };
    const restored = restoreMasterDraft(draft, older);
    expect(restored.worldScale).toBe(project.worldScale);
    expect(restored.offset).toEqual({ x: 0.2, y: 0 });
    const pose = characterAsset.poses.find(({ id }) => id === 'resting')!;
    const corrected = assemblePose(restored, project.pose.pixelsPerUnit, pose, {
      ...pose, scaleCorrection: 2, registration: { ...pose.registration, leftFoot: { ...pose.registration.leftFoot, active: false } },
    });
    expect(poseUnitScale(corrected)).toBe(2 / project.pose.pixelsPerUnit);
    const exported = exportCharacter(restored, { resting: { ...pose, scaleCorrection: 2, registration: corrected.pose.registration } });
    expect(exported.masterPose).toBe('idle');
    expect(exported.poses.find(({ id }) => id === 'resting')?.registration.leftFoot.active).toBe(false);
    expect(characterAsset.poses.find(({ id }) => id === 'resting')).toBe(pose);
  });

  describe('tile-local formations', () => {
    const center = { x: 5, y: -2.5, z: 0 };
    it.each([1, 2, 3] as const)('keeps %i roots centered and within the tile over the whole slider range', count => {
      for (let step = 0; step <= 20; step++) {
        const units = placeFormation(center, count, step / 20, {}, false);
        expect(units).toHaveLength(count);
        for (const axis of ['x', 'y'] as const) {
          expect(units.reduce((sum, unit) => sum + unit.root[axis], 0) / count).toBeCloseTo(center[axis], 12);
          for (const { root } of units) expect(Math.abs(root[axis] - center[axis])).toBeLessThan(SQUARE_SIDE / 2);
        }
        for (const { root } of units) expect(root.z).toBe(center.z);
      }
    });

    it('sorts the back member first, breaks depth ties by stable slot, and keeps mirror overrides out of depth', () => {
      const baseline = placeFormation(center, 3, defaultLab.spacing, {}, false);
      const mirrored = placeFormation(center, 3, defaultLab.spacing, { 1: true }, false);
      expect(mirrored.map(unit => unit.mirrored)).toEqual([false, true, false]);
      expect(mirrored.map(unit => unit.root)).toEqual(baseline.map(unit => unit.root));
      const sorted = mirrored.reverse().sort(backToFront);
      expect(sorted.map(unit => unit.slot)).toEqual([0, 1, 2]);
      expect(sorted[0].projected.depth).toBeLessThan(sorted[1].projected.depth);
      expect(sorted[1].projected.depth).toBeCloseTo(sorted[2].projected.depth, 12);
      expect(placeFormation(center, 3, 0, {}, false).map(unit => unit.root)).toEqual([center, center, center]);
    });

    it.each([1, 2, 3] as const)('translates all %i roots together without lifting or crossing tile edges', count => {
      for (let step = 0; step <= 20; step++) {
        const spacing = step / 20;
        const centered = placeFormation(center, count, spacing, {}, false);
        for (const requested of [depthOffsetRange.min, 0, defaultLab.depthOffset, depthOffsetRange.max]) {
          const effective = effectiveDepthOffset(count, spacing, requested);
          const adjusted = offsetFormationCenter(center, effective);
          expect(Math.hypot(adjusted.x - center.x, adjusted.y - center.y)).toBeCloseTo(Math.abs(effective));
          placeFormation(center, count, spacing, {}, false, requested).forEach(({ root, projected }, i) => {
            expect(root.z).toBe(center.z);
            expect(projected.x).toBeCloseTo(centered[i].projected.x, 12);
            if (effective > 0) expect(projected.depth).toBeGreaterThan(centered[i].projected.depth);
            if (effective < 0) expect(projected.depth).toBeLessThan(centered[i].projected.depth);
            for (const axis of ['x', 'y'] as const) {
              expect(Math.abs(root[axis] - center[axis])).toBeLessThan(SQUARE_SIDE / 2);
              expect(root[axis] - centered[i].root[axis]).toBeCloseTo(adjusted[axis] - center[axis], 12);
            }
          });
        }
      }
    });

    it('keeps the requested offset when it fits, limits wide groups, and previews only edge neighbours', () => {
      expect(effectiveDepthOffset(1, 1, 0.75)).toBe(0.75);
      expect(effectiveDepthOffset(3, 1, 0.75)).toBeGreaterThan(0);
      expect(effectiveDepthOffset(3, 1, 0.75)).toBeLessThan(0.75);
      const selected = { i: 1, j: -1 };
      expect(previewAddresses(selected, false)).toEqual([selected]);
      expect(previewAddresses(selected, true)).toEqual([
        selected, { i: 1, j: -2 }, { i: 2, j: -1 }, { i: 1, j: 0 }, { i: 0, j: -1 },
      ]);
    });
  });

  it('clips all marks to the source edges without rounding or mutating input', () => {
    const registration: Registration = {
      root: { x: 30, y: -3 },
      leftFoot: { x: -0.5, y: 5.25 },
      rightFoot: { x: 12.5, y: 44 },
      head: { x: -2, y: 6.25, width: 7.5, height: 8 },
    };
    const clamped = clampRegistration(registration, 20, 10);
    expect(clamped).toEqual({
      root: { x: 20, y: 0 },
      leftFoot: { x: 0, y: 5.25 },
      rightFoot: { x: 12.5, y: 10 },
      head: { x: 0, y: 6.25, width: 5.5, height: 3.75 },
    });
    expect(clampRegistration(clamped, 20, 10)).toEqual(clamped);
    expect(registration.head.x).toBe(-2);
  });

  it('collapses negative or nonfinite head extents and handles invalid source sizes', () => {
    const registration: Registration = {
      root: { x: Number.NaN, y: Number.POSITIVE_INFINITY },
      leftFoot: { x: 2, y: 3 },
      rightFoot: { x: 4, y: 5 },
      head: { x: 3, y: 4, width: -2, height: Number.NaN },
    };
    expect(clampRegistration(registration, 10, 10).head).toEqual({ x: 3, y: 4, width: 0, height: 0 });
    expect(clampRegistration(registration, -1, Number.NaN)).toEqual({
      root: { x: 0, y: 0 }, leftFoot: { x: 0, y: 0 }, rightFoot: { x: 0, y: 0 },
      head: { x: 0, y: 0, width: 0, height: 0 },
    });
  });

  it('ignores faint fringe and puts contacts under separated soles at their own heights', () => {
    const { image, fill } = sprite(22, 28);
    fill(7, 2, 12, 8, 96); // Head
    fill(5, 8, 15, 19); // Body
    fill(5, 19, 8, 24); // Image-left foot
    fill(11, 19, 16, 22); // Image-right foot
    fill(0, 0, 1, 28, 95); // Fringe
    fill(0, 27, 22, 28, 1);
    const result = {
      root: { x: 10, y: 23 },
      leftFoot: { x: 6.5, y: 24 },
      rightFoot: { x: 13.5, y: 22 },
      head: { x: 7, y: 2, width: 5, height: 6 },
    };
    expect(suggestRegistration(image)).toEqual(result);
    expect(suggestRegistration(image)).toEqual(result);
  });

  it('splits a continuous base and permits coincident contacts for a one-pixel silhouette', () => {
    const { image, fill } = sprite(7, 9);
    fill(1, 0, 7, 9);
    expect(suggestRegistration(image)).toMatchObject({
      root: { x: 4, y: 9 }, leftFoot: { x: 2.5, y: 9 }, rightFoot: { x: 5.5, y: 9 },
    });
    const tiny = sprite(1, 1);
    tiny.fill(0, 0, 1, 1);
    expect(suggestRegistration(tiny.image)).toEqual({
      root: { x: 0.5, y: 1 }, leftFoot: { x: 0.5, y: 1 }, rightFoot: { x: 0.5, y: 1 },
      head: { x: 0, y: 0, width: 1, height: 1 },
    });
  });

  it('provides in-frame guides for an image with no sufficiently opaque pixels', () => {
    const { image } = sprite(16, 20);
    expect(suggestRegistration(image)).toEqual({
      root: { x: 8, y: 20 }, leftFoot: { x: 6, y: 20 }, rightFoot: { x: 10, y: 20 },
      head: { x: 4, y: 0, width: 8, height: 20 * 0.23 },
    });
  });
});

afterEach(() => vi.unstubAllGlobals());

function mockStorage() {
  const get = vi.fn<(key: IDBValidKey) => { result: unknown }>(() => ({ result: undefined }));
  const put = vi.fn(() => ({ result: 'current' }));
  const transaction = {
    objectStore: () => ({ get, put }),
    oncomplete: undefined as (() => void) | undefined,
    onabort: undefined as (() => void) | undefined,
    error: null as DOMException | null,
  };
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: vi.fn(() => transaction),
    close: vi.fn(),
  };
  const open = {
    result: db,
    onsuccess: undefined as (() => void) | undefined,
    onblocked: undefined as (() => void) | undefined,
  };
  vi.stubGlobal('indexedDB', { open: () => open });
  async function connect() {
    open.onsuccess?.();
    await vi.waitFor(() => expect(transaction.onabort).toBeTypeOf('function'));
  }
  return { connect, db, get, open, put, transaction };
}

describe('Character Lab local storage', () => {
  it('reports an empty store and closes the read connection', async () => {
    const { connect, get, transaction, db } = mockStorage();
    const loading = loadCharacter();
    await connect();
    transaction.oncomplete?.();
    await expect(loading).resolves.toBeUndefined();
    expect(get).toHaveBeenCalledOnce();
    expect(db.close).toHaveBeenCalledOnce();
  });

  it('snapshots definition and PNG into one write and waits for the transaction to commit', async () => {
    const { connect, put, transaction, db } = mockStorage();
    const definition = structuredClone(defaultCharacter);
    const artwork = new Blob(['original PNG bytes'], { type: 'image/png' });
    const committed = vi.fn();
    const saving = saveCharacter({ definition, artwork }).then(committed);
    definition.offset.x = 2;
    await connect();
    expect(put).toHaveBeenCalledExactlyOnceWith({ definition: defaultCharacter, artwork }, 'current');
    expect(committed).not.toHaveBeenCalled();
    transaction.oncomplete?.();
    await saving;
    expect(committed).toHaveBeenCalledOnce();
    expect(db.close).toHaveBeenCalledOnce();
  });

  it('rejects a failed transaction and closes the connection', async () => {
    const { connect, transaction, db } = mockStorage();
    const saving = saveCharacter({ definition: defaultCharacter });
    const outcome = expect(saving).rejects.toMatchObject({ name: 'QuotaExceededError' });
    await connect();
    transaction.error = new DOMException('Storage quota reached', 'QuotaExceededError');
    transaction.onabort?.();
    await outcome;
    expect(db.close).toHaveBeenCalledOnce();
  });

  it('rejects blocked and unavailable opens and closes connections delivered after a block', async () => {
    const { open, db } = mockStorage();
    const loading = loadCharacter();
    open.onblocked?.();
    await expect(loading).rejects.toThrow('blocked');
    open.onsuccess?.();
    expect(db.close).toHaveBeenCalledOnce();
    vi.stubGlobal('indexedDB', undefined);
    await expect(loadCharacter()).rejects.toMatchObject({ name: 'NotSupportedError' });
  });
});
