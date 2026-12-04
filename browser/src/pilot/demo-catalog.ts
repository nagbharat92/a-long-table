import { studyTitle } from './title';

export const demoGroups = [
  { id: 'v5', title: 'V5', description: 'Tile-based terrain, surface experiments, and the Island Tiles gameplay preview.' },
  { id: 'v4', title: 'V4', description: 'Lowlands with the shared camera, lighting, and environment.' },
  { id: 'v3', title: 'V3', description: 'Sculptable polygon terrain.' },
  { id: 'v2', title: 'V2', description: 'Procedural islands and studies of terrain, materials, and water.' },
  { id: 'v1', title: 'V1', description: 'The original island.' },
  { id: 'shared', title: 'Shared', description: 'Gameplay, explorers, and UI tools.' },
] as const;

export type DemoGroup = (typeof demoGroups)[number]['id'];

interface Destination {
  route?: string;
  app?: 'base-shapes-v4' | 'sculpting' | 'terrain' | 'contours' | 'lighting' | 'textures' | 'benches' | 'style';
}

export interface Demo extends Destination {
  id: string;
  title: string;
  description: string;
  group: DemoGroup;
  image?: string;
  variations?: readonly (Destination & { id: string; title: string })[];
}

export const artLab: Demo = {
  id: 'art-lab', title: studyTitle('art-lab'), description: 'Preview characters, terrain, props, effects, and UI at game scale.',
  group: 'shared', route: 'art-lab',
};

export const worldArtLab: Demo = {
  id: 'world-art-lab', title: studyTitle('world-art-lab'), description: 'Assemble terrain, figurines, and props from 2D artwork.',
  group: 'shared', route: 'world-art-lab',
};

export const homeDemos: readonly Demo[] = [
  { id: 'geometry-lab', title: studyTitle('geometry-lab'), description: 'Build beveled terrain stacks and assign artwork to their layers.', group: 'v5', route: 'geometry-lab', image: 'geometry-lab' },
  { id: 'surface-lab', title: studyTitle('surface-lab'), description: 'Compare whole-tile colour variation with tile-local and world-space noise.', group: 'v5', route: 'surface-lab', image: 'surface-lab' },
  { id: 'character-registration', title: studyTitle('character-registration'), description: 'Register a wooden figurine and check its size on square grass tiles.', group: 'v5', route: 'character-registration', image: 'character-registration' },
  { id: 'gameplay-tiles', title: studyTitle('gameplay-tiles'), description: 'Preview illustrated terrain tiles and villagers on the existing hex board.', group: 'v5', route: 'gameplay-tiles', image: 'gameplay-tiles' },
  { id: 'base-shapes-v4', title: 'Base Shapes V4', description: 'Explore the shape of the Lowlands and its coastline.', group: 'v4', app: 'base-shapes-v4', route: 'base-shapes-v4', image: 'base-shapes-v4' },
  { id: 'base-shapes-v3', title: 'Base Shapes V3', description: 'Raise and carve terrain on a polygon grid.', group: 'v3', app: 'sculpting', image: 'base-shapes-v3' },
  { id: 'island', title: 'Island Explorer', description: 'Explore procedural coasts, roads, settlements, clouds, and water.', group: 'v2', route: 'island', image: 'island', variations: [
    { id: 'settlements', title: 'Settlements view', route: 'island?seed=902484&mainRoad=1&settlements=1&water=still' },
  ] },
  { id: 'base-shapes', title: 'Base Shapes and Water', description: 'Study the Lowlands foundation, offshore wave arcs, beach run-up, and raised terrain.', group: 'v2', app: 'terrain', route: 'base', image: 'base-shapes', variations: [
    { id: 'upland-shapes', title: 'Upland Shapes', app: 'terrain', route: 'uplands' },
  ] },
  { id: 'contours', title: 'Contours', description: 'Study island heights and equal-elevation lines.', group: 'v2', app: 'contours', route: 'contours', image: 'contours' },
  { id: 'lighting', title: 'Lighting', description: 'Tune the sun and sky over the Lowlands.', group: 'v2', app: 'lighting', route: 'lighting', image: 'lighting' },
  { id: 'textures', title: 'Textures', description: 'Tune Lowlands surfaces and compare cliff materials.', group: 'v2', app: 'textures', route: 'textures', image: 'textures', variations: [
    { id: 'uplands-materials', title: 'Uplands Materials', app: 'terrain', route: 'uplands-material' },
  ] },
  { id: 'benches', title: 'Benches', description: 'Raised shelves and cliff faces on the Lowlands, including the opposing cliffs layout.', group: 'v2', app: 'benches', route: 'benches', image: 'benches', variations: [
    { id: 'opposing-cliffs', title: 'Opposing Cliffs', app: 'benches', route: 'benches?benchLayout=opposing' },
  ] },
  { id: 'paths', title: 'Paths', description: 'A cliff descent that switches from a ledge to a switchback as the cliff gets taller.', group: 'v2', app: 'benches', route: 'paths', image: 'paths' },
  { id: 'style', title: 'Style', description: 'Compare four visual treatments on the same island.', group: 'v2', app: 'style', route: 'style', image: 'style' },
  { id: 'island-v1', title: 'Original Island', description: 'The preserved V1 terrain and landform renderer.', group: 'v1', route: 'island?version=v1&seed=902479&paused=1', image: 'island-v1' },
  { id: 'gameplay', title: 'Gameplay', description: 'A fixed hex island for testing gameplay.', group: 'shared', route: 'gameplay', image: 'gameplay' },
  { id: 'character-lab', title: studyTitle('character-lab'), description: 'Compare Tiny Swords animations and make character variants.', group: 'shared', route: 'character-lab', image: 'character-lab' },
  artLab,
  worldArtLab,
  { id: 'play', title: 'Play', description: 'Explore the island and gather berries.', group: 'shared', route: 'play?seed=42', image: 'play' },
  { id: 'navigation', title: 'Navigation Explorer', description: 'Movement, terrain costs, and route inspection.', group: 'shared', route: 'navigation', image: 'navigation' },
  { id: 'character', title: 'Character Explorer', description: 'Create, animate, and customize Bunny, Bear, and Cat.', group: 'shared', route: 'character', image: 'character' },
  { id: 'foliage', title: 'Foliage Explorer', description: 'Plants, trees, ground assets, and the bush patch study.', group: 'shared', route: 'foliage', image: 'foliage' },
  { id: 'ui', title: 'UI Explorer', description: 'Shared controls, foundations, and interaction states.', group: 'shared', route: 'ui', image: 'ui' },
];

const consolidated: Readonly<Record<string, string>> = {
  'main-road': 'island', 'beach-harmony': 'island', 'cloud-shadows': 'island',
  'cloud-reflections': 'island', 'water-optics': 'island',
  'water': 'base-shapes', 'water-depth-study': 'base-shapes', 'base-shapes-water-trial': 'base-shapes',
  'bush-patch': 'foliage', 'ui-showcase': 'ui',
};

export function legacyDemoHref(id: string | null, base: string): string | undefined {
  if (!id) return;
  const canonical = Object.hasOwn(consolidated, id) ? consolidated[id] : id;
  for (const demo of homeDemos) {
    const destination = demo.id === canonical ? demo : demo.variations?.find(variant => variant.id === canonical);
    if (destination) return launchHref(destination, base);
  }
}

export function launchHref(destination: Destination, base: string): string {
  const hash = destination.route ? `#/${destination.route}` : '';
  return destination.app ? `${base}studies/${destination.app}/index.html${hash}` : hash;
}
