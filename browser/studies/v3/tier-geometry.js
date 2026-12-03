import { maxBevelSegments, rimProfile } from './rim-bevel.js';

const mix = (a, b, t) => a + (b - a) * t;
const toward = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
const at = ([x, z], y) => [x, y, z];
const area = (a, b, c) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const pointKey = p => p.join(':');
// Match the sliders' hundredths so nearly coincident rows cannot collapse
// after converting to Float32 GPU positions.
const width = value => Math.max(0, Math.min(50, Math.round(value * 100) || 0)) / 50;
const ordered = values => [...new Set(values)].sort((a, b) => a - b);
const level = y => Math.round(y * 1e9) / 1e9;
const distinctRing = ring => ring.filter((p, i) => !same(p, ring[(i + 1) % ring.length]));

function template(low, high, amount) {
  const drop = high - low;
  const foot = 0.25 + 0.025 * drop, crest = 0.12 + 0.024 * drop;
  const flatFoot = mix(foot, 0.46, amount), flatCrest = mix(crest, 0.46, amount);
  const wallFoot = foot - amount * 0.025, wallCrest = crest - amount * 0.025;
  const depth = 0.19 * amount;
  // Use the same three authored bevel spans as the binary rim. The cut-ray
  // anchor between the two rims leaves room to join banks with different drops.
  const knots = amount
    ? [...rimProfile([-flatFoot, 0, 0], [-wallFoot, depth, 0], maxBevelSegments), [0, 0.65, 0],
      ...rimProfile([flatCrest, 1, 0], [wallCrest, 1 - depth, 0], maxBevelSegments).reverse()]
    : [[-foot, 0], [0, 0.65], [crest, 1]];
  return knots.map(([x, t]) => [level(low + drop * t), x]);
}

function profile(knots, seam, foot, crest, perimeter = false) {
  const low = knots[0][0], high = knots.at(-1)[0];
  const yValues = knots.map(([y]) => y);
  const points = new Map();
  if (perimeter) {
    points.set(low, at(foot, low));
    points.set(high, at(crest, high));
  }
  const point = y => {
    if (!points.has(y)) {
      const i = knots.findIndex(([end]) => y <= end);
      const [end, x] = knots[i];
      const [start, prev] = knots[Math.max(0, i - 1)];
      const u = y === end ? x : mix(prev, x, (y - start) / (end - start));
      const scale = perimeter ? u < 0 ? -knots[0][1] : knots.at(-1)[1] : 1;
      points.set(y, at(toward(seam, u < 0 ? foot : crest, Math.abs(u) / scale), y));
    }
    return points.get(y);
  };
  const seamY = knots.find(([, offset]) => offset === 0)[0];
  return { low, high, yValues, point, seamY, schedule: yValues };
}

// Each corner is cut along its incident rays. A hinge beyond each cut chord
// gives the junction room for distinct contour bands rather than a pinched fan.
function cornerLayout(grid, transitions, smooth) {
  const rays = grid.vertices.map(() => []);
  const border = grid.vertices.map(() => []);
  for (const edge of grid.edges) for (const [v, w] of [[edge.a, edge.b], [edge.b, edge.a]]) {
    if (transitions.has(edge)) rays[v].push(w);
    if (edge.right < 0) border[v].push(w);
  }
  const vertices = grid.vertices.map((p, v) => {
    const [a, b] = rays[v];
    if (!smooth || border[v].length || rays[v].length !== 2) return p;
    return toward(p, toward(grid.vertices[a], grid.vertices[b], 0.5), 0.24);
  });
  const cuts = vertices.map(() => new Map());
  const packs = vertices.map(() => []);
  const reach = smooth ? 0.4 : 0.32;
  function cut(v, w) {
    if (!rays[v].length) return vertices[v];
    if (!cuts[v].has(w)) cuts[v].set(w, toward(vertices[v], vertices[w], reach));
    return cuts[v].get(w);
  }
  grid.cells.forEach(({ corners, edges }, id) => corners.forEach((v, i) => {
    if (!rays[v].length) return;
    const j = (i + corners.length - 1) % corners.length;
    const prev = corners[j], next = corners[(i + 1) % corners.length];
    const hinge = toward(vertices[v], toward(cut(v, prev), cut(v, next), 0.5), 1.48);
    packs[v].push({ id, prev, next, hinge, before: edges[j], after: edges[i] });
  }));
  return { vertices, border, packs, cut };
}

