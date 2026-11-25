const guard = 4;

export function orbitRadius(boundary) {
  return Math.min(...boundary.map(([[x, z], [u, v]]) => {
    const dx = u - x, dz = v - z;
    const t = Math.max(0, Math.min(1, -(x * dx + z * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x + t * dx, z + t * dz);
  }));
}

function boundaryScale(x, y, dx, dy, radius) {
  const a = dx * dx + dy * dy, b = x * dx + y * dy, c = x * x + y * y - radius * radius;
  return Math.max(0, (-b + Math.sqrt(Math.max(0, b * b - a * c))) / a);
}

export function coverSpan(radius, tilt, width, height) {
  const squash = Math.cos(tilt);
  // Fit inside the centered disk at every azimuth, including a margin for raised terrain.
  return boundaryScale(0, Math.tan(tilt), width / 2 + guard, (height / 2 + guard) / squash, radius);
}

export function clampPan(viewport, radius, tilt, span, width, height) {
  if (viewport.zoom === 1) return { ...viewport, x: 0, y: 0 };
  if (!viewport.x && !viewport.y) return viewport;
  const squash = Math.cos(tilt);
  const x = (width / 2 + guard) * span;
  const y = ((height / 2 + guard) * span + Math.sin(tilt)) / squash;
  const dx = Math.abs(viewport.x) * span, dy = Math.abs(viewport.y) * span / squash;
  if (Math.hypot(x + dx, y + dy) <= radius) return viewport;
  const limit = boundaryScale(x, y, dx, dy, radius);
  return { ...viewport, x: viewport.x * limit || 0, y: viewport.y * limit || 0 };
}
