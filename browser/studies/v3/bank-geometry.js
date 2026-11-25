const reach = 1 / 3;
const channelReach = 1 / 4;
export const floorPoint = p => p[1] === 0 ? p : [p[0], 0, p[2]];
const foot = (a, b, t) => [a[0] + (b[0] - a[0]) * t, 0, a[2] + (b[2] - a[2]) * t];

const convex = (vertices, corners) => corners.every((id, i) => {
  const [x, z] = vertices[id];
  const [a, b] = vertices[corners[(i + 1) % corners.length]];
  const [c, d] = vertices[corners[(i + 2) % corners.length]];
  return (a - x) * (d - z) - (b - z) * (c - x) > 1e-9;
});

function relaxedFootprint(vertices, cells, neighbors, pinned) {
  const shifts = vertices.map((p, id) => {
    const ring = neighbors[id];
    if (pinned.has(id) || !ring.length) return null;
    return p.map((v, axis) => ring.reduce((d, n) => d + vertices[n][axis] - v, 0) / ring.length);
  });
  // Keep the convex footprints that the bank strips and floor fans depend on.
  for (let strength = 0.16; strength >= 0.01; strength /= 2) {
    const adjusted = vertices.map((p, id) =>
      shifts[id] ? p.map((v, axis) => v + strength * shifts[id][axis]) : p);
    if (cells.every(({ corners }) => convex(adjusted, corners))) return adjusted;
  }
  return vertices;
}

function relaxCliffEdges(grid, points, cells, edges, uses, heights, cuts, clips) {
  const rim = new Map(), byPoint = new Map(clips.map(clip => [clip.point, clip]));
  const area = (vertices, { corners }) => corners.reduce((sum, id, i) => {
    const [x, z] = vertices[id], [a, b] = vertices[corners[(i + 1) % corners.length]];
    return sum + x * b - z * a;
  }, 0);
  const minimum = cells.map((cell, id) => {
    const initial = area(points, cell);
    if (!heights[id]) return initial * 0.9;
    const uncut = area(grid.vertices, grid.cells[id]);
    return Math.max(initial * 0.9, Math.min(initial, uncut * 0.82));
  });
  for (const { a, b, left, right } of edges) {
    if (right < 0 || Boolean(heights[left]) === Boolean(heights[right])) continue;
    for (const [id, next] of [[a, b], [b, a]]) {
      if (!rim.has(id)) rim.set(id, []);
      rim.get(id).push(next);
    }
  }
  for (let pass = 0; pass < 3; pass++) for (const clip of clips) {
    const { point, id, other, length, radius } = clip;
    const neighbors = rim.get(point);
    if (neighbors?.length !== 2) continue;
    const [x, z] = points[id], [u, v] = points[other];
    const dx = (u - x) / length, dz = (v - z) / length;
    const [[ax, az], [bx, bz]] = neighbors.map(i => points[i]);
    const separation = 2 * (dx * (bx - ax) + dz * (bz - az));
    if (Math.abs(separation) < 1e-8) continue;
    // Slide along the existing edge toward equal neighboring cliff spans, leaving room for the straight face.
    const equal = ((x - bx) ** 2 + (z - bz) ** 2 - (x - ax) ** 2 - (z - az) ** 2) / separation;
    const opposite = byPoint.get(cuts.get(other)?.get(id));
    const limit = Math.min(radius + length * 0.18, length * 0.56, length * 0.68 - (opposite?.distance ?? 0));
    const target = Math.max(radius, Math.min(equal, limit));
    const before = points[point];
    for (let step = 0.65; step >= 0.08; step /= 2) {
      const distance = clip.distance + (target - clip.distance) * step;
      points[point] = [x + dx * distance, z + dz * distance];
      if ([...uses[point]].every(i => convex(points, cells[i].corners) && area(points, cells[i]) >= minimum[i] - 1e-9)) {
        clip.distance = distance;
        break;
      }
      points[point] = before;
    }
  }
}