function balanceRails(positions, lines, guideEdges, movable, guidePoints) {
  const nodes = new Map(), pending = [];
  function node(p) {
    const key = pointKey(p);
    if (!nodes.has(key)) nodes.set(key, { original: p, at: p, next: new Set(), faces: [] });
    return nodes.get(key);
  }
  for (const [a, b] of guideEdges) {
    const p = node(a), q = node(b);
    p.next.add(q);
    q.next.add(p);
  }
  const active = new Set([...movable].map(p => nodes.get(pointKey(p))).filter(p => p?.next.size === 2));
  if (!active.size) return;
  for (let i = 0; i < positions.length; i += 9) {
    const points = [0, 3, 6].map(j => positions.slice(i + j, i + j + 3));
    const face = points.map(p => nodes.get(pointKey(p)) ?? { at: p });
    if (!face.some(p => active.has(p))) continue;
    const max = area(...points) * 0.22;
    for (const p of face) if (active.has(p)) p.faces.push({ face, max });
    pending.push([i, face]);
  }
  for (let pass = 0; pass < 14; pass++) {
    const targets = [...active].map(p => {
      const [a, b] = [...p.next].map(q => q.at);
      const distance = q => Math.hypot(q[0] - p.at[0], q[2] - p.at[2]);
      const t = distance(a) / (distance(a) + distance(b) || 1);
      return [p, [mix(a[0], b[0], t), p.at[1], mix(a[2], b[2], t)]];
    });
    for (const [p, target] of targets) {
      const old = p.at;
      for (const t of [0.65, 0.32, 0.16]) {
        p.at = old.map((v, i) => mix(v, target[i], t));
        if (Math.hypot(p.at[0] - p.original[0], p.at[2] - p.original[2]) <= 0.26 &&
          p.faces.every(({ face, max }) => area(...face.map(q => q.at)) <= max)) break;
        p.at = old;
      }
    }
  }
  for (const [i, face] of pending) face.forEach(({ at }, j) => {
    positions[i + j * 3] = at[0];
    positions[i + j * 3 + 2] = at[2];
  });
  for (let i = 0; i < lines.length; i += 3) {
    const p = nodes.get(pointKey(guidePoints[i / 3]));
    if (!p) continue;
    lines[i] = p.at[0];
    lines[i + 2] = p.at[2];
  }
}

