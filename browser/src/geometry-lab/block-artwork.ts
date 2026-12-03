import { artworkProjection, type ArtworkStudy } from './artwork-study';
import { TOLERANCE, type Face } from './geometry';
import { ARTWORK_DEPTH, BLOCK_HEIGHT } from './modular-terrain';
import type { MeshView } from './mesh-controls';
import type { ArtworkProjection } from './reference';

export function projectBlockArtwork(study: ArtworkStudy, origin: { x: number; y: number; z: number }, height: number,
  view: MeshView = { canonicalView: true, wire: false, constraints: false }) {
  const reference = study.binding?.reference;
  if (reference?.depth !== ARTWORK_DEPTH || height < BLOCK_HEIGHT.min || height > reference.depth) return undefined;
  const source = artworkProjection(study, reference.scene, '0,0', study.style, view);
  if (!source) return undefined;
  const faces = reference.scene.faces;
  const receivers = new Map(faces.map(face => [face.edgeId ?? 'top', face]));
  const round: Face = { id: 'block-bevel', kind: 'bevel', vertices: [], cellId: '0,0' };
  const [a, b] = receivers.get('top')!.vertices;
  const apothem = Math.abs(a.x * b.y - a.y * b.x) / Math.hypot(b.x - a.x, b.y - a.y);
  function local(face: Face, wx: number, wy: number, wz: number) {
    let x = wx - origin.x, y = wy - origin.y;
    const z = Math.max(-height, Math.min(0, wz - origin.z));
    if (face.kind === 'bottom') return undefined;
    if (face.cutInsets) {
      const [a, b] = face.cutInsets;
      const low = face.vertices[0].z, high = face.vertices[2].z;
      const t = Math.max(0, Math.min(1, (wz - low) / (high - low)));
      const scale = 1 - (a + (b - a) * t) / apothem;
      x /= scale;
      y /= scale;
    }
    if (face.kind === 'top') return { receiver: receivers.get('top')!, x, y, z };
    // At a flat wall, keep XY and Z in world units. The new bottom bevel unfolds
    // toward that same wall at the same Z, sampling nearby paint, not the old base.
    const side = (face.kind === 'side' || face.cutInsets) && faces.find(candidate => {
      if (candidate.kind !== 'side') return false;
      const [a, b] = candidate.vertices;
      return Math.abs((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) <= TOLERANCE;
    });
    const receiver = (face.kind === 'side' || face.cutInsets) && side ? side : round;
    return { receiver, x, y, z };
  }
  const wrap = (read: NonNullable<ArtworkProjection['samplePadding']>) =>
    (face: Face, wx: number, wy: number, wz: number, foreground?: number) => {
      const p = local(face, wx, wy, wz);
      return p ? read(p.receiver, p.x, p.y, p.z, foreground) : -1;
    };
  return {
    cellId: source.cellId, rgba: source.rgba,
    sample: wrap(source.sample), inspect: source.inspect && wrap(source.inspect),
    samplePadding: source.samplePadding && wrap(source.samplePadding), showPadding: source.showPadding,
    meshOverlay: source.meshOverlay && { ...source.meshOverlay, blockOrigin: origin },
  } satisfies ArtworkProjection;
}
