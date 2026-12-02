import { BEACH_WASH_PERIOD, BEACH_WASH_REACH, BEACH_WASH_RISE, BEACH_WAVE_OFFSHORE, beachWashGlsl } from '../../world-family/render/island-beach-wash';
import { ROCK_CONTACT_GLSL } from '../../world-family/render/island-shore-water';
import { WATER_FOAM_COLOR } from '../../world-family/render/island-water-foam';
import { ROCK_FIELD_REACH } from './shore-wave-field';

const BEACH_GEOMETRY = `
uniform highp sampler2D surfField, surfAlt;
uniform vec4 surfTuning; // seconds, inland reach, foam, wetness
uniform vec2 surfTexel;
const float swashTurn = 0.4;
${beachWashGlsl(`float travel=smoothstep(0.04,swashTurn,cycle)*(1.0-smoothstep(swashTurn,0.9,cycle));
  float advance=travel*mix(0.72,1.0,travel);`)}

float surfCycle(float age, float gap) {
  // The old crest reaches the catch at this phase. Stretch the approach, not the mesh profile.
  const float catchAt=0.235;
  float travel=catchAt*clamp(gap/${BEACH_WAVE_OFFSHORE.toFixed(1)},0.1,2.4);
  return age < travel ? catchAt*age/travel : mix(catchAt,1.0,(age-travel)/(1.0-travel));
}
vec3 surfSite(vec4 field, float lag) {
  float d=field.x < 0.0 ? field.x*${BEACH_WASH_REACH.toFixed(1)}/max(0.001,min(field.y,surfTuning.y)) : field.x;
  float age=beachCycle(floor(field.z)/256.0,surfTuning.x-lag*${BEACH_WASH_PERIOD.toFixed(1)});
  return vec3(d,2.0*fract(field.z),surfCycle(age,field.w));
}
float waveLift(vec4 profile, float support) {
  return profile.y*support*smoothstep(0.0,0.22,profile.x);
}
float surfHeight(vec4 field, float lag) {
  if (fract(field.z) == 0.0) return 0.0;
  vec3 site = surfSite(field,lag);
  return waveLift(beachProfile(site.x,site.z),site.y);
}
float surfLift(vec2 at) {
  vec2 uv=at*surfTexel;
  return max(surfHeight(texture(surfField,uv),0.0),surfHeight(texture(surfAlt,uv),0.0));
}
`;

export const SURF_VERTEX = `#version 300 es
precision highp float;
uniform vec2 minPoint, origin, center, rotation, resolution;
uniform vec3 rasterView;
uniform float waterZ, bufferScale;
layout(location=0) in vec2 point;
out vec3 local;
${BEACH_GEOMETRY}
void main() {
  float h = surfLift(point);
  local = vec3(point,h);
  vec2 p = point+minPoint-center;
  p = center+mat2(rotation.x,rotation.y,-rotation.y,rotation.x)*p;
  vec2 screen = vec2(0.85*(p.x-p.y),0.425*(p.x+p.y)-waterZ-h);
  vec2 canvas = ((screen+origin)*bufferScale-rasterView.xy)/rasterView.z;
  gl_Position = vec4(vec2(1.0,-1.0)*(2.0*canvas/resolution-1.0),1.0-h*${(2 / BEACH_WASH_RISE).toFixed(2)},1.0);
}
`;

export const SURF_DOMAIN_GLSL = `
bool surfIsLand(vec2 at) {
  vec2 p = at/grid-0.5;
  vec4 f = coastCorners(ivec2(floor(p)));
  return coastValue(f,fract(p),flipDiagonal(f)) > 0.0;
}`;

export const SURF_FRAGMENT = `
uniform float waterZ;
uniform vec4 surfTuning;
uniform highp sampler2D surfField, surfAlt;
uniform vec2 surfTexel;
in vec3 local;
out vec4 color;
${SURF_DOMAIN_GLSL}
void main() {
  vec3 area = cross(dFdx(local),dFdy(local));
  if (local.z <= 0.00005) discard;
  if (surfIsLand(local.xy)) {
    vec2 p = local.xy/grid;
    if (surfTuning.y <= 0.0 || beachSample(p).x < 0.85 || elevationAt(p) >= waterZ+local.z) discard;
    // A ribbon can cross another island without running up that island's beaches.
    vec2 uv=local.xy*surfTexel;
    vec4 a=texture(surfField,uv), b=texture(surfAlt,uv);
    if (!(a.x <= 0.0 && fract(a.z)>0.0 || b.x <= 0.0 && fract(b.z)>0.0)) discard;
  }
  vec3 normal = normalize(area*(area.z < 0.0 ? -1.0 : 1.0));
  float h = floor(clamp(local.z/${BEACH_WASH_RISE.toFixed(1)},0.0,1.0)*65535.0+0.5);
  color = vec4(floor(h/256.0)/255.0,mod(h,256.0)/255.0,0.5+0.5*normal.xy);
}`;