export function tierSurface(grid, heights, { halfBevel = 0, fullBevel = 0, smooth = false } = {}) {
  const positions = [], owners = [], tops = [], shade = [], banks = [];
  const slopes = [], lines = [], lineOwners = [];
  const bankPanels = [];
  const transitions = new Map();
  const half = width(halfBevel), full = width(fullBevel);
  for (const edge of grid.edges) {
    const { a, b, left, right } = edge;
    if (right < 0 || heights[left] === heights[right]) continue;
    const low = heights[left] < heights[right] ? left : right, high = low === left ? right : left;
    slopes.push({ a, b, high, low });
    const amount = heights[high] - heights[low] === 0.5 ? half : full;
    transitions.set(edge, { low, high, knots: template(heights[low], heights[high], amount), ends: new Map() });
  }
  const { vertices, border, packs, cut } = cornerLayout(grid, transitions, smooth);

  function triangle(a, b, c, owner, bank) {
    if (area(a, b, c) > 0) [b, c] = [c, b];
    positions.push(...a, ...b, ...c);
    owners.push(owner);
    banks.push(bank);
    tops.push(!bank && a[1] > 0);
    shade.push(1);
  }
  function face(polygon, owner, bank, hub) {
    const ring = distinctRing(polygon);
    if (ring.length < 3) return;
    if (!hub && ring.length === 3) {
      triangle(...ring, owner, bank);
    } else if (!hub && ring.length === 4) {
      const [a, b, c, d] = ring;
      const p = area(a, b, c), q = area(a, c, d);
      if (p * q > 0 && Math.min(Math.abs(p), Math.abs(q)) > 1e-13) {
        triangle(a, b, c, owner, bank);
        triangle(a, c, d, owner, bank);
      } else {
        triangle(a, b, d, owner, bank);
        triangle(b, c, d, owner, bank);
      }
    } else {
      // Collinear subdivisions on panel ends must remain explicit edges.
      const center = hub ?? ring[0].map((_, axis) => ring.reduce((sum, p) => sum + p[axis], 0) / ring.length);
      ring.forEach((p, i) => triangle(center, p, ring[(i + 1) % ring.length], owner, bank));
    }
  }
  const seenGuides = new Set(), rails = [], movable = new Set(), guidePoints = [];
  function guide(p, q, left, right = -1, rail = false) {
    if (same(p, q)) return;
    if (rail) rails.push([p, q]);
    const key = [pointKey(p), pointKey(q)].sort().join('/');
    if (seenGuides.has(key)) return;
    seenGuides.add(key);
    lines.push(p[0], p[1] + 0.018, p[2], q[0], q[1] + 0.018, q[2]);
    guidePoints.push(p, q);
    lineOwners.push([left, right]);
  }
  for (const [edge, bank] of transitions) for (const [v, w] of [[edge.a, edge.b], [edge.b, edge.a]]) {
    const hinge = id => packs[v].find(pack => pack.id === id).hinge;
    bank.ends.set(v, profile(bank.knots, cut(v, w), hinge(bank.low), hinge(bank.high)));
  }
  function flat(id, v, w, edge) {
    const end = transitions.get(edge)?.ends.get(v);
    return end ? end.point(heights[id]) : at(cut(v, w), heights[id]);
  }

  for (let v = 0; v < packs.length; v++) {
    const around = packs[v];
    if (!around.length) continue;
    const active = [...new Set(around.flatMap(({ before, after }) => [before, after]))]
      .filter(edge => transitions.has(edge)).map(edge => {
        const bank = transitions.get(edge);
        return { ...bank, path: bank.ends.get(v) };
      });
    if (border[v].length) {
      // At the perimeter, the second section follows the existing outline;
      // both profiles cross the boundary corner at the same elevation.
      const bank = active[0];
      const rim = id => {
        const { prev, next } = around.find(pack => pack.id === id);
        return cut(v, border[v].includes(prev) ? prev : next);
      };
      const path = profile(bank.knots, vertices[v], rim(bank.low), rim(bank.high), true);
      active.push({ ...bank, path });
      for (let i = 1; i < path.yValues.length; i++) {
        const [lo, hi] = path.yValues.slice(i - 1, i + 1);
        guide(path.point(lo), path.point(hi), hi <= path.seamY ? bank.low : bank.high);
      }
    }
    const schedule = ordered(active.flatMap(({ path }) => path.yValues));
    for (const { path } of active) path.schedule = schedule.filter(y => path.low <= y && y <= path.high);

    for (let i = 1; i < schedule.length; i++) {
      const lo = schedule[i - 1], hi = schedule[i];
      // With three incident cells (or two at the perimeter), every open
      // elevation interval crosses exactly two profile sections at a corner.
      const [a, b] = active.filter(({ path }) => path.low <= lo && hi <= path.high);
      const ring = [a.path.point(lo), b.path.point(lo), b.path.point(hi), a.path.point(hi)];
      const span = heights[a.low] === heights[b.low] && heights[a.high] === heights[b.high];
      if (span && !border[v].length) ring.forEach(p => movable.add(p));
      const handles = new Set([a.low, a.high, b.low, b.high]);
      const center = ring[0].map((_, axis) => ring.reduce((sum, p) => sum + p[axis], 0) / 4);
      const distance = id => Math.hypot(center[0] - grid.cells[id].center[0], center[2] - grid.cells[id].center[1]);
      const owner = [...handles].reduce((best, id) => distance(id) < distance(best) ? id : best);
      const start = owners.length;
      face(ring, owner, true);
      bankPanels.push([start, owners.length]);
      if (a.path.yValues.includes(lo) || b.path.yValues.includes(lo)) guide(ring[0], ring[1], a.low, a.high, true);
      if (a.path.yValues.includes(hi) || b.path.yValues.includes(hi)) guide(ring[3], ring[2], a.low, a.high, true);
    }

    // Keep the entire cell arc at its exact height. The middle of three
    // tiers meets the matching contour of the direct low-to-high profile.
    for (const y of ordered(around.map(({ id }) => heights[id]))) {
      const flatPacks = around.filter(({ id }) => heights[id] === y);
      const start = flatPacks.find(({ next }) => !flatPacks.some(({ prev }) => prev === next));
      const chain = [];
      let next = start;
      while (next) {
        chain.push(next);
        next = flatPacks.find(pack => pack.next === next.prev);
      }
      const other = active.find(({ path }) => path.low < y && y < path.high)?.path.point(y);
      const arc = distinctRing(chain.flatMap(({ id, prev, next, hinge, before, after }) =>
        [flat(id, v, next, after), at(hinge, y), flat(id, v, prev, before)]));
      if (other) {
        face([...arc, other], start.id, false);
      } else if (chain.length === 1) {
        face(arc, start.id, false);
      } else {
        // Keep the cell's ownership on each side of the shared ray.
        const shared = arc[2];
        face(arc.slice(0, 3), chain[0].id, false);
        face(arc.slice(2), chain[1].id, false);
        face([arc[0], shared, arc.at(-1)], chain[0].id, false);
      }
    }
  }

  for (const edge of grid.edges) {
    const { a, b, left, right } = edge;
    const bank = transitions.get(edge);
    if (!bank) {
      guide(flat(left, a, b, edge), flat(left, b, a, edge), left, right);
      continue;
    }
    const p = bank.ends.get(a), q = bank.ends.get(b);
    for (let i = 1; i < p.yValues.length; i++) {
      const lo = p.yValues[i - 1], hi = p.yValues[i];
      const side = path => path.schedule.filter(y => lo <= y && y <= hi).map(path.point);
      const start = side(p), end = side(q);
      const owner = hi <= p.seamY ? bank.low : bank.high;
      // Extra junction rows are on each end of the strip, not independent
      // full-length rails. Zip the ends inside each authored profile band.
      const first = owners.length;
      for (let j = 0, k = 0; j + 1 < start.length || k + 1 < end.length;) {
        if (k + 1 === end.length || start[j + 1]?.[1] <= end[k + 1][1]) {
          triangle(start[j], end[k], start[++j], owner, true);
        } else {
          triangle(start[j], end[k], end[++k], owner, true);
        }
        bankPanels.push([first, owners.length]);
      }
      guide(p.point(lo), q.point(lo), bank.low, bank.high, true);
      guide(p.point(hi), q.point(hi), bank.low, bank.high, true);
      for (const path of [start, end]) for (let j = 1; j < path.length; j++) {
        guide(path[j - 1], path[j], owner);
      }
    }
  }
  grid.cells.forEach(({ corners, edges, center }, id) => {
    if (corners.every(v => !packs[v].length)) {
      const ring = corners.map(v => at(vertices[v], heights[id]));
      for (let i = 1; i + 1 < ring.length; i++) triangle(ring[0], ring[i], ring[i + 1], id, false);
      return;
    }
    const ring = corners.flatMap((v, i) => {
      const j = (i + corners.length - 1) % corners.length, w = corners[(i + 1) % corners.length];
      const pack = packs[v].find(pack => pack.id === id);
      return [flat(id, v, corners[j], edges[j]), ...(pack ? [at(pack.hinge, heights[id])] : []), flat(id, v, w, edges[i])];
    });
    face(ring, id, false, at(center, heights[id]));
  });
  if (smooth) balanceRails(positions, lines, rails, movable, guidePoints);
  // Shade the finished panels, not the individual triangulation diagonals.
  for (const [first, end] of bankPanels) {
    let nx = 0, ny = 0, nz = 0;
    for (let i = first * 9; i < end * 9; i += 9) {
      const ax = positions[i], ay = positions[i + 1], az = positions[i + 2];
      const ux = positions[i + 3] - ax, uy = positions[i + 4] - ay, uz = positions[i + 5] - az;
      const vx = positions[i + 6] - ax, vy = positions[i + 7] - ay, vz = positions[i + 8] - az;
      nx += uy * vz - uz * vy;
      ny += uz * vx - ux * vz;
      nz += ux * vy - uy * vx;
    }
    shade.fill(0.73 + 0.16 * (nx + ny + nz) / Math.hypot(nx, ny, nz) / Math.sqrt(3), first, end);
  }
  return { positions, owners, tops, shade, banks, slopes, lines, lineOwners };
}
