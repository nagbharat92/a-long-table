# The Long Table — Terrain Architecture Discovery

**Recommendation: keep the current gameplay hex board intact, compare square and hex artwork in World Art Lab, and test a 3D reference plus a small, export-time 2D correction pass.** Don’t commit to a new board geometry, a production editor, or full camera projection mapping yet.

The key finding is that **the new artwork already has a hex guide that joins exactly in 2D. The painted pixels do not necessarily follow it, and that guide is not an orthographic projection of Gameplay’s regular hex.** Those are separate problems. Changing the grid won’t fix painted edges, and changing the camera alone won’t reconcile the two hex shapes.

**Audit scope.** I inspected the canonical `a-long-table` checkout on `main` at `c37d91b`, including its existing working-tree changes. World Art Lab, Art Lab, and Gameplay: Island Tiles are present locally as untracked work; the report does not imply they are in that commit or deployed. I read the route, rendering, geometry, asset, script, and test sources; inspected PNG dimensions and alpha bounds; and checked the guide’s six joins numerically. I did not modify files, generate assets, run builds or browser tests, or inspect external source-art folders. Runtime visuals and performance remain unverified.

## 1. Architecture: several terrain paths, not one engine

The browser stack is TypeScript and Vite, with Phaser 4.2.1, Three.js 0.187.0, EasyStar 0.4.4, FastNoise Lite, and Earcut declared in [`browser/package.json`](browser/package.json). [`browser/src/main.ts`](browser/src/main.ts) lazy-loads independent controllers, aborts the old route’s lifetime, and destroys its controller on navigation. Which technology matters depends on the route:

| Route or study | Actual terrain and rendering architecture |
|---|---|
| `#/gameplay` | **2.5D.** Canvas 2D draws projected world-space hex tops and walls, then composites sprite art. The board is fixed and interactive. This is not a Phaser scene or a depth-buffered 3D renderer. See [`gameplay/board.ts`](browser/src/gameplay/board.ts), [`gameplay/scene.ts`](browser/src/gameplay/scene.ts), and [`gameplay/explorer.ts`](browser/src/gameplay/explorer.ts). |
| `#/gameplay-tiles` | **2D composition with baked 2.5D appearance.** It reuses Gameplay’s logical layout and tile placements but calculates independent positions in artwork pixels. Canvas draws grass; DOM layers draw the illustrated villagers. It has fit-to-view, not Gameplay’s yaw, elevation, sailing, or targeting. See [`gameplay-tiles/layout.ts`](browser/src/gameplay-tiles/layout.ts) and [`explorer.ts`](browser/src/gameplay-tiles/explorer.ts). |
| `#/play`, Original Island / navigation | The older foraging path uses a seeded rectangular heightfield, EasyStar grid navigation, and a Phaser WebGL **2D camera**. Terrain, shore, and overlays have explicit display depths; actors use ground `y`. `worldToScreen` applies Phaser’s camera matrix and converts to CSS pixels; `screenToWorld` uses `getWorldPoint`. See [`pilot/play.ts`](browser/src/pilot/play.ts), [`core/navigation.ts`](browser/src/core/navigation.ts), and [`render/game-view.ts`](browser/src/render/game-view.ts). |
| `#/island` V2 and separately bundled studies | V2 builds **3D terrain triangles from rectangular generation cells**, not from the Gameplay hex board. It has a Canvas rendering path and a custom WebGL orbit renderer with depth testing and depth textures. Separately bundled V2/V4 studies have their own assembled baselines; V4’s entry uses the V2 camera study and approved V2 lighting. V3 is a distinct **Three.js 3D** sculpting study, with a perturbed hex editing grid, an `OrthographicCamera`, ray picking, and bevel geometry. See [`pilot/world-family.ts`](browser/src/pilot/world-family.ts), [`core/island-landform.ts`](browser/src/world-family/core/island-landform.ts), [`island-orbit-renderer.ts`](browser/src/world-family/render/island-orbit-renderer.ts), [`build-v2-studies.mjs`](browser/scripts/build-v2-studies.mjs), and [`studies/v3/main.js`](browser/studies/v3/main.js). |

### Gameplay coordinates, camera, and ordering

[`hex-tile.ts`](browser/src/components/hex-tile.ts) defines a regular **point-up** hex with width \(W=2\), circumradius \(R=W/\sqrt3\), plan height \(2R\), and row pitch \(1.5R\). In `board.ts`, the ID is `col,row`; axial coordinates are \(q=col-\lfloor row/2\rfloor,\ r=row\). World centers are:

