import type { IslandTreatment } from '../world-family/render/island-treatment';
import { MATERIAL_COLORS, type TextureColor } from '../world-family/render/island-textures';

export const STYLE_CHOICES = [
  { id: 'baseline', label: 'Baseline', description: 'Original terrain, water, foliage and shadows, unchanged.' },
  { id: 'diorama', label: 'Patterned diorama', description: 'Blue-gray cliffs, lively lime greens, warm sand and ordered pixel transitions.' },
  { id: 'storybook', label: 'Soft storybook pixels', description: 'Warm greens, creamy beaches and muted blue water with gentle shadow transitions.' },
  { id: 'coastal', label: 'Graphic coastal', description: 'Clean grassy planes, bold cliffs and distinct shore bands for clear terrain reading.' },
] as const;
export type StudyStyle = typeof STYLE_CHOICES[number]['id'];
type Family = 'grass' | 'rock' | 'sand' | 'wet' | 'earth' | 'wood' | 'foliage' | 'water';
type Ramp = readonly TextureColor[];
interface Recipe { ramps: Record<Family, Ramp>; dither: number; contrast: number; light: number }

const recipes: Record<Exclude<StudyStyle, 'baseline'>, Recipe> = {
  diorama: {
    dither: 0.85, contrast: 1.15, light: 0.54,
    ramps: {
      grass: [[31,66,59], [53,100,67], [106,151,66], [176,202,79], [220,229,125]],
      rock: [[28,43,60], [48,69,87], [77,104,121], [122,151,158], [180,204,195]],
      sand: [[113,91,67], [173,139,87], [222,188,119], [247,222,159], [255,241,192]],
      wet: [[59,83,81], [99,123,110], [156,160,119], [203,190,137]],
      earth: [[48,56,60], [91,91,79], [144,133,98], [195,171,122]],
      wood: [[42,43,49], [77,63,59], [125,99,68], [184,147,91]],
      foliage: [[22,56,54], [38,87,64], [80,130,62], [155,188,69], [221,226,113]],
      water: [[23,58,77], [32,83,100], [48,115,126], [84,152,151], [156,201,181], [235,236,190]],
    },
  },
  storybook: {
    dither: 0.23, contrast: 0.73, light: 0.59,
    ramps: {
      grass: [[72,101,77], [105,135,88], [141,164,103], [174,188,124], [204,211,154]],
      rock: [[83,99,104], [113,124,122], [145,151,139], [178,179,161], [206,204,180]],
      sand: [[153,140,111], [191,177,139], [222,207,168], [242,229,194], [252,242,216]],
      wet: [[105,126,119], [141,155,136], [183,184,154], [214,207,175]],
      earth: [[104,100,82], [141,128,100], [176,158,121], [208,190,151]],
      wood: [[79,72,65], [118,100,80], [158,135,103], [193,170,134]],
      foliage: [[55,88,71], [87,119,78], [125,151,91], [165,181,114], [202,210,149]],
      water: [[64,104,127], [80,125,146], [107,149,164], [141,175,182], [187,207,202], [241,238,215]],
    },
  },
  coastal: {
    dither: 0.32, contrast: 1.02, light: 0.57,
    ramps: {
      grass: [[37,91,73], [78,141,83], [144,187,94], [190,212,125]],
      rock: [[40,63,81], [81,108,124], [147,169,174]],
      sand: [[165,141,100], [224,202,149], [251,232,185]],
      wet: [[61,113,116], [113,156,141], [186,191,148]],
      earth: [[69,84,76], [132,133,100], [199,179,127]],
      wood: [[52,55,53], [109,94,66], [173,148,91]],
      foliage: [[24,73,62], [60,122,73], [127,175,77], [201,214,119]],
      water: [[25,79,107], [44,119,144], [88,166,172], [170,210,197], [244,240,201]],
    },
  },
};

const bayer = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5] as const;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
export function orderedThreshold(x: number, y: number): number {
  return (bayer[((Math.floor(y) % 4 + 4) % 4) * 4 + (Math.floor(x) % 4 + 4) % 4] + 0.5) / 16;
}
const luminance = (c: TextureColor) => c[0] * 0.25 + c[1] * 0.6 + c[2] * 0.15;

