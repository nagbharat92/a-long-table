# Geometry Lab

**Status:** Initial registration, correction and composition milestone; square artwork visually validated in the reference configuration

The [Geometry Lab](http://127.0.0.1:5185/#/geometry-lab) stays on the same route in the Shared gallery. It opens on a single tile at the origin. Arrangement adds fixed Single, Pair, Junction and Cluster layouts for both canonical shapes. A junction has four squares or three hexes at one corner; a cluster has nine squares or seven hexes. The [world-unit](../01-foundations/world-units-and-scale.md) and [camera conventions](../01-foundations/camera-and-projection.md) define the reference, not the artwork.

Geometry, Texturing and Composition share one viewport and scene. The [shared lab workspace](lab-workspace.md) owns the docked inspector; camera, guides and fit stay in the viewport toolbar, and geometry measurements are in a debug disclosure. Texturing shows the shared library, selected original, and preparation status. Its collapsed **Advanced corrections** contains manual registration, mesh and coverage settings, reference import/export, and diagnostics.

## Automatic artwork preparation

Import one or more local PNGs from **Texturing** or **Composition**. Geometry remains the source of spatial truth; the PNG is an interpretation, not a source of tile dimensions, elevations or neighbors.

| Stage | What it solves and where it stops |
|---|---|
| Reference and fit | Use the embedded reference if valid, otherwise capture the canonical shape and foundation extrusion at import. Aspect-preserving placement provides a baseline. Tile selection, elevation, and the viewing camera do not alter the stored reference. |
| Structural landmarks | Detect the square tile's visible corners to register the top and walls. A second fit uses local brightness, color and texture on both front edges to refine `top-front`; it retains the initial point if the evidence is weak. This reduces painted vertical lips on flat joins without moving geometry. |
| Deformation | Apply coarse landmark correction and seed the connected mesh at 100% once validated. Pins align structural corners and shared spans. The mesh refuses folds; it cannot invent missing or hidden art. Structural corner points drive alignment. An optional material trace describes a painted transition and helps preserve it; hand-tracing the grass-to-soil lip was not necessary for the tested assets. |
| Coverage | At draw time, default 12-reference-pixel padding fills zero-alpha holes with same-face alpha 250–255 donors. A separate local backing layer under alpha 1–127 reduces clay show-through without replacing foreground color or normalizing the PNG. Neither operation crosses the clip boundary or repairs wide or unsupported regions. |
| Composition | Store one prepared asset and assign it to tiles by ID. Draw from that asset independently of selection or inspector tab. Original PNGs are not rewritten or baked. |

**Preparing** means processing is underway. **Ready** means landmark detection passed its review checks, a valid mesh was built, and canonical artwork coverage passed validation. **Needs review** preserves the original and explains the failed check instead of silently applying unreliable deformation. Open the asset in **Texturing → Advanced corrections** to inspect the reference, review detected points, or edit the mesh's structural corners. Automatic square preparation does not imply support for hex landmark detection. Hex geometry, water and manual reference/mesh experiments remain available.

Preparation uses the existing registration warnings for uncertain landmarks, invalid geometry, stretch, compression, and area change. The final coverage check uses the same limit as the coarse coverage check: no more than 5% alpha-weighted uncovered area, measured on the visible canonical reference after padding and partial-alpha backing. Passing means the artwork is usable in the Lab, not that adjacent colors or painted edges match.

The original PNG, reference, registration, landmark edits, mesh method and strength, coverage settings, and validation status are stored in this browser's IndexedDB for the same site origin and profile. Reloading decodes the retained PNG and restores the authored state without rerunning detection. Layout, assignments, elevation, camera and view diagnostics remain session-local. The old lab's in-memory assets cannot be recovered after reloading that older build; leave an old tab open if it still has unsaved work. Clearing site data removes the saved library.

Hover a visible tile top for its signed elevation, a light outline and selection cursor. Click it for a gold selection outline and to enable the elevation slider. Walls and empty space keep the pan cursor, and clicking either clears the selection. Integer tile levels map to −2 through +2 units in 0.25-unit increments. These are demo limits. A shared wall belongs to the higher tile and spans the difference between the two tops; equal-height joins have no wall. Exterior walls extend to `min(0, lowest terrain elevation) − extrusion`. Column volume is the top area times the distance from that common bottom to the selected tile top; without a selection the readout uses zero as the reference top.

**Show water** is enabled by default. A separate set of coplanar faces at `z=0` covers only submerged footprints inside the arrangement. Exactly-zero tops remain dry. The renderer first resolves opaque terrain depth, then composites muted blue once where water is in front. Hover, picking, and guides still use opaque terrain ownership, so visible submerged tops remain editable and their guides stay readable. Geometry guides start on and apply to terrain only. The flat clay view remains when all tiles are at zero.

Tile elevation updates live; the camera fits only after slider release or when keyboard input settles, including the visible water bounds in the fit. **Reset elevations** clears the water and preserves the current framing. Shape and arrangement changes start with flat tiles and no selection. When switching to a larger arrangement, the camera eases out before revealing the new layout; when switching to a smaller one, the smaller layout appears before the camera eases in. Extrusion ranges from 0 to 1.5 in 0.25-unit steps and starts at 0.50. Neither extrusion nor framing changes sea level or terrain heights. Reduced motion skips the easing.

The preview angles are experimental only (elevation 5°–90°, yaw 0°–360°). Reset camera restores canonical 40° elevation and 45° yaw and fits without changing the tile. Zoom out can go down to 35% of Fit to inspect the whole composition at a smaller scale. One toggle shows the projected top outline, corners, center anchor and visible extrusion edges. Measurements are calculated from the footprint and extrusion. The primitive neither sets a production topology nor introduces a new camera decision.

Double-click a slider thumb to restore just that slider: foundation extrusion to 0.50 units, tile elevation to 0, camera elevation to 40°, or yaw to 45°.

## Artwork composition

Select a compatible Ready artwork and click a tile to assign it. **Shuffle artwork** uses only Ready artwork. Each tile stores a library ID by shape and grid address. Changing layouts keeps assignments for addresses that remain, and editing an asset updates every instance. Where an asset needs manual review, only a valid mesh explicitly enabled in Advanced can be placed by hand; it stays excluded from Shuffle while marked Needs review. Removing an entry clears its saved data and all assignments to it. Composition has no separate correction state.

The scene emits no internal wall at an equal-height join and emits only the higher tile's exposed wall at a step. Each winning face samples its owner's artwork at the same fixed scale; the rasterizer still applies water after terrain depth resolves. Back faces, alpha that coverage cannot repair, and pixels below the reference depth remain clay. The tool does not hide differences in color, lighting, painted grass lips, or texture pattern across joins. Hex geometry, layouts and water still work, and Texturing has uniform Registered projection for hexes. The automatic corrected composition path is square-only.

The three `Isometric Lush Grass Terrain Tile` PNGs (original, `-1`, and `-3`) all registered as Ready against the same 0.50-unit square reference. In the rendered Pair, Junction and 3 × 3 Cluster, the painted grass lip read as a dark join even where adjacent tiles shared the same artwork. Different variants also showed changes in texture and ground detail. Repeated rocks and flowers stood out when the same artwork was reused. The joins remained visible with guides off at about 141 pixels per tile, a smaller-scale preview rather than a locked Gameplay camera.

### Edge diagnostics

Open **Texturing → Advanced corrections → Edge diagnostics** to compare independent overlays in Texturing or Composition. The disclosure starts collapsed and all overlays start off. **Artwork opacity** fades paint toward clay without changing the registered mapping, water, or overlays. **Reset diagnostics** restores 100% artwork opacity and disables the overlays without changing the camera, tiles or library.

| Overlay | What it shows |
|---|---|
| Geometry boundaries | Cyan edges and vertices from the actual projected terrain faces and visible depth winners. A shared top edge is not an internal wall. |
| Artwork boundaries | Amber contour of the nonzero source alpha the renderer actually samples, independent of the opacity slider. This is coverage, not a grass-to-soil material detector or a PNG bounding box. |
| Clipping masks | Magenta marks the canonical projector's permitted region on visible terrain; hatching marks sampled paint rejected by clipping, including visible paint below a shortened wall. There is no separate runtime stencil. Art outside the correction triangles has no defined destination and is not extrapolated. Paint hidden by other tiles is not drawn through them. |
| Surface ownership | Tints the opaque terrain face that actually won the depth test, including under water. Solid wall edges are exterior; dashed wall edges are steps between tiles. |

Confirmed in Edge Canary with the three guided grass PNGs: at equal elevation, the Pair's shared endpoints matched exactly and there was no internal wall. The two identical instances had effectively the same painted shoulder profile on their adjoining exterior walls. Swapping one instance changed that profile while its geometry and clipping edge stayed fixed. The dark line can therefore be paint inside a fully covered face: the curved grass-to-soil boundary and baked shading are not the straight geometry edge. The current six-triangle registration aligns vertices, not every point along that painted shoulder. The tests do not isolate how much a different landmark placement could change it. Rasterization uses pixel-center coverage, nearest source samples and source alpha blended into clay; this can contribute fine stair-stepping, but a multi-pixel material offset with continuous coverage is not evidence of a geometric gap or a second visible wall.

Also inspected the four-way junction and nine-tile cluster, raised and submerged tiles, and shortened foundations. The raised tile owned its exposed steps, the excess depth stayed clay, and shortened foundations showed hatching beneath the actual wall. The submerged tile retained its terrain ownership and water tint. Hex geometry and ownership overlays work; corrected hex artwork diagnostics are unavailable because Composition still has no hex artwork correction.

## Manual landmark registration

Open an artwork in Texturing, open **Advanced corrections**, then expand **Landmark registration** and choose **Register artwork landmarks**. Drag the amber corners (round for top, square for base) against the original PNG. The cyan targets show the locked canonical geometry. Turn on **Add transition points** and click along the material edge in order to draw a lilac line; turn it off to stop adding points. Select a transition point and press Delete to remove it. Source zoom and pan do not change saved coordinates, and dragging does not reframe the image. **Show registration landmarks** hides guides without losing data. **Reset registration landmarks** restores the initial corners and clears the trace.

Each artwork owns a separate annotation record. Structural points are stored in original PNG pixels (X right, Y down), matched by identity to canonical targets stored in tile-local XYZ and fixed reference-frame pixels. Existing valid square correction coordinates seed matching corners; otherwise initialization inverts the current uniform registration. The painted material edge is not automatically traced. Every top corner and only camera-visible base corners are included. Records survive refresh once saved. **Landmark Correction** edits the earlier projection comparison; **Landmark registration** edits the structural points that drive the live mesh.

### Continuous mesh experiment

After annotating an artwork, choose **Texturing → Mesh deformation → Continuous mesh**. The mesh reads the asset's landmarks without changing them. **Existing projection** returns to the previous display method. At 0% the mesh uses the undeformed uniform placement, so compare against **Registered** to see a matching baseline. At 100% the structural points reach the canonical targets. Toggle the mesh and constraint guides independently; the lilac line is the deformed location of your material trace, not a target edge.

Rendering method and strength belong to the artwork and apply to every assigned instance in all three tabs. Compare methods per asset in **Texturing → Advanced corrections → Mesh deformation**. Selecting or clearing a tile only changes its editing context. Continuous mesh is shown at the canonical camera and matching foundation extrusion. Other views, mismatched depths, and unavailable meshes use the existing projection. The experiment does not recover occluded faces or blend textures between tiles.

The three guided grass variants were inspected at the 0.50-unit reference in identical and mixed pairs, a junction, and a nine-tile cluster. The final constrained mesh kept the structural spans straight with no visible cracks along its triangle edges in those views. Painted grass lips and small alpha shortfalls remained visible in places. An earlier corners-only solve bowed the rear edges and exposed clay; the final mesh constrains the shared structural spans as well as the corners. The older `grass-01.png` with its automatic seed and the tested hand trace was rejected by the full-strength-range fold check; this is a limit of the tested registration, not a finding that the image cannot be registered manually.

Changing the layout previews a prepared artwork on unassigned tiles when there is one clear source: the one artwork already assigned, or, with no assignments, the selected Ready artwork. The preview uses the same sampler and strength as an assigned tile, but does not write assignments or overwrite a mixed composition. Click a tile in Composition to assign artwork explicitly.

### Texture coverage

**Texturing → Advanced corrections → Texture coverage** enables **Edge padding** by default. Automatic preparation uses 12 pixels (range 0–12) on the canonical reference image with a 1,024-pixel long side, independent of viewport zoom and PNG resolution. **Show filled regions** marks only the fragments corrected by padding in mint. The existing amber artwork diagnostic continues to show original alpha coverage, not the added fill.

After uniform, landmark, or continuous mesh mapping, the projector can borrow a nearby texel with alpha 250–255 close to the reference face's perimeter. Zero-alpha holes use the original fill path. Samples with alpha 1–127 draw the original foreground over a donor behind it, then over clay. Projection and clipping rules, including the same-face restriction, still apply. The partial-alpha search rejects donors across an available source-space material trace or with clearly opposing grass/soil colors. This is a conservative guard, not material segmentation. Samples with alpha 128 or higher stay untouched, and the mint diagnostic marks both kinds of successful fill. Wide gaps, missing reference-depth coverage and hidden faces are not repaired. The original PNG, UV mapping, terrain geometry and water rules are unchanged. Settings travel with the artwork to Composition in the current tab.

With the guided grass at the 0.50-unit reference, the mint overlay marks only pixels that receive a donor. The guided pair, both join directions at a junction, and a mixed nine-tile cluster showed localized fill in Continuous mesh. Paint below its reference depth stayed clay in the raised and submerged comparison.

For the identical `Isometric Lush Grass Terrain Tile-1.png` pair on a 1,512 × 1,096 diagnostic raster, the 12 px setting filled the same 73 zero-alpha holes as the earlier hole-only path and backed all 2,418 samples below alpha 128. Across the 12 px band on either side of the join, all 681 low-alpha samples were backed; exact clay-color pixels dropped from 109 with hole filling alone to 0. The grass-to-soil border remained visible in the rendered pair.

## Milestone validation

| Evidence | Scope |
|---|---|
| Implemented and exercised in tests | Square and regular hex geometry, shared edges, canonical camera and unit conversions, elevation and water, isolated exports, automatic square preparation, mesh and coverage math, library restore, selection-independent rendering, layouts, hover, guides and smooth framing. |
| Visually validated | Guided grass variants, sand `-2`, and mossy rock `-3` on square tiles at the canonical 40° elevation / 45° yaw and 0.50-unit reference. Single, repeated pairs and junctions, and a mixed nine-tile cluster were inspected. The refined front point reduced false steps in the tested grass; the tested sand and rock renders did not change. |
| Limited checks, not equivalent art validation | Raised and submerged previews verified ownership, water tint and clay below reference depth. Rotation and mismatched extrusion were checked for existing-projection fallback, not for visual quality. Hex geometry and manual mesh experiments were exercised; hex artwork has not been validated as an automatic pipeline. |
| Not yet validated | Production gameplay scale and topology, broad stylized artwork inputs, tuned height/extrusion texturing, shoreline art, and larger or procedural compositions. |

Generated art can have the correct silhouette yet still paint an apparent step inside a flat face. Mesh constraints and structural front refinement address different parts of that mismatch. Coverage diagnostics showed that requiring alpha 255 excluded a guided PNG whose maximum alpha was 254, and that filling all zero-alpha holes still left clay visible through low-alpha pixels. Local backing substantially reduced that residue in the tested pair. These checks do not imply seamless materials. Judge what remains in the composed world before polishing isolated assets at diagnostic zoom.

Future investigations, including bevels, elevation-specific artwork and material variation, are tracked in the [roadmap](../04-planning/roadmap.md#deferred-terrain-investigations).

## Deferred Phase 1 tooling

The earlier Inspect, Compose, Validate and Export UI is preserved in `browser/src/geometry-lab/deferred-explorer.ts`, with no route mounting it. Its seven fixtures for each topology and the geometry and export validation tests remain. Its former composition controls supported up to 19 connected cells within two rings of the origin, with independent materials and elevations. This tooling is not part of Step 04.

The diagnostic column foundation is level −6 (−1.5 units), not a locked slab thickness. Missing neighbors expose foundation walls; between occupied cells only the height difference is visible. The coastline includes steps below zero and a finite sea-plane footprint covering negative cells and their immediately adjoining empty cells. Exactly-zero tops remain dry and coincident intersections leave opaque terrain in front. This is not a coastline shader or water simulation. Character proxies are one unit high and centered on explicit ground anchors. Neither this framing nor the temporary fixture dimensions select final production topology, gameplay zoom, or walkable elevations.
