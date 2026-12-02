import { drawTree, generateTree, TREE_BASELINE, TREE_SIZE } from '../foliage-family/core/tree-assets';
import { BUSH_PREVIEW_SIZE, drawBushPreview, generateBush } from '../foliage-family/core/bush-appearance';
import { projectLandVertex, type LandCamera, type LandProjection } from '../world-family/core/landform-study';
import type { IslandLandform } from '../world-family/core/island-landform';
import type { createIslandEnvironment, IslandViewport } from '../world-family/render/island-environment';
import { hasActiveMeshInspection, type LandDiagnostics } from '../world-family/render/landform-diagnostics';
import { rasterLandform, type LandPalette } from '../world-family/render/landform-study';
import type { IslandSceneLayerFactory } from '../world-family/render/island-scene-layer';
import { scatterFoliage, type FoliageGround, type FoliagePlacement } from './foliage-scatter';
import { prepareFoliageShadows } from './foliage-shadows';

type Environment = ReturnType<typeof createIslandEnvironment>;
const black = [0, 0, 0];
const maskPalette: LandPalette = {
  water: black, top: black, light: black, middle: black, dark: black,
  levels: Array.from({ length: 8 }, () => black),
};

export function foliageGround(island: IslandLandform, surface: Environment['surface']): FoliageGround {
  const { world } = island;
  const width = world.width * world.tileSize, height = world.height * world.tileSize;
  const raster = rasterLandform('plan', maskPalette, [], {
    triangles: island.triangles, viewport: { width, height, origin: { x: 0, y: 0 } }, shadePlan: true,
    shade: triangle => [Number(triangle.ascentId === undefined && triangle.layer !== 'beaches'
      && !triangle.submerged && triangle.vertices.every(v => Math.abs(v.z - triangle.vertices[0].z) < 0.001)), 0, 0],
  });
  const eligible = Uint8Array.from(raster.depth, (z, i) => {
    const x = i % width + 0.5, y = Math.floor(i / width) + 0.5;
    const commons = surface.mainRoad?.commons;
    return Number(z >= 0 && raster.pixels[i * 4] === 1 && !raster.beach?.[i]
      && !['dry-sand', 'wet-sand'].includes(surface.material(x, y))
      && (!commons || z > 0 || Math.hypot(x - commons.center.x, y - commons.center.y) > commons.radius + commons.frontage)
      && !(surface.mainRoad?.coverage(x, y, z) ?? 0));
  });
  return {
    width, height,
    at(x, y) {
      if (x < 0 || y < 0 || x >= width || y >= height) return undefined;
      const i = Math.floor(y) * width + Math.floor(x);
      if (!eligible[i]) return undefined;
      return { x, y, z: raster.depth[i], level: raster.levels[i] };
    },
  };
}

interface Sprite {
  canvas: HTMLCanvasElement;
  pixels: Uint8ClampedArray;
  baseline: number;
}
function artwork(kind: FoliagePlacement['kind'], recipe: number): Sprite {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, kind === 'tree' ? TREE_SIZE : BUSH_PREVIEW_SIZE);
  const context = canvas.getContext('2d')!;
  const seed = 193 + recipe * 73;
  if (kind === 'tree') {
    drawTree(context, { ...generateTree(seed), shape: recipe % 3, size: 2, palette: recipe % 4,
      growth: recipe % 5 === 0 ? 1 : 0, branches: recipe % 4 });
  } else {
    drawBushPreview(context, 'growing', { ...generateBush(seed), foliage: recipe % 3, shape: recipe % 3 }, []);
  }
  return { canvas, pixels: context.getImageData(0, 0, canvas.width, canvas.height).data,
    baseline: kind === 'tree' ? TREE_BASELINE : 43 };
}

export function foliageVisible(diagnostics: LandDiagnostics): boolean {
  return !diagnostics.checker && !diagnostics.regions && !diagnostics.groundMask
    && !diagnostics.wireframe && !hasActiveMeshInspection(diagnostics.layers);
}

