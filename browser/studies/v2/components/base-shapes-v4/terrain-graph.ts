import {
  allCoastFields, beachFields, cliffFields, coastFields, coastUnits, erosionFields,
  readCoastSettings, reliefFields, seabedFields,
} from '../coast-settings';
import type { NodeGraph } from '../node-editor';
import type { NodeParameter, NodeValue } from '../node-parameters';
import type { createFlatLowlandsTerrain, createTextureLowlands, LOWLANDS_DEFAULTS } from '../../texture-study/terrain-surface';
import { islandOrbitCenter } from '../../world-family/core/island-view';
import { projectLandVertex, type LandCamera, type LandProjection } from '../../world-family/core/landform-study';

type Island = ReturnType<typeof createTextureLowlands>;
type CoastField = typeof allCoastFields[number];
const help: Record<CoastField['key'], string> = {
  grid: 'Sets the shoreline sampling step. Smaller steps preserve finer edges.',
  variation: 'Sets how far the shoreline can wander from the original footprint.',
  size: 'Larger values make broader shoreline bends.',
  seed: 'Changes the shoreline pattern without changing the island seed.',
  coverage: 'Higher values allow offshore fragments along more of the coast.',
  lobe: 'Sets the typical size of detached coastal fragments.',
  reach: 'Sets how far offshore breakup can place fragments.',
  channel: 'Sets the gap around fragments. Zero disables coastal breakup.',
  beach: 'Higher values protect more of the marked beaches from breakup.',
  relief: 'Raises or lowers the hills without changing the island footprint.',
  heightScale: 'Larger values make hills broader and less closely spaced.',
  spread: 'Higher values spread raised ground across more of the island.',
  pixel: 'Higher values make the shape of the relief more stepped.',
  mesh: 'Higher values use fewer, larger terrain polygons.',
  taper: 'Sets how far the cliff face tapers toward its foot.',
  ledge: 'Sets how far the ledge projects from the cliff face.',
  beachWidth: 'Sets the width of the graded beach. Zero keeps the original profile.',
  shelfWidth: 'Sets how far the underwater shelves extend from shore.',
  shelfDepth: 'Sets how deep the shelf profile descends.',
  shelfCount: 'Sets the number of underwater steps.',
  shelfFlow: 'Higher values let the shelf edges wander more.',
  shelfBreakup: 'Higher values make the shelf edges more irregular.',
  reefCoverage: 'Higher values allow reef patches in more places.',
  reefGap: 'Sets the minimum separation used to clean up reef patches.',
};
const percentages = new Set(['coverage', 'beach', 'spread', 'pixel', 'shelfFlow', 'shelfBreakup', 'reefCoverage']);
const counts = new Set(['seed', 'mesh', 'shelfCount']);
function controls(fields: readonly CoastField[]): NodeParameter[] {
  return fields.map(({ key, param: id, label, min, max, step }) => key === 'grid'
    ? { kind: 'select', id, label, help: help[key], options: coastUnits.map(unit => [String(unit), `${unit} world units`] as const) }
    : { kind: 'range', id, label, help: help[key], min, max, step,
      unit: percentages.has(key) ? '%' : counts.has(key) ? undefined : ' world units' });
}

const nodes = [
  { id: 'island', title: 'Island', output: 'Footprint', description: 'Seeded island footprint', parameters: [
    { kind: 'seed', id: 'seed', label: 'Island seed', help: 'Regenerates the island footprint. Press Enter or leave the field to apply.' },
    { kind: 'toggle', id: 'coastStrait', label: 'Winding channel', help: 'Allows a winding channel to split the footprint when the seed has a suitable neck.' },
  ] },
  { id: 'coastline', title: 'Coastline', input: 'Footprint', output: 'Shaped coast', description: 'Shoreline bends and detail', parameters: controls(coastFields) },
  { id: 'coastal-breakup', title: 'Coastal Breakup', input: 'Shaped coast', output: 'Broken coast', description: 'Inlets and offshore fragments', parameters: controls(erosionFields) },
  { id: 'base-relief', title: 'Base Relief', input: 'Broken coast', output: 'Relief', description: 'Raised ground and hills', parameters: controls(reliefFields) },
  { id: 'cliff-shape', title: 'Cliff Shape', input: 'Relief', output: 'Cliffs', description: 'Tapered cliff faces and ledges', parameters: controls(cliffFields) },
  { id: 'beach-shape', title: 'Beach Shape', input: 'Cliffs', output: 'Beaches', description: 'Graded, visible beaches', parameters: controls(beachFields) },
  { id: 'seabed', title: 'Seabed', input: 'Beaches', output: 'Seabed', description: 'Underwater shelves and reefs', parameters: controls(seabedFields) },
  { id: 'terrain-output', title: 'Terrain Output', input: 'Seabed', description: 'Land and seabed sent to the island view', parameters: [] },
] as const satisfies NodeGraph['nodes'];
type NodeId = typeof nodes[number]['id'];
const stageById = new Map<string, number>(nodes.map(({ id }, index) => [id, index]));
const lastStage = nodes.length - 1;
const bypassKey = 'terrainBypass';
const layoutKey = 'terrainNodeLayout';
const defaultSeed = 902479;
const parameterIds = new Set<string>(nodes.flatMap(node => [...node.parameters].map(({ id }) => id)));

