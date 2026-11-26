const key = p => p.join(':');
const edgesOf = ring => ring.map((a, i) => [a, ring[(i + 1) % ring.length]]);

export function addRimRows(surface) {
  const rims = new Set(surface.strips.flatMap(loop => loop.flat().map(key)));
  if (!rims.size) return surface;
  const cuts = new Map(), guides = [...surface.guides], guideKeys = new Set();
  function cut(rim, inner) {
    const id = `${key(rim)}/${key(inner)}`;
    if (!cuts.has(id)) {
      const length = Math.hypot(inner[0] - rim[0], inner[2] - rim[2]);
      const t = Math.min(0.42, 0.3 / length);
      cuts.set(id, [rim[0] + (inner[0] - rim[0]) * t, rim[1], rim[2] + (inner[2] - rim[2]) * t]);
    }
    return cuts.get(id);
  }

  function split(face, triangle) {
    const marked = triangle.map(p => rims.has(key(p)));
    if (!marked.some(Boolean)) return [{ ...face, points: triangle }];
    if (marked.every(Boolean)) return [{ ...face, points: triangle, rimRow: true }];

    const row = [], rest = [], border = [];
    for (const [i, [a, b]] of edgesOf(triangle).entries()) {
      (marked[i] ? row : rest).push(a);
      if (marked[i] === marked[(i + 1) % 3]) continue;
      const p = marked[i] ? cut(a, b) : cut(b, a);
      row.push(p);
      rest.push(p);
      border.push(p);
    }
    const id = border.map(key).sort().join('/');
    if (!guideKeys.has(id)) {
      guideKeys.add(id);
      guides.push({ p: border[0], q: border[1], left: face.owner, right: -1, rail: true });
    }
    return [{ ...face, points: row, rimRow: true }, { ...face, points: rest }];
  }

  const faces = surface.faces.flatMap(face => {
    if (face.bank || !face.points.some(p => rims.has(key(p)))) return [face];
    return face.points.slice(1, -1).flatMap((p, i) => split(face, [face.points[0], p, face.points[i + 2]]));
  });
  return { ...surface, faces, guides };
}
