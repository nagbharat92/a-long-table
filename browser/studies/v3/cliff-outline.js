const key = point => point.join(':');
const crestShift = 0.27;
const footShift = 0.36;
const minFaceFraction = 0.3;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const area = ([a, b, c]) => (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
const other = (edge, id) => edge.left === id ? edge.right : edge.left;

export function narrowBankCells(grid, heights) {
  return grid.cells.map(({ edges }, id) => {
    if (heights[id]) return false;
    const high = edges.map(edge => Boolean(heights[other(edge, id)]));
    const runs = high.filter((h, i) => h && !high[(i + 1) % high.length]).length;
    return runs > 1 || high.filter(Boolean).length >= 4;
  });
}

export function smoothOutline(grid, heights, faces, smoothFoot = true) {
  const narrow = narrowBankCells(grid, heights);
  const nodes = new Map(), rims = new Set(), locked = new Set(), links = new Map(), incident = new Map();
  function node(point) {
    const id = key(point);
    if (!nodes.has(id)) nodes.set(id, { source: point, at: point, next: new Set() });
    return nodes.get(id);
  }
  function connect(a, b) {
    a.next.add(b);
    b.next.add(a);
  }
  for (const { points, bank, perimeter, owner } of faces) {
    if (!bank && !narrow[owner]) continue;
    const row = points.map(node);
    if (perimeter || narrow[owner]) row.forEach(n => locked.add(n));
    if (!bank || perimeter) continue;
    if (row.length === 4 && points[0][1] === 1 && points[1][1] === 1) {
      const [a, b, q, p] = row;
      connect(a, b);
      connect(p, q);
      rims.add(a);
      rims.add(b);
      pair(p, a);
      pair(q, b);
    } else if (row.length === 3 && points[0][1] === 1) {
      connect(row[1], row[2]);
      pair(row[1], row[0]);
      pair(row[2], row[0]);
    }
  }

  function pair(foot, crest) {
    if (foot.source[1] !== 0 || !distance(foot.source, crest.source)) return;
    if (!links.has(foot)) links.set(foot, new Set());
    links.get(foot).add(crest);
  }

  const feetOf = new Map();
  for (const [foot, crests] of links) for (const crest of crests) {
    if (!feetOf.has(crest)) feetOf.set(crest, []);
    feetOf.get(crest).push([foot, crests.size]);
    if (locked.has(foot)) locked.add(crest);
  }
  const seen = new Set();
  for (const start of rims) {
    if (seen.has(start)) continue;
    const chain = [start];
    seen.add(start);
    for (const v of chain) for (const n of v.next) {
      if (seen.has(n)) continue;
      seen.add(n);
      chain.push(n);
    }
    const length = chain.reduce((sum, v) =>
      sum + [...v.next].reduce((d, n) => d + distance(v.source, n.source) / 2, 0), 0);
    if (length < 5) chain.forEach(v => locked.add(v));
  }

  function along(start, next) {
    let before = start, at = next, span = distance(start.source, next.source);
    for (let i = 0; i < 3 && span < 1; i++) {
      if (locked.has(at) || at.next.size !== 2) break;
      const after = [...at.next].find(n => n !== before);
      span += distance(at.source, after.source);
      [before, at] = [at, after];
    }
    return at.source;
  }
  const anchors = [];
  for (const v of rims) {
    if (locked.has(v)) continue;
    if (v.next.size !== 2) { anchors.push(v); continue; }
    const [a, b] = [...v.next].map(n => along(v, n));
    const [x, , z] = v.source;
    const turn = ((a[0] - x) * (b[0] - x) + (a[2] - z) * (b[2] - z)) /
      (distance(a, v.source) * distance(b, v.source));
    if (turn > 0.08) anchors.push(v);
  }
  anchors.forEach(v => locked.add(v));

  const movable = [...rims].filter(v => !locked.has(v));
  if (!movable.length) return point => point;
  const movableFeet = smoothFoot ? [...links].filter(([foot, crests]) =>
    !locked.has(foot) && foot.next.size === 2 && [...crests].some(crest => !locked.has(crest)))
    .map(([foot]) => foot) : [];
  const targets = new Set(movable);
  for (const v of movable) for (const [f] of feetOf.get(v) ?? []) if (!locked.has(f)) targets.add(f);
  for (const { points } of faces) {
    const ring = points.map(p => nodes.get(key(p)) ?? { at: p });
    if (!ring.some(v => targets.has(v))) continue;
    for (let i = 1; i < ring.length - 1; i++) {
      const tri = [ring[0], ring[i + 1], ring[i]];
      const originalArea = area(tri.map(v => v.at));
      const constraint = { tri, limit: Math.max(0, originalArea * minFaceFraction) };
      for (const v of tri) {
        if (!targets.has(v)) continue;
        if (!incident.has(v)) incident.set(v, []);
        incident.get(v).push(constraint);
      }
    }
  }

  function stepsFor(chain) {
    return chain.map(v => {
      const [a, b] = [...v.next];
      const left = distance(v.at, a.at), right = distance(v.at, b.at);
      if (left + right < 1e-8) return [v, 0, 0];
      const t = left / (left + right);
      return [v, 0.64 * (a.at[0] + (b.at[0] - a.at[0]) * t - v.at[0]),
        0.64 * (a.at[2] + (b.at[2] - a.at[2]) * t - v.at[2])];
    });
  }

  function move(group, dx, dz, maxShift) {
    if (Math.hypot(dx, dz) < 1e-5) return;
    const before = group.map(([n]) => n.at);
    const affected = new Set(group.flatMap(([n]) => incident.get(n) ?? []));
    for (let scale = 1; scale >= 0.125; scale /= 2) {
      group.forEach(([n, weight], i) => {
        const [x, y, z] = before[i];
        n.at = [x + dx * scale * weight, y, z + dz * scale * weight];
      });
      if (group.every(([n]) => distance(n.source, n.at) <= maxShift)
        && [...affected].every(({ tri, limit }) => area(tri.map(n => n.at)) >= limit - 1e-10)) return;
      group.forEach(([n], i) => { n.at = before[i]; });
    }
  }

  for (let pass = 0; pass < 6; pass++) for (const [v, dx, dz] of stepsFor(movable)) {
    const linked = (feetOf.get(v) ?? []).filter(([f]) => !locked.has(f));
    move([[v, 1], ...linked.map(([f, degrees]) => [f, 1 / degrees])], dx, dz, crestShift);
  }
  // Follow the floor join itself, including triangular transitions with two feet and one crest.
  for (let pass = 0; pass < 8; pass++) for (const [foot, dx, dz] of stepsFor(movableFeet)) {
    move([[foot, 1]], dx, dz, footShift);
  }
  return point => nodes.get(key(point))?.at ?? point;
}
