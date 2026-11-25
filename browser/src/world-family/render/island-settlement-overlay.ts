import type { LandTriangle, LandVertex } from '../core/landform-study';
import { hasActiveMeshInspection, type LandDiagnostics } from './landform-diagnostics';
import type { IslandSettlements } from './island-settlements';

export function settlementOverlayColor(
  study: IslandSettlements | undefined, triangle: LandTriangle, point: LandVertex,
  base: readonly number[], diagnostics: LandDiagnostics = {}, showOpportunities = false,
): readonly number[] {
  if (!study || triangle.plane !== 'top' || triangle.submerged || triangle.ascentId !== undefined
    || triangle.level !== 0 || Math.abs(point.z) > 1e-7
    || diagnostics.checker || diagnostics.wireframe || diagnostics.regions || diagnostics.groundMask
    || hasActiveMeshInspection(diagnostics.layers)) return base;
  for (const circle of study.circles) {
    const distance = Math.hypot(point.x - circle.center.x, point.y - circle.center.y);
    if (distance > circle.radius) continue;
    const color = circle.kind === 'main' ? [245, 218, 139] : [132, 216, 231];
    const weight = distance >= circle.radius - 1.5 || distance <= 1.25 ? 0.95 : 0.12;
    return base.map((value, i) => Math.round(value + (color[i] - value) * weight));
  }
  if (showOpportunities) for (const site of study.opportunities) {
    if (site.status === 'selected') continue;
    const dx = point.x - site.center.x, dy = point.y - site.center.y, distance = Math.hypot(dx, dy);
    if (distance > site.radius || distance < site.radius - 1
      || Math.floor((Math.atan2(dy, dx) + Math.PI) * site.radius / 4) % 2) continue;
    return base.map((value, i) => Math.round(value + ([206, 214, 208][i] - value) * 0.6));
  }
  return base;
}
