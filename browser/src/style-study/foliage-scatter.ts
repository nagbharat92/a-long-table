import { seededRandom } from '../foliage-family/core/random';

export interface FoliageSite {
  x: number;
  y: number;
  z: number;
  level: number;
}
export interface FoliagePlacement extends FoliageSite {
  kind: 'tree' | 'bush';
  radius: number;
  scale: number;
  recipe: number;
  pocket?: number;
  pocketType?: 'thicket' | 'grove' | 'mixed';
  spacing?: number;
}
export interface FoliageGround {
  width: number;
  height: number;
  /** Returns only flat grass, excluding roads, commons, sand, slopes and water. */
  at(x: number, y: number): FoliageSite | undefined;
}

export function scatterFoliage(seed: number, ground: FoliageGround): FoliagePlacement[] {
  const random = seededRandom(seed ^ 0x5f019a3);
  const centers: { x: number; y: number; radius: number; type: 'thicket' | 'grove' | 'mixed' }[] = [];
  for (let attempt = 0; attempt < 1800 && centers.length < 12; attempt++) {
    const site = ground.at(Math.floor(random() * ground.width), Math.floor(random() * ground.height));
    const radius = 19 + random() * 10;
    if (!site || centers.some(c => Math.hypot(site.x - c.x, site.y - c.y) < c.radius + radius + 9)) continue;
    let supported = 0;
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
      if (ground.at(site.x + Math.cos(angle) * radius * 0.65, site.y + Math.sin(angle) * radius * 0.65)?.z === site.z) supported++;
    }
    if (supported < 6) continue;
    centers.push({ ...site, radius, type: (['thicket', 'grove', 'mixed'] as const)[centers.length % 3] });
  }
  const result: FoliagePlacement[] = [];
  // Interleave pockets so understory is not merely whatever room trees leave.
  for (let attempt = 0; attempt < centers.length * 800; attempt++) {
    const pocket = attempt % centers.length, center = centers[pocket];
    const angle = random() * Math.PI * 2;
    const boundary = 0.9 + 0.16 * Math.sin(angle * 3 + pocket) + 0.1 * Math.sin(angle * 5 - pocket);
    const distance = Math.sqrt(random()) * center.radius * boundary;
    const x = Math.floor(center.x + Math.cos(angle) * distance) + 0.5;
    const y = Math.floor(center.y + Math.sin(angle) * distance) + 0.5;
    const kind = random() < (center.type === 'thicket' ? 0.04 : center.type === 'grove' ? 0.96 : 0.48) ? 'tree' : 'bush';
    const limit = center.type === 'thicket' ? (kind === 'tree' ? 2 : 65)
      : center.type === 'grove' ? (kind === 'tree' ? 22 : 2) : (kind === 'tree' ? 12 : 22);
    if (result.filter(p => p.pocket === pocket && p.kind === kind).length >= limit) continue;
    const scale = kind === 'tree' ? 0.17 + random() * 0.065 : 0.16 + random() * 0.065;
    const radius = kind === 'tree' ? 5.2 + scale * 5 : 3.5;
    // Crowns can overlap locally; their full clearance footprints still cannot cross terrain edges.
    const spacing = kind === 'tree' ? 3.2 + scale * 2 : 1.65;
    const recipe = Math.floor(random() * 12);
    const site = ground.at(x, y);
    if (!site || result.some(p => Math.hypot(x - p.x, y - p.y) < spacing + p.spacing! + 0.5)) continue;
    let safe = true;
    // Test the whole footprint, not just its trunk: includes inward cliff edges.
    for (let dy = -Math.ceil(radius); dy <= radius && safe; dy++) {
      for (let dx = -Math.ceil(radius); dx <= radius; dx++) {
        if (dx * dx + dy * dy > (radius + 1) ** 2) continue;
        const nearby = ground.at(x + dx, y + dy);
        if (!nearby || Math.abs(nearby.z - site.z) > 0.01) { safe = false; break; }
      }
    }
    if (safe) result.push({ ...site, x, y, kind, radius, scale, recipe, spacing, pocket, pocketType: center.type });
  }
  return result;
}
