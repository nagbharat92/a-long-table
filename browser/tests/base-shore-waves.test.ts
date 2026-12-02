import { describe, expect, it } from 'vitest';
import { bakeShoreWaveField, SURF_LAUNCH_DISTANCE } from '../src/texture-study/lowlands/shore-wave-field';
import { createShoreGuides } from '../src/texture-study/lowlands/shore-guides';
import { defaultWaves, persistWaves, readWaves, wavesAnimating } from '../src/water-plane/wave-settings';
import { createBeachFrontage } from '../src/texture-study/lowlands/coast-beaches';

function coast(w: number, h: number, material: (x: number, y: number) => 0 | 1 | 2, grid = 1) {
  const outline = new Uint8Array(4 * w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const surface = material(x, y), i = 4 * (y * w + x);
    outline[i] = surface ? 255 : 0;
    outline[i + 1] = surface === 2 ? 255 : 0;
  }
  const guides = createShoreGuides(outline, w, h, grid, createBeachFrontage(outline, w, h, grid), 0.75);
  return {
    guides,
    bake(spacing: number) {
      const { paths, lines } = guides.launch(spacing);
      const field = bakeShoreWaveField(guides.shore, w * grid, h * grid, 902479, paths);
      return {
        paths, lines, field,
        sites(x: number, y: number) {
          const i = 4 * (y * field.width + x);
          return [field.first, field.second].flatMap(layer => {
            const [distance, inland, packed, gap] = layer.subarray(i, i + 4);
            const phase = Math.floor(packed), weight = 2 * (packed - phase);
            return weight > 0 ? [{ distance, inland, phase, weight, gap }] : [];
          });
        },
      };
    },
  };
}

