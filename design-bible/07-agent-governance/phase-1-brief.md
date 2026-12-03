# Phase 1 — Geometry Lab implementation brief

## Goal
Build an isolated demo that establishes mathematical reference geometry for future art experiments. Resume from existing World Art Lab / demo architecture after inspecting actual checkout. Do not migrate gameplay or modify existing demo behavior.

## Canonical inputs
Read foundations and master geometry. Square side 2.5, regular point-up hex equal area 6.25, character reference height 1, integer elevation levels ×0.25, sea z=0, world X/Y horizontal Z up, orthographic elevation 40° yaw 45°. Use exact formulas, not rounded dimensions. Grid addresses integer. Keep topology independent of projection and artwork. Default hex orientation follows the documented axial convention; final visual orientation remains open. Use one pure shared module for both candidates, with explicit renderer-axis adapter. No legacy stylized hex as candidate.

## Demo
Inspect, Compose, Validate, Export. Single tile and flat cluster, terrace, isolated raiser, coastline with negative seabed, mixed material placeholders, populated cluster with character proxies. Both topologies. Show vertices, shared edge IDs, anchors, coordinates, masks, exposed walls, optional exploded view. Equal-height internal edges have no wall; unequal heights expose only difference. Water separate plane; define equality and boundary depth for fixtures explicitly. Use neutral un-bevelled geometry, not production art. Camera rotation fixed in canonical preview/export; optional experimental controls visibly noncanonical. Pan/zoom for inspection; do not silently change export scale. Follow existing demo shell, controls, lifecycle, preview port and reduced-motion conventions where applicable.

## Export
Neutral clay transparent PNG, guide SVG/PNG, top mask, individual visible side masks, JSON with version, topology, full precision vertices, edge IDs, height, anchor, projection, pixel scale, origin and dimensions. Shared frame for all outputs. Document visible vs full mask semantics. Optional GLB only if useful. Choose provisional resolution and neutral lighting explicitly; neither becomes a production standard. Preserve alpha. No generated artwork, deformation, bevels, texture projection, procedural generation or production editor.

## Acceptance
Automated tests for area, reciprocal neighbours, shared endpoints, projection and inverse at known z, anchors, exposed walls, no internal equal-height walls, water policy, consistent export frames and metadata. Test both shapes including negative levels and junctions. Document numeric tolerance and fixture assumptions. Verify actual browser demo, screenshots at comparable scale, export samples, build and relevant existing tests. Geometric continuity does not prove raster seam quality; report visual defects separately. No claim of passing checks not run.

## Working constraints
Inspect current git status and existing untracked work before editing. Preserve unrelated changes and all historical demos. Reuse existing code only where compatible; avoid duplicate canonical formulas. Follow project preview policy (5185 by default per audit; verify current rules). No new port, global skill change, destructive operation, commit or push without authorization. Report files changed, tests, screenshots, export examples, decisions made, limitations and next experiment. Stop after Phase 1 for review; do not select production topology or implement Phase 2 automatically.