\[
x=W(q+r/2),\qquad y=1.5Rr.
\]

The six axial directions match the edges in `HEX_CORNERS` order. `hexAcrossEdge` preserves that correspondence; `hexDistance` is \(\max(|\Delta q|,|\Delta r|,|\Delta q+\Delta r|)\). `findHexPath` is breadth-first search with caller-supplied traversal rules, not EasyStar. `sailCourse` crosses at shared center midpoints and rounds turns inside cells. See [`sail.ts`](browser/src/gameplay/sail.ts) and [`deploy.ts`](browser/src/gameplay/deploy.ts).

`gameplayView` borrows [`projectLandVertex`](browser/src/world-family/core/landform-study.ts) from the island studies. After yaw about the island center, let \(x',y'\) be the rotated world coordinates and \(z\) be height. Gameplay’s oblique transform is:

\[
u=0.85(x'-y'),\qquad v=0.425(x'+y')-z,\qquad d=0.85(x'+y')+0.7225z.
\]

The viewport subtracts the projected framing center, multiplies by a uniform display scale, and adds the screen center; the explorer separately sizes the backing canvas for device pixel ratio. Picking tests projected polygons, while water-plane lookup inverts the 2D basis at \(z=0\). `Q`/`E` change yaw by quarter turns. [`gameplay/camera.ts`](browser/src/gameplay/camera.ts) controls fit, route-aware reframing, and easing. **This is an affine projection with no perspective divide, not a physical camera with a named pitch.** An image model’s “isometric” preset is not a reliable match.

Canvas composites water, shallows and coastline first; land is painted back-to-front by projected ground-center depth. Walls use a projected facing test. The boat is inserted by depth, place art is drawn with its owning tile, and landed crew draw after terrain. Picking walks the terrain in reverse depth order. That works for the current board; it is not general occlusion for overhangs, tall sprites, or intersecting assets.

## 2. What terrain behavior is implemented

| System | Implemented behavior and limits |
|---|---|
| **Generation and elevation** | [`island-tiles.json`](browser/src/gameplay/island-tiles.json) contains **224 fixed cells**: 78 grass, 14 beach, 8 mountain, and 124 water, before the routed sea apron. `board.ts` says it was sampled from Island Lab seed `902479` and hand-edited. Tops are at `0`, `0.25`, `0.5`, and `1` for water, beach, grass, and mountain. `hexTileGeometry` emits a wall only when the adjacent surface is lower, down to that surface or the base. There is no separate authored raiser asset system on these routes. The terrain study does have seeded terraces, shoulders, beach shelves, gullies, and seabed geometry; V3 raise/lower is a separate sculpting tool. |
| **Water and coast** | Gameplay has a visual water grid beyond the playable area, a two-cell routing apron, and a shallow band derived from land-adjacent water cells. The band is a palette change, not bathymetry. `hexTileGeometry` emits water-facing shore edges at `z=0`; [`shore-joins.ts`](browser/src/components/shore-joins.ts) joins them for foam drawn below terrain. Beach props use inland-facing edges where configured. V2 has a real seabed and evaluates depth against a water plane at `z=-2.5`, with separate shore, material, and lighting paths. Island Tiles implements none of this: beach, mountain, and water are blank. |
| **Material, light, and shadows** | Gameplay uses palette fills, darker walls, and separate CC0 grass, sand, rock, tree, and foam sprites through [`terrain-tile.ts`](browser/src/components/terrain-tile.ts) and its helpers. The new slabs carry baked shading. [`sprite-shadows.ts`](browser/src/components/sprite-shadows.ts) adds soft contacts and an affine, blurred cast from the caster’s alpha, clipped to nominated top polygons. That is a 2D effect, not a shared scene light, and it does not resolve shadow transfer across different heights. V2’s sun, clouds, and material rendering are separate. |
| **Objects and transparency** | Gameplay’s [`tile-catalog.json`](browser/src/components/tile-catalog.json), [`tile-recipes.ts`](browser/src/components/tile-recipes.ts), and [`tile-placements.ts`](browser/src/gameplay/tile-placements.ts) distinguish ground, place, and occupants; actors and props use authored anchors and projected positions. Island Tiles displays only the illustrated villagers at qualifying places, with their DOM layers above the ground canvas. Raw slabs overlap by painted alpha in draw order; the top guide clips receiving shadows, **not the slab image**. The forest preview paints all slabs, then a shared shadow layer, then trees sorted by ground-contact `y` and `x`. None of that provides per-pixel terrain/prop depth. |

