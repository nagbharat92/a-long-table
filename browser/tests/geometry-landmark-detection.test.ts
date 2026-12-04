import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { makeReferenceGeometry, processArtwork } from '../src/geometry-lab/artwork-registration';
import { refineStructuralFront } from '../src/geometry-lab/front-vertex-refinement';
import { buildElevatedArrangement, type Point } from '../src/geometry-lab/geometry';
import { detectLandmarks, refineLandmarks } from '../src/geometry-lab/landmark-detection';
import { createLandmarkMesh, isValidLandmarkMapping } from '../src/geometry-lab/landmarks';
import { createProjectionReference, type ProjectionImage } from '../src/geometry-lab/projection';
import { rasterize } from '../src/geometry-lab/reference';

const referenceAt = (depth: number) =>
  createProjectionReference(buildElevatedArrangement('square', 'single', depth, new Map()), '0,0');
const reference = referenceAt(.75);
const meshFor = (image: ProjectionImage) => createLandmarkMesh(reference, image)!;
const error = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const errors = (actual: readonly Point[], expected: readonly Point[]) => actual.map((p, i) => error(p, expected[i]));

const known = [[154, 23], [302, 91], [157, 172], [34, 94], [296, 167], [167, 248], [28, 161]]
  .map(([x, y]) => ({ x, y }));
const inside = (ring: readonly number[], x: number, y: number) => ring.every((index, i) => {
  const a = known[index], b = known[ring[(i + 1) % ring.length]];
  return (b.x - a.x) * (y - a.y) >= (b.y - a.y) * (x - a.x);
});

function asymmetricSlab(material = true, artifacts = false): ProjectionImage {
  const width = 348, height = 310;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = .5; y < height; y++) {
    for (let x = .5; x < width; x++) {
      const i = 4 * (Math.floor(y) * width + Math.floor(x));
      if (inside([0, 1, 4, 5, 6, 3], x, y)) {
        const grit = (Math.floor(x) * 157 + Math.floor(y) * 67) % 17 - 8;
        const rgb = !material ? [91, 108, 78] : inside([0, 1, 2, 3], x, y) ? [81, 132, 71] :
          x < known[2].x ? [142, 108, 77] : [100, 72, 49];
        rgba.set([...rgb.map(v => v + grit), 255], i);
      } else if (artifacts) {
        if (x + y < 15 || (x > 331 && y > 282)) rgba.set([81, 132, 71, 255], i);
        else if (inside([0, 1, 4, 5, 6, 3], x, y - 10)) rgba.set([20, 20, 20, 66], i);
        // A connected chip crossing the upper-left silhouette, not a landmark.
        else if (x > 67 && x < 82 && y > 60 && y < 79) rgba.set([81, 132, 71, 255], i);
      }
    }
  }
  return { width, height, rgba };
}

function paintedCube(mode: 'decorated' | 'ambiguous' | 'unpainted', depth = 2.5) {
  const stamp = referenceAt(depth);
  const image = rasterize(stamp.scene, stamp.frame);
  const mesh = createLandmarkMesh(stamp, image)!;
  const [back, right, front, left] = mesh.initial;
  const lip = (x: number) => {
    const side = x < front.x ? left : right;
    return front.y + (side.y - front.y) * (x - front.x) / (side.x - front.x);
  };
  for (let y = .5; y < image.height; y++) for (let x = .5; x < image.width; x++) {
    const i = 4 * (Math.floor(y) * image.width + Math.floor(x));
    if (image.rgba[i + 3] < 128) {
      if (mode === 'decorated' && x > left.x + 98 && x < left.x + 111) {
        const rimY = left.y + (back.y - left.y) * (x - left.x) / (back.x - left.x);
        if (rimY - y >= 0 && rimY - y < 15) image.rgba.set([99, 125, 68, 255], i);
      }
      continue;
    }
    const d = y - lip(x);
    const taper = 1 - Math.abs(x - front.x) / (right.x - front.x);
    if (mode === 'decorated') {
      // Interior soil, flowers and stones plus a strong, continuous stripe down on the walls.
      const soil = ((x - 440) / 113) ** 2 + ((y - 348) / 37) ** 2 < 1;
      const flower = Math.hypot(x - 580, y - 360) < 14 || Math.hypot(x - 625, y - 457) < 8;
      const stone = Math.hypot(x - 535, y - 480) < 22;
      const color = d < 0 ? flower ? [244, 211, 206] : stone ? [125, 125, 131]
        : soil ? [139, 94, 55] : [104, 132, 72]
        : d < 54 * taper + 22 ? [119, 92, 63] : [64, 43, 29];
      image.rgba.set(color, i);
    } else {
      const tone = mode === 'unpainted' ? 100 : d < -35 * taper ? 210 : d > 35 * taper ? 60 : 135;
      image.rgba.fill(tone, i, i + 3);
    }
  }
  return { image, mesh };
}