/** Quiet tonal plateaus, with ordered coverage only near the next tonal boundary. */
export function rampColor(ramp: Ramp, tone: number, x: number, y: number, dither: number): TextureColor {
  const scaled = clamp(tone) * (ramp.length - 1);
  const lower = Math.floor(scaled), fraction = scaled - lower;
  const index = fraction > 0.5 + (orderedThreshold(x, y) - 0.5) * dither ? lower + 1 : lower;
  return ramp[Math.min(ramp.length - 1, index)];
}

function waterGLSL(recipe: Recipe): string {
  const ramp = recipe.ramps.water;
  return `
float studyThreshold(vec2 p) {
  vec2 q=mod(floor(p),4.0);
  float v=0.0;
  ${bayer.map((v, i) => `${i ? 'else ' : ''}if(q.x==${(i % 4).toFixed(1)} && q.y==${Math.floor(i / 4).toFixed(1)}) v=${v.toFixed(1)};`).join('\n')}
  return (v+0.5)/16.0;
}
vec3 studyWater(vec3 color, vec2 p) {
  float tone=clamp((dot(color,vec3(0.25,0.6,0.15))*255.0-38.0)/178.0,0.0,1.0);
  float scaled=tone*${(ramp.length - 1).toFixed(1)};
  float lower=floor(scaled);
  float dither=${recipe.dither.toFixed(2)}*(tone>0.58 ? 0.65 : 0.16);
  float index=lower+(fract(scaled)>0.5+(studyThreshold(p)-0.5)*dither ? 1.0 : 0.0);
  ${ramp.slice(0, -1).map((c, i) => `if(index<${(i + 0.5).toFixed(1)}) return vec3(${c.map(v => v.toFixed(1)).join(',')})/255.0;`).join('\n')}
  return vec3(${ramp.at(-1)!.map(v => v.toFixed(1)).join(',')})/255.0;
}`;
}

const treatments = new Map<StudyStyle, IslandTreatment>();
export function treatmentFor(style: StudyStyle): IslandTreatment | undefined {
  if (style === 'baseline') return undefined;
  const cached = treatments.get(style);
  if (cached) return cached;
  const recipe = recipes[style];
  if (!recipe) throw new Error(`Unknown island style: ${String(style)}.`);
  const treatment: IslandTreatment = {
    id: style,
    terrain(color, material, point, normal) {
      const family: Family = material === 'road' || material === 'dry-sand' ? 'sand'
        : material === 'wet-sand' ? 'wet'
          : material === 'rock' || material === 'soil' ? 'rock'
            : material === 'earth' ? 'earth' : 'grass';
      const base = material === 'road' ? [218, 198, 147] as const : MATERIAL_COLORS[material];
      const ratio = luminance(color) / Math.max(1, luminance(base));
      const tone = recipe.light + (ratio - 0.86) * recipe.contrast;
      const u = normal.z > 0.5 || Math.abs(normal.y) > Math.abs(normal.x) ? point.x : point.y;
      const v = normal.z > 0.5 ? point.y : point.z;
      const shadowTransition = tone < 0.55 ? 1 : style === 'diorama' ? 0.7 : 0.12;
      return rampColor(recipe.ramps[family], tone, u, v, recipe.dither * shadowTransition);
    },
    foliage(color, x, y) {
      const wood = color[0] > color[1] * 1.12;
      const tone = clamp((luminance(color) - 22) / 175);
      return rampColor(recipe.ramps[wood ? 'wood' : 'foliage'], tone, x, y, recipe.dither * 0.5);
    },
    water(color, x, y) {
      const tone = (luminance(color) - 38) / 178;
      return rampColor(recipe.ramps.water, tone, x, y, recipe.dither * (tone > 0.58 ? 0.65 : 0.16));
    },
    waterGLSL: waterGLSL(recipe),
  };
  treatments.set(style, treatment);
  return treatment;
}

export function styleFromParameters(parameters: URLSearchParams): StudyStyle {
  if (parameters.getAll('style').length > 1) throw new Error('Duplicate style.');
  const style = parameters.get('style') ?? 'baseline';
  if (!STYLE_CHOICES.some(choice => choice.id === style)) throw new Error(`Unknown island style: ${style}.`);
  return style as StudyStyle;
}