## 3. Artwork geometry and production pipeline

[`world-tile-surface.ts`](browser/src/components/world-tile-surface.ts) is the source of truth for the **proposed artwork guide**, in a **480 × 368** source frame. Its top ring is `(240,18)`, `(454,100)`, `(454,186)`, `(240,268)`, `(26,186)`, `(26,100)`, clockwise from the back. The ring spans **428 × 250 px**. The character anchor is `(240,147)`; the geometric center used by `tileSurfaceCenter` is `(240,143)`. The anchor is intentional placement metadata, not necessarily the polygon center or a traversable portal.

\[
x_{\rm origin}=428\bigl(col+0.5(row\ \&\ 1)\bigr),\qquad
y_{\rm origin}=168\,row.
\]

**Verified:** the six neighbor translations, \((\pm428,0)\) and \((\pm214,\pm168)\), put both endpoints of every shared edge at identical coordinates. But in a regular point-up hex, the two side edges parallel to the back-to-front diagonal are exactly half its length. Here those lengths are **86 px and 250 px**. An affine transform preserves that ratio for parallel vectors, so **no orthographic camera, yaw change, or uniform/anisotropic affine scale can turn the current regular hex top into this exact guide**. For the study, either treat the current guide as a deliberately stylized tiling shape or compare the artwork against a new regular master. Don’t conflate the two.

### Inventory and provenance

| Local runtime artwork | Observed inventory |
|---|---|
| `browser/src/world-art-lab/grass/grass-01…09.png` | Nine 480 × 368, 8-bit RGBA PNGs. Row-order crops. Same nominal canvas and shared guide, not pixel-registered to the guide. |
| `browser/src/world-art-lab/forest-terrain/forest-01…09.png` | Nine 480 × 368 RGBA PNGs, the newer **bare forest floor** set. [`extract-forest-terrain.py`](browser/scripts/extract-forest-terrain.py) uses a 1536 × 1024 RGBA source, authored template origins and row gutters, and transparent padding. It does not warp or resample. |
| `browser/src/world-art-lab/forest-art/` | Nine **different** 480 × 368 floor PNGs, also named `forest-01…09`, and nine RGBA `t01…t09` tree crops with individual dimensions and authored root pivots. [`extract-forest-art.py`](browser/scripts/extract-forest-art.py) aligns the older floors by crop/paste and generates a TypeScript catalog. None of the nine corresponding old/new floor pairs is pixel-identical. Forest presets still use the older floors. |
| `browser/src/world-art-lab/characters/` and `browser/src/art-lab/art/` | One 841 × 1415 RGBA static villager with authored pivot, display height, and two contacts. Separately, Art Lab has 57 RGBA frames at 543 × 724 across eight Villager clips. These are different catalogs and render paths. |

**Measured drift:** at alpha ≥128, the full grass silhouette’s left bound ranges **17–22 px**, top **16–23 px**, right-exclusive **457–462 px**, and bottom-exclusive **345–352 px**, across the nine grass PNGs. This establishes whole-silhouette variation, **not** how far the painted walkable edge has drifted: the alpha bounds include the rock sides. Measuring the top needs annotated landmarks or a top mask.

The forest scripts default to original sheets under `Downloads/Art Lab`; [`browser/README.md`](browser/README.md) also references `Tile Templates/Grass Hex Template.png` there. Runtime imports point at extracted crops. I did not verify the external files or find a versioned master-sheet-to-output record for every grass crop in the checkout. The forest scripts have `--check` modes for comparing outputs with their source sheets; [`import-art-lab-sprite.py`](browser/scripts/import-art-lab-sprite.py) slices transparent character strips, writes per-clip JSON and numbered frames, and refreshes the generated catalog. Terrain metadata is mostly shared TypeScript dimensions, IDs, and a guide, plus separate placement recipes. There is no terrain import–edit–export loop, per-variant landmark record, or live warp.

A key artwork dependency is that previews reuse the **first grass frame size and polygon** for all corresponding placements. Correcting an image must either preserve that frame contract or update the origin, receiver, and anchor metadata together. A crop that looks better by itself can otherwise move footsteps, shadows, or joins.

