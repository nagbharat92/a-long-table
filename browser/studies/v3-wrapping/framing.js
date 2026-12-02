const guard = 4;

export function terrainFrame(boundary, right, up) {
  const project = ([x, z]) => [x * right.x + z * right.z, -x * up.x - z * up.z];
  const edges = boundary.map(([a, b]) => {
    const [x, y] = project(a), [u, v] = project(b);
    const nx = v - y, ny = x - u;
    return {
      left: Math.min(x, u), right: Math.max(x, u), top: Math.min(y, v), bottom: Math.max(y, v),
      nx, ny, line: x * nx + y * ny,
    };
  });
  const x = (Math.min(...edges.map(e => e.left)) + Math.max(...edges.map(e => e.right))) / 2;
  const y = (Math.min(...edges.map(e => e.top)) + Math.max(...edges.map(e => e.bottom))) / 2;
  return { edges, x, y, rise: Math.abs(up.y) };
}

const gap = (p, min, max) => Math.max(min - p, p - max, 0);

export function coverSpan({ edges, x, y, rise }, width, height) {
  const halfWidth = width / 2 + guard, halfHeight = height / 2 + guard;
  // The first perimeter segment to touch the growing rectangle sets the zoom-out limit.
  return Math.min(...edges.map(({ left, right, top, bottom, nx, ny, line }) => Math.max(
    gap(x, left, right) / halfWidth,
    (gap(y, top, bottom) - rise) / halfHeight,
    (Math.abs(nx * x + ny * y - line) - Math.abs(ny) * rise) /
      (Math.abs(nx) * halfWidth + Math.abs(ny) * halfHeight),
  )));
}

export function clampPan(viewport, { edges, x, y, rise }, span, width, height) {
  if (viewport.zoom === 1) return { ...viewport, x: 0, y: 0 };
  if (!viewport.x && !viewport.y) return viewport;
  const halfWidth = (width / 2 + guard) * span, halfHeight = (height / 2 + guard) * span + rise;
  const dx = -viewport.x * span, dy = -viewport.y * span;
  let limit = 1;
  // A segment can enter the moving view only where their projections overlap on all three axes.
  for (const { left, right, top, bottom, nx, ny, line } of edges) {
    const margin = Math.abs(nx) * halfWidth + Math.abs(ny) * halfHeight;
    let enter = 0, exit = limit;
    for (const [origin, delta, min, max] of [
      [x, dx, left - halfWidth, right + halfWidth],
      [y, dy, top - halfHeight, bottom + halfHeight],
      [nx * x + ny * y, nx * dx + ny * dy, line - margin, line + margin],
    ]) {
      if (delta === 0) {
        if (origin < min || origin > max) { exit = -1; break; }
      } else {
        const a = (min - origin) / delta, b = (max - origin) / delta;
        enter = Math.max(enter, Math.min(a, b));
        exit = Math.min(exit, Math.max(a, b));
      }
      if (enter > exit) break;
    }
    if (enter <= exit) limit = enter;
  }
  return { ...viewport, x: viewport.x * limit || 0, y: viewport.y * limit || 0 };
}
