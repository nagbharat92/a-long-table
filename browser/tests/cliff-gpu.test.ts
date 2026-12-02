import { describe, expect, it } from 'vitest';
import {
  bindCliffUniforms, cliffFace, cliffTileSignature, createCliffTile,
  CLIFF_SURFACE_GLSL, CLIFF_TILE_FRAGMENT, CLIFF_TILE_RESOLUTION,
} from '../src/uplands-study/cliff-gpu';
import { CLIFF_FIELDS, DEFAULT_CLIFF_SETTINGS } from '../src/uplands-study/cliff-settings';
import type { LandTriangle } from '../src/world-family/core/landform-study';
import type { IslandLandform } from '../src/world-family/core/island-landform';
import { createIslandOrbitRenderer } from '../src/world-family/render/island-orbit-renderer';
import { createIslandOcean } from '../src/world-family/render/island-ocean';
import type { createIslandEnvironment } from '../src/world-family/render/island-environment';
import { DEFAULT_SUN } from '../src/world-family/render/island-sun';
import { DEFAULT_WATER_SETTINGS } from '../src/world-family/render/island-water-settings';
import { createDefaultLayersInspection } from '../src/world-family/render/landform-diagnostics';

function fakeGL() {
  const constants = new Map<string, number>(), state = new Map<number, unknown>();
  const live = new Set<object>(), uniforms = new Map<string, unknown>();
  const sources: string[] = [], images: unknown[][] = [], draws: unknown[][] = [];
  const parameters: unknown[][] = [], meshes: Float32Array[] = [];
  let resource = 0, complete = true, compile = true;
  const allocate = () => { const object = { id: ++resource }; live.add(object); return object; };
  const attributes = new Map<number, { enabled: boolean; buffer: unknown; size: number; type: number; normalized: boolean; stride: number; offset: number }>();
  const attrib = (index: number) => {
    if (!attributes.has(index)) attributes.set(index, { enabled: false, buffer: null, size: 4, type: gl.FLOAT, normalized: false, stride: 0, offset: 0 });
    return attributes.get(index)!;
  };
  const methods: Record<string, unknown> = {
    getExtension: () => ({}), getShaderPrecisionFormat: () => ({ precision: 23 }),
    createShader: allocate, createProgram: allocate, createBuffer: allocate, createTexture: allocate, createFramebuffer: allocate,
    deleteShader: (x: object) => live.delete(x), deleteProgram: (x: object) => live.delete(x),
    deleteBuffer: (x: object) => live.delete(x), deleteTexture: (x: object) => live.delete(x), deleteFramebuffer: (x: object) => live.delete(x),
    shaderSource: (_: unknown, source: string) => sources.push(source),
    getShaderParameter: () => compile, getProgramParameter: () => true,
    getShaderInfoLog: () => 'test shader failure',
    getUniformLocation: (_: unknown, name: string) => name,
    getAttribLocation: (_: unknown, name: string) => ['a_position','a_uv','a_barycentric','a_bounds','a_rockNormal','a_rockWall','a_shore','a_gradient','a_beachGradient'].indexOf(name),
    getParameter: (key: number) => state.has(key) ? state.get(key) : 2048,
    bindFramebuffer: (_: unknown, value: unknown) => state.set(gl.FRAMEBUFFER_BINDING, value),
    useProgram: (value: unknown) => state.set(gl.CURRENT_PROGRAM, value),
    bindBuffer: (_: unknown, value: unknown) => state.set(gl.ARRAY_BUFFER_BINDING, value),
    activeTexture: (value: unknown) => state.set(gl.ACTIVE_TEXTURE, value),
    bindTexture: (_: unknown, value: unknown) => state.set(gl.TEXTURE_BINDING_2D, value),
    viewport: (...value: number[]) => state.set(gl.VIEWPORT, value),
    colorMask: (...value: boolean[]) => state.set(gl.COLOR_WRITEMASK, value),
    clearColor: (...value: number[]) => state.set(gl.COLOR_CLEAR_VALUE, value),
    enable: (cap: number) => state.set(cap, true), disable: (cap: number) => state.set(cap, false),
    isEnabled: (cap: number) => Boolean(state.get(cap)),
    getVertexAttrib: (index: number, key: number) => {
      const a = attrib(index);
      return new Map<number, unknown>([[gl.VERTEX_ATTRIB_ARRAY_ENABLED,a.enabled],[gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING,a.buffer],
        [gl.VERTEX_ATTRIB_ARRAY_SIZE,a.size],[gl.VERTEX_ATTRIB_ARRAY_TYPE,a.type],[gl.VERTEX_ATTRIB_ARRAY_NORMALIZED,a.normalized],
        [gl.VERTEX_ATTRIB_ARRAY_STRIDE,a.stride]]).get(key);
    },
    getVertexAttribOffset: (index: number) => attrib(index).offset,
    enableVertexAttribArray: (index: number) => { attrib(index).enabled = true; },
    disableVertexAttribArray: (index: number) => { attrib(index).enabled = false; },
    vertexAttribPointer: (index: number, size: number, type: number, normalized: boolean, stride: number, offset: number) => {
      Object.assign(attrib(index), { buffer: state.get(gl.ARRAY_BUFFER_BINDING), size, type, normalized, stride, offset });
    },
    texImage2D: (...args: unknown[]) => images.push(args), texParameteri: (...args: unknown[]) => parameters.push(args),
    bufferData: (_: unknown, data: Float32Array) => meshes.push(data),
    drawArrays: (...args: unknown[]) => draws.push(args),
    checkFramebufferStatus: () => complete ? gl.FRAMEBUFFER_COMPLETE : -1,
  };
  for (const method of ['uniform1f', 'uniform1i', 'uniform2f', 'uniform3f', 'uniform4f']) {
    methods[method] = (name: string, ...values: unknown[]) => uniforms.set(name, values);
  }
  const gl = new Proxy(methods, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (key === key.toUpperCase()) {
        if (!constants.has(key)) constants.set(key, constants.size+1);
        return constants.get(key);
      }
      return () => {};
    },
  }) as unknown as WebGLRenderingContext;
  for (const [key, value] of [
    [gl.FRAMEBUFFER_BINDING, null], [gl.CURRENT_PROGRAM, null], [gl.ARRAY_BUFFER_BINDING, null],
    [gl.TEXTURE_BINDING_2D, null], [gl.ACTIVE_TEXTURE, gl.TEXTURE0], [gl.VIEWPORT, [3,4,50,60]],
    [gl.COLOR_WRITEMASK, [false,true,false,true]], [gl.COLOR_CLEAR_VALUE, [0.1,0.2,0.3,1]],
  ] as const) state.set(key, value);
  for (const cap of [gl.DEPTH_TEST,gl.CULL_FACE,gl.BLEND,gl.SCISSOR_TEST,gl.STENCIL_TEST,gl.DITHER]) state.set(cap,false);
  return { gl, live, state, uniforms, sources, images, draws, parameters, meshes, attributes,
    failFramebuffer: () => { complete = false; }, failCompile: () => { compile = false; } };
}