## 4. Art Lab: what to extend

| Surface | Already useful | Missing for terrain production |
|---|---|---|
| **World Art Lab** — [`world-art-lab/explorer.ts`](browser/src/world-art-lab/explorer.ts), [`forest-gallery.ts`](browser/src/world-art-lab/forest-gallery.ts), [`forest-scene.ts`](browser/src/world-art-lab/forest-scene.ts) | Asset selectors, native-size-capped single tile and figurine views, SVG top/edge/anchor overlay, shadow comparisons, nine forest presets, six-tile cluster with fixed framing. Shared `placeWorldSprite`, `drawWorldSprite`, and receiving polygons are reusable. | No draggable terrain landmarks, deformation, alternate camera, source/destination compare, editable asset storage, or terrain export. The overlay displays the same guide on the bare floors, not measured per-image geometry. |
| **Art Lab** — [`art-lab/explorer.ts`](browser/src/art-lab/explorer.ts), [`sprites.ts`](browser/src/art-lab/sprites.ts) | Character playback in standalone, card, and hex contexts; foot markers, scale and formation controls, and an Idle compare overlay. Crown/chin registration changes draw-time scale and horizontal offset, preserves foot anchors, and warns about proportion mismatch. Good precedent for non-destructive comparison. | This is character registration, not a continuous terrain warp. It does not edit the PNGs. Its nearest-neighbor sprite sampling should not be inherited blindly for painted terrain. |
| **Character Lab / V3 / other tools** | Character Lab’s *Small island* is a precedent for shared coast and neighboring previews. V3 supplies reusable ideas for ortho setup, ray picking, beveling, and depth. Standalone tools such as [`bush-patch/explorer.ts`](browser/src/bush-patch/explorer.ts) already demonstrate Canvas PNG export. | None is a drop-in terrain editor. Earcut triangulates polygon outlines in the V2 mesh path; it does not provide an interior deformation mesh or a smooth solver. V2’s [`surface-projection.ts`](browser/src/world-family/render/surface-projection.ts) blends axis-aligned material samples by surface normal; it is **not** authored-image camera projection or UV baking. |

**Recommended home:** extend **World Art Lab**, using its existing compare surfaces and keeping the solver/exporter independent of the UI. Borrow the useful controls and patterns, not a second copy of the scene or a dependency on the entire V3 sculpter.

## 5. Geometry independence and migration cost

| Approach | Relative cost and breakage |
|---|---|
| **Square and hex artwork comparison only** | **Low.** Add separate reference layouts to an isolated comparison; leave playable IDs, routes, and art alone. Do not treat square sprites placed on unchanged hex centers as a valid square test. |
| **Replace Gameplay’s hex board with squares** | **Medium–high.** Replace axial distance, edge indexing, marker/grid drawing, shore derivation inputs, hit geometry, sea apron/cove behavior, spawn and placement IDs, and route fixtures. Generic BFS can survive once it consumes a graph; the current route construction still assumes shared edges and uses hex width for timing. Decide whether diagonals are allowed, what they cost, and whether corner cutting is legal. Square vertices can have four-way joins, unlike hex vertices’ three-way joins. |
| **Support two playable grids** | **High.** A topology interface is feasible, but both need content, targeting, coast, routing, and screenshot coverage. The separate rectangular V1/V2 systems do not make Gameplay switchable. Keep scenario IDs and fixtures geometry-aware if both ship. |
| **Separate gameplay from visuals** | **Low–medium for a small interface; high for a major remap.** A place graph could own relationships and eligibility independently of visible slabs. Rendering engines, card UI, catalogs, actor sprite anchors, and generic polygon shadow clipping need not know axial coordinates. But physical travel, shore openings, and projected hit regions must still agree with what the player sees. Avoid a one-to-one square skin over hex adjacency. |

**Smallest useful abstraction:** separate **topology** (cell IDs, neighbors, crossed edge), **surface geometry** (top, elevation, portal or edge points, exposed finish), and **art registration** (image frame, source landmarks, anchors, camera revision). The active design direction describes an island as a *web of places* and requires readable targets, not a rule that requires six equal neighbors ([`docs/design/design-context.md`](docs/design/design-context.md), D-30 and D-36). Keep board choice open, but avoid generalizing all terrain studies until a playable square or second-topology prototype justifies it.

