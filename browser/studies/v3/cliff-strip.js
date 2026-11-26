import { narrowBankCells } from './cliff-outline.js';

const key = p => p.join(':');
const span = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const area = (a, b, c) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
const pairKey = (a, b) => `${key(a)}/${key(b)}`;
const edgeKey = (a, b) => key(a) < key(b) ? pairKey(a, b) : pairKey(b, a);

export function stitchCliffStrip(grid, heights, faces, guides) {
  const narrow = narrowBankCells(grid, heights);
  const points = new Map(), stations = new Map(), panels = new Map();
  const node = p => {
    const id = key(p);
    if (!points.has(id)) points.set(id, { source: p, at: p, uses: [] });
    return points.get(id);
  };
  const station = (top, foot) => {
    const id = pairKey(top, foot);
    if (!stations.has(id)) stations.set(id, { top: node(top), foot: node(foot), in: 0 });
    return stations.get(id);
  };
  for (const face of faces) {
    const ring = face.points.map(node);
    if (face.perimeter || narrow[face.owner]) ring.forEach(v => { v.fixed = true; });
    if (!face.bank || face.perimeter) continue;
    const [a, b, c, d] = face.points;
    if (ring.length !== 4 || !(a[1] && b[1]) || c[1] || d[1]) {
      ring.forEach(v => { v.fixed = true; });
      continue;
    }
    const from = station(a, d), to = station(b, c);
    if (from.next) from.branch = true;
    from.next = to;
    to.in++;
    panels.set(face, [from, to]);
  }

  const seen = new Set(), loops = [];
  for (const start of stations.values()) {
    if (seen.has(start)) continue;
    const loop = [];
    let v = start;
    while (v && !seen.has(v) && !v.branch && v.in === 1) {
      seen.add(v);
      loop.push(v);
      v = v.next;
    }
    if (v !== start || loop.length < 6) continue;
    loops.push(loop);
  }

  const uses = new Map();
  for (const loop of loops) for (const v of loop) for (const p of [v.top, v.foot]) {
    uses.set(p, (uses.get(p) ?? 0) + 1);
  }
  const movable = [];
  for (const loop of loops) {
    if (loop.reduce((sum, v) => sum + span(v.top.source, v.next.top.source), 0) < 5) continue;
    loop.forEach((v, i) => {
      const before = loop[(i + loop.length - 1) % loop.length], after = v.next;
      if ([v.top, v.foot].some(p => p.fixed || uses.get(p) !== 1)) return;
      const turn = ['top', 'foot'].some(side => {
        const a = before[side].at, b = v[side].at, c = after[side].at;
        const dot = (a[0] - b[0]) * (c[0] - b[0]) + (a[2] - b[2]) * (c[2] - b[2]);
        return dot > -0.15 * span(a, b) * span(c, b);
      });
      if (!turn) movable.push({ v, before, after });
    });
  }
  const active = new Set(movable.flatMap(({ v }) => [v.top, v.foot]));
  for (const { points } of faces) {
    const ring = points.map(node);
    for (let i = 1; i < ring.length - 1; i++) {
      const tri = [ring[0], ring[i], ring[i + 1]];
      const min = Math.max(0, area(...tri.map(v => v.at)) * 0.3);
      for (const v of tri) if (active.has(v)) v.uses.push({ tri, min });
    }
  }

  for (let pass = 0; pass < 5; pass++) for (const { v, before, after } of movable) {
    const band = ['top', 'foot'].map(side => {
      const a = before[side].at, b = v[side].at, c = after[side].at;
      return { p: v[side], a, b, c, balance: (span(b, c) - span(a, b)) * 0.5 };
    });
    const phase = (band[0].balance + band[1].balance) * 0.5;
    for (const strength of [0.55, 0.3, 0.15]) {
      for (const { p, a, b, c, balance } of band) {
        const offset = (phase * 0.65 + balance * 0.35) * strength;
        const t = Math.min(0.35, Math.abs(offset) / Math.max(1e-8, span(a, c)));
        const dx = (c[0] - a[0]) * t * Math.sign(offset), dz = (c[2] - a[2]) * t * Math.sign(offset);
        p.at = [b[0] + dx, b[1], b[2] + dz];
      }
      if (band.every(({ p }) => span(p.source, p.at) <= 0.19 &&
        p.uses.every(({ tri, min }) => area(...tri.map(v => v.at)) >= min - 1e-10))) break;
      for (const { p, b } of band) p.at = b;
    }
  }

  const adjust = p => node(p).at;
  const rails = new Set(), joined = new Set(loops.flat());
  for (const loop of loops) for (const v of loop) {
    rails.add(edgeKey(v.top.source, v.next.top.source));
    rails.add(edgeKey(v.foot.source, v.next.foot.source));
  }
  return {
    faces: faces.map(face => {
      const panel = panels.get(face);
      if (panel && joined.has(panel[0])) {
        const [a, b] = panel;
        return { ...face, points: [a.top.at, b.top.at, b.foot.at, a.foot.at] };
      }
      return { ...face, points: face.points.map(adjust) };
    }),
    guides: guides.map(line => ({
      ...line, p: adjust(line.p), q: adjust(line.q), rail: rails.has(edgeKey(line.p, line.q)),
    })),
    strips: loops.map(loop => loop.map(v => [v.top.at, v.foot.at])),
  };
}