const wall: LandTriangle = {
  vertices: [{ x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 0 }, { x: 0, y: 0, z: 8 }],
  plane: 'dark', level: 1, layer: 'uplands', wallTop: 8, wallBottom: 0,
};

describe('GPU cliff material', () => {
  it('limits material eligibility to dry upland sidewalls and retains full wall extents', () => {
    expect(cliffFace(wall)).toEqual([1,8,0]);
    for (const patch of [{ plane: 'top' }, { level: 0 }, { submerged: true }, { layer: 'base' }]) {
      expect(cliffFace({ ...wall, ...patch } as LandTriangle)[0]).toBe(0);
    }
    expect(cliffFace({ ...wall, wallTop: undefined, wallBottom: undefined })).toEqual([1,8,0]);
    expect(CLIFF_SURFACE_GLSL).toContain('if (below<=lip) return original');
    expect(CLIFF_SURFACE_GLSL).toContain('reliefNormal');
    expect(CLIFF_SURFACE_GLSL).toContain('texture2D(u_rock_visibility,atlasUV)');
    expect(CLIFF_SURFACE_GLSL).toContain('rockSRGB(rockLinear(albedo)');
    expect(CLIFF_SURFACE_GLSL).toContain('(drop-lip)*0.45');
    expect(CLIFF_SURFACE_GLSL).toContain('0.85/max(length(slope)');
  });

  it('binds every numeric knob as a live uniform and distinguishes only tile-generation inputs', () => {
    const f = fakeGL(), uniforms = Object.fromEntries(CLIFF_FIELDS.map(([key]) => [`u_rock_${key}`, `u_rock_${key}`])) as unknown as Record<string, WebGLUniformLocation>;
    bindCliffUniforms(f.gl, uniforms, DEFAULT_CLIFF_SETTINGS);
    for (const [key] of CLIFF_FIELDS) expect(f.uniforms.get(`u_rock_${key}`)).toEqual([DEFAULT_CLIFF_SETTINGS[key]]);
    expect(cliffTileSignature({ ...DEFAULT_CLIFF_SETTINGS, height: 2, dirt: 1, rotation: 40, tileSize: 64 })).toBe(cliffTileSignature(DEFAULT_CLIFF_SETTINGS));
    expect(cliffTileSignature({ ...DEFAULT_CLIFF_SETTINGS, erosion: 0.9 })).not.toBe(cliffTileSignature(DEFAULT_CLIFF_SETTINGS));
  });

  it('renders an actual bounded repeating GPU texture, caches it and restores GL state', () => {
    const f = fakeGL(), gl = f.gl;
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.enable(gl.SCISSOR_TEST);
    const previousBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, previousBuffer);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 8); gl.enableVertexAttribArray(0);
    const before = new Map(f.state), attribute = { ...f.attributes.get(0)! };
    const tile = createCliffTile(gl);
    expect(tile.update(DEFAULT_CLIFF_SETTINGS)).toBe(true);
    expect(f.state).toEqual(before);
    expect(f.attributes.get(0)).toEqual(attribute);
    expect(f.images[0].slice(3,5)).toEqual([CLIFF_TILE_RESOLUTION, CLIFF_TILE_RESOLUTION]);
    expect(f.images[0][8]).toBeNull();
    expect(f.parameters).toContainEqual([gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT]);
    expect(f.parameters).toContainEqual([gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT]);
    expect(f.draws).toHaveLength(1);
    expect(tile.update({ ...DEFAULT_CLIFF_SETTINGS, height: 2 })).toBe(false);
    expect(tile.update({ ...DEFAULT_CLIFF_SETTINGS, patternSeed: 41 })).toBe(true);
    expect(f.draws).toHaveLength(2);
    expect(CLIFF_TILE_FRAGMENT).toContain('wrapped=mod(cell+n,period)');
    expect(CLIFF_TILE_FRAGMENT).toContain('sin(tau*v_uv.y)');
    expect(CLIFF_TILE_FRAGMENT).toContain('mix(rockTile(period),rockTile(period+1.0)');
    expect(CLIFF_SURFACE_GLSL).toContain('texture2D(u_rock_tile,rockUV(p.yz))');
    tile.destroy(); tile.destroy();
    gl.deleteBuffer(previousBuffer);
    expect(f.live.size).toBe(0);
    expect(() => tile.update(DEFAULT_CLIFF_SETTINGS)).toThrow('destroyed');
  });

  it('restores GL state after FBO failure and frees failed shader allocations', () => {
    const f = fakeGL(), before = new Map(f.state), tile = createCliffTile(f.gl);
    f.failFramebuffer();
    expect(() => tile.update(DEFAULT_CLIFF_SETTINGS)).toThrow('incomplete');
    expect(f.state).toEqual(before);
    tile.destroy();
    expect(f.live.size).toBe(0);
    f.failCompile();
    expect(() => createCliffTile(f.gl)).toThrow('test shader failure');
    expect(f.live.size).toBe(0);
  });

  it('keeps slider edits GPU-only, packs wall metadata, supplies raw visibility and preserves inspections', () => {
    const f = fakeGL();
    const canvas = {
      width: 0, height: 0, dataset: {}, getContext: () => f.gl,
      addEventListener() {}, removeEventListener() {},
    } as unknown as HTMLCanvasElement;
    const island = {
      world: { seed: 1, width: 2, height: 2, tileSize: 4 },
      triangles: [wall], beach: { underwaterTriangles: [] },
    } as unknown as IslandLandform;
    let cpu = 0;
    const environment = {
      cloudsEnabled: true, cloudSeconds: 0, surface: {
        shade: () => { cpu++; return [100,120,140]; },
      },
      sun: {
        settings: DEFAULT_SUN, direction: { x: 0, y: -0.7, z: 0.7 },
        visibility: () => { cpu++; return 0.4; },
        shade: (color: number[]) => { cpu++; return color; },
      },
      oceanBake: createIslandOcean(1).bake, waterSettings: DEFAULT_WATER_SETTINGS,
      shoreMesh: { vertices: new Float32Array() }, setLayers() {},
      shore: { distance: () => 200 },
      waterDepth: { bodyDepth: () => 16, bedVisibility: () => 1 },
    } as unknown as ReturnType<typeof createIslandEnvironment>;
    const renderer = createIslandOrbitRenderer(canvas,island,environment)!;
    expect(canvas.dataset.orbitAtlasBakes).toBe('0');
    expect(canvas.dataset.cliffTileBakes).toBe('0');
    expect(f.sources.some(source => source.startsWith('#define CLIFF_GPU'))).toBe(false);
    renderer.setCliffSettings(DEFAULT_CLIFF_SETTINGS);
    renderer.prepare('oblique',{ width: 80, height: 60, origin: { x: 40, y: 20 } },{},0);
    expect(canvas.dataset.orbitAtlasBakes).toBe('1');
    const mesh = f.meshes.find(data => data.length === 54)!;
    expect(Array.from(mesh.slice(12,18))).toEqual([0,-1,0,1,8,0]);
    const visibility = f.images.find(args => args[2] === f.gl.LUMINANCE)!;
    expect((visibility[8] as Uint8Array).some(value => value === 102)).toBe(true);
    const uploads = f.images.length, samples = cpu;
    const camera = { yaw: 0.4, center: { x: 2, y: 2 } };
    renderer.draw(camera,0);
    expect(canvas.dataset.cliffShaderRevision).toBe('pale-linear-2');
    expect(canvas.dataset.cliffSkyFill).toBe(String(DEFAULT_SUN.skyFill));
    expect(canvas.dataset.cliffSunIntensity).toBe(String(DEFAULT_SUN.intensity));
    for (const [key, , min, max] of CLIFF_FIELDS) {
      renderer.setCliffSettings({ ...DEFAULT_CLIFF_SETTINGS, [key]: key === 'patternSeed' ? 42 : (min+max)/2 });
      renderer.prepare('oblique',{ width: 80, height: 60, origin: { x: 40, y: 20 } },{},0);
      renderer.draw(camera,0);
    }
    expect(cpu).toBe(samples); expect(f.images).toHaveLength(uploads);
    expect(canvas.dataset.orbitAtlasBakes).toBe('1');
    expect(canvas.dataset.cliffTileBakes).toBe('0');
    renderer.setCliffSettings(undefined);
    renderer.draw(camera,0);
    renderer.setCliffSettings(DEFAULT_CLIFF_SETTINGS);
    renderer.draw(camera,0);
    expect(cpu).toBe(samples); expect(f.images).toHaveLength(uploads);
    renderer.setCliffSettings({ ...DEFAULT_CLIFF_SETTINGS, mode: 'tile' });
    renderer.draw(camera,0);
    expect(cpu).toBe(samples);
    expect(f.images).toHaveLength(uploads+1);
    expect(canvas.dataset.orbitAtlasBakes).toBe('1');
    expect(canvas.dataset.cliffTileBakes).toBe('1');
    renderer.setCliffSettings({ ...DEFAULT_CLIFF_SETTINGS, mode: 'tile', rotation: 35, height: 2 });
    renderer.draw(camera,0);
    expect(f.images).toHaveLength(uploads+1);
    expect(canvas.dataset.cliffTileBakes).toBe('1');
    renderer.setCliffSettings({ ...DEFAULT_CLIFF_SETTINGS, mode: 'tile', patternSeed: 42 });
    renderer.draw(camera,0);
    expect(canvas.dataset.cliffTileBakes).toBe('2');
    expect(canvas.dataset.orbitAtlasBakes).toBe('1');
    expect(cpu).toBe(samples);
    const layers = createDefaultLayersInspection(); layers.uplands.normals = true;
    renderer.prepare('oblique',{ width: 80, height: 60, origin: { x: 40, y: 20 } },{ layers },0);
    renderer.draw(camera,0);
    expect(f.uniforms.get('u_rock_enabled')).toEqual([0]);
    expect(canvas.dataset.orbitAtlasBakes).toBe('2');
    renderer.setCliffSettings(undefined);
    renderer.draw(camera,0);
    renderer.destroy(); renderer.destroy();
    expect(f.live.size).toBe(0);
  });
});
