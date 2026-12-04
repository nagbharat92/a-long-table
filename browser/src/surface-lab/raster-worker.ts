import { makeReferenceGeometry } from '../geometry-lab/artwork-registration';
import { newArtworkStudy, prepareArtwork } from '../geometry-lab/artwork-study';
import { projectBlockArtwork } from '../geometry-lab/block-artwork';
import { addressId, center, orthographicProjection, type Scene } from '../geometry-lab/geometry';
import { ARTWORK_DEPTH, type buildModularTerrain } from '../geometry-lab/modular-terrain';
import { rasterize, type Frame, type Raster } from '../geometry-lab/reference';
import { colourSpans } from './modulation';

type Blocks = ReturnType<typeof buildModularTerrain>['blocks'];
export type RasterRequest = { frame: Frame; verticalRatio: number; yaw: number; elevation: number; horizontalScale?: number };
type Setup = { scene: Scene; blocks: Blocks } & (
  { image: ImageData } | { variants: readonly { name: string; image: ImageData }[]; artworkByCell: Record<string, number> }
);
export type WorkerInput = Setup | RasterRequest;
export type WorkerOutput = { ready: true } | {
  raster: Raster; spans: Uint32Array<ArrayBuffer>; topSpans: Uint32Array<ArrayBuffer>; rasterMs: number;
} | { error: string };

function prepare(input: Setup) {
  const { scene, blocks } = input;
  const reference = makeReferenceGeometry('square', ARTWORK_DEPTH);
  const variants = 'image' in input ? [{ name: 'Surface Lab grass', image: input.image }] : input.variants;
  const studies = variants.map(({ name, image }) => {
    const study = newArtworkStudy();
    study.image = image;
    prepareArtwork(study, reference);
    if (study.preparation?.status !== 'ready') {
      throw new Error(`${name} could not be registered. ${study.preparation?.detail ?? ''}`);
    }
    return study;
  });
  const origins = new Map(scene.cells.map(({ address }) => [addressId(address), center('square', address)]));
  const artwork = new Map(blocks.map(block => {
    const study = studies['artworkByCell' in input ? input.artworkByCell[block.cellId] : 0];
    if (!study) throw new Error(`No artwork variant assigned to tile ${block.cellId}.`);
    const sampler = projectBlockArtwork(study, { ...origins.get(block.cellId)!, z: block.top }, block.top - block.bottom);
    if (!sampler) throw new Error(`Could not project the registered grass for tile ${block.cellId}.`);
    return [block.id, sampler];
  }));
  const tileIndex = new Map(scene.cells.map(({ address }, index) => [addressId(address), index]));
  const faceTiles = scene.faces.map(face => tileIndex.get(face.cellId ?? '') ?? -1);
  const topTiles = scene.faces.map((face, index) => face.kind === 'top' ? faceTiles[index] : -1);
  return ({ frame, verticalRatio, yaw, elevation, horizontalScale = 1 }: RasterRequest) => {
    const project = orthographicProjection(yaw, elevation).project;
    const raster = rasterize(scene, frame, 'oblique', vertex => {
      // Only project the narrower geometry; rasterize still interpolates the original vertices for artwork.
      const point = project(horizontalScale === 1 ? vertex : { x: vertex.x * horizontalScale, y: vertex.y * horizontalScale, z: vertex.z });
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
