import { addressId, anchor, edges, type Point, type Scene, type orthographicProjection } from './geometry';
import { diagnosticInk, type EdgeDiagnostics } from './edge-diagnostics';
import { CLIP_ALLOWED, CLIP_REJECTED, framePoint, rasterize, type ArtworkProjections, type Frame, type Raster } from './reference';
import { filledInk } from './texture-coverage';

type Projection = ReturnType<typeof orthographicProjection>['project'];
const outlineInk = [88, 67, 47] as const;
const cornerInk = [251, 235, 217] as const;
const selectionInk = [245, 208, 122] as const;
export const hoverInk = [237, 220, 193] as const;
const tileInks = [
  [112, 203, 166], [179, 165, 237], [237, 158, 151], [133, 186, 239],
  [233, 206, 132], [118, 205, 217], [218, 157, 212], [183, 217, 132], [236, 179, 130],
] as const;
type Ink = readonly [number, number, number];

function paintDiagnostics(raster: Raster, faceCells: readonly number[], diagnostics: EdgeDiagnostics, dpr: number) {
  const { rgba, owner, width, height, clip, sourceAlpha, submerged } = raster;
  const inset = Math.max(2, Math.round(2 * dpr)), hatch = Math.max(5, Math.round(5 * dpr));
  const inside = (q: number, cell: number, mask: Uint8Array, value: number) =>
    (value ? mask[q] === value : mask[q] > 0) && faceCells[owner[q]] === cell;
  const across = (p: number, x: number, y: number, offset: number, cell: number, mask: Uint8Array, value: number) =>
    (x >= offset && !inside(p - offset, cell, mask, value)) || (x < width - offset && !inside(p + offset, cell, mask, value)) ||
    (y >= offset && !inside(p - offset * width, cell, mask, value)) || (y < height - offset && !inside(p + offset * width, cell, mask, value));
  function tint(pixel: number, color: Ink, weight: number) {
    const offset = pixel * 4;
    for (let channel = 0; channel < 3; channel++) rgba[offset + channel] += (color[channel] - rgba[offset + channel]) * weight;
  }
  for (let p = 0; p < owner.length; p++) {
    const cell = faceCells[owner[p]] ?? -1;
    if (diagnostics.ownership && cell >= 0) tint(p, tileInks[cell % tileInks.length], submerged?.[p] ? .16 : .25);
    if (!clip?.[p] && !sourceAlpha?.[p]) continue;
    const y = Math.floor(p / width), x = p - y * width;
    if (clip?.[p] === CLIP_REJECTED && (x + y) % hatch < Math.round(1.6 * dpr)) {
      if (rgba[p * 4 + 3]) tint(p, diagnosticInk.clipping, .66);
      else rgba.set([...diagnosticInk.clipping, 152], p * 4);
    }
    if (clip?.[p] === CLIP_ALLOWED) {
      const outer = across(p, x, y, 1, cell, clip, CLIP_ALLOWED);
      tint(p, diagnosticInk.clipping, across(p, x, y, inset, cell, clip, CLIP_ALLOWED) && (!sourceAlpha || !outer) ? .68 : .09);
    }
    if (sourceAlpha?.[p] && across(p, x, y, 1, cell, sourceAlpha, 0)) {
      tint(p, diagnosticInk.artwork, .67 + .33 * (sourceAlpha[p] / 255));
    }
  }
}

export function pickTop(scene: Scene, frame: Frame, point: Point, project: Projection) {
  const hit = rasterize(scene, {
    ...frame, width: 1, height: 1,
    origin: { x: frame.origin.x - point.x + .5, y: frame.origin.y - point.y + .5 },
  }, 'oblique', project);
  const face = scene.faces[hit.owner[0]];
  return face?.kind === 'top' ? face.cellId : undefined;
}

export function drawElevation(ctx: CanvasRenderingContext2D, scene: Scene, frame: Frame, project: Projection,
  dpr: number, guides: boolean, selected?: string, hovered?: string, artwork?: ArtworkProjections, diagnostics?: EdgeDiagnostics,
  canonicalGuides?: Scene, smoothNormals = false) {
  const raster = rasterize(scene, frame, 'oblique', project, artwork, smoothNormals ? { ...diagnostics, smoothNormals } : diagnostics);
  paintElevation(ctx, raster, scene, frame, project, dpr, guides, selected, hovered, artwork, diagnostics, canonicalGuides);
}

