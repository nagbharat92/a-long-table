# Decision log

**Status:** Living record

| ID | Decision | Status | Rationale |
|---|---|---|---|
| W-01 | Compare standard square and regular hex; retire legacy guide as candidate | Locked | Avoid inherited geometry drift |
| W-02 | Character 1 unit; square 2.5; equal-area hex | Locked | Compact readable world, fair comparison |
| W-03 | Orthographic 40° elevation, 45° yaw, fixed rotation | Locked | Readability and consistent art |
| W-04 | 0.25 elevation step, sea zero | Locked | Simple integer levels, flexible relief |
| W-05 | Independent material, separate water, exposed walls only | Locked | Avoid unnecessary geometry and coupling |
| W-06 | Grid/world/screen separation, explicit anchors | Agreed | Stable placement independent of artwork |
| W-07 | Canonical geometry and isolated lab | Agreed direction | Shared truth and low-risk experiments |
| W-08 | Use continuous mesh deformation with the fixed reference projector in Geometry Lab | Lab checkpoint; production open | Correct structural drift in square compositions without replacing the original artwork or changing geometry |
| W-09 | Automatic import preparation first; manual correction and diagnostics for exceptions | Agreed for Geometry Lab | Reuse one validated asset across placements and evaluate the assembled terrain at gameplay scale |

Change decisions explicitly; record reason and affected documents. Locked means design agreement, not verified implementation.

Gameplay IDs and scoped overrides: [game design](../05-game-design/game-design.md), [current overrides](../05-game-design/current-overrides.md).