export const SURF_GLSL = `
uniform bool surfEnabled;
uniform sampler2D surfHitMap;
uniform sampler2D surfRock;
${BEACH_GEOMETRY}
${SURF_DOMAIN_GLSL}
${ROCK_CONTACT_GLSL}

float surfRockFoam(vec2 at, float breakup) {
  vec2 rock=texture(surfRock,at*surfTexel).rg;
  return rockContactFoam(${ROCK_FIELD_REACH.toFixed(1)}*rock.r,1.0-rock.y,breakup,surfTuning.x);
}

vec3 surfHit() {
  vec4 hit = texelFetch(surfHitMap,ivec2(gl_FragCoord.xy),0);
  return vec3(dot(hit.rg,vec2(65280.0,255.0))*${BEACH_WASH_RISE.toFixed(1)}/65535.0,hit.ba*2.0-1.0);
}

float sandMoisture(vec2 at, float heightAboveSea) {
  if (beachSample(at/grid).x < 0.85) return 0.0;
  // Sample the same triangle and three vertex heights that supplied the moving surface.
  vec2 base = floor(at-0.5)+0.5, f = at-base;
  vec2 a = f.x+f.y <= 1.0 ? base : base+1.0;
  vec2 b = base+vec2(1.0,0.0), c = base+vec2(0.0,1.0);
  a*=surfTexel; b*=surfTexel; c*=surfTexel;
  vec4 sa=texture(surfField,a), sb=texture(surfField,b), sc=texture(surfField,c);
  vec4 aa=texture(surfAlt,a), ab=texture(surfAlt,b), ac=texture(surfAlt,c);
  vec3 weights = f.x+f.y <= 1.0 ? vec3(1.0-f.x-f.y,f) : vec3(f.x+f.y-1.0,1.0-f.y,1.0-f.x);
  float wet = 0.0;
  for (int i=0;i<4;i++) {
    float lag = float(i);
    float shift = lag*0.08;
    float across = dot(weights,vec3(
      max(surfHeight(sa,shift),surfHeight(aa,shift)),
      max(surfHeight(sb,shift),surfHeight(ab,shift)),
      max(surfHeight(sc,shift),surfHeight(ac,shift))));
    if (i == 0 && across > heightAboveSea+0.025) return 0.0;
    wet = max(wet,smoothstep(0.025,0.27,across-heightAboveSea)*(1.0-lag*0.26));
  }
  return wet;
}

float surfFoamAt(vec3 site, float thickness, float breakup) {
  vec4 profile = beachProfile(site.x,site.z);
  float along = site.x-profile.z+0.4*breakup;
  float lace = smoothstep(0.1,0.72,0.5+0.5*sin(site.x*2.7+breakup*11.0));
  float core = smoothstep(0.05,0.65,along)*(1.0-smoothstep(1.7,2.7,along));
  core *= mix(0.42,1.0,smoothstep(-0.45,-0.05,breakup));
  float fringe = smoothstep(-0.15,0.4,along)*(1.0-smoothstep(2.2,3.8,along))*lace;
  float breaking = smoothstep(0.06,0.17,site.z)*(1.0-smoothstep(0.46,0.68,site.z));
  float behind = site.x-(site.z<swashTurn?profile.z:mix(-7.0,profile.z,0.45));
  float trail = smoothstep(0.9,2.5,behind)*(1.0-smoothstep(3.0,10.0,behind));
  float settle = smoothstep(0.2,0.34,site.z)*(1.0-smoothstep(0.40,0.94,site.z));
  return max(max(core,0.64*fringe)*breaking,0.31*trail*settle)*site.y
    *smoothstep(0.0,0.35,profile.x)*smoothstep(0.03,0.24,thickness);
}

float surfFoamSite(vec4 field, float thickness, float breakup) {
  return fract(field.z)>0.0 ? surfFoamAt(surfSite(field,0.0),thickness,breakup) : 0.0;
}

float surfFoam(vec2 at, float thickness, float breakup) {
  vec2 uv=at*surfTexel;
  return max(surfFoamSite(texture(surfField,uv),thickness,breakup),surfFoamSite(texture(surfAlt,uv),thickness,breakup));
}

vec3 litSurfFoam(vec3 at) {
  vec3 foam = vec3(${WATER_FOAM_COLOR.map(value => value.toFixed(1)).join(',')})/255.0;
  float direct = cloudShadows ? cloudTransmission(at,sunDirection,cloudSeconds,cloudSeed) : 1.0;
  vec3 light = useSun ? sunDirect*sunDirection.z*direct+sunSky : vec3(mix(0.65,1.0,direct));
  return 255.0*cloudEncode(clamp(cloudDecode(foam)*light,0.0,1.0));
}
`;
