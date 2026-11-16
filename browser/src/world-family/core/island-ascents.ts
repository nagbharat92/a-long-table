import type { Point, Rectangle, World } from './contracts';
import { islandHeightAtLevel, islandLevelHeights, validateIslandHeights } from './island-heights';
import { BEACH_LEVEL } from './world';

export interface IslandAscentSection {
  from: number;
  to: number;
  fromHeight: number;
  toHeight: number;
  fromWidth: number;
  toWidth: number;
  role: 'slope' | 'pocket';
  axis?: { origin: Point; direction: Point };
}

export interface IslandAscent {
  id: number;
  kind: 'gully';
  origin: Point;
  direction: Point;
  upperLevel: number;
  lowerLevel: number;
  upperHeight: number;
  lowerHeight: number;
  length: number;
  topWidth: number;
  bottomWidth: number;
  sections: IslandAscentSection[];
  banks?: IslandAscentSection[];
  bounds: Rectangle;
}

export function ascentSurfaceSections(ascent: IslandAscent): IslandAscentSection[] {
  return ascent.banks ? [...ascent.sections, ...ascent.banks] : ascent.sections;
}

const EPSILON = 1e-8;

export function ascentSectionPosition(
  ascent: Pick<IslandAscent, 'origin' | 'direction'>, section: IslandAscentSection, along: number, across = 0,
): Point {
  const { origin, direction } = section.axis ?? ascent;
  const distance = along - (section.axis ? section.from : 0);
  return {
    x: origin.x + direction.x * distance - direction.y * across,
    y: origin.y + direction.y * distance + direction.x * across,
  };
}

export function ascentSectionCoordinates(ascent: IslandAscent, section: IslandAscentSection, point: Point): Point {
  const { origin, direction } = section.axis ?? ascent;
  const dx = point.x - origin.x, dy = point.y - origin.y;
  return {
    x: dx * direction.x + dy * direction.y + (section.axis ? section.from : 0),
    y: -dx * direction.y + dy * direction.x,
  };
}

export function ascentSectionHeightAt(ascent: IslandAscent, section: IslandAscentSection, point: Point): number {
  const along = ascentSectionCoordinates(ascent, section, point).x;
  const t = Math.max(0, Math.min(1, (along - section.from) / (section.to - section.from)));
  return section.fromHeight + (section.toHeight - section.fromHeight) * t;
}

/** Counterclockwise section footprint; widths are full widths. */
export function ascentSectionPolygon(ascent: Pick<IslandAscent, 'origin' | 'direction'>, section: IslandAscentSection): Point[] {
  return [
    ascentSectionPosition(ascent, section, section.from, -section.fromWidth / 2),
    ascentSectionPosition(ascent, section, section.to, -section.toWidth / 2),
    ascentSectionPosition(ascent, section, section.to, section.toWidth / 2),
    ascentSectionPosition(ascent, section, section.from, section.fromWidth / 2),
  ];
}

export function ascentHeightAt(ascent: IslandAscent, point: Point): number | undefined {
  for (const section of ascentSurfaceSections(ascent)) {
    const { x: along, y: across } = ascentSectionCoordinates(ascent, section, point);
    if (along < section.from - EPSILON || along > section.to + EPSILON) continue;
    const t = Math.max(0, Math.min(1, (along - section.from) / (section.to - section.from)));
    const width = section.fromWidth + (section.toWidth - section.fromWidth) * t;
    if (Math.abs(across) <= width / 2 + EPSILON) return ascentSectionHeightAt(ascent, section, point);
  }
  return undefined;
}

/**
 * Planning reservations anchored to source connections, not rendered ascents.
 * Coastal and shoulder passes protect these sites before gully placement.
 */
export function createIslandAscentSources(world: World): IslandAscent[] {
  if (!world.elevations || !world.ramps || !Number.isFinite(world.tileSize) || world.tileSize <= 0) {
    throw new Error('Island ascent sources require source ramps, elevations, and a positive tile size.');
  }
  validateIslandHeights(world);
  const heights = islandLevelHeights(world), size = world.tileSize;
  return world.ramps.map((ramp, id) => {
    const { highCell, lowCell, direction, upperLevel, lowerLevel } = ramp;
    const length = ((lowCell.x - highCell.x) * direction.x
      + (lowCell.y - highCell.y) * direction.y) * size;
    if (!Number.isInteger(direction.x) || !Number.isInteger(direction.y)
      || Math.abs(direction.x) + Math.abs(direction.y) !== 1 || !Number.isFinite(length) || length <= 0
      || (lowCell.x - highCell.x) * direction.y !== (lowCell.y - highCell.y) * direction.x
      || !Number.isInteger(lowerLevel) || !Number.isInteger(upperLevel)
      || lowerLevel < 0 || upperLevel >= heights.length || upperLevel <= lowerLevel
      || ![highCell.x, highCell.y, lowCell.x, lowCell.y].every(Number.isInteger)
      || ![highCell, lowCell].every(cell => cell.x >= 0 && cell.y >= 0
        && cell.x < world.width && cell.y < world.height
        && world.cells[cell.y * world.width + cell.x]
        && world.heights[cell.y * world.width + cell.x] - world.seaLevel > BEACH_LEVEL)
      || world.elevations![highCell.y * world.width + highCell.x] !== upperLevel
      || world.elevations![lowCell.y * world.width + lowCell.x] !== lowerLevel) {
      throw new Error(`Unsupported island ascent source ramp ${id} for seed ${world.seed}.`);
    }
    const origin = { x: (highCell.x + 0.5) * size, y: (highCell.y + 0.5) * size };
    const upperHeight = islandHeightAtLevel(world, upperLevel);
    const lowerHeight = islandHeightAtLevel(world, lowerLevel);
    const width = size * 2, pocket = size / 2;
    const sections: IslandAscentSection[] = [
      { from: -pocket, to: 0, fromHeight: upperHeight, toHeight: upperHeight,
        fromWidth: width, toWidth: width, role: 'pocket' },
      { from: 0, to: length, fromHeight: upperHeight, toHeight: lowerHeight,
        fromWidth: width, toWidth: width, role: 'slope' },
      { from: length, to: length + pocket, fromHeight: lowerHeight, toHeight: lowerHeight,
        fromWidth: width, toWidth: width, role: 'pocket' },
    ];
    const points = sections.flatMap(section => ascentSectionPolygon({ origin, direction }, section));
    const x = Math.min(...points.map(point => point.x)), y = Math.min(...points.map(point => point.y));
    return {
      id, kind: 'gully', origin, direction: { ...direction }, upperLevel, lowerLevel,
      upperHeight, lowerHeight, length, topWidth: width, bottomWidth: width, sections,
      bounds: {
        x, y, width: Math.max(...points.map(point => point.x)) - x,
        height: Math.max(...points.map(point => point.y)) - y,
      },
    };
  });
}