function thumbnailFrame(island: Island, projection: LandProjection, camera: LandCamera, shelf: boolean) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { vertices } of island.triangles) for (const vertex of vertices) {
    const { x, y } = projectLandVertex({ ...vertex, z: 0 }, projection, camera);
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  const pad = shelf ? 40 : 24;
  return {
    width: Math.ceil(right - left + 2 * pad),
    height: Math.ceil(bottom - top + 2 * pad),
    origin: { x: pad - left, y: pad - top },
  };
}

export function copyGraphParameters(input: URLSearchParams, output: URLSearchParams) {
  for (const id of [...parameterIds, bypassKey, layoutKey]) {
    const value = input.get(id);
    if (value !== null) output.set(id, value);
  }
}

export function createV4TerrainGraph(initial: URLSearchParams, host: {
  createSurface: typeof createFlatLowlandsTerrain;
  defaults: typeof LOWLANDS_DEFAULTS;
  island(): Island | undefined;
  redraw(parameters: URLSearchParams, layoutOnly?: boolean): void;
  regenerate(seed: number, preserveCamera?: boolean): Promise<void>;
  state(): Record<string, unknown>;
}) {
  let settings = readCoastSettings(initial, host.defaults);
  let winding = initial.get('coastStrait') !== '0';
  let bypass = new Set(initial.get(bypassKey)?.split(',').filter(id => stageById.has(id)));
  let renderer: ReturnType<typeof createFlatLowlandsTerrain> | undefined;
  let source: HTMLCanvasElement | undefined;
  let uploadedIsland: Island | undefined;
  let uploadedEmpty: boolean | undefined;
  const cached = new Map<string, { key: string; image: HTMLCanvasElement }>();
  const layout: Partial<Record<string, { x: number; y: number }>> = {};
  for (const [index, raw] of (initial.get(layoutKey) ?? '').split(';', nodes.length).entries()) {
    if (!/^-?\d{1,4},-?\d{1,4}$/.test(raw)) continue;
    const [x, y] = raw.split(',').map(Number);
    if ((x || y) && Math.max(Math.abs(x), Math.abs(y)) <= 8192) layout[nodes[index].id] = { x, y };
  }
  const currentURL = () => new URLSearchParams(location.hash.split('?')[1]);
  function apply(next: URLSearchParams) {
    settings = readCoastSettings(next, host.defaults);
    winding = next.get('coastStrait') !== '0';
    bypass = new Set(next.get(bypassKey)?.split(',').filter(id => stageById.has(id)));
  }
  function writeBypass(next: URLSearchParams) {
    const off = nodes.filter(node => bypass.has(node.id)).map(node => node.id).join(',');
    if (off) next.set(bypassKey, off); else next.delete(bypassKey);
  }
  function enabled(id: NodeId, through: number) {
    return stageById.get(id)! <= through && !bypass.has(id);
  }
  function effective(through = lastStage) {
    const land = enabled('island', through) && (through < lastStage || enabled('terrain-output', through));
    const result = { ...settings };
    const reset = (fields: readonly CoastField[]) => {
      for (const { key } of fields) result[key] = host.defaults[key];
    };
    if (!enabled('coastline', through)) {
      reset(coastFields);
      result.variation = 0;
    }
    if (!land || !enabled('coastal-breakup', through)) {
      reset(erosionFields);
      result.channel = 0;
    }
    if (!land || !enabled('base-relief', through)) {
      reset(reliefFields);
      result.relief = result.mesh = 0;
    }
    if (!land || !enabled('cliff-shape', through)) result.taper = result.ledge = 0;
    const beaches = land && enabled('beach-shape', through);
    if (!beaches) result.beachWidth = 0;
    const seabed = land && enabled('seabed', through);
    if (!seabed) reset(seabedFields);
    return { land, settings: result, beaches, seabed, winding: land && winding };
  }
  const graph: NodeGraph = {
    nodes,
    schema: 'base-shapes-v4/setup@1',
    isEnabled: id => !bypass.has(id),
    setEnabled(id, on) {
      if (!stageById.has(id)) return;
      if (on) bypass.delete(id); else bypass.add(id);
      const next = currentURL();
      writeBypass(next);
      host.redraw(next);
    },
    async reset(id) {
      const selected = id === undefined ? nodes : nodes.filter(node => node.id === id);
      if (selected.some(node => node.id === 'island') && host.island()?.world.seed !== defaultSeed) {
        await host.regenerate(defaultSeed, true);
        if (host.island()?.world.seed !== defaultSeed) throw new Error('The island seed was not restored.');
      }
      const next = currentURL();
      for (const node of selected) {
        bypass.delete(node.id);
        for (const parameter of node.parameters) if (parameter.id !== 'seed') next.delete(parameter.id);
      }
      writeBypass(next);
      apply(next);
      host.redraw(next);
    },
    paint(id, canvas, size, { yaw, projection }) {
      const through = stageById.get(id);
      const island = host.island();
      if (through === undefined || !island) return false;
      const stage = effective(through);
      const key = JSON.stringify([island.world.seed, stage, yaw, projection, size]);
      let entry = cached.get(id);
      if (entry?.key !== key) {
        if (!source) {
          source = document.createElement('canvas');
          renderer = host.createSurface(source, () => {
            renderer?.destroy();
            renderer = undefined;
            source = undefined;
            uploadedIsland = undefined;
            cached.clear();
          });
        }
        const { world, land, beachCells, triangles } = island;
        if (uploadedIsland !== island || uploadedEmpty !== !stage.land) {
          renderer!.upload(stage.land ? land : new Uint8Array(land.length), world.width, world.height, world.tileSize,
            stage.land ? beachCells.keys() : [], world.seed);
          uploadedIsland = island;
          uploadedEmpty = !stage.land;
        }
        const camera = { center: islandOrbitCenter(triangles), yaw };
        const frame = thumbnailFrame(island, projection, camera, stage.seabed);
        renderer!.render(frame, camera, projection === 'plan', stage.settings, undefined, stage.seabed,
          stage.winding ? island.strait : undefined, stage.beaches, undefined);
        const image = entry?.image ?? document.createElement('canvas');
        image.width = size;
        image.height = size;
        const ctx = image.getContext('2d')!;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, size, size);
        const fit = size / Math.max(source!.width, source!.height);
        const width = source!.width * fit, height = source!.height * fit;
        ctx.drawImage(source!, (size - width) / 2, (size - height) / 2, width, height);
        entry = { key, image };
        cached.set(id, entry);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      canvas.width = canvas.height = size;
      ctx.drawImage(entry.image, 0, 0);
      return true;
    },
  };
  return {
    graph, effective, apply, layout,
    values: (): Readonly<Record<string, NodeValue>> => ({
      ...Object.fromEntries(allCoastFields.map(({ param, key }) => [param, settings[key]])),
      seed: host.island()?.world.seed ?? Number(initial.get('seed') ?? defaultSeed), coastStrait: winding,
    }),
    study: host.state,
    async setValue(id: string, value: NodeValue) {
      if (!parameterIds.has(id)) return;
      if (id === 'seed') {
        if (typeof value === 'number' && host.island()?.world.seed !== value) await host.regenerate(value);
        return;
      }
      const next = currentURL();
      next.set(id, typeof value === 'boolean' ? String(Number(value)) : String(value));
      apply(next);
      host.redraw(next);
    },
    saveLayout(next: typeof layout) {
      const encoded = nodes.map(({ id }) => next[id] ? `${next[id].x},${next[id].y}` : '').join(';').replace(/;+$/, '');
      const params = currentURL();
      if (encoded) params.set(layoutKey, encoded); else params.delete(layoutKey);
      host.redraw(params, true);
    },
    dispose() {
      renderer?.destroy();
      cached.clear();
    },
  };
}
