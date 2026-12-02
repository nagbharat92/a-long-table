import { coastUnits, MAX_RELIEF_HEIGHT } from './coast-settings';

const maxCoastSteps = 2 * Math.ceil((4 + MAX_RELIEF_HEIGHT) / (0.85 * Math.min(...coastUnits))) + 2;

export const contourField = `#version 300 es
precision highp float;
uniform sampler2D mask;
out vec4 color;

float landAt(ivec2 cell) {
  if (any(lessThan(cell,ivec2(0))) || any(greaterThanEqual(cell,textureSize(mask,0)))) return 0.0;
  return texelFetch(mask,cell,0).r;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec2 cell = texelFetch(mask,at,0).rg;
  float density = cell.r;
  if (landAt(at+ivec2(1,0)) != cell.r || landAt(at-ivec2(1,0)) != cell.r ||
      landAt(at+ivec2(0,1)) != cell.r || landAt(at-ivec2(0,1)) != cell.r) {
    density = 0.0;
    for (int y=-1; y<=1; y++) for (int x=-1; x<=1; x++) {
      density += landAt(at+ivec2(x,y))*float((2-abs(x))*(2-abs(y)))/16.0;
    }
    // Keep every sample on its original side of the coastline, including narrow passages.
    density = cell.r > 0.5 ? max(0.57,density) : min(0.43,density);
  }
  color = vec4(density,cell.g,0.0,1.0);
}`;

export const contourSurface = `
float contourSample(sampler2D field, sampler2D backing, ivec2 cell, int maxLevel) {
  if (any(lessThan(cell,ivec2(0))) || any(greaterThanEqual(cell,textureSize(field,0)))) return -0.5;
  float value = texelFetch(field,cell,0).r;
  if (maxLevel == 0) return value-0.5;
  int level = int(round(value*255.0));
  if (maxLevel < 0) return level == -maxLevel ? 0.5 : -0.5;
  // Extend the shelf beneath land so interpolation cannot open a seam at the beach.
  bool underLand = level == 0 && texture(backing,(vec2(cell)+0.5)/vec2(textureSize(field,0))).r > 0.5;
  return (underLand || (level > 0 && level <= maxLevel)) ? 0.5 : -0.5;
}
vec4 contourCorners(sampler2D field, sampler2D backing, ivec2 cell, int maxLevel) {
  return vec4(contourSample(field,backing,cell,maxLevel),contourSample(field,backing,cell+ivec2(1,0),maxLevel),
              contourSample(field,backing,cell+ivec2(0,1),maxLevel),contourSample(field,backing,cell+ivec2(1,1),maxLevel));
}
vec4 contourCorners(sampler2D field, ivec2 cell, int maxLevel) {
  return contourCorners(field,land,cell,maxLevel);
}
vec4 coastCorners(ivec2 cell) {
  return contourCorners(land,cell,0);
}
bool flipDiagonal(vec4 f) {
  // Where corners alternate, put the diagonal through water so islands cannot join at a point.
  return f.x > 0.0 && f.w > 0.0 && f.y < 0.0 && f.z < 0.0;
}
float coastValue(vec4 f, vec2 p, bool flip) {
  if (flip) { p.x = 1.0-p.x; f = f.yxwz; }
  return p.x >= p.y ? f.x*(1.0-p.x)+f.y*(p.x-p.y)+f.w*p.y
                    : f.x*(1.0-p.y)+f.z*(p.y-p.x)+f.w*p.x;
}
float traceContour(sampler2D field, sampler2D backing, vec2 start, vec2 ray, float depth, int maxLevel, int steps) {
  ivec2 cell = ivec2(floor(start));
  ivec2 direction = ivec2(sign(ray));
  vec2 limit = (vec2(cell)+step(vec2(0.0),ray)-start)/ray;
  vec2 delta = abs(1.0/ray);
  float enter = 0.0;
  for (int i=0; i<steps; i++) {
    float leave = min(depth,min(limit.x,limit.y));
    vec4 f = contourCorners(field,backing,cell,maxLevel);
    if (max(max(f.x,f.y),max(f.z,f.w)) > 0.0) {
      bool flip = flipDiagonal(f);
      vec2 a = start+ray*enter-vec2(cell), b = start+ray*leave-vec2(cell);
      float fa = coastValue(f,a,flip), fb = coastValue(f,b,flip);
      if (fa > 0.0) return enter;
      float da = (flip ? 1.0-a.x : a.x)-a.y, db = (flip ? 1.0-b.x : b.x)-b.y;
      // The field varies linearly on either side of the diagonal.
      if (da*db < 0.0) {
        float t = da/(da-db);
        float fm = coastValue(f,mix(a,b,t),flip), middle = mix(enter,leave,t);
        if (fm > 0.0) return mix(enter,middle,fa/(fa-fm));
        enter = middle;
        fa = fm;
      }
      if (fb > 0.0) return mix(enter,leave,fa/(fa-fb));
    }
    if (leave >= depth) break;
    enter = leave;
    if (limit.x < limit.y) { cell.x += direction.x; limit.x += delta.x; }
    else { cell.y += direction.y; limit.y += delta.y; }
  }
  return -1.0;
}
float traceContour(sampler2D field, vec2 start, vec2 ray, float depth, int maxLevel, int steps) {
  return traceContour(field,land,start,ray,depth,maxLevel,steps);
}
float contourHit(sampler2D field, vec2 start, vec2 ray, float depth, int maxLevel) {
  return traceContour(field,start,ray,depth,maxLevel,${maxCoastSteps});
}
float coastHit(vec2 start, vec2 ray, float depth) {
  return contourHit(land,start,ray,depth,0);
}
vec2 contourNormal(sampler2D field, vec2 point) {
  vec2 texel = 1.0/vec2(textureSize(field,0));
  vec2 p = (point+0.5)*texel;
  vec2 x = vec2(1.3*texel.x,0.0), y = vec2(0.0,1.3*texel.y);
  vec2 normal = vec2(texture(field,p-x).r-texture(field,p+x).r,
                     texture(field,p-y).r-texture(field,p+y).r);
  return normal/max(length(normal),0.03);
}
vec2 coastNormal(vec2 point) {
  return contourNormal(land,point);
}`;
