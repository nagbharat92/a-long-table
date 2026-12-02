import { describe, expect, it, vi } from 'vitest';
import { createStyleFinish, DEFAULT_STYLE_RECIPE, hasStyleAdjustments, STYLE_FIELDS, styleRecipeFromParameters, styleRecipeParameters } from '../src/style-study/recipe';

describe('GPU style finish', () => {
  it('round-trips every uniform and leaves the input unchanged', () => {
    const parameters = styleRecipeParameters({ strength: 0.75, contrast: 1.4, light: -0.1, color: 0.4, bands: 0.8, dither: 0.2, scale: 4 });
    const original = parameters.toString();
    expect(styleRecipeParameters(styleRecipeFromParameters(parameters)).toString()).toBe(original);
    expect(parameters.toString()).toBe(original);
    expect(styleRecipeFromParameters(new URLSearchParams())).toEqual(DEFAULT_STYLE_RECIPE);
  });

  it.each(STYLE_FIELDS)('validates %s and clamps finite values', (key, _title, min, max) => {
    const name = `style${key[0].toUpperCase()}${key.slice(1)}`;
    for (const raw of ['', ' ', 'NaN', 'Infinity', '-Infinity', 'no']) {
      expect(() => styleRecipeFromParameters(new URLSearchParams([[name, raw]]))).toThrow(`Invalid ${name}.`);
    }
    expect(() => styleRecipeFromParameters(new URLSearchParams([[name, '1'], [name, '0']]))).toThrow(`Duplicate ${name}.`);
    expect(styleRecipeFromParameters(new URLSearchParams([[name, '-999']]))[key]).toBe(min);
    expect(styleRecipeFromParameters(new URLSearchParams([[name, '999']]))[key]).toBe(max);
  });

  it('rounds pixel scale and bypasses the finish at exact approved defaults or zero strength', () => {
    let recipe = { ...DEFAULT_STYLE_RECIPE };
    const finish = createStyleFinish(() => recipe);
    expect(finish.active()).toBe(false);
    recipe = { ...recipe, contrast: 1.4 };
    expect(finish.active()).toBe(true);
    recipe.strength = 0;
    expect(finish.active()).toBe(false);
    expect(styleRecipeFromParameters(new URLSearchParams('styleScale=2.7')).scale).toBe(3);
  });

  it('binds only the latest uniforms without mutating the shader or sampling CPU materials', () => {
    let recipe = { ...DEFAULT_STYLE_RECIPE };
    const finish = createStyleFinish(() => recipe);
    const fragment = finish.fragment;
    const uniform1f = vi.fn();
    const locations = Object.fromEntries(finish.uniforms.map(name => [name, {} as WebGLUniformLocation]));
    recipe = { ...recipe, contrast: 1.5, light: 0.2 };
    finish.bind({ uniform1f } as unknown as WebGLRenderingContext, locations);
    expect(uniform1f).toHaveBeenCalledTimes(STYLE_FIELDS.length);
    expect(uniform1f).toHaveBeenCalledWith(locations.u_style_contrast, 1.5);
    expect(uniform1f).toHaveBeenCalledWith(locations.u_style_light, 0.2);
    expect(finish.fragment).toBe(fragment);
  });

  it('only enables strength for adjustments that can change the finish', () => {
    expect(hasStyleAdjustments(DEFAULT_STYLE_RECIPE)).toBe(false);
    expect(hasStyleAdjustments({ ...DEFAULT_STYLE_RECIPE, strength: 0, dither: 1, scale: 8 })).toBe(false);
    for (const change of [{ contrast: 1.1 }, { light: 0.1 }, { color: 0.5 }, { bands: 0.5 }]) {
      expect(hasStyleAdjustments({ ...DEFAULT_STYLE_RECIPE, ...change, strength: 0 })).toBe(true);
    }
  });
});
