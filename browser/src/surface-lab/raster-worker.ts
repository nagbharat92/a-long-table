import { makeReferenceGeometry } from '../geometry-lab/artwork-registration';
import { newArtworkStudy, prepareArtwork } from '../geometry-lab/artwork-study';
import { projectBlockArtwork } from '../geometry-lab/block-artwork';
import { addressId, center, orthographicProjection, type Scene } from '../geometry-lab/geometry';
import { ARTWORK_DEPTH, type buildModularTerrain } from '../geometry-lab/modular-terrain';
import { rasterize, type Frame, type Raster } from '../geometry-lab/reference';
import { colourSpans } from './modulation';

type Blocks = ReturnType<typeof buildModularTerrain>['blocks'];
export type RasterRequest = { frame: Frame; verticalRatio: number; yaw: number; elevation: number };
export type WorkerInput = { scene: Scene; blocks: Blocks; image: ImageData } | RasterRequest;
export type WorkerOutput = { ready: true } | {
  raster: Raster; spans: Uint32Array<ArrayBuffer>; topSpans: Uint32Array<ArrayBuffer>; rasterMs: number;
} | { error: string };

function prepare({ scene, blocks, image }: Extract<WorkerInput, { scene: Scene }>) {
  const study = newArtworkStudy();
  study.image = image;
  prepareArtwork(study, makeReferenceGeometry('square', ARTWORK_DEPTH));
  if (study.preparation?.status !== 'ready') {
    throw new Error(`Surface Lab grass could not be registered. ${study.preparation?.detail ?? ''}`);
  }
  const origins = new Map(scene.cells.map(({ address }) => [addressId(address), center('square', address)]));
  const artwork = new Map(blocks.map(block => {
    const sampler = projectBlockArtwork(study, { ...origins.get(block.cellId)!, z: block.top }, block.top - block.bottom);
    if (!sampler) throw new Error('Surface Lab could not project its registered grass.');
    return [block.id, sampler];
  }));
  const tileIndex = new Map(scene.cells.map(({ address }, index) => [addressId(address), index]));
  const faceTiles = scene.faces.map(face => tileIndex.get(face.cellId ?? '') ?? -1);
  const topTiles = scene.faces.map((face, index) => face.kind === 'top' ? faceTiles[index] : -1);
  return ({ frame, verticalRatio, yaw, elevation }: RasterRequest) => {
    const project = orthographicProjection(yaw, elevation).project;
    const raster = rasterize(scene, frame, 'oblique', vertex => {
      const point = project(vertex);
      return { ...point, y: point.y * verticalRatio };
    }, artwork);
    return { raster, spans: colourSpans(raster.owner, faceTiles), topSpans: colourSpans(raster.owner, topTiles) };
  };
}

let render: ReturnType<typeof prepare> | undefined;
self.addEventListener('message', ({ data }: MessageEvent<WorkerInput>) => {
  const send = (output: WorkerOutput, transfers: Transferable[] = []) => globalThis.postMessage(output, { transfer: transfers });
  try {
    if ('scene' in data) {
      render = prepare(data);
      send({ ready: true });
    } else {
      if (!render) throw new Error('Surface Lab rendering has not been initialized.');
      const start = performance.now();
      const { raster, spans, topSpans } = render(data);
      send({ raster, spans, topSpans, rasterMs: performance.now() - start },
        [raster.rgba.buffer, raster.owner.buffer, spans.buffer, topSpans.buffer]);
    }
  } catch (error) {
    send({ error: error instanceof Error ? error.message : String(error) });
  }
});
