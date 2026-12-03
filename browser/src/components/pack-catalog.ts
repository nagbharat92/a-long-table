export const libraryCategories = ['Buildings', 'Resources', 'Scenery', 'Terrain', 'Effects', 'UI', 'Character parts'] as const;
export type LibraryCategory = typeof libraryCategories[number];
export type LibraryAsset = {
  id: string;
  label: string;
  category: Exclude<LibraryCategory, 'Character parts'> | 'Units';
  detail: string;
  file: string;
  width: number;
  height: number;
  frames?: { x: number; y: number; duration: number }[];
  previewFrame?: number;
};
type Classification = { category: LibraryCategory; family: string; clip: string; variant?: string };
export type LibraryClip = { label: string; art: Map<string | undefined, LibraryAsset> };
export type LibraryFamily = { label: string; clips: LibraryClip[]; variants: string[]; variantLabel: string; };

function classify(asset: LibraryAsset): Classification | undefined {
  const [name, tag] = asset.label.split(' · ');
  const color = name.match(/\b(Blue|Purple|Red|Yellow)\b/)?.[0];
  const base = color ? name.replace(` ${color}`, '') : name;
  switch (asset.category) {
    case 'Units': {
      // The assembled units already have their own Character Lab lineup.
      if (asset.detail.includes('Original PNG sheet'))
        return { category: 'Character parts', family: 'Barrel sheet', clip: 'Source sheet', variant: color };
      if (name.startsWith('Arrow '))
        return { category: 'Character parts', family: 'Arrows', clip: name };
      if (!asset.detail.includes('/Archer + Bow/')) return;
      return { category: 'Character parts', family: base === 'Archer (No Arms)' ? 'Archer body' : base, clip: tag, variant: color };
    }
    case 'Buildings': {
      const state = base.match(/ (In Construction|Construction|Destroyed)$/)?.[1];
      return { category: 'Buildings', family: state ? base.slice(0, -state.length - 1) : base,
        clip: tag ?? (state === 'Destroyed' ? state : state ? 'Under construction' : 'Built'), variant: color };
    }
    case 'Resources': {
      if (name === 'Gold Mine Active' || name === 'Gold Mine Inactive' || name === 'Gold Mine Destroyed')
        return { category: 'Resources', family: 'Gold Mine', clip: name.slice(10) };
      if (tag) return { category: 'Resources', family: name === 'Happy Sheep' ? 'Sheep' : name, clip: tag };
      const [family, ...rest] = name.split(' ');
      return { category: 'Resources', family, clip: rest.join(' ') || 'Full sequence' };
    }
    case 'Scenery':
      return { category: 'Scenery', family: 'Decorations', clip: name };
    case 'Terrain':
      if (name.startsWith('Tilemap ')) return { category: 'Terrain', family: 'Ground tiles', clip: name.slice(8) };
      return { category: 'Terrain', family: name === 'Bridge All' ? 'Bridge' : name,
        clip: tag ? `Rock ${tag}` : asset.frames ? 'Loop' : 'Sheet' };
    case 'Effects':
      return { category: 'Effects', family: name === 'Explosions' ? 'Explosion' : name, clip: tag ?? (asset.frames ? 'Loop' : 'Sprite') };
    case 'UI': {
      if (base.startsWith('Icon ')) {
        const [, state, number] = base.split(' ');
        return { category: 'UI', family: 'Icons', clip: `Icon ${number}`, variant: state === 'Disable' ? 'Disabled' : state };
      }
      const [kind, ...rest] = base.split(' ');
      const family = { Banner: 'Banners', Carved: 'Carved panels', Button: 'Buttons', Pointer: 'Pointers', Ribbon: 'Ribbons' }[kind] ?? kind;
      const state = rest.join(' ').replace('Disable', 'Disabled').replace('3Slides', '3-slice').replace('9Slides', '9-slice');
      return { category: 'UI', family, clip: state || 'Regular', variant: color };
    }
  }
}

const priority = (value: string) => {
  const first = ['Idle', 'Built', 'Active', 'Regular', 'Blue', 'Red', 'Purple', 'Yellow'];
  return first.includes(value) ? first.indexOf(value) : value === 'Original' ? 100 : 50;
};

export function groupLibrary(assets: readonly LibraryAsset[]) {
  const categories = new Map<LibraryCategory, LibraryFamily[]>();
  for (const asset of assets) {
    const key = classify(asset);
    if (!key) continue;
    const families = categories.get(key.category) ?? [];
    if (!categories.has(key.category)) categories.set(key.category, families);
    let family = families.find(candidate => candidate.label === key.family);
    if (!family) {
      family = { label: key.family, clips: [], variants: [], variantLabel: key.family === 'Icons' ? 'State' : 'Color' };
      families.push(family);
    }
    let clip = family.clips.find(candidate => candidate.label === key.clip);
    if (!clip) {
      clip = { label: key.clip, art: new Map() };
      family.clips.push(clip);
    }
    if (clip.art.has(key.variant)) throw new Error(`Duplicate Character Lab entry: ${asset.detail}`);
    clip.art.set(key.variant, asset);
    if (key.variant && !family.variants.includes(key.variant)) family.variants.push(key.variant);
  }
  for (const families of categories.values()) for (const family of families) {
    family.clips.sort((a, b) => priority(a.label) - priority(b.label) || a.label.localeCompare(b.label, 'en', { numeric: true }));
    family.variants.sort((a, b) => priority(a) - priority(b));
  }
  return categories;
}

export function libraryArt(clip: LibraryClip, variant?: string) {
  return clip.art.get(variant) ?? clip.art.get(undefined);
}

export async function loadPackArt(signal?: AbortSignal) {
  const base = `${import.meta.env.BASE_URL}character-lab-art/`;
  const response = await fetch(`${base}manifest.json`, { signal });
  if (!response.ok) throw new Error(`Tiny Swords catalog failed to load (${response.status}).`);
  const manifest: { sourceUrl: string; assets: LibraryAsset[] } = await response.json();
  const byId = new Map(manifest.assets.map(asset => [asset.id, asset]));
  const categories = groupLibrary(manifest.assets);
  return { ...manifest, categories, get(id: string) {
    const asset = byId.get(id);
    if (!asset) throw new Error(`Unknown Tiny Swords asset ${id}.`);
    return asset;
  }, select(category: LibraryCategory, family: string, options: { clip?: string; variant?: string } = {}) {
    const group = categories.get(category)?.find(entry => entry.label === family);
    if (!group) throw new Error(`Unknown Tiny Swords family ${category}/${family}.`);
    const variant = options.variant ?? group.variants[0];
    if (options.variant !== undefined && !group.variants.includes(options.variant))
      throw new Error(`Unknown Tiny Swords variant ${options.variant} for ${family}.`);
    const clip = options.clip === undefined ? group.clips.find(entry => libraryArt(entry, variant))
      : group.clips.find(entry => entry.label === options.clip);
    const result = clip && libraryArt(clip, variant);
    if (!result) throw new Error(`No Tiny Swords art for ${family}/${options.clip ?? 'default'}/${variant ?? 'original'}.`);
    return result;
  } };
}