/** Decode the checked-in 8-bit RGBA fixtures without a browser, external tool or added dependency. */
function projectArtwork(path: string): ProjectionImage {
  const png = readFileSync(new URL('../src/' + path, import.meta.url));
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  expect([...png.subarray(24, 29)]).toEqual([8, 6, 0, 0, 0]);
  const chunks: Buffer[] = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  const encoded = inflateSync(Buffer.concat(chunks));
  const stride = width * 4, rgba = new Uint8ClampedArray(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = encoded[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const a = x >= 4 ? rgba[i - 4] : 0, b = y ? rgba[i - stride] : 0, c = x >= 4 && y ? rgba[i - stride - 4] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      const predictor = [0, a, b, (a + b) >>> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      if (predictor === undefined) throw new Error('Unsupported PNG row filter.');
      rgba[i] = (encoded[y * (stride + 1) + x + 1] + predictor) & 255;
    }
  }
  return { width, height, rgba };
}

describe('Geometry Lab visual landmark detection', () => {
  it('finds the decorated cube front rather than a stronger stripe on the walls', () => {
    const { image, mesh } = paintedCube('decorated');
    const result = detectLandmarks(image, mesh);
    expect(result.review).toEqual([]);
    expect(result.evidence?.cubeFront?.status).toBe('supported');
    expect(Math.max(...errors(result.points!, mesh.initial))).toBeLessThan(9);
  });

  it('does not use the silhouette prior as a substitute for missing or ambiguous face evidence', () => {
    for (const mode of ['unpainted', 'ambiguous'] as const) {
      const { image, mesh } = paintedCube(mode);
      const result = detectLandmarks(image, mesh);
      expect(result.points).toBeUndefined();
      expect(result.review).toEqual(['top-front']);
      expect(result.evidence?.cubeFront?.status).toBe(mode === 'unpainted' ? 'unsupported' : 'ambiguous');
    }
  });

  it('flags a shallow slab supplied against a full cube reference instead of forcing the cube projection', () => {
    const { image } = paintedCube('decorated', .75);
    const mesh = createLandmarkMesh(referenceAt(2.5), image)!;
    const result = detectLandmarks(image, mesh);
    expect(result.review).not.toEqual([]);
    expect(result.evidence?.cubeFront?.status).toBe('incompatible-outline');
  });

  it.each(['pale-sand', 'golden-sand', 'mossy-bedrock'])('keeps bundled %s ready with foreshortened walls', name => {
    const image = projectArtwork(`geometry-lab/island-artwork/${name}.png`);
    const { metadata } = processArtwork(image, makeReferenceGeometry('square', 2.5));
    expect(metadata.detection.evidence?.cubeFront?.status).toBe('supported');
    expect(metadata.validation).toMatchObject({ valid: true, requiresReview: false });
    expect(metadata.validation.metrics!.alphaCoverage).toBeGreaterThan(.98);
  });

  it('uses the canonical rendered silhouette and face transitions, including shallow walls', () => {
    for (const depth of [.25, .75, 1.5]) {
      const stamp = referenceAt(depth);
      const image = rasterize(stamp.scene, stamp.frame);
      const mesh = createLandmarkMesh(stamp, image)!;
      const result = detectLandmarks(image, mesh);
      expect(result.review).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.points).toHaveLength(7);
      expect(Math.max(...errors(result.points!, mesh.initial))).toBeLessThan(3);
    }
  });

  it('fits asymmetric incident edges rather than bounding-box corners, ignoring specks, shadow and a chip', () => {
    const image = asymmetricSlab(true, true), mesh = meshFor(image);
    const result = detectLandmarks(image, mesh);
    expect(result.points).toHaveLength(7);
    expect(isValidLandmarkMapping(mesh, result.points!)).toBe(true);
    expect(Math.max(...errors(result.points!, known))).toBeLessThan(4);
    expect(detectLandmarks(image, mesh)).toEqual(result);
  });

  it('locally improves biased estimates without mutating them or jumping from a remote valid guess', () => {
    const image = asymmetricSlab(true, true), mesh = meshFor(image);
    const estimates = known.map(({ x, y }, i) => Object.freeze({ x: x + (i % 2 ? 8 : -7), y: y + 6 }));
    const before = errors(estimates, known).reduce((a, b) => a + b);
    const refined = refineLandmarks(image, mesh, Object.freeze(estimates));
    expect(refined.points).toHaveLength(7);
    expect(refined.evidence?.structuralFront).toBeUndefined();
    expect(errors(refined.points!, known).reduce((a, b) => a + b)).toBeLessThan(before * .25);
    expect(refineLandmarks(image, mesh, estimates)).toEqual(refined);
    const remote = known.map(({ x, y }) => ({ x: x + 33, y: y + 33 }));
    expect(isValidLandmarkMapping(mesh, remote)).toBe(true);
    expect(refineLandmarks(image, mesh, remote).points).toBeUndefined();
    expect(refineLandmarks(image, mesh, []).points).toBeUndefined();
  });

  it('refines short walls whose endpoints are locally displaced in opposite directions', () => {
    const stamp = referenceAt(.5);
    const image = rasterize(stamp.scene, stamp.frame);
    const mesh = createLandmarkMesh(stamp, image)!;
    const estimates = mesh.initial.map(({ x, y }, i) => ({ x: x + (i % 2 ? 20 : -20), y: y + (i % 3 ? 20 : -20) }));
    const refined = refineLandmarks(image, mesh, estimates);
    expect(refined.points).toHaveLength(7);
    expect(Math.max(...errors(refined.points!, mesh.initial))).toBeLessThan(4);
  });

  it('abstains when alpha structure or a shared front material split is absent', () => {
    const flat = asymmetricSlab(false), mesh = meshFor(flat);
    const result = detectLandmarks(flat, mesh);
    expect(result.points).toBeUndefined();
    expect(result.review).toEqual(['top-front']);
    expect(result.warnings[0]).toMatch(/material transition/);
    expect(result.evidence?.structuralFront).toEqual({ status: 'unavailable', reason: 'no-initial-detection' });
    expect(refineLandmarks(flat, mesh, known).points).toBeUndefined();
    const blank = { ...flat, rgba: new Uint8ClampedArray(flat.rgba.length) };
    const opaque = { ...flat, rgba: new Uint8ClampedArray(flat.rgba.length).fill(255) };
    const rect = { ...blank, rgba: blank.rgba.slice() };
    for (let y = 30; y < 270; y++) rect.rgba.fill(255, (y * flat.width + 30) * 4, (y * flat.width + 315) * 4);
    for (const unsupported of [blank, opaque, rect, { ...flat, rgba: flat.rgba.slice(1) }]) {
      expect(detectLandmarks(unsupported, mesh).points).toBeUndefined();
      expect(detectLandmarks(unsupported, mesh).warnings.length).toBeGreaterThan(0);
    }
  });

  it('abstains rather than choosing between two equally supported front lips', () => {
    const image = asymmetricSlab(false);
    for (let y = .5; y < image.height; y++) {
      for (let x = .5; x < image.width; x++) {
        const i = 4 * (Math.floor(y) * image.width + Math.floor(x));
        if (!image.rgba[i + 3]) continue;
        const front = known[2], outer = x < front.x ? known[3] : known[1];
        const lip = front.y + (outer.y - front.y) * (x - front.x) / (outer.x - front.x);
        const value = y < lip - 20 ? 210 : y < lip + 13 ? 135 : 60;
        image.rgba.fill(value, i, i + 3);
      }
    }
    const result = detectLandmarks(image, meshFor(image));
    expect(result.points).toBeUndefined();
    expect(result.review).toEqual(['top-front']);
    expect(result.warnings[0]).toMatch(/more than one material transition/i);
  });

  it.each([
    ['grass/grass-01.png', 260, 282],
    ['forest-terrain/forest-01.png', 264, 294],
  ] as const)('finds a reviewable mapping on checked-in artwork %s', (path, minLipY, maxLipY) => {
    const image = projectArtwork(`world-art-lab/${path}`), mesh = meshFor(image);
    const result = detectLandmarks(image, mesh);
    expect(result.points).toHaveLength(7);
    const points = result.points!;
    expect(isValidLandmarkMapping(mesh, points)).toBe(true);
    expect(result.review).toContain('top-left');
    expect(result.review).toContain('top-right');
    expect(result.evidence?.structuralFront).toMatchObject({ status: 'retained', initial: points[2], refined: points[2] });
    const lip = points[2], base = points[5];
    expect(lip.x).toBeGreaterThan(218);
    expect(lip.x).toBeLessThan(266);
    expect(lip.y).toBeGreaterThan(minLipY);
    expect(lip.y).toBeLessThan(maxLipY);
    expect(base.y).toBeGreaterThan(340);
    expect(base.y - lip.y).toBeGreaterThan(50);
    const sourceEstimates = points.map(({ x, y }, i) => ({ x: x + (i % 2 ? 7 : -7), y: y + (i % 3 ? 5 : -5) }));
    const refined = refineLandmarks(image, mesh, sourceEstimates);
    expect(refined.points).toHaveLength(7);
    expect(errors(refined.points!, points).reduce((a, b) => a + b)).toBeLessThan(16);
  });
});

