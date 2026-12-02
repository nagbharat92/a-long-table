export const MIRROR_FRAGMENT = `
uniform float mirrorSea;
uniform vec2 mirrorRay;
out vec4 color;

void main() {
  color = vec4(0.0);
  float startZ = max(-4.0,mirrorSea);
  float reach = reliefHeight-startZ;
  if (reach <= 0.0) return;
  // Stretch the reflected height for the low-relief game camera, not the terrain.
  vec2 stepXY = mirrorRay*(2.65/grid);
  vec2 start = gl_FragCoord.xy/grid+stepXY*(startZ-mirrorSea);
  int steps = int(ceil(reach*(abs(stepXY.x)+abs(stepXY.y))))+3;
  float entry = traceContour(land,start-0.5,stepXY,reach,0,steps);
  if (entry < 0.0) return;
  for (int i=0;i<72;i++) {
    float z = entry+0.015+float(i)*0.25;
    if (z > reach) break;
    vec2 point = start+stepXY*z;
    vec2 cell = point-0.5;
    vec4 corners = coastCorners(ivec2(floor(cell)));
    if (coastValue(corners,fract(cell),flipDiagonal(corners)) <= 0.0) continue;
    float top = elevationAt(point);
    if (top < startZ+z) continue;
    float height = startZ+z-mirrorSea;
    color = vec4(1.0-0.44*smoothstep(1.5,9.0,height),min(1.0,height/9.0),0.0,1.0);
    return;
  }
}`;

export const WATER_OPTICS = `
uniform sampler2D islandMirror;
uniform vec3 waterOptics; // reflection, refraction, ripple seconds

vec2 opticalRipple(vec2 world) {
  float time = waterOptics.z*0.78539816;
  float a = sin(dot(world,vec2(0.37,0.19))-time);
  float b = sin(dot(world,vec2(-0.15,0.46))-2.0*time+0.35*a);
  return vec2(0.78,0.54)*a+vec2(-0.39,0.5)*b;
}

vec3 reflectIsland(vec3 tone, vec2 point, vec2 bend) {
  vec2 uv = (point+bend)/vec2(textureSize(islandMirror,0));
  if (any(lessThan(uv,vec2(0.0))) || any(greaterThan(uv,vec2(1.0)))) return tone;
  vec2 image = texture(islandMirror,uv).rg;
  vec3 reflected = mix(waterFloor,waterTint,0.32)*mix(0.43,0.68,image.g);
  float amount = image.r*waterOptics.x*smoothstep(0.0,0.26,waterOpacity);
  return mix(tone,reflected,amount);
}`;

export const BED_REFRACTION = `
vec3 refractShelf(vec3 tone, vec2 start, vec2 ray, vec2 ripple, float bed, float sea, float shore) {
  float depth = sea-bed;
  float visible = smoothstep(0.05,0.7,depth)*(1.0-smoothstep(4.0,7.5,depth));
  float strength = waterOptics.y*visible*shore*smoothstep(0.0,0.12,waterOpacity);
  if (strength <= 0.001) return tone;
  vec2 shifted = start+(5.2*strength/grid)*ripple;
  if (surfIsLand((shifted-ray*sea)*grid)) return tone;
  int level;
  float riser;
  float height = shelfHit(shifted,ray,shelfFloor(),level,riser);
  // The receiving crest can rise above a neighboring exposed shelf.
  if (height >= beachWaterline+waterHeightOffset-0.015 || surfIsLand((shifted-ray*height)*grid)) return tone;
  float weight = visible*shore*(1.0-smoothstep(1.7,2.4,abs(height-bed)));
  vec3 moved = seabedTone(level)-riser*seabedRiserShade;
  return mix(tone,moved,weight);
}`;