/** Same projected quad and height-dependent depth in CPU and GPU paths. */
export function foliageQuad(p: FoliagePlacement, sprite: Pick<Sprite, 'canvas' | 'baseline'>,
  projection: LandProjection, camera: LandCamera, origin: { x: number; y: number }) {
  const foot = projectLandVertex(p, projection, camera);
  const plan = projection === 'plan';
  const width = sprite.canvas.width * p.scale;
  const height = plan ? width : sprite.canvas.height * p.scale;
  const left = foot.x + origin.x - width / 2;
  const top = foot.y + origin.y - (plan ? height / 2 : sprite.baseline * p.scale);
  const topHeight = plan ? 0.02 : sprite.baseline * p.scale;
  const bottomHeight = plan ? 0.02 : (sprite.baseline - sprite.canvas.height) * p.scale;
  const near = projectLandVertex({ ...p, z: p.z + topHeight }, projection, camera).z;
  const far = projectLandVertex({ ...p, z: p.z + bottomHeight }, projection, camera).z;
  return { left, top, width, height, near, far };
}

export function paintFoliageSprite(image: ImageData, depth: Float64Array, p: FoliagePlacement, sprite: Sprite,
  projection: LandProjection, camera: LandCamera, origin: { x: number; y: number }): void {
  const q = foliageQuad(p, sprite, projection, camera, origin);
  for (let y = Math.max(0, Math.ceil(q.top - 0.5)); y < Math.min(image.height, q.top + q.height - 0.5); y++) {
    const v = (y + 0.5 - q.top) / q.height;
    const z = q.near + (q.far - q.near) * v;
    for (let x = Math.max(0, Math.ceil(q.left - 0.5)); x < Math.min(image.width, q.left + q.width - 0.5); x++) {
      const u = (x + 0.5 - q.left) / q.width;
      const source = (Math.floor(v * sprite.canvas.height) * sprite.canvas.width + Math.floor(u * sprite.canvas.width)) * 4;
      const index = y * image.width + x;
      if (!sprite.pixels[source + 3] || z < depth[index] - 0.0001) continue;
      image.data.set(sprite.pixels.subarray(source, source + 4), index * 4);
      depth[index] = z;
    }
  }
}