export function paintElevation(ctx: CanvasRenderingContext2D, raster: Raster, scene: Scene, frame: Frame, project: Projection,
  dpr: number, guides: boolean, selected?: string, hovered?: string, artwork?: ArtworkProjections, diagnostics?: EdgeDiagnostics,
  canonicalGuides?: Scene) {
  const guideScene = diagnostics?.geometry || diagnostics?.ownership ? scene : canonicalGuides ?? scene;
  let guideOwner = raster.owner;
  const ink = (owner: number | string, a: Point, b: Point, radius: number, color: Ink, dashed = false, block = false) => {
    const dx = b.x - a.x, dy = b.y - a.y, length2 = dx * dx + dy * dy;
    const length = dashed ? Math.sqrt(length2) : 0;
    for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - radius)); y < Math.min(frame.height, Math.ceil(Math.max(a.y, b.y) + radius)); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - radius)); x < Math.min(frame.width, Math.ceil(Math.max(a.x, b.x) + radius)); x++) {
        const pixel = y * frame.width + x;
        const winner = block ? raster.owner[pixel] : guideOwner[pixel];
        if (typeof owner === 'number' ? winner !== owner
          : (block ? scene.faces[winner]?.blockId : guideScene.faces[winner]?.cellId) !== owner) continue;
        const rx = x + .5 - a.x, ry = y + .5 - a.y;
        const t = length2 ? Math.min(1, Math.max(0, (rx * dx + ry * dy) / length2)) : 0;
        if (dashed && (t * length) % (9 * dpr) > 5 * dpr) continue;
        if ((rx - t * dx) ** 2 + (ry - t * dy) ** 2 > radius ** 2) continue;
        raster.rgba.set(color, pixel * 4);
        if (guideScene !== scene && winner >= 0) raster.rgba[pixel * 4 + 3] = 255;
      }
    }
  };
  const cyan = diagnostics?.geometry;
  const owners = diagnostics?.ownership;
  if (diagnostics && (owners || raster.sourceAlpha || raster.clip)) {
    const cellNumbers = new Map(scene.cells.map((cell, index) => [addressId(cell.address), index]));
    paintDiagnostics(raster, scene.faces.map(face => cellNumbers.get(face.cellId ?? '') ?? -1), diagnostics, dpr);
  }
  if (guides || cyan || owners || selected !== undefined || hovered !== undefined) {
    if (guideScene !== scene) guideOwner = rasterize(guideScene, frame, 'oblique', project).owner;
    const cells = new Map(guideScene.cells.map(cell => [addressId(cell.address), cell]));
    const shared = new Set(owners ? guideScene.cells.flatMap(cell => edges(scene.topology, cell.address)
      .filter(edge => cells.has(addressId(edge.neighbor))).map(edge => edge.id)) : []);
    guideScene.faces.forEach((face, index) => {
      if (face.kind === 'water') return;
      const selectedTop = face.kind === 'top' && face.cellId === selected;
      const hoveredTop = face.kind === 'top' && face.cellId === hovered;
      const ownedWall = owners && face.kind === 'side';
      if (!guides && !cyan && !ownedWall && !selectedTop && !hoveredTop) return;
      const points = face.vertices.map(v => framePoint(v, frame, 'oblique', project));
      const step = ownedWall && shared.has(face.edgeId ?? '');
      for (const [i, point] of points.entries()) {
        const next = points[(i + 1) % points.length];
        if (ownedWall) ink(index, point, next, 1.65 * dpr, diagnosticInk.step, step);
        if (cyan) ink(index, point, next, .72 * dpr, diagnosticInk.geometry);
        else if (guides || selectedTop || hoveredTop) ink(index, point, next, (selectedTop ? 2 : hoveredTop ? 1.5 : .8) * dpr,
          selectedTop ? selectionInk : hoveredTop ? hoverInk : outlineInk);
        if (cyan || (guides && face.kind === 'top')) {
          ink(index, point, point, (cyan ? 1.65 : 2.4) * dpr, cyan ? diagnosticInk.geometry : cornerInk);
        }

      }
      const cell = face.cellId && cells.get(face.cellId);
      if (guides && face.kind === 'top' && cell) {
        const { x, y } = framePoint(anchor(scene.topology, cell), frame, 'oblique', project);
        const px = Math.floor(x), py = Math.floor(y);
        if (px < 0 || px >= frame.width || py < 0 || py >= frame.height ||
            guideOwner[py * frame.width + px] !== index) return;
        ink(index, { x: x - 5 * dpr, y }, { x: x + 5 * dpr, y }, .65 * dpr, outlineInk);
        ink(index, { x, y: y - 5 * dpr }, { x, y: y + 5 * dpr }, .65 * dpr, outlineInk);
      }
    });
  }
  if (artwork) for (const [id, sampler] of ('cellId' in artwork ? [[artwork.cellId, artwork] as const] : artwork.entries())) {
    const overlay = sampler.meshOverlay;
    if (!overlay) continue;
    const cell = scene.cells.find(({ address }) => addressId(address) === sampler.cellId);
    const world = overlay.blockOrigin ?? (cell && anchor(scene.topology, cell));
    if (!world) continue;
    const origin = framePoint(world, frame, 'oblique', project);
    const scale = frame.pixelsPerUnit / overlay.frame.pixelsPerUnit;
    const verticalScale = scale * frame.height / (ctx.canvas.clientHeight * dpr);
    const at = (p: Point) => ({
      x: origin.x + (p.x - overlay.frame.origin.x) * scale,
      y: origin.y + (p.y - overlay.frame.origin.y) * verticalScale,
    });
    const line = (a: Point, b: Point, radius: number, color: Ink) => ink(id, a, b, radius * dpr, color, false, Boolean(overlay.blockOrigin));
    const points = overlay.vertices.map(at);
    for (const [a, b] of overlay.edges) line(points[a], points[b], .47, [112, 218, 228]);
    for (const i of overlay.pins) line(points[i], points[i], 3, [255, 192, 106]);
    const material = overlay.material.map(at);
    for (const [i, point] of material.entries()) line(material[i - 1] ?? point, point, 1, [232, 161, 220]);
  }
  if (raster.filled) {
    for (let i = 0; i < raster.filled.length; i++) {
      if (raster.filled[i]) raster.rgba.set(filledInk, i * 4);
    }
  }
  ctx.putImageData(new ImageData(raster.rgba, frame.width, frame.height), 0, 0);
}
