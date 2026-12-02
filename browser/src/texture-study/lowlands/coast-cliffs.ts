// Cache the distance to the rendered contour's land samples, not the original square island.
export const cliffDistancePass = `#version 300 es
precision highp float;
uniform sampler2D field;
uniform bool horizontal;
uniform bool measureInland;
uniform bool measureSeabed;
uniform vec2 resolution;
out vec4 color;

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), size = ivec2(textureSize(field,0));
  if (horizontal) {
    vec2 uv = gl_FragCoord.xy/resolution;
    vec2 nearest = vec2(40.0), water = vec2(40.0);
    int reach = measureSeabed ? 32 : measureInland ? 18 : 9;
    for (int i=0; i<=reach; i++) {
      float d = float(i);
      bool left = texture(field,uv-vec2(d/resolution.x,0.0)).r > 0.5;
      bool right = texture(field,uv+vec2(d/resolution.x,0.0)).r > 0.5;
      if (left) nearest.x = min(nearest.x,d); else water.x = min(water.x,d);
      if (right) nearest.y = min(nearest.y,d); else water.y = min(water.y,d);
      if (max(nearest.x,nearest.y) < 40.0 && (!measureInland || max(water.x,water.y) < 40.0)) break;
    }
    color = vec4(nearest,water)/40.0;
  } else {
    float nearest = 9.0, water = 18.0, offshore = 32.0;
    int reach = measureSeabed ? 32 : measureInland ? 18 : 9;
    for (int y=-reach; y<=reach; y++) {
      int row = clamp(at.y+y,0,size.y-1);
      vec4 p = round(texelFetch(field,ivec2(at.x,row),0)*40.0);
      float toLand = length(vec2(min(p.x,p.y),float(y)));
      if (abs(y) <= 9) nearest = min(nearest,toLand);
      if (measureInland && abs(y) <= 18) water = min(water,length(vec2(min(p.z,p.w),float(y))));
      if (measureSeabed) offshore = min(offshore,toLand);
    }
    color = vec4(max(vec3(0.0),vec3(nearest,water,offshore)-0.5)/vec3(9.0,18.0,32.0),1.0);
  }
}`;

export const cliffProfileFunctions = `
float distanceToCliff(sampler2D field, vec2 point) {
  return texture(field,point/vec2(textureSize(field,0))).r*9.0;
}

vec2 cliffProfileShape(sampler2D field, vec2 point, vec2 world, float dist, vec2 normal, float grade,
                       float taper, float ledge, uint seed) {
  float section = noise(world/44.0,seed+719u);
  float gap = clamp(grade*0.7,0.0,1.0);
  // In a narrow channel the distance gradient falls off or runs into the opposite bank.
  if (distanceToCliff(field,point+normal*3.0) < dist+0.8) gap *= 0.3;
  return vec2(taper*smoothstep(-0.3,0.7,section),ledge*smoothstep(0.02,0.63,section))*gap;
}

float profileOffset(vec2 profile, float fraction) {
  return profile.x*fraction + profile.y*smoothstep(0.58,0.72,fraction);
}`;

export const cliffSurface = `
${cliffProfileFunctions}
float cliffDistance(vec2 p) {
  return distanceToCliff(cliffField,p*grid);
}

vec2 cliffProfile(vec2 point, vec2 rim, float dist, vec2 normal, float grade) {
  vec2 world = rim*grid+minPoint;
  vec2 warped = warpCoast(world,edgeWarp.x,edgeWarp.y,shoreSeed);
  vec2 bounds = vec2(textureSize(cliffShore,0));
  vec2 shore = texture(cliffShore,(warped/sourceTile+1.0)/bounds).rg;
  float rocky = smoothstep(4.0,23.0,shore.g*32.0)*(1.0-smoothstep(4.0,8.0,(shore.r-0.5)*64.0));
  return cliffProfileShape(cliffField,point*grid,world,dist,normal,grade,cliffTaper,cliffLedge,shoreSeed)*rocky;
}

float profiledCliffHit(vec2 start, vec2 ray, float top, float stop, out vec3 face, out float accent) {
  accent = 0.0;
  float previous = 0.0, along = 0.0;
  float reach = cliffTaper+cliffLedge;
  vec2 stepX = vec2(1.0/grid,0.0);
  for (int i=0;i<78;i++) {
    if (along >= stop) break;
    vec2 point = start+ray*along;
    float dist = cliffDistance(point);
    if (dist < reach && along > 0.0) {
      vec2 grad = vec2(cliffDistance(point+stepX)-cliffDistance(point-stepX),
                       cliffDistance(point+stepX.yx)-cliffDistance(point-stepX.yx));
      vec2 normal = grad/max(0.05,length(grad));
      vec2 rim = point-normal*dist/grid;
      float rimHeight = elevationAt(rim);
      float fraction = (rimHeight-top+along)/max(4.0,rimHeight+4.0);
      if (fraction > 0.0) {
        vec2 profile = cliffProfile(point,rim,dist,normal,length(grad));
        float offset = profileOffset(profile,fraction);
        if (offset > 0.02 && dist < offset) {
          float low = previous, high = along;
          for (int j=0;j<5;j++) {
            float t = (low+high)*0.5;
            float f = max(0.0,(rimHeight-top+t)/(rimHeight+4.0));
            if (cliffDistance(start+ray*t) < profileOffset(profile,f)) high = t; else low = t;
          }
          float slope = profileOffset(profile,fraction+0.01)-profileOffset(profile,fraction-0.01);
          face = normalize(vec3(normal,slope/(0.02*(rimHeight+4.0))));
          if (litLedgeAccents && rockMaterialEnabled && top-high >= beachWaterline) {
            // Compare the normals across the actual ledge instead of highlighting the rock's bump texture.
            float height = rimHeight+4.0;
            float at = (rimHeight-top+high)/height;
            float stepDown = 1.0/height;
            vec3 lip = normalize(vec3(normal,(profileOffset(profile,at+0.01)-profileOffset(profile,at-0.01))/(0.02*height)));
            vec3 lower = normalize(vec3(normal,(profileOffset(profile,at+stepDown+0.01)-profileOffset(profile,at+stepDown-0.01))/(0.02*height)));
            float direct = max(0.0,dot(lip,sunDirection));
            float falloff = direct-max(0.0,dot(lower,sunDirection));
            accent = smoothstep(0.12,0.40,profile.y)*smoothstep(0.08,0.29,lip.z)
              *smoothstep(0.31,0.70,direct)*smoothstep(0.02,0.13,falloff);
          }
          return high;
        }
      }
    }
    previous = along;
    along += max(0.22,(dist-reach)*0.43);
  }
  return -1.0;
}`;
