import type { World } from '../../world-family/core/contracts';
import { coastDirections, footprintRegions } from './coast-footprint';

export type Strait = {
  origin: { x: number; y: number };
  axis: { x: number; y: number };
  length: number;
  bend: number;
};

export function straitSection(t: number, bend: number) {
  return {
    center: bend * Math.sin(Math.PI * t) * (0.25 + 0.75 * Math.cos(Math.PI * t)),
    halfWidth: 6.5 + 6 * (1 - t) ** 2 + 3.5 * t ** 3 + 2.5 * Math.sin(2 * Math.PI * t) ** 2,
  };
}

export function planCoastStrait({ cells, width, height, tileSize }: Pick<World, 'cells' | 'width' | 'height' | 'tileSize'>) {
  const land = (x: number, y: number) => x >= 0 && x < width && y >= 0 && y < height && Boolean(cells[y * width + x]);
  const indices = Array.from(cells.keys()).filter(i => cells[i]);
  // Only short crossings relative to the island's size can qualify as a neck.
  const maxSpan = Math.sqrt(indices.length) * 0.32;
  const shore = indices.map(i => ({ x: i % width + 0.5, y: Math.floor(i / width) + 0.5 }))
    .filter(p => coastDirections.some(d => !land(Math.floor(p.x + d.x), Math.floor(p.y + d.y))));
  const candidates: Strait[] = [];
  for (let i = 0; i < shore.length; i++) for (let j = i + 1; j < shore.length; j++) {
    const a = shore[i], b = shore[j], span = Math.hypot(b.x - a.x, b.y - a.y);
    if (span < 3 || span > maxSpan) continue;
    const axis = { x: (b.x - a.x) / span, y: (b.y - a.y) / span };
    const at = (u: number) => land(Math.floor(a.x + axis.x * u), Math.floor(a.y + axis.y * u));
    if (at(-1.75) || at(span + 1.75) || ![0.2, 0.4, 0.6, 0.8].every(t => at(span * t))) continue;
    const overrun = 3;
    const length = (span + 2 * overrun) * tileSize;
    candidates.push({
      origin: { x: (a.x - axis.x * overrun) * tileSize, y: (a.y - axis.y * overrun) * tileSize },
      axis, length, bend: Math.max(9, Math.min(20, length * 0.28)),
    });
  }
  // Favor an angled passage with room for a visible bend, not the shortest crosscut.
  candidates.sort((a, b) => b.length - a.length);
  for (const candidate of candidates) for (const direction of [1, -1]) {
    const strait = { ...candidate, bend: candidate.bend * direction };
    const { origin, axis, length, bend } = strait;
    const channelAt = (t: number) => {
      const { center } = straitSection(t, bend);
      return land(Math.floor((origin.x + length * t * axis.x - center * axis.y) / tileSize),
        Math.floor((origin.y + length * t * axis.y + center * axis.x) / tileSize));
    };
    if (channelAt(0) || channelAt(1)) continue;
    const cut = new Set<number>();
    for (const i of indices) {
      const x = (i % width + 0.5) * tileSize - origin.x, y = (Math.floor(i / width) + 0.5) * tileSize - origin.y;
      const t = (x * axis.x + y * axis.y) / length;
      if (t <= 0 || t >= 1) continue;
      const section = straitSection(t, bend);
      if (Math.abs(-x * axis.y + y * axis.x - section.center) < section.halfWidth) cut.add(i);
    }
    if (!cut.size || cut.size > indices.length * 0.12) continue;
    if (footprintRegions(width, [...cut], i => cut.has(i)).length !== 1) continue;
    const regions = footprintRegions(width, indices, i => Boolean(cells[i]) && !cut.has(i));
    if (regions.length === 2 && regions[1] >= indices.length * 0.12 && regions[1] <= regions[0] * 0.8) return strait;
  }
}

export const straitField = `
uniform vec4 straitFrame; // origin and direction in world space
uniform vec2 straitShape; // length and bend

float straitClearance(vec2 p) {
  vec2 rel = p-straitFrame.xy, axis = straitFrame.zw;
  float u = dot(rel,axis)/straitShape.x;
  if (u <= 0.0 || u >= 1.0) return 32.0;
  float center = straitShape.y*sin(3.14159265*u)*(0.25+0.75*cos(3.14159265*u));
  float across = dot(rel,vec2(-axis.y,axis.x))-center;
  float ripple = sin(6.28318531*u);
  float width = 6.5+6.0*(1.0-u)*(1.0-u)+3.5*u*u*u+2.5*ripple*ripple;
  return abs(across)-width;
}`;