## 6. Correction feasibility

| Approach | Feasibility in this repo | Main limitation |
|---|---|---|
| **A. Continuous 2D mesh warp** | **Medium for a prototype; medium–high for production.** Start with translation/scale, then compare an indexed textured triangle mesh. Put draggable source landmarks over the artwork; project fixed destination controls from the master. Shared vertices give a continuous position map across triangles. A denser mesh plus a regularized solve can smooth local edits; pins or high weights protect a grass lip, rock face, or painted detail. Canvas triangle clips and affine transforms suffice for a proof; a single WebGL textured mesh avoids many per-triangle clip seams. Export transparent PNG at the agreed native size. | Continuity does not guarantee smooth derivatives or believable painting. For triangle edge matrices \(S\) and \(D\), the local warp is \(J=DS^{-1}\). Reject degenerate triangles, reversed orientation relative to the source, and nonlocal intersections. Inspect principal stretch and area change. If snapping the walkable top stretches or flattens the lip, constrain the lip separately or reject the source; don’t force the whole alpha silhouette onto the top. |
| **B. 3D master geometry** | **Low–medium.** Build mathematically regular square and hex prisms with agreed size, top/base levels, bevel profile, and water datum. Three.js is already present; the V3 study proves an ortho camera and beveled terrain, though its perturbed grid is not a master. With camera basis vectors \(r,u\), target \(C\), and pixel scale \(s\), use \(p_{\rm px}=(c_x+s\,r\cdot(P-C),\ c_y-s\,u\cdot(P-C))\). Export projected top, seam, and bevel landmarks from one camera definition. | A perfect prism establishes a contract, not good art. Define the shared join independently from the visible lip. Keep the join exact where two tiles meet; allow the silhouette to vary where a side is exposed. A 3D bevel must not silently carve a gap out of every shared edge. |
| **C. Camera-project artwork onto 3D, bake UVs** | **High.** Existing Three.js/WebGL can render it, but a production workflow needs projector transforms, visibility/depth checks, a UV layout with padding, texture bake/readback, and a transparent sprite render. For a known source camera, project each visible surface point into source image coordinates, then sample that color into the corresponding UV texel. Try this first with one plain tile and an unlit material. | One image supplies no hidden sides or occluded material. Mismatched source geometry stretches at grazing angles or paints the wrong surface. Selective mesh deformation trades visual fit for seam consistency unless the shared boundary is pinned. Baked highlights and shadows won’t rotate or relight correctly. If source and output cameras are identical, this may add complexity over 2D correction with little visible gain. |
| **D. 3D reference + 2D correction** | **Medium; recommended experiment.** Use 3D to define camera, common edges, levels, and the water plane; use 2D to fix accepted artwork; export static sprites. Gameplay need not load a warp solver or three.js. | This is a fixed-view asset pipeline. If continuous yaw or independent relighting becomes required, choose deliberately between angle-specific assets, modular 3D surfaces, and the existing procedural approach. Don’t promise those capabilities from a single corrected PNG. |

Other options deserve a control in the experiment: **generate closer to the guide and reject outliers**, or render a common slab surface with separate illustrated materials and props. If either achieves the sculptural look with less intervention, a dedicated editor is unnecessary.

## 7. Experiment, validation, and risk

At normal game zoom the result should read as one handcrafted stretch of ground, with rounded lips on exposed sides and no light cracks, dark doubled bands, or floating props *inside* the cluster. The debug guide should explain the join without determining how the art looks.

```text
Side profile, schematic — not to scale

 walkable top A ─────────┬───────── walkable top B
                         │ shared join at the same height
 exposed edge → rounded lip
                   \ rock side       actor contact and shadow sit on the top
 ~~~~~~~~~~~~~~~~~~~~ water datum ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
```

Use a fixed camera, scale, lighting reference, asset IDs, and seed per comparison. Match usable top area or state the comparison scale; keep the villager at the same world height. Review at gameplay distance before zooming. Compare the current stylized hex guide, a regular hex master, and a square master; for each, use **raw → rigid registration → warped**. Where useful, test a neutral butt joint before a mixed-material seam. Include a same-height pair, a multi-cell junction, grass-to-forest, a one-step rise, a beach/water edge, and a tree or character crossing a front/back overlap. A single tile cannot validate a seam.

