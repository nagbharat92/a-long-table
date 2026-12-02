import ts from 'typescript';
import type { Plugin } from 'vite';

const templates: Readonly<Record<string, string>> = {
  'shape-study/coast-beaches.ts': 'beachSurface',
  'shape-study/coast-cliffs.ts': 'cliffDistancePass cliffHitTrace cliffSurface',
  'shape-study/coast-contour.ts': 'contourField contourSurface',
  'shape-study/coast-gpu.ts': 'coastVertex coastShoreDistance coastOccupancy coastOpenFragments surface',
  'shape-study/coast-relief.ts': 'coastNoise reliefField reliefSurface',
  'shape-study/coast-seabed.ts': 'seabedField seabedSurface',
  'shape-study/coast-strait.ts': 'straitField',
  'shape-study/relief-facets.ts': 'reliefFacets',
  'shape-study/relief-mesh.ts': 'reliefMeshVertex reliefMeshFragment',
  'texture-study/cliff-material.ts': 'CLIFF_SURFACE_GLSL CLIFF_TILE_FRAGMENT',
  'texture-study/lowlands/coast-beaches.ts': 'beachBoundary beachSurface',
  'texture-study/lowlands/coast-cliffs.ts': 'cliffProfileFunctions cliffSurface',
  'texture-study/lowlands/coast-gpu.ts': 'heightTrace surface',
  'texture-study/lowlands/sea-fog.ts': 'SEA_FOG_GLSL SEA_FOG_LAYERS_GLSL',
  'texture-study/lowlands/shore-guides.ts': 'GUIDE_VERTEX GUIDE_FRAGMENT',
  'texture-study/lowlands/shore-wave.ts': 'BEACH_GEOMETRY SURF_VERTEX SURF_DOMAIN_GLSL SURF_FRAGMENT SURF_GLSL',
  'texture-study/lowlands/water-optics.ts': 'MIRROR_FRAGMENT WATER_OPTICS BED_REFRACTION',
  'water-plane/surface.ts': 'WATER_PLANE_GLSL',
  'world-family/render/island-beach-wash.ts': 'beachWashGlsl',
};

function compactSpan(text: string) {
  const lines = text.split('\n');
  return lines.map((line, i) => {
    // Keep interpolation edges, preprocessor lines and the original line count.
    if (i === 0 || i === lines.length - 1 || /^[ \t]*#/.test(line)) return line;
    return line.replace(/\/\/.*$/, '').trim().replace(/[ \t]*([(){}[\],;])[ \t]*/g, '$1');
  }).join('\n');
}

export function compactCoastShaderSource(code: string, id: string) {
  const file = id.match(/\/src\/(.+\.ts)$/)?.[1];
  const names = file && templates[file]?.split(' ');
  if (!names) return;
  const source = ts.createSourceFile(id, code, ts.ScriptTarget.Latest);
  const edits: { start: number; end: number; text: string }[] = [];
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (!ts.isIdentifier(name) || !names.includes(name.text) || !initializer) continue;
      const template = ts.isArrowFunction(initializer) ? initializer.body : initializer;
      if (!ts.isTemplateLiteral(template)) continue;
      const spans = ts.isTemplateExpression(template)
        ? [template.head, ...template.templateSpans.map(span => span.literal)] : [template];
      const parts = spans.map(span => {
        const start = span.getStart(source) + 1;
        const end = span.end - (ts.isTemplateHead(span) || ts.isTemplateMiddle(span) ? 2 : 1);
        return { start, end, text: code.slice(start, end) };
      });
      if (parts.some(({ text }) => /[\\\r]|\/\*/.test(text))) continue;
      edits.push(...parts.map(part => ({ ...part, text: compactSpan(part.text) })));
    }
  }
  if (!edits.length) return;
  for (const { start, end, text } of edits.reverse()) code = code.slice(0, start) + text + code.slice(end);
  return code;
}

export function compactCoastShaders(): Plugin {
  return {
    name: 'compact-coast-shaders',
    enforce: 'pre',
    apply: ({ build }, { command, mode }) =>
      command === 'build' && mode === 'production' && build?.minify !== false && !build?.sourcemap,
    transform(code, id) {
      const compact = compactCoastShaderSource(code, id);
      if (compact !== undefined) return { code: compact, map: null };
    },
  };
}