describe('Geometry Lab structural front refinement', () => {
  const width = 450, height = 420, sx = 1.6, sy = 2;
  const source = (x: number, y: number) => ({ x: x * sx, y: y * sy });
  const work = [[225, 30], [390, 143], [225, 258], [60, 145], [390, 263], [225, 378], [60, 265]];
  const points = Object.freeze(work.map(([x, y]) => Object.freeze(source(x, y))));
  const mesh = createLandmarkMesh(reference, { width: width * sx, height: height * sy })!;
  const frontY = (x: number, atCenter: number) => {
    const [outerX, outerY] = x < 225 ? work[3] : work[1];
    return outerY + (atCenter - outerY) * (x - outerX) / (225 - outerX);
  };
  const grayscale = (f: (x: number, y: number) => number) => ({
    sx, sy, color(x: number, y: number) {
      const tone = f(x, y);
      return [tone, tone, tone] as const;
    },
  });

  it('runs automatically after the material fit without clearing a silhouette review', () => {
    const rgba = new Uint8ClampedArray(width * height * 4);
    const rim = [0, 1, 4, 5, 6, 3];
    for (let y = .5; y < height; y++) for (let x = .5; x < width; x++) {
      if (!rim.every((id, i) => {
        const [ax, ay] = work[id], [bx, by] = work[rim[(i + 1) % rim.length]];
        return (bx - ax) * (y - ay) >= (by - ay) * (x - ax);
      })) continue;
      // Interrupt part of the back-left alpha edge without breaking the slab silhouette.
      if (x >= 92 && x < 120 && y < 159 - (x - 60) * 115 / 165) continue;
      const progress = 1 - Math.abs(x - 225) / 165, lip = frontY(x, 258);
      const tone = y < lip - 13 * progress ? [195, 195, 195] : y < lip ? [150, 150, 150] : [210, 138, 90];
      const grit = (Math.floor(x) * 157 + Math.floor(y) * 67) % 11 - 5;
      rgba.set([...tone.map(value => value + grit), 255], 4 * (Math.floor(y) * width + Math.floor(x)));
    }
    const image = { width, height, rgba };
    const mapping = meshFor(image);
    const result = detectLandmarks(image, mapping);
    const front = result.evidence?.structuralFront;
    expect(front).toMatchObject({ status: 'refined', refined: result.points![2] });
    expect(result.points![2].y).toBeLessThan(249);
    expect(isValidLandmarkMapping(mapping, result.points!)).toBe(true);
    expect(result.review).toEqual(['top-back', 'top-left']);
    expect(result.warnings[0]).toMatch(/Check the marked landmarks/);
  });

  it.each([243, 273])('intersects two grayscale structural lines at %d, preserving the other six estimates', target => {
    const shape = grayscale((x, y) => (y < frontY(x, target) ? 185 : 80) + 6 * Math.sin(x * 5 + y * 3));
    const result = refineStructuralFront(shape, mesh, points);
    expect(result.evidence).toMatchObject({ status: 'refined', initial: source(225, 258), refined: result.points[2] });
    expect(error(result.points[2], source(225, target))).toBeLessThan(5);
    expect(result.evidence.fit!.left.support).toBeGreaterThan(.8);
    expect(result.evidence.fit!.right.support).toBeGreaterThan(.8);
    expect(isValidLandmarkMapping(mesh, result.points)).toBe(true);
    expect(points[2]).toEqual(source(225, 258));
    for (const [i, point] of points.entries()) if (i !== 2) expect(result.points[i]).toBe(point);
    expect(refineStructuralFront(shape, mesh, points)).toEqual(result);
  });

  it('can fit a color transition without a luminance step', () => {
    const shape = { sx, sy, color: (x: number, y: number) =>
      y < frontY(x, 243) ? [180, 90, 90] as const : [30, 135, 90] as const };
    const result = refineStructuralFront(shape, mesh, points);
    expect(result.evidence.status).toBe('refined');
    expect(error(result.points[2], source(225, 243))).toBeLessThan(5);
  });

  it('keeps the initial estimate with flat or unilateral evidence', () => {
    for (const shape of [
      grayscale(() => 110),
      grayscale((x, y) => x < 225 && y < frontY(x, 243) ? 195 : 75),
    ]) {
      const result = refineStructuralFront(shape, mesh, points);
      expect(result.points).toBe(points);
      expect(result.evidence).toMatchObject({ status: 'retained', reason: 'insufficient-bilateral-support',
        initial: points[2], refined: points[2] });
    }
  });

  it('refuses to choose between two equally strong parallel bands', () => {
    const shape = grayscale((x, y) => y < frontY(x, 258) - 10 ? 210 : y < frontY(x, 258) + 10 ? 135 : 60);
    const result = refineStructuralFront(shape, mesh, points);
    expect(result.points).toBe(points);
    expect(result.evidence).toMatchObject({ status: 'retained', reason: 'competing-lines' });
    expect(result.evidence.fit!.competingScore).toBeGreaterThan(result.evidence.fit!.score * .93);
  });

  it('retains the initial mesh if the fitted intersection would fold a triangle', () => {
    const narrowWall = points.map((point, i) => i === 4 ? source(230, 263) : point);
    expect(isValidLandmarkMapping(mesh, narrowWall)).toBe(true);
    const shape = grayscale((x, y) => y < frontY(x, 273) ? 185 : 80);
    const result = refineStructuralFront(shape, mesh, narrowWall);
    expect(result.points).toBe(narrowWall);
    expect(result.evidence).toMatchObject({ status: 'retained', reason: 'invalid-mapping' });
  });
});
