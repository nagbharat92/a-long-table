# Geometry Lab

**Status (2026-12-02):** Paused at the [Geometry and Surface Labs development checkpoint](../04-planning/roadmap.md#geometry-and-surface-labs-checkpoint). One variable-height terrain and artwork workflow serves all three tabs. This is a Lab implementation, not a production terrain pipeline or a Gameplay migration.

**Validated milestone:** Geometry, Texturing and Composition share one modular column builder, fixed-depth artwork registration and per-block role resolution. The Island preset exercises the full elevation range with textured, beveled stacks and an independent sea-level plane. Cluster remains the flat comparison. Geometry Lab owns construction, registration and role assignment. [Surface Lab](surface-lab.md) consumes the builder, registration, block projection and rasterizer without importing Geometry Lab's editing and composition workflow.

The [Geometry Lab](http://127.0.0.1:5185/#/geometry-lab) stays on the same route and is listed in the V5 gallery group. It opens on a single tile at the origin. Arrangement adds fixed Single, Pair, Junction and Cluster layouts for both canonical shapes. A junction has four squares or three hexes at one corner; a cluster has nine squares or seven hexes. The [world-unit](../01-foundations/world-units-and-scale.md) and [camera conventions](../01-foundations/camera-and-projection.md) define the reference, not the artwork.

[Island](http://127.0.0.1:5185/#/geometry-lab?arrangement=island) is a square-only preset that opens in Composition. Its 32 columns form a raised rock ridge, stepped sand and a submerged shelf, from −4.00 to +6.00 units. It prepares the bundled Pale Sand, Golden Sand and Mossy Bedrock artwork and assigns beach, dune and rock sets by zone. The existing Block Height and bevel settings apply to the stacks.

Geometry shows the untextured blocks. Texturing and Composition apply artwork to those same blocks without changing their dimensions or camera framing. Switch tabs with the icon-and-label controls above the inspector. In Geometry, the Terrain section always shows **Block Height** (block thickness) first, with **Selected tile elevation** directly below it. Elevation is enabled when you select a tile. **Import PNGs** is shared by the artwork tabs. The [shared lab workspace](lab-workspace.md) keeps camera, guides and fit in the viewport toolbar. Bevel, Water, Geometry information, and Advanced corrections start collapsed. Guides and Smooth normals start off.

On open or refresh, the lab shows its loading status on the graphite canvas before mounting the workspace. It does not mount the legacy study panel.

The viewport follows the [interactive performance preflight](lab-workspace.md#interactive-performance). Continuous camera and slider updates share one queued preview per frame, with a temporary pixel budget. The settled frame restores normal resolution; geometry, picking, and reference exports are unchanged.

## Automatic artwork preparation

Import one or more local PNGs from **Texturing** or **Composition**. Geometry remains the source of spatial truth; the PNG is an interpretation, not a source of tile dimensions, elevations or neighbors.

| Stage | What it solves and where it stops |
|---|---|
| Reference and fit | Register each PNG to the fixed 2.50-unit source depth. Use valid embedded shape metadata, or the current shape if none is present. Height, elevation and camera do not change the source reference. |
| Structural landmarks | Detect the square tile's visible corners to register the top and walls. A second fit uses local brightness, color and texture on both front edges to refine `top-front`; it retains the initial point if the evidence is weak. This reduces painted vertical lips on flat joins without moving geometry. |
| Deformation | Apply coarse landmark correction and seed the connected mesh at 100% once validated. Pins align structural corners and shared spans. The mesh refuses folds; it cannot invent missing or hidden art. Structural corner points drive alignment. An optional material trace describes a painted transition and helps preserve it; hand-tracing the grass-to-soil lip was not necessary for the tested assets. |
| Coverage | At draw time, default 12-reference-pixel padding fills zero-alpha holes with same-face alpha 250–255 donors. A separate local backing layer under alpha 1–127 reduces clay show-through without replacing foreground color or normalizing the PNG. Neither operation crosses the clip boundary or repairs wide or unsupported regions. |
| Composition | Terrain Sets reference prepared artwork by ID. Each painted column stores a set ID, and its block order determines which artwork is used. Original PNGs are not rewritten or duplicated. |

**Preparing** means processing is underway. For squares, **Ready** means landmark detection passed its review checks, a valid mesh was built, and canonical artwork coverage passed validation. For regular hexes, Ready means a compatible PNG passed coverage in Registered projection; it does not certify landmark alignment or apply automatic deformation. **Needs review** preserves the original and explains the failed check. Open the asset in **Texturing → Advanced corrections** to inspect the reference, review detected points, or edit the mesh's structural corners.

Preparation uses the existing registration warnings for uncertain landmarks, invalid geometry, stretch, compression, and area change. The final coverage check uses the same limit as the coarse coverage check: no more than 5% alpha-weighted uncovered area, measured on the visible canonical reference after padding and partial-alpha backing. Passing means the artwork is usable in the Lab, not that adjacent colors or painted edges match.

The original PNG, reference, registration, landmark edits, mesh method and strength, coverage settings, and validation status are stored in IndexedDB for the same site origin and profile. Reloading restores compatible registrations without rerunning detection. Saved sources of incompatible proportions remain in the library but cannot be placed. Layout, assignments, height, elevation, camera and diagnostics remain session-local.

Hover a visible logical tile top for its signed elevation, a light outline and selection cursor. Click it for a gold selection outline and to enable the elevation slider. Walls and empty space keep the pan cursor, and clicking either clears the selection. The slider covers −4.00 through +6.00 units in 0.25-unit steps. Column volume is the canonical footprint area times the distance from the common base to the selected tile top, before subtracting bevels; without a selection the readout uses zero as the reference top.

**Show water** is enabled by default. A separate plane at `z=0` covers only submerged footprints inside the arrangement. Exactly-zero tops remain dry. The renderer resolves terrain depth before applying water. Submerged tops remain selectable.

Block height and tile elevation update live; the camera fits after release or once keyboard input settles. **Reset elevations** restores the arrangement's starting heights. It returns the Island to its authored terrain and refits the view; on flat arrangements it clears the water without changing framing. Shape and arrangement changes start with the destination layout's default heights and no selection. Reduced motion skips easing.

Reset camera restores canonical 40° elevation and 45° yaw and fits without changing terrain. Zoom out goes down to 35% of Fit. Guides show the canonical footprint, corners and center anchor without changing geometry.

Double-click a slider thumb to restore just that slider's default.

## Modular terrain construction

| Geometry control | Experimental default | Range |
|---|---:|---|
| Block Height | 1.00 world unit | 0.50–2.50 in 0.25-unit steps |
| Bevel width (top) | 0.10 world units | 0.00–0.20 in 0.005-unit steps |
| Bottom bevel width | 0.025 world units | 0.00–0.20 in 0.005-unit steps |
| Vertical bevel width | 0.025 world units | 0.00–0.20 in 0.005-unit steps |
| Bevel segments | 2 | 1–6, whole numbers |
| Smooth normals | Off | On or off; Clay shading only |

Each logical cell uses its canonical footprint; a square is 2.50 × 2.50 units. A single tile at sea level has one block with the selected thickness. Stacks span from `min(0, lowest tile top) − Block Height` to their logical top. Shorter bottom layers close remainders without gaps. If a remainder is under 0.50, the lowest layers are rebalanced so no block is thinner than 0.50. Individual blocks are not separately selectable.

A block starts with a polygon whose vertical corners are rounded inward using arcs tangent to the canonical edges. Matching rings inset that outline near the top and bottom; they follow quarter-circle profiles across the flat edges. A shared ring and corner order keeps all joins connected. Widths are bounded to preserve cap area and leave a straight belt between the top and bottom bevels. At zero widths, the outer shape is the sharp prism. Smooth normals interpolate matte Clay color across the existing faces using the ring and corner normals. They do not change the mesh.

A horizontal neighbour hides the overlapping part of the flat belt, not the recessed bevels around it. Belt intervals are clipped at actual neighbour boundaries, which need not align between stacks. Vertically adjacent caps are nested: the overlapping contact area is omitted and only an overhanging strip remains when cap sizes differ. Where all incident cells are occupied, a small backing at the foundation plane closes the opening made by aligned rounded corners. Exterior corner relief stays open. These seams and the backing are render geometry; the logical tile, guide outline, anchor and water footprint stay canonical.

Square and hex blocks were exercised at zero and maximum widths, with two through four layers, equal and stepped arrangements, and submerged terrain. This is not a production mesh export.

## Fixed artwork source and clipping

| Quantity | Meaning |
|---|---|
| Source artwork geometry | Fixed 2.50 × 2.50 × 2.50 world units, registered once at the canonical camera. PNG pixel dimensions are independent; the two reviewed sources are each 1,312 × 1,199 px. |
| Derived block | Same 2.50 × 2.50 footprint. **Block Height** is 0.50–2.50 in 0.25-unit steps and defaults to 1.00. The block top is the texture origin. |
| Logical elevation | Tile top relative to sea level. Block Height changes construction below this point, not the elevation. |
| Construction layers | Full preferred-height blocks fill down from the top. A shorter block fills the remainder at the base. If the remainder is 0.25, the lowest layers are rebalanced to stay at least 0.50; the inspector notes whenever actual layer heights differ. |

Use **Import PNGs** to prepare compatible artwork, then assign it to a role in Composition. All roles use the same registration, clipping and bevel pipeline.

The renderer samples the same block-local coordinates on the roof and retained wall. Shorter blocks discard lower geometry and paint without stretching. The bottom bevel samples the wall at the cut. Top and corner bevels use the fixed reference ray. Repeated details and layer seams can remain; rotating can reveal walls not present in the source.

The supplied grass and exposed earth PNGs passed automatic preparation. Compatible hex artwork uses the same clipping path with Registered projection; automatic hex landmark detection is not implemented.

Smooth normals change Clay shading, not geometry or the artwork's painted lighting. **Export canonical geometry reference** in Advanced corrections produces a sharp template at the fixed source depth, regardless of the visible bevels or block height.

## Terrain Sets

Terrain Sets are the semantic layer between terrain geometry and future terrain generation. They describe what a column is made of, not its height, footprint, or position. Composition lets you create or select a set, choose artwork for **Top** (surface), **Middle** (repeatable subsurface), and **Bottom** (foundation), then click a column to apply it. One library asset can serve multiple sets or roles without copying the PNG. The current model stores one artwork ID per role; automatic variations and procedural distribution are out of scope.

Each role row shows its assigned artwork's library thumbnail beside the dropdown. Unassigned roles show a dash and **No artwork**.

| Blocks | Roles, top to bottom |
|---|---|
| 1 | Top |
| 2 | Top, Bottom |
| 3 | Top, Middle, Bottom |
| 4 or more | Top, repeating Middle, Bottom |

Roles follow block order, not elevation or thickness. Raising or lowering a column, changing Block Height, and filling a remainder automatically resolve roles against the rebuilt column. Reapplying a different set replaces the column's materials without changing its geometry. Existing assignments stay on retained columns; newly added columns inherit the selected set only if it is complete and compatible. With one complete compatible set, **Apply to all** assigns it to the whole layout in one click. With two or more, **Shuffle sets** redistributes whole sets, never individual roles.

**Grass** links the supplied grass and exposed earth assets to Top and Middle when those compatible files are available. Bottom remains unset until Bedrock is imported and assigned. Incomplete sets are marked in Composition and can be previewed or applied by hand; missing or incompatible roles show Clay, never another role's artwork. Set definitions are saved locally; column assignments remain session-local. Removing artwork clears only references to that asset, leaving the sets and their column assignments in place.

Each exposed face samples its owning block's artwork at fixed world scale; the rasterizer applies water after terrain depth resolves. Unauthored walls and gaps in source alpha that padding cannot repair remain Clay. The tool does not blend different materials at a seam.

### Edge diagnostics

Open **Texturing → Advanced corrections → Edge diagnostics** to compare independent overlays in Texturing or Composition. The disclosure starts collapsed and all overlays start off. **Artwork opacity** fades paint toward clay without changing the registered mapping, water, or overlays. **Reset diagnostics** restores 100% artwork opacity and disables the overlays without changing the camera, tiles or library.

| Overlay | What it shows |
|---|---|
| Geometry boundaries | Cyan edges and vertices from the actual projected terrain faces and visible depth winners. A shared top edge is not an internal wall. |
| Artwork boundaries | Amber contour of the nonzero source alpha the renderer actually samples, independent of the opacity slider. This is coverage, not a grass-to-soil material detector or a PNG bounding box. |
| Clipping masks | Magenta marks the projected paint region on visible blocks; hatching marks rejected samples. There is no paint below a derived block. |
| Surface ownership | Tints the opaque terrain face that actually won the depth test, including under water. Solid wall edges are exterior; dashed wall edges are steps between tiles. |

These overlays distinguish geometric gaps from painted differences at a join. An apparent step can be part of the PNG even when the visible surface is fully covered.

## Manual landmark registration

Open an artwork in Texturing, open **Advanced corrections**, then expand **Landmark registration** and choose **Register artwork landmarks**. Drag the amber corners (round for top, square for base) against the original PNG. The cyan targets show the locked canonical geometry. Turn on **Add transition points** and click along the material edge in order to draw a lilac line; turn it off to stop adding points. Select a transition point and press Delete to remove it. Source zoom and pan do not change saved coordinates, and dragging does not reframe the image. **Show registration landmarks** hides guides without losing data. **Reset registration landmarks** restores the initial corners and clears the trace.

Each artwork owns a separate annotation record. Structural points are stored in original PNG pixels (X right, Y down), matched by identity to canonical targets stored in tile-local XYZ and fixed reference-frame pixels. Existing valid square correction coordinates seed matching corners; otherwise initialization inverts the current uniform registration. The painted material edge is not automatically traced. Every top corner and only camera-visible base corners are included. Records survive refresh once saved. **Landmark Correction** edits the earlier projection comparison; **Landmark registration** edits the structural points that drive the live mesh.

### Continuous mesh experiment

After annotating an artwork, choose **Texturing → Mesh deformation → Continuous mesh**. The mesh reads the asset's landmarks without changing them. **Existing projection** returns to the previous display method. At 0% the mesh uses the undeformed uniform placement, so compare against **Registered** to see a matching baseline. At 100% the structural points reach the canonical targets. Toggle the mesh and constraint guides independently; the lilac line is the deformed location of your material trace, not a target edge.

Rendering method and strength belong to the artwork and apply to every assigned instance in Texturing and Composition. Selecting or clearing a tile only changes its editing context. The mesh remains active as height or camera changes. Mesh and constraint guides are shown in Texturing at the canonical viewing angle, clipped to their owning block.

Earlier thin-source experiments found that a corners-only solve bowed the rear edges and exposed Clay. The current mesh also constrains the shared structural spans. That evidence is about the correction method, not support for thin source artwork in the current workflow.

Composition previews the selected set on unassigned columns. Texturing instead previews the selected library asset only on their top blocks. Neither preview writes assignments. Painted columns keep their assigned set in both tabs.

### Texture coverage

**Texturing → Advanced corrections → Texture coverage** enables **Edge padding** by default. Automatic preparation uses 12 pixels (range 0–12) on the canonical reference image with a 1,024-pixel long side, independent of viewport zoom and PNG resolution. **Show filled regions** marks only the fragments corrected by padding in mint. The existing amber artwork diagnostic continues to show original alpha coverage, not the added fill.

After uniform, landmark, or continuous mesh mapping, the projector can borrow a nearby texel with alpha 250–255 close to the reference face's perimeter. Zero-alpha holes use the original fill path. Samples with alpha 1–127 draw the original foreground over a donor behind it, then over clay. Projection and clipping rules, including the same-face restriction, still apply. The partial-alpha search rejects donors across an available source-space material trace or with clearly opposing grass/soil colors. This is a conservative guard, not material segmentation. Samples with alpha 128 or higher stay untouched, and the mint diagnostic marks both kinds of successful fill. Wide gaps, missing reference-depth coverage and hidden faces are not repaired. The original PNG, UV mapping, terrain geometry and water rules are unchanged. Settings travel with the artwork to Composition in the current tab.

## Milestone validation

| Evidence | Scope |
|---|---|
| Implemented and exercised in tests | Square and regular hex geometry, automatic square preparation, aligned hex import, mesh and coverage, library restore, layer placement, hover, guides and framing. |
| Verified in Edge Canary | One block had the same dimensions and framing in all tabs at 0.50, 1.00 and 2.50 units. The supplied grass and earth PNGs registered through Import PNGs. A stepped square pair retained the shared foundation and water plane. |
| Authored Island comparison | The direct Island link opens the 32-column square preset in Composition with automatically assigned materials, stacked relief and submerged terrain. This is a fixed fixture, not procedural material placement or a navigation test. |
| Not yet validated | Arbitrary painted perspectives, automated hex landmark detection, production gameplay scale, shoreline art and procedural compositions. |

Generated art can have the correct silhouette yet still paint an apparent step inside a flat face. Mesh constraints and structural front refinement address different parts of that mismatch. Coverage diagnostics showed that requiring alpha 255 excluded a guided PNG whose maximum alpha was 254, and that filling all zero-alpha holes still left clay visible through low-alpha pixels. Local backing substantially reduced that residue in the tested pair. These checks do not imply seamless materials. Judge what remains in the composed world before polishing isolated assets at diagnostic zoom.

Future investigations, including elevation-specific artwork and material variation, are tracked in the [roadmap](../04-planning/roadmap.md#deferred-terrain-investigations).

## Deferred Phase 1 tooling

The earlier Inspect, Compose, Validate and Export UI is preserved in `browser/src/geometry-lab/deferred-explorer.ts`, with no route mounting it. Its seven fixtures for each topology and the geometry and export validation tests remain. Its former composition controls supported up to 19 connected cells within two rings of the origin, with independent materials and elevations. This tooling is not part of Step 04.

The diagnostic column foundation is level −6 (−1.5 units), not a locked slab thickness. Missing neighbors expose foundation walls; between occupied cells only the height difference is visible. The coastline includes steps below zero and a finite sea-plane footprint covering negative cells and their immediately adjoining empty cells. Exactly-zero tops remain dry and coincident intersections leave opaque terrain in front. This is not a coastline shader or water simulation. Character proxies are one unit high and centered on explicit ground anchors. Neither this framing nor the temporary fixture dimensions select final production topology, gameplay zoom, or walkable elevations.
