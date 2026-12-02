import { reliefFacets } from './relief-facets';

export const reliefMeshSteps = [0, 4, 6, 8, 12, 16, 24, 32] as const;

export function reliefMeshLayout(width: number, height: number, step: number) {
  const columns = Math.ceil(width / step), rows = Math.ceil(height / step);
  return { columns, rows, triangles: columns * rows * 2 };
}

export const reliefMeshVertex = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D field;
uniform ivec2 cells;
uniform uint islandSeed;
out vec2 at;
out float heightValue;

${reliefFacets}
vec2 vertexAt(ivec2 node) {
  vec2 delta = any(equal(node,ivec2(0))) || any(equal(node,cells)) ? vec2(0.0) : facetOffset(node,islandSeed);
  return vec2(node)+delta;
}
float heightAt(vec2 point) {
  return dot(texture(field,point/vec2(cells)).rg,vec2(65280.0,255.0))/65535.0;
}
void main() {
  const int ad[6] = int[6](0,1,3,0,3,2);
  const int bc[6] = int[6](0,1,2,1,3,2);
  int quad = gl_VertexID / 6;
  ivec2 cell = ivec2(quad % cells.x, quad / cells.x);
  vec2 a = vertexAt(cell), b = vertexAt(cell+ivec2(1,0)), c = vertexAt(cell+ivec2(0,1)), d = vertexAt(cell+ivec2(1));
  vec2 points[4] = vec2[4](a,b,c,d);
  vec4 z = vec4(heightAt(a),heightAt(b),heightAt(c),heightAt(d));
  vec2 t = facetCrossing(a,b,c,d);
  bool useAD = facetUsesAD(t,z,heightAt(mix(a,d,t.x)),(facetHash(cell,islandSeed)&1u)!=0u);
  int corner = useAD ? ad[gl_VertexID%6] : bc[gl_VertexID%6];
  at = points[corner]/vec2(cells);
  heightValue = z[corner];
  gl_Position = vec4(at*2.0-1.0,0.0,1.0);
}`;

export const reliefMeshFragment = `#version 300 es
precision highp float;
uniform sampler2D field;
in vec2 at;
in float heightValue;
out vec4 color;

void main() {
  // Keep the original beach ceiling even when a large triangle straddles the shore.
  float z = min(heightValue,texture(field,at).b);
  float encoded = floor(z*65535.0+0.5), hi = floor(encoded/256.0);
  color = vec4(hi/255.0,(encoded-hi*256.0)/255.0,0.0,1.0);
}`;
