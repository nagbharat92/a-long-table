import { terrainSurface } from './terrain.js';
import { swapFlatPatch, overlapsRaisedPatch } from './sculpt-patch.js';
import { tierSurface } from './tier-geometry.js';

const other = (id, edge) => edge.left === id ? edge.right : edge.left;
const defaults = { smooth: true, bevel: 0.24, segments: 0 };
const previews = new WeakMap();

function shape(grid, mask, { smooth, bevel, segments = 0 }) {
  return terrainSurface(grid, mask, { smooth, strip: bevel > 0, bevel, footBevel: bevel,
    crestSegments: segments + 1, footSegments: segments + 1 });
}

export const heightLimit = 1.5;

export function canStep(heights, id, step) {
  if (id < 0 || id >= heights.length) return false;
  const next = heights[id] + step;
  return (Math.abs(step) === 0.5 || Math.abs(step) === 1) &&
    next >= -heightLimit && next <= heightLimit;
}

export function applyStep(heights, indices, step) {
  for (const id of indices) if (canStep(heights, id, step)) heights[id] += step;
}

export function levelsExample(grid) {
  return Float32Array.from(grid.cells, ({ center: [x, z] }) => {
    const land = Math.hypot((x + 4) * 0.86, z);
    const cove = Math.hypot(x + 2.4, z - 7);
    if (land < 3.3) return 1.5;
    if (land < 6.7 && cove > 3.6) return 1;
    if ((land < 8 && cove > 3.1) || Math.hypot(x - 9.7, z + 1.3) < 3.6) return 0.5;
    const basin = Math.hypot(x - 2.5, (z - 7.7) * 1.2);
    if (basin < 2.5) return -1.5;
    if (basin < 4.1) return -1;
    if (basin < 5.7) return -0.5;
    return 0;
  });
}

export function sculptFootprint(grid, heights, id, cells, step) {
  if (!canStep(heights, id, step)) return [];
  return cells.filter(cell => canStep(heights, cell, step));
}

function halfHeight(model, plane) {
  const yValues = new Map();
  for (let i = 1; i < model.positions.length; i += 3) {
    const y = model.positions[i];
    model.positions[i] = plane + y / 2;
    yValues.set(y + 0.018, model.positions[i] + 0.018);
  }
  for (let i = 1; i < model.lines.length; i += 3) {
    const y = model.lines[i];
    model.lines[i] = yValues.get(y) ?? (plane + (y - 0.018) / 2 + 0.018);
  }
  return model;
}

function halfComponents(grid, heights, elevation) {
  const pending = new Set(heights.keys().filter(id => heights[id] === elevation));
  const components = [];
  for (const id of pending) {
    pending.delete(id);
    const cells = [id];
    for (let i = 0; i < cells.length; i++) {
      for (const edge of grid.cells[cells[i]].edges) {
        const neighbor = other(cells[i], edge);
        if (pending.delete(neighbor)) cells.push(neighbor);
      }
    }
    components.push(cells);
  }
  return components;
}

function scaleY(model, low, drop, heights) {
  if (low === 0 && drop === 1) return model;
  const yValues = new Map();
  for (let i = 1; i < model.positions.length; i += 3) {
    const y = model.positions[i];
    model.positions[i] = low + y * drop;
    yValues.set(y + 0.018, model.positions[i] + 0.018);
  }
  for (let i = 1; i < model.lines.length; i += 3) {
    const y = model.lines[i];
    model.lines[i] = yValues.get(y) ?? (low + (y - 0.018) * drop + 0.018);
  }
  model.tops = model.owners.map((owner, i) => !model.banks[i] && heights[owner] > 0);
  return model;
}

export function sculptSurface(grid, heights, { smooth, bevel, segments = 0 }) {
  const options = { smooth, bevel, segments };
  const tiers = [...new Set(heights)].sort((a, b) => a - b);
  if (tiers.length <= 2) {
    const low = tiers[0] ?? 0, drop = (tiers[1] ?? low + 1) - low;
    const mask = low === 0 && drop === 1 ? heights : Uint8Array.from(heights, h => Number(h > low));
    return scaleY(shape(grid, mask, options), low, drop, heights);
  }
  const full = Uint8Array.from(heights, height => Number(height >= 1));
  let result = shape(grid, full, options);
  for (const [plane, elevation] of [[0, 0.5], [1, 1.5], [0, -0.5], [0, -1], [0, -1.5]]) {
    if (!heights.includes(elevation)) continue;
    for (const cells of halfComponents(grid, heights, elevation)) {
      const mask = new Uint8Array(heights.length);
      for (const cell of cells) mask[cell] = 1;
      const low = Math.min(plane, elevation), drop = Math.abs(elevation - plane);
      const stepMask = elevation > plane ? mask : Uint8Array.from(mask, v => 1 - v);
      const patch = scaleY(shape(grid, stepMask, options), low, drop, heights);
      result = swapFlatPatch(result, patch, plane, heights);
      if (!result) return tierSurface(grid, heights, { smooth, halfBevel: bevel / 2, fullBevel: bevel });
    }
  }
  result.slopes = grid.edges.flatMap(({ a, b, left, right }) => right < 0 || heights[left] === heights[right] ? [] :
    [heights[left] > heights[right] ? { a, b, high: left, low: right } : { a, b, high: right, low: left }]);
  return result;
}
