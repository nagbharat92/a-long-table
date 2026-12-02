export const bankSteps = 8;
const reach = 0.55;
const bucketSize = 2 * reach;
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

function box(points, margin = 0) {
  const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
  return [Math.min(...xs) - margin, Math.min(...zs) - margin,
    Math.max(...xs) + margin, Math.max(...zs) + margin];
}

function buckets() {
  const map = new Map();
  const visit = ([x0, z0, x1, z1], fn) => {
    for (let x = Math.floor(x0 / bucketSize); x <= Math.floor(x1 / bucketSize); x++)
      for (let z = Math.floor(z0 / bucketSize); z <= Math.floor(z1 / bucketSize); z++)
        fn(`${x}:${z}`);
  };
  return {
    insert(bounds, entry) {
      visit(bounds, key => {
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(entry);
      });
    },
    at(x, z) { return map.get(`${Math.floor(x / bucketSize)}:${Math.floor(z / bucketSize)}`) ?? []; },
    overlaps(bounds) {
      let found = false;
      visit(bounds, key => {
        found ||= (map.get(key) ?? []).some(({ bounds: b }) =>
          b[0] <= bounds[2] && b[1] <= bounds[3] && b[2] >= bounds[0] && b[3] >= bounds[1]);
      });
      return found;
    },
  };
}

export function wrappingBanks(grid, heights, slopes) {
  const crests = buckets(), nearby = buckets(), limits = buckets();
  const bankEdges = [], pinched = new Set();
  for (const { a, b, low } of slopes) {
    const edges = bankEdges[low] ??= [];
    if (edges.some(([p, q]) => p !== a && p !== b && q !== a && q !== b)) pinched.add(low);
    edges.push([a, b]);
  }
  for (const { a, b } of slopes) {
    const [start, end] = [grid.vertices[a], grid.vertices[b]];
    const [x, z] = start;
    const dx = end[0] - x, dz = end[1] - z;
    const bounds = box([start, end], reach);
    crests.insert(box([start, end], 2 * reach), { x, z, dx, dz, length2: dx * dx + dz * dz });
    nearby.insert(bounds, { bounds });
  }
  const distance = (x, z) => {
    let best = (2 * reach) ** 2;
    for (const edge of crests.at(x, z)) {
      const u = x - edge.x, v = z - edge.z;
      const t = clamp((u * edge.dx + v * edge.dz) / edge.length2, 0, 1);
      best = Math.min(best, (u - t * edge.dx) ** 2 + (v - t * edge.dz) ** 2);
    }
    return Math.sqrt(best);
  };

  const active = grid.cells.map(({ corners }, id) => {
    if (heights[id]) return false;
    const points = corners.map(i => grid.vertices[i]);
    if (!nearby.overlaps(box(points))) return false;
    const x = points.reduce((sum, p) => sum + p[0] / points.length, 0);
    const z = points.reduce((sum, p) => sum + p[1] / points.length, 0);
    // Narrow the shared distance field around blue centers without introducing tile seams.
    const d = distance(x, z);
    if (d < reach * 1.35 || pinched.has(id)) {
      const width = d * (pinched.has(id) ? 0.28 : 0.58);
      const falloff = pinched.has(id) ? 0.24 : 0.65;
      if (width < reach) limits.insert(box([[x, z]], (reach - width) / falloff), { x, z, width, falloff });
    }
    return true;
  });

  return {
    active,
    sample(x, z) {
      const d = distance(x, z);
      if (d < 1e-10) return [x, 1, z];
      let width = reach;
      for (const p of limits.at(x, z))
        width = Math.min(width, p.width + p.falloff * Math.hypot(x - p.x, z - p.z));
      const y = clamp(1 - d / width, -1, 1);
      return [x, Math.abs(y) < 1e-10 ? 0 : y, z];
    },
  };
}

export const floorPoint = p => p[1] === 0 ? p : [p[0], 0, p[2]];
export const surfacePoint = p => p[1] < 0 ? floorPoint(p) : p;

function toe(a, b) {
  // Always interpolate high to low so neighboring faces generate identical points.
  const [high, low] = a[1] > 0 ? [a, b] : [b, a];
  const t = high[1] / (high[1] - low[1]);
  return [high[0] + (low[0] - high[0]) * t, 0, high[2] + (low[2] - high[2]) * t];
}

export function surfaceEdge(points) {
  return points.flatMap((p, i) => {
    const q = points[i + 1];
    return q && p[1] * q[1] < 0 ? [surfacePoint(p), toe(p, q)] : [surfacePoint(p)];
  });
}

export function splitBankTriangle(points, emit) {
  const upper = points.some(p => p[1] > 0), lower = points.some(p => p[1] < 0);
  if (!upper || !lower) {
    emit(...points.map(surfacePoint), upper);
    return;
  }
  const bank = [], floor = [];
  points.forEach((p, i) => {
    if (p[1] >= 0) bank.push(p);
    if (p[1] <= 0) floor.push(floorPoint(p));
    const q = points[(i + 1) % points.length];
    if (p[1] * q[1] < 0) {
      const cut = toe(p, q);
      bank.push(cut);
      floor.push(cut);
    }
  });
  for (let i = 1; i < bank.length - 1; i++) emit(bank[0], bank[i], bank[i + 1], true);
  for (let i = 1; i < floor.length - 1; i++) emit(floor[0], floor[i], floor[i + 1], false);
}
