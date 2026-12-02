import { describe, expect, it } from 'vitest';
import { compactCoastShaderSource } from '../scripts/compact-coast-shaders';

const renderer = '/fixture/src/texture-study/lowlands/coast-gpu.ts';

describe('production coastline shader compaction', () => {
  it('only compacts named shader literals and preserves directives, interpolation and probes', () => {
    const source = [
      'const copy = `',
      '  Not GLSL ( untouched );',
      '`;',
      'const surface = () => `#version 300 es',
      '#define SEABED ${Number(seabed)}',
      '  #if SEABED',
      '  uniform vec3 seabedPalette[${count}];',
      '  // Probe anchors are used in Playwright.',
      '  uniform bool surfEnabled;',
      '  void main() {',
      '    if (on) { f(1., 2.); } // trailing GLSL comment',
      '    color = vec4(tone/255.0,1.0);',
      '    vec3 moved = seabedTone(level)-riser*seabedRiserShade;',
      '  }',
      '  uniform vec3 waterOptics;',
      '  #endif',
      '}`;',
    ];
    const expected = [...source];
    expected[7] = '';
    expected[8] = 'uniform bool surfEnabled;';
    expected[9] = 'void main(){';
    expected[10] = 'if(on){f(1.,2.);}';
    expected[11] = source[11].trim();
    expected[12] = source[12].trim();
    expected[13] = '}';
    expected[14] = 'uniform vec3 waterOptics;';
    expect(compactCoastShaderSource(source.join('\n'), renderer)).toBe(expected.join('\n'));
    expect(compactCoastShaderSource(source.join('\n'), '/fixture/src/unrelated/renderer.ts')).toBeUndefined();
  });

  it('leaves escaped and block-commented templates alone', () => {
    const escaped = 'const surface = `\n  #define CONTINUE \\\n  f(1., 2.);\n`;';
    const commented = 'const surface = `\n/*\n  f(1., 2.);\n*/\n  f(3., 4.);\n`;';
    expect(compactCoastShaderSource(escaped, renderer)).toBeUndefined();
    expect(compactCoastShaderSource(commented, renderer)).toBeUndefined();
  });
});