| Automate | Judge visually |
|---|---|
| Reprojection RMS and max error in source pixels and relative to top width; exact reciprocal edge endpoints; painted **top-mask** gap/overlap in a narrow shared-edge band; join/portal elevation and water-plane intersections. Measure slab or overhang masks separately. | Does the join disappear at gameplay distance? Do bevels and the grass-to-rock lip still read as sculpted rather than pinched or melted? Are material scale, baked light direction, character footing, and exposed silhouettes coherent? |
| Triangle orientation, minimum area, non-adjacent intersections, stretch, protected-landmark displacement, persistent export metadata, browser preview diffs at intended zoom/DPR, and decode/render/export timings. | Are dark seams caused by doubled baked lighting rather than geometry? Does a better metric make the scene look more modular? Do elevated foreground pieces occlude actors and neighboring tiles in the expected order? |

**Risks and gates:** use one high-quality resample from the original, not repeated PNG-to-PNG edits. Specify color space and straight vs premultiplied alpha at upload, render, and export boundaries; check halos against both dark water and bright sand. In a GPU path, use edge padding appropriate for filtering and mipmaps; in Canvas, check subpixel placement, DPR, and triangle cracks at actual display scale. Equal mathematical edges don’t guarantee equal alpha, color, or baked lighting. Tinting or adding foam cannot repair those underlying mismatches.

For runtime cost, Gameplay already redraws and depth-sorts during animation; the forest preview reads back per-caster alpha and bounds its shadow pass to a 1,500 px longest side. The **nine grass PNGs alone** are 2,805,825 encoded bytes locally and about 6.1 MiB if decoded simultaneously as RGBA8, before GPU copies and canvas buffers. Those are asset measurements, not observed browser memory. [`check-build.mjs`](browser/scripts/check-build.mjs) constrains JavaScript size but does not budget PNG downloads or decoded texture memory. Keep experimental code lazy and prefer offline correction until measurements justify a heavier runtime.

**Still unknown:** acceptable visible seam and stretch thresholds; whether the painted top aligns better to the existing stylized guide or a regular master; required production yaw and zoom; minimum device targets; source-sheet provenance and backup completeness; and whether gameplay needs metric grid movement or only a graph of places. Existing board, forest-cluster, and preview tests provide fixture patterns, not evidence that these future gates pass.

## 8. Phased R&D roadmap

| Phase | Deliverable and decision gate |
|---|---|
| **1. Discovery and baseline** | Record the checkout, current guide, camera transform, source/processed pairs, and a small set of raw examples, including a bad join. Keep Gameplay and the current preview unchanged. Define what to compare at normal camera distance. |
| **2. Reference geometry** | Specify a tiny versioned contract for top ring, edge IDs, height datum, exposed lip allowance, anchors, and camera. Compare square, regular hex, and current stylized hex before changing either gameplay or source art. **Gate:** exact reference joins and comparably framed silhouettes. |
| **3. Isolated correction proofs** | Compare raw art, rigid registration, and one non-destructive local warp. Test camera projection mapping only if a second angle or 3D surface leverage is important enough to justify it. **Gate:** a repeatable correction improves joining without unacceptable distortion or loss of sculptural detail. |
| **4. Composition and validation** | Run the clusters, height, water, and actor fixtures above. Review side by side at gameplay zoom, then inspect metrics. **Gate:** geometry, visual quality, and correction effort all improve on the raw/rigid controls. Pick the visual geometry here; change gameplay topology only if playtesting supplies a reason. |
| **5. Production tooling** | Only if the correction repeats: add World Art Lab controls for landmarks, snapping, protected regions, undo, compare, and explicit export. Preserve immutable sources, import recipes, camera/master versions, and corrected outputs separately. Version outputs and report validation failures rather than overwriting originals. |
| **6. Integration, then scale** | Integrate a small family into **Gameplay: Island Tiles** first, with the current renderer as a comparison. Prove grass-to-forest, a rise, and a water edge before adopting it in interactive Gameplay. Only then commission a larger asset batch or add more angles. |

**Image-generation brief for the first experiment:** once the comparison guides are defined, supply an exact projected top, a separately marked visible lip/side allowance, a fixed transparent frame, and one lighting reference. Ask for same-material counterparts for both shapes; keep cast shadows outside the slab, props, and characters separate. Start small: the first useful output is a neighboring pair we can measure, not another sheet of variants.