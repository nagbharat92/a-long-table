import type { IslandGPUFinish } from '../world-family/render/island-orbit-renderer';

export const STYLE_FIELDS = [
  ['strength', 'Finish strength', 0, 1, 1, 0.01],
  ['contrast', 'Contrast', 0.5, 1.8, 1, 0.01],
  ['light', 'Lightness', -0.3, 0.3, 0, 0.01],
  ['color', 'Color strength', 0, 2, 1, 0.01],
  ['bands', 'Tone banding', 0, 1, 0, 0.01],
  ['dither', 'Dither amount', 0, 1, 0.5, 0.01],
  ['scale', 'Dither scale', 1, 8, 1, 1],
] as const;
export type StyleField = typeof STYLE_FIELDS[number][0];
export type StyleRecipe = Record<StyleField, number>;
export const DEFAULT_STYLE_RECIPE = Object.freeze(Object.fromEntries(STYLE_FIELDS.map(([key, , , , value]) => [key, value])) as StyleRecipe);
const parameter = (key: string) => `style${key[0].toUpperCase()}${key.slice(1)}`;

export function styleRecipeFromParameters(parameters: URLSearchParams): StyleRecipe {
  const recipe = { ...DEFAULT_STYLE_RECIPE };
  for (const [key, , min, max] of STYLE_FIELDS) {
    const name = parameter(key), raw = parameters.get(name);
    if (parameters.getAll(name).length > 1) throw new Error(`Duplicate ${name}.`);
    if (raw === null) continue;
    if (!raw.trim() || !Number.isFinite(Number(raw))) throw new Error(`Invalid ${name}.`);
    recipe[key] = Math.max(min, Math.min(max, Number(raw)));
    if (key === 'scale') recipe[key] = Math.round(recipe[key]);
  }
  return recipe;
}

export function styleRecipeParameters(recipe: StyleRecipe): URLSearchParams {
  return new URLSearchParams(STYLE_FIELDS.map(([key]) => [parameter(key), String(recipe[key])]));
}

export function hasStyleAdjustments(recipe: StyleRecipe): boolean {
  return recipe.contrast !== 1 || recipe.light !== 0 || recipe.color !== 1 || recipe.bands !== 0;
}

export function createStyleFinish(current: () => StyleRecipe): IslandGPUFinish {
  return {
    fragment: STYLE_FINISH_GLSL,
    uniforms: STYLE_FIELDS.map(([key]) => `u_style_${key}`),
    active() {
      const recipe = current();
      return recipe.strength > 0 && hasStyleAdjustments(recipe);
    },
    bind(gl, uniforms) {
      const recipe = current();
      for (const [key] of STYLE_FIELDS) gl.uniform1f(uniforms[`u_style_${key}`], recipe[key]);
    },
  };
}

// A study-only post-lighting finish. The approved material palettes stay separate.
export const STYLE_FINISH_GLSL = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_finishSource;
${STYLE_FIELDS.map(([key]) => `uniform float u_style_${key};`).join('\n')}
float styleThreshold(vec2 p) {
  vec2 q=mod(floor(p),4.0);
  float v=0.0;
  ${[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5].map((v, i) =>
    `${i ? 'else ' : ''}if(q.x==${(i % 4).toFixed(1)} && q.y==${Math.floor(i / 4).toFixed(1)}) v=${v.toFixed(1)};`).join('\n')}
  return (v+0.5)/16.0;
}
void main() {
  vec4 source=texture2D(u_finishSource,v_uv);
  vec3 color=(source.rgb-0.5)*u_style_contrast+0.5+u_style_light;
  float luma=dot(color,vec3(0.25,0.6,0.15));
  color=clamp(mix(vec3(luma),color,u_style_color),0.0,1.0);
  float threshold=0.5+(styleThreshold(gl_FragCoord.xy/u_style_scale)-0.5)*u_style_dither;
  vec3 clustered=floor(color*7.0+threshold)/7.0;
  color=mix(color,clustered,u_style_bands);
  gl_FragColor=vec4(mix(source.rgb,color,u_style_strength),source.a);
}`;
