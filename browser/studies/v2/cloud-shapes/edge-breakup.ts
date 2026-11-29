export function readCloudEdgeBreakup(parameters: URLSearchParams): boolean {
  const [value = '1', ...duplicates] = parameters.getAll('cloudEdgeBreakup');
  if (duplicates.length || (value !== '0' && value !== '1')) {
    throw new Error('Cloud edge breakup must be 0 or 1.');
  }
  return value === '1';
}

export const cloudNoiseFields = [
  ['strength', 'cloudEdgeStrength', 'Edge strength', 0, 150],
  ['scale', 'cloudNoiseScale', 'Noise scale', 50, 150],
  ['offshoots', 'cloudOffshoots', 'Offshoots', 0, 150],
] as const;
type CloudNoiseKey = typeof cloudNoiseFields[number][0];
export type CloudNoise = Readonly<Record<CloudNoiseKey, number>>;
export const DEFAULT_CLOUD_NOISE: CloudNoise = Object.freeze({ strength: 100, scale: 100, offshoots: 100 });
export const CLOUD_SEED_COUNT = 251;

function readInteger(parameters: URLSearchParams, name: string, min: number, max: number): number | undefined {
  const [value, ...duplicates] = parameters.getAll(name);
  if (value === undefined) return undefined;
  const number = Number(value);
  if (duplicates.length || !/^\d+$/.test(value) || number < min || number > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  }
  return number;
}

export function readCloudSeed(parameters: URLSearchParams): number | undefined {
  return readInteger(parameters, 'cloudSeed', 0, CLOUD_SEED_COUNT - 1);
}

export function readCloudNoise(parameters: URLSearchParams): CloudNoise {
  const noise = { ...DEFAULT_CLOUD_NOISE };
  for (const [key, name, , min, max] of cloudNoiseFields) {
    noise[key] = readInteger(parameters, name, min, max) ?? noise[key];
  }
  return noise;
}

export function writeCloudNoise(parameters: URLSearchParams, noise: CloudNoise): void {
  for (const [key, name] of cloudNoiseFields) {
    if (noise[key] === DEFAULT_CLOUD_NOISE[key]) parameters.delete(name);
    else parameters.set(name, String(noise[key]));
  }
}

export function bindCloudEdge(gl: WebGL2RenderingContext, program: WebGLProgram | null,
  active: boolean, noise: CloudNoise = DEFAULT_CLOUD_NOISE): void {
  gl.uniform1i(gl.getUniformLocation(program!, 'cloudEdgeBreakup'), Number(active));
  gl.uniform3f(gl.getUniformLocation(program!, 'cloudNoiseControls'), noise.strength / 100, noise.scale / 100, noise.offshoots / 100);
}

// Runs inside the V2 surface shader, which already supplies the coast's seeded noise().
export const CLOUD_EDGE_BREAKUP_GLSL = /* glsl */ `
uniform bool cloudEdgeBreakup;
uniform vec3 cloudNoiseControls;

float cloudEdgeOpacity(vec2 p, float rim, uint key, float penumbra) {
  float soft = 0.8 + 22.0 * penumbra;
  if (rim > 24.0) return 0.0;
  float strength = cloudNoiseControls.x;
  if (rim < -11.0 * max(1.0, strength) - soft) return 1.0;
  p /= cloudNoiseControls.y;

  float broad = noise(p / 23.0, key + 181u);
  vec2 q = p + 5.0 * vec2(broad, noise(p / 21.0, key + 197u));
  float fine = noise(q / 8.5, key + 313u);
  float grit = noise(q / 4.0, key + 379u);
  float edge = rim - strength * (7.5 * broad + (3.0 + 1.4 * broad) * fine + 1.1 * grit);
  float body = 1.0 - smoothstep(-soft, soft, edge);
  float offshoots = cloudNoiseControls.z;
  if (offshoots == 0.0 || edge < 3.0 || rim > 23.0) return body;

  // Like reefs, offshoots need both a nearby cluster and a local peak.
  float group = noise(p / 27.0, key + 587u);
  float lobes = noise(q / 9.5, key + 811u);
  float pieces = lobes + (0.25 + 0.20 * group) * grit + 0.55 * group;
  float margin = (1.0 - smoothstep(3.0, 7.0, edge)) + smoothstep(17.0, 23.0, rim);
  float threshold = 0.39 + (1.0 - offshoots) * 0.5 + 0.85 * margin;
  float detached = smoothstep(0.06, 0.33, group) * smoothstep(threshold, threshold + 0.2, pieces);
  return max(body, 0.82 * min(offshoots, 1.0) * detached);
}
`;