export function bevelCorners(grid, heights, edgeKey) {
  const { cells, edges, incident } = grid;
  const joins = new Uint8Array(grid.vertices.length);
  const rim = new Set(), adjacent = new Map();
  const neighbors = Array.from(grid.vertices, () => []);
  for (const { a, b, left, right } of edges) {
    if (right < 0) { rim.add(a); rim.add(b); }
    for (const [v, w] of [[a, b], [b, a]]) {
      neighbors[v].push(w);
      if (right < 0) continue;
      if (heights[left] && heights[right]) joins[v]++;
      if (heights[left] === heights[right]) continue;
      if (!adjacent.has(v)) adjacent.set(v, new Set());
      adjacent.get(v).add(heights[left] ? right : left);
    }
  }
  const vertices = relaxedFootprint(grid.vertices, cells, neighbors, rim);
  const points = vertices.slice(), cuts = new Map(), caps = new Map(), clips = [];
  for (const [id, sideNeighbors] of adjacent) {
    if (rim.has(id)) continue;
    const high = [...incident[id]].filter(owner => heights[owner]).length;
    const low = incident[id].size - high;
    // A single raised hex still has an exposed tip at a three-cell junction.
    const exposedTip = incident[id].size === 3 && high === 1;
    if (!exposedTip && high - joins[id] <= 1 && sideNeighbors.size === low) continue;
    const rays = neighbors[id];
    const [x, z] = vertices[id];
    const directions = rays.map(other => {
      const [a, b] = vertices[other];
      return [a - x, b - z, Math.hypot(a - x, b - z)];
    });
    const lengths = directions.map(([, , length]) => length);
    const typical = lengths.reduce((sum, length) => sum + length, 0) / lengths.length;
    const radius = Math.min(0.30 * typical, 0.34 * Math.min(...lengths));
    cuts.set(id, new Map(rays.map((other, i) => {
      const [dx, dz, length] = directions[i];
      const point = points.push([x + dx * radius / length, z + dz * radius / length]) - 1;
      clips.push({ point, id, other, length, radius, distance: radius });
      return [other, point];
    })));
    caps.set(id, new Map());
  }
  if (!cuts.size) return { ...grid, vertices };

  const renderCells = cells.map(({ corners }, owner) => ({
    corners: corners.flatMap((id, i) => {
      const cut = cuts.get(id);
      if (!cut) return [id];
      const before = cut.get(corners[(i + corners.length - 1) % corners.length]);
      const after = cut.get(corners[(i + 1) % corners.length]);
      caps.get(id).set(after, { to: before, owner });
      return [before, after];
    }),
  }));
  for (const cap of caps.values()) {
    const start = cap.keys().next().value;
    const corners = [], around = [];
    let point = start;
    do {
      corners.push(point);
      const { to, owner } = cap.get(point);
      around.push(owner);
      point = to;
    } while (point !== start);
    // Cap faces still belong to existing low tiles for sculpting.
    const owners = around.map((owner, i) => {
      if (!heights[owner]) return owner;
      for (let distance = 1; distance < around.length; distance++) {
        const before = around[(i + around.length - distance) % around.length];
        const after = around[(i + distance) % around.length];
        if (!heights[before]) return before;
        if (!heights[after]) return after;
      }
    });
    renderCells.push({ corners, owners });
  }
  const byKey = new Map(), uses = Array.from(points, () => new Set());
  renderCells.forEach(({ corners }, id) => {
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % corners.length], key = edgeKey(a, b);
      const edge = byKey.get(key);
      uses[a].add(id);
      if (edge) edge.right = id;
      else byKey.set(key, { a, b, left: id, right: -1 });
    });
  });
  const renderEdges = [...byKey.values()];
  relaxCliffEdges(grid, points, renderCells, renderEdges, uses, heights, cuts, clips);
  return { vertices: points, cells: renderCells, edges: renderEdges, incident: uses };
}

export function bankEdge(a, b, crest) {
  const path = [a];
  const width = a[1] && b[1] ? channelReach : reach;
  if (!crest && a[1]) path.push(foot(a, b, width));
  if (!crest && b[1]) path.push(foot(b, a, width));
  path.push(b);
  return path;
}

export function bankCell(edges, center, bank, floor, line) {
  const corners = edges.map(({ path }) => path[0]);
  const previous = i => (i + edges.length - 1) % edges.length;
  const next = i => (i + 1) % edges.length;
  const feet = corners.map((corner, i) => {
    if (!corner[1]) return [corner];
    const before = edges[previous(i)], after = edges[i];
    if (before.crest && after.crest) return [foot(corner, center, 0.57)];
    const points = [];
    if (!before.crest) points.push(before.path.at(-2));
    if (!after.crest) points.push(after.path[1]);
    return points;
  });

  const turn = ([x, , z], [a, , b], [c, , d]) => (a - x) * (d - z) - (b - z) * (c - x);
  const quad = (a, b, c, d) => turn(a, b, c) > 1e-9 && turn(a, c, d) > 1e-9;
  for (let i = 0; i < edges.length; i++) {
    const p = previous(i), n = next(i);
    if (!corners[i][1] || !edges[p].crest || !edges[i].crest) continue;
    const a = feet[p].at(-1), b = feet[n][0], current = feet[i][0];
    const dx = b[0] - a[0], dz = b[2] - a[2], span = Math.hypot(dx, dz);
    if (span < 1e-8) continue;
    const along = ((current[0] - a[0]) * dx + (current[2] - a[2]) * dz) / span;
    const limit = 0.2 * Math.min(Math.hypot(current[0] - a[0], current[2] - a[2]),
      Math.hypot(current[0] - b[0], current[2] - b[2]));
    const shift = Math.max(-limit, Math.min(limit, 0.65 * (span / 2 - along)));
    // Moving parallel to the neighboring feet redistributes the spans without taking area from the floor.
    const point = [current[0] + dx * shift / span, 0, current[2] + dz * shift / span];
    if (turn(center, a, point) > 1e-9 && turn(center, point, b) > 1e-9 &&
      quad(corners[p], corners[i], point, a) && quad(corners[i], corners[n], b, point)) feet[i][0] = point;
  }

  const ring = [];
  for (let i = 0; i < edges.length; i++) {
    const [first, last] = [feet[i][0], feet[i].at(-1)];
    if (edges[i].crest) {
      const j = next(i), end = feet[j][0];
      bank([corners[i], corners[j], end, last], i);
      line(last, end, i);
      if (edges[previous(i)].crest) line(corners[i], last, i);
    } else if (feet[i].length === 2) {
      bank([corners[i], last, first], i);
      line(first, last, i);
    }
    for (const point of feet[i]) ring.push({ point, side: i });
  }
  for (let i = 0; i < ring.length; i++) floor(center, ring[(i + 1) % ring.length].point, ring[i].point, ring[i].side);
}
