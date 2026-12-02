const decode = Float64Array.from({ length: 256 }, (_, value) => {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});

export function cloudLitChannel(lit: number, ambient: number, transmission: number): number {
  const linear = decode[ambient] + (decode[lit] - decode[ambient]) * transmission;
  return Math.round(255 * (linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055));
}

export const CLOUD_LIGHTING_GLSL = `
vec3 cloudDecode(vec3 color) {
  return mix(color/12.92,pow((color+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),color));
}
vec3 cloudEncode(vec3 color) {
  return mix(color*12.92,1.055*pow(max(color,vec3(0.0)),vec3(1.0/2.4))-0.055,
    step(vec3(0.0031308),color));
}
vec3 cloudLighting(vec3 lit, vec3 ambient, float transmission) {
  return cloudEncode(mix(cloudDecode(ambient),cloudDecode(lit),transmission));
}`;
