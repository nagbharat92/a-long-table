export const reliefFacets = `
uint facetHash(ivec2 node, uint seed) {
  uint n = uint(node.x)*1597334677u ^ uint(node.y)*3812015801u ^ seed*747796405u;
  n = (n^(n>>16u))*2246822519u;
  return n^(n>>13u);
}
vec2 facetOffset(ivec2 node, uint seed) {
  uint key = facetHash(node,seed+0x9e3779b9u);
  // Shared corners get the same offset; staying below a quarter cell keeps quads convex.
  return (vec2(key & 65535u,key>>16u)/65535.0-0.5)*0.44;
}
float facetCross(vec2 a, vec2 b) { return a.x*b.y-a.y*b.x; }
vec2 facetCrossing(vec2 a, vec2 b, vec2 c, vec2 d) {
  vec2 ad = d-a, bc = c-b;
  return vec2(facetCross(b-a,bc),facetCross(b-a,ad))/facetCross(ad,bc);
}
bool facetUsesAD(vec2 t, vec4 z, float target, bool tie) {
  float errorAD = abs(mix(z.x,z.w,t.x)-target);
  float errorBC = abs(mix(z.y,z.z,t.y)-target);
  return abs(errorAD-errorBC) < 0.00005 ? tie : errorAD < errorBC;
}
float facetPlane(vec2 a, vec2 b, vec2 c, vec3 z, vec2 p) {
  vec2 ab = b-a, ac = c-a, ap = p-a;
  return z.x+dot(z.yz-z.xx,vec2(facetCross(ap,ac),facetCross(ab,ap)))/facetCross(ab,ac);
}`;