export const createStyleFoliage: IslandSceneLayerFactory = (island, environment) => {
  const ground = foliageGround(island, environment.surface);
  const placements = scatterFoliage(island.world.seed, ground);
  const sprites = new Map<string, Sprite>();
  const spriteFor = (p: FoliagePlacement) => {
    const treatment = environment.treatment;
    const key = `${treatment?.id ?? 'baseline'}:${p.kind}:${p.recipe}`;
    const baseKey = `baseline:${p.kind}:${p.recipe}`;
    if (!sprites.has(baseKey)) sprites.set(baseKey, artwork(p.kind, p.recipe));
    if (treatment && !sprites.has(key)) {
      const base = sprites.get(baseKey)!;
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width: base.canvas.width, height: base.canvas.height });
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not create the styled foliage canvas.');
      const image = context.createImageData(canvas.width, canvas.height);
      image.data.set(base.pixels);
      for (let i = 0; i < image.data.length; i += 4) {
        if (!image.data[i + 3]) continue;
        image.data.set(treatment.foliage([image.data[i], image.data[i + 1], image.data[i + 2]],
          i / 4 % image.width, Math.floor(i / 4 / image.width)), i);
      }
      context.putImageData(image, 0, 0);
      sprites.set(key, { canvas, pixels: image.data, baseline: base.baseline });
    }
    return sprites.get(key)!;
  };
  const visible = (p: FoliagePlacement, diagnostics: LandDiagnostics) =>
    foliageVisible(diagnostics) && diagnostics.layers?.[p.level > 0 ? 'uplands' : 'base'].visible !== false;
  let diagnostics: LandDiagnostics = {};
  let shadowSun: Environment['sun'] | undefined, shadowLayers = '';
  let shadowAt: ReturnType<typeof prepareFoliageShadows> = () => 1;
  let gpu: { gl: WebGLRenderingContext; program: WebGLProgram; buffer: WebGLBuffer;
    position: number; uv: number; textures: Map<Sprite, WebGLTexture> } | undefined;
  function destroyGPU() {
    if (!gpu) return;
    gpu.textures.forEach(texture => gpu!.gl.deleteTexture(texture));
    gpu.gl.deleteBuffer(gpu.buffer);
    gpu.gl.deleteProgram(gpu.program);
    gpu = undefined;
  }
  function prepareGPU(gl: WebGLRenderingContext) {
    if (gpu && gpu.gl === gl && !gl.isContextLost()) return gpu;
    destroyGPU();
    const program = gl.createProgram()!;
    const shaders: WebGLShader[] = [];
    try {
      for (const [type, source] of [
        [gl.VERTEX_SHADER, 'attribute vec3 a_position; attribute vec2 a_uv; varying vec2 v_uv; void main(){gl_Position=vec4(a_position,1.0); v_uv=a_uv;}'],
        [gl.FRAGMENT_SHADER, 'precision mediump float; uniform sampler2D u_texture; varying vec2 v_uv; void main(){vec4 c=texture2D(u_texture,v_uv); if(c.a<0.5)discard; gl_FragColor=c;}'],
      ] as const) {
        const shader = gl.createShader(type)!;
        shaders.push(shader);
        gl.shaderSource(shader, source); gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader)!);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program)!);
      gpu = { gl, program, buffer: gl.createBuffer()!, position: gl.getAttribLocation(program, 'a_position'),
        uv: gl.getAttribLocation(program, 'a_uv'), textures: new Map() };
      return gpu;
    } catch (error) {
      gl.deleteProgram(program);
      throw error;
    } finally { shaders.forEach(shader => gl.deleteShader(shader)); }
  }
  return {
    prepare(next) { diagnostics = next; },
    groundVisibility(point) {
      if (!foliageVisible(diagnostics)) return 1;
      const layers = `${diagnostics.layers?.base.visible}:${diagnostics.layers?.uplands.visible}`;
      if (shadowSun !== environment.sun || shadowLayers !== layers) {
        shadowSun = environment.sun;
        shadowLayers = layers;
        shadowAt = prepareFoliageShadows(placements.filter(p => visible(p, diagnostics)), ground, spriteFor, shadowSun);
      }
      return shadowAt(point);
    },
    drawGPU(gl, projection, viewport: IslandViewport, camera, range, diagnostics) {
      if (!foliageVisible(diagnostics)) return;
      const state = prepareGPU(gl);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(state.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(gl.getUniformLocation(state.program, 'u_texture'), 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, state.buffer);
      gl.enableVertexAttribArray(state.position); gl.enableVertexAttribArray(state.uv);
      gl.vertexAttribPointer(state.position, 3, gl.FLOAT, false, 20, 0);
      gl.vertexAttribPointer(state.uv, 2, gl.FLOAT, false, 20, 12);
      for (const p of placements) {
        if (!visible(p, diagnostics)) continue;
        const sprite = spriteFor(p);
        const q = foliageQuad(p, sprite, projection, camera, viewport.origin);
        if (!state.textures.has(sprite)) {
          const texture = gl.createTexture()!;
          state.textures.set(sprite, texture);
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sprite.canvas);
        } else gl.bindTexture(gl.TEXTURE_2D, state.textures.get(sprite)!);
        const vertices = [0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1].flatMap((_, i, points) =>
          i % 2 ? [] : [
            (q.left + points[i] * q.width) * 2 / viewport.width - 1,
            1 - (q.top + points[i + 1] * q.height) * 2 / viewport.height,
            -(q.near + (q.far - q.near) * points[i + 1]) / range,
            points[i], points[i + 1],
          ]);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      gl.disableVertexAttribArray(state.position); gl.disableVertexAttribArray(state.uv);
    },
    paintCPU(image, raster, projection, camera, diagnostics) {
      if (!foliageVisible(diagnostics)) return;
      const depth = raster.depth.slice();
      const origin = raster.origin!;
      for (const p of placements) {
        if (!visible(p, diagnostics)) continue;
        paintFoliageSprite(image, depth, p, spriteFor(p), projection, camera, origin);
      }
    },
    snapshot: () => ({
      version: 2, seed: island.world.seed, trees: placements.filter(p => p.kind === 'tree').length,
      bushes: placements.filter(p => p.kind === 'bush').length,
      elevated: placements.filter(p => p.z > 0).length,
      signature: placements.reduce((hash, p) => Math.imul(hash ^ Math.round(p.x * 31 + p.y * 73 + p.z * 17 + p.recipe), 16777619) >>> 0, 2166136261),
      pockets: [...new Set(placements.map(p => p.pocket))].map(id => ({
        id, type: placements.find(p => p.pocket === id)!.pocketType,
        trees: placements.filter(p => p.pocket === id && p.kind === 'tree').length,
        bushes: placements.filter(p => p.pocket === id && p.kind === 'bush').length,
      })),
      artwork: 'tree-assets / bush-appearance',
      lighting: 'authored palette; world-space tree cutout cast shadows on supported grass',
    }),
    destroy() { destroyGPU(); sprites.clear(); },
  };
};