describe('beach arc surf', () => {
  it('uses all eligible beach stretches, except rock and a tiny sandy fragment', () => {
    const { guides, bake } = coast(116, 56, (x, y) => {
      if (x >= 55 && x <= 58 && y >= 5 && y <= 8) return 2;
      if (x < 4 || x > 105 || y < 31 || y > 45) return 0;
      return y < 35 && ((x >= 9 && x <= 30) || (x >= 47 && x <= 70) || (x >= 86 && x <= 98)) ? 2 : 1;
    });
    const { paths, sites, field } = bake(18);
    expect(paths).toHaveLength(3);
    expect(new Set([20, 58, 92].map(x => sites(x, 30)[0].phase)).size).toBe(3);
    expect(sites(40, 30)).toEqual([]);
    expect(sites(57, 7)).toEqual([]);
    expect(guides.catches.some((value, i) => i % 2 !== 0 && value < 30.9)).toBe(false);
    expect(field.vertices.length).toBeGreaterThan(0);
    expect(field.vertices.length % 12).toBe(0);
  });

  it('maps the exact same catch and launch to the original profile at different spacings', () => {
    const { guides, bake } = coast(54, 46, (x, y) => {
      if (x < 4 || x > 49 || y < 28 || y > 43) return 0;
      return x >= 9 && x <= 44 && y <= 40 ? 2 : 1;
    });

    const catchLine = guides.catches.slice();
    for (const gap of [4, 12, 24]) {
      const { lines, sites } = bake(gap);
      const station = sites(25, 28 - gap)[0], catchSite = sites(25, 27)[0], inland = sites(25, 30)[0];
      expect(lines.length).toBeGreaterThan(20);
      expect(station.distance).toBeCloseTo(SURF_LAUNCH_DISTANCE * (gap - 0.5) / gap);
      expect(catchSite.distance).toBeCloseTo(SURF_LAUNCH_DISTANCE * 0.5 / gap);
      expect(catchSite.gap).toBeCloseTo(gap);
      expect(inland.distance).toBeCloseTo(-2.5);
      expect(inland.phase).toBe(catchSite.phase);
      expect(guides.catches).toEqual(catchLine);
    }
  });

  it('lets the launch-to-catch pairing steer the crest diagonally instead of following the nearest shore normal', () => {
    const stations = [10, 20].map(x => ({ x, y: 20, launchX: x + 8, launchY: 10, inland: 5, support: 1 }));
    const field = bakeShoreWaveField({ onLand: (_, y) => y >= 20, edges: [] }, 40, 34, 902479, [{ closed: false, stations }]);
    const at = (x: number, y: number, channel: number) => field.first[4 * (y * 40 + x) + channel];
    expect(at(21, 10, 0)).toBeCloseTo(SURF_LAUNCH_DISTANCE * 0.95);
    expect(at(11, 10, 2)).toBe(0);
    expect(at(13, 19, 2)).toBeGreaterThan(0);
    expect(at(23, 19, 2)).toBe(0);
    expect(at(13, 21, 0)).toBeLessThan(0);
  });

  it('shares one blue approach and phase across close sand pockets, without washing across the rocky gap', () => {
    const { guides, bake } = coast(66, 52, (x, y) => {
      if (x < 5 || x > 60 || y < 25 || y > 44) return 0;
      return y <= 37 && (x >= 10 && x <= 25 || x >= 30 && x <= 53) ? 2 : 1;
    });
    const { paths, sites } = bake(16);
    expect(paths).toHaveLength(1);
    expect(sites(19, 21)[0].phase).toBe(sites(40, 21)[0].phase);
    expect(sites(27, 21)[0].phase).toBe(sites(19, 21)[0].phase);
    expect(sites(27, 27)).toEqual([]);
    const segments = Array.from({ length: guides.catches.length / 4 }, (_, i) => guides.catches.subarray(4 * i, 4 * (i + 1)));
    expect(segments.some(([a, , b]) => Math.min(a, b) < 27 && Math.max(a, b) > 27)).toBe(false);
  });

  it('keeps the approach across an unrelated rock while clipping only the visible surface at land', () => {
    const sample = (rock: boolean) => coast(62, 54, (x, y) => {
      if (rock && x >= 28 && x <= 33 && y >= 15 && y <= 18) return 1;
      if (x < 5 || x > 56 || y < 30 || y > 47) return 0;
      return x >= 10 && x <= 51 && y <= 43 ? 2 : 1;
    }).bake(24);
    const open = sample(false), blocked = sample(true);
    expect(open.lines).toEqual(blocked.lines);
    expect(blocked.sites(30, 16)).toEqual([]);
    expect(blocked.sites(30, 12)[0]).toEqual(open.sites(30, 12)[0]);
    expect(blocked.sites(30, 20)[0]).toEqual(open.sites(30, 20)[0]);
    expect(blocked.field.rock[2 * (14 * 62 + 30) + 1]).toBe(255);
  });

  it('retains both directional approaches where different beaches share water', () => {
    const { bake } = coast(60, 53, (x, y) => {
      if (x < 5 || x > 54 || !((y >= 7 && y <= 18) || (y >= 30 && y <= 42))) return 0;
      return x >= 9 && x <= 50 && y >= 14 && y <= 36 ? 2 : 1;
    });
    const { paths, sites } = bake(16);
    expect(paths).toHaveLength(2);
    const lower = sites(30, 22), upper = sites(30, 27);
    expect(lower).toHaveLength(2);
    expect(upper).toHaveLength(2);
    expect(new Set(lower.map(site => site.phase)).size).toBe(2);
    for (const [site, arriving] of lower.map(site => [site, upper.find(other => other.phase === site.phase)!] as const)) {
      expect(Math.abs(arriving.distance - site.distance)).toBeGreaterThan(4);
    }
    expect(Math.sign(lower[0].distance - lower[1].distance)).not.toBe(
      Math.sign(upper.find(site => site.phase === lower[0].phase)!.distance - upper.find(site => site.phase === lower[1].phase)!.distance),
    );
    expect(sites(30, 16)).toHaveLength(1);
    expect(sites(30, 16)[0].distance).toBeLessThan(0);
  });

  it('keeps the inward extension inside the local painted sand', () => {
    const { bake } = coast(62, 50, (x, y) => {
      if (x < 5 || x > 56 || y < 24 || y > 42) return 0;
      return x >= 8 && x <= 53 && y <= (x < 29 ? 27 : 36) ? 2 : 1;
    });
    const { sites } = bake(18);
    const narrow = sites(17, 24)[0], wide = sites(42, 24)[0];
    expect(narrow.inland).toBeGreaterThan(0);
    expect(wide.inland - narrow.inland).toBeGreaterThan(3);
    expect(sites(17, 29)).toEqual([]);
    expect(sites(42, 29)[0].distance).toBeLessThan(0);
  });

  it('does not self-cross in a tight U-shaped cove at any spacing', () => {
    const { guides } = coast(52, 48, (x, y) => {
      if (x < 5 || x > 46 || y < 10 || y > 42) return 0;
      const rim = 10 + Math.round(20 * Math.max(0, 1 - ((x - 26) / 18) ** 2));
      return y < rim ? 0 : y < rim + 8 ? 2 : 1;
    });
    expect(guides.count).toBe(1);
    for (const spacing of [2, 18, 32]) {
      const { lines } = guides.launch(spacing);
      expect(lines.length).toBeGreaterThan(60);
      for (let i = 0; i < lines.length; i += 4) {
        const [x, y, u, v] = lines.subarray(i, i + 4), dx = u - x, dy = v - y;
        for (let j = 0; j < i; j += 4) {
          const [px, py, qx, qy] = lines.subarray(j, j + 4), bx = qx - px, by = qy - py;
          const det = dx * by - dy * bx;
          if (Math.abs(det) < 1e-6) continue;
          const a = ((px - x) * by - (py - y) * bx) / det;
          const b = ((px - x) * dy - (py - y) * dx) / det;
          expect(a > 1e-4 && a < 1 - 1e-4 && b > 1e-4 && b < 1 - 1e-4).toBe(false);
        }
      }
    }
  });
});

describe('wave settings', () => {
  it('shares wave settings without altering water, cloud or fog preferences', () => {
    const query = new URLSearchParams('waterPlaneHeight=3&seaFog=off&cloudMotion=still&waves=0&waveMotion=animated&waveSpeed=125&waveReach=4.5&waveFoam=60&waveWet=30&waveArcs=1&arcSpacing=10.5');
    const settings = readWaves(query);
    expect(settings).toEqual({ show: false, motion: 'animated', speed: 125, reach: 4.5, foam: 60, wet: 30, guides: true, spacing: 10.5 });
    const roundTrip = new URLSearchParams('waterPlaneHeight=3&seaFog=off&cloudMotion=still');
    persistWaves(roundTrip, settings);
    expect(readWaves(roundTrip)).toEqual(settings);
    persistWaves(roundTrip, defaultWaves);
    expect(roundTrip.toString()).toBe('waterPlaneHeight=3&seaFog=off&cloudMotion=still');
    expect(wavesAnimating(defaultWaves, true)).toBe(false);
    expect(wavesAnimating(defaultWaves, false)).toBe(true);
    expect(wavesAnimating(settings, true)).toBe(true);
  });

  it.each(['waves=3', 'waveMotion=auto', 'waveReach=-1', 'waveReach=4.3', 'waveSpeed=151',
    'waveSpeed=120&waveSpeed=125', 'waveFoam=Infinity', 'waveWet=101', 'waveArcs=true', 'waveArcs=1&waveArcs=0',
    'arcSpacing=1.5', 'arcSpacing=32.5', 'arcSpacing=16.3'])('rejects invalid %s', value => {
    expect(() => readWaves(new URLSearchParams(value))).toThrow();
  });
});
