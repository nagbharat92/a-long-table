# a long table: browser edition

This runbook describes commands, existing routes, and dated study baselines. For intended game design and new world specifications, see the [Design Bible](../design-bible/README.md). Historical study settings below do not change the new geometry contract or supersede the [current game design overrides](../design-bible/05-game-design/current-overrides.md).

Browser tabs use demo-only names through `pilot/title.ts` and the route directory
(for example **Island Explorer**), without a project-name suffix. Future demos get
readable defaults. This does not change rendering or held-preview update behavior.

## Retained island study navigation

Island Explorer, including settlement placement, uses checkout-local
`pilot/study`, `retained-study` and `study-navigation` adapters. One/Four caches
at most four generated islands, generates missing cells once and pauses hidden
views. Generate random replaces visible subjects with distinct seeds while
preserving settings/cameras. Shared settlement, lighting and inspection settings
reach all cells without altering terrain or placement algorithms.
`studyView=grid` and `studySeeds` extend existing URLs. The bottom View HUD shows
the available layout and camera controls; in Four islands, each island keeps its
own camera bar. The inset sidebar's editable Seed field shows the current
seed for the first island; the other islands show their seeds in the scene.
Use **Random** for new seeds or edit the field and choose **Generate** for a
specific island. Drag/WASD pans, wheel zoom is
pointer-anchored, two-finger scroll pans and ctrl-wheel/pinch zooms. Fit/0 centers
with padding, zoom stays between 1–6 times Fit and pan keeps content recoverable.
Cameras are independent per cell/layout. Held updates remain explicit Apply;
Apply/reload resets in-memory cameras/clocks, not URL settings or seeds.
Synthetic gesture checks do not verify native Mac trackpad direction.

The active island study previews use checkout-local copies of the shared
`pilot/view-hud`, `pixel-frame`, and `study-side-panel` components. Base Shapes
offers a split comparison from its local view bar. **Reset settings** restores
the sidebar values from when Base Shapes and Water opened, including values
from the opening link. It keeps the current islands, layout, and cameras.
Home and Play are not study shells.

Browser-native game using Phaser 4.2.1, TypeScript and Vite. Navigation uses EasyStar 0.4.4 directly, not an older Phaser plugin. All game systems run in the browser.

## Add a sprite to Art Lab

Name sheets `<character>-<state>-sheet.png` (for example `villager-chop-sheet.png`). The importer uses lowercase, hyphenated IDs and writes `<character>-<state>-1.png` onward plus `<character>-<state>.json` in `src/art-lab/art/`. The project uses these extracted frames and does not depend on the input sheets in Downloads. The importer refreshes `catalog.generated.ts` so a browser refresh picks up new files without restarting the server.

From `browser/`, run the importer with Python and Pillow. Provide the ground anchor in **each frame's local coordinates**, left to right. Use the center of the planted sole for idle. For a walk cycle, keep the anchor at the body's ground reference so the feet can travel instead of snapping each step to center.

```sh
python3 scripts/import-art-lab-sprite.py /path/to/baker.png \
  --id baker --label "Baker" --feet 271,623 276,628 265.5,610 270.5,623
```

The importer accepts transparent horizontal strips with four, five, or eight 543 × 724 cells (2172, 2715, or 4344 pixels wide). It keeps the source untouched, writes numbered PNGs plus a metadata file in `src/art-lab/art/`, and refuses to overwrite an existing clip. Supply `--frame-ms` for playback timing; four-frame idle uses the Pawn's timing by default. Use `--head-y` if stray opaque pixels throw off the first-frame crown measurement. [Art Lab](http://localhost:5185/#/art-lab) shows each clip for the selected character as a State tile; Idle is the default when present. The tile opens at **1.5×** with one character; groups reuse the game's guard-post positions and phase offsets. The previews loop in place and do not register sprites in Gameplay.

For cross-clip alignment, give Idle and each new clip `--register FRAME,CROWN_Y,CHIN_X,CHIN_Y`, measured on the chosen one-based entry frame. Use a still or planted pose. Art Lab matches head scale and horizontal placement to Idle, keeps the authored ground anchors, and rotates playback to the entry frame without dropping any poses. **Overlay Idle** shows the result in the main preview; an alignment warning flags large differences between the chin and ground after scaling. This adjusts how the sprites are drawn, not the PNGs.

## Geometry Lab

[Geometry Lab](http://127.0.0.1:5185/#/geometry-lab) shares one terrain across Geometry, Texturing and Composition. **Block Height** sets the thickness of a flat block and the target height of layers in a stack. **Import PNGs** prepares artwork against the fixed 2.50-unit source geometry. In **Composition**, choose artwork for the Top, Middle and Bottom of a **Terrain Set**. **Apply to all** fills the layout when one complete compatible set is available; **Shuffle sets** redistributes whole sets when there are two or more. You can also click a tile to apply the selected set to that column. New tiles inherit the selected complete compatible set. Artwork, corrections and set definitions are saved locally; layout, column assignments and view state reset on refresh.

Open **Texturing → Advanced corrections** for landmark edits, mesh and coverage settings, canonical reference export and edge diagnostics. Geometry guides and Smooth normals start off. See the [Geometry Lab scope](../design-bible/03-development-tools/geometry-lab.md) and the [single-asset CLI](../design-bible/02-art-pipeline/asset-registration.md).

[Surface Lab](http://127.0.0.1:5185/#/surface-lab) is linked alongside Geometry Lab in V5. It uses the same registered grass on a flat 7 × 7 grid and compares Uniform, Tile Noise and World Noise independently. Use Show mask on either noise tab to inspect the field; turn the effect off to compare the original. Each tab keeps its settings until reload. See the [Surface Lab experiments](../design-bible/03-development-tools/surface-lab.md).

## Character Lab V0.8.4: Travel, Hop and Pose

Open [Character Lab V0.8.4](http://127.0.0.1:5185/#/character-registration) in V5. The [V0.8.3 preset snapshot](../docs/design/character-lab-v0.8.3-presets.txt) records the previous user-tuned defaults for comparison. The [character manifest](src/character-registration/assets/young-farmer.json) lists the available PNGs and their editable registration. **Registration** opens on the approved Young Farmer idle master for a new profile. Select a thumbnail without resetting the camera, drag the root or other anchors, and mark raised feet as not grounded. **Suggest anchors** is a silhouette estimate. **Reset pose registration** restores the selected pose's manifest anchors, scale correction, and offsets. **Show master reference** overlays the idle master for comparison at the same logical root and world scale, with opacity control; it does not normalize or deform either pose.

**Performance → Path** defaults to Straight path (3 edges). Single tile (1), Single turn (4), and Multiple turns (5) remain available. Single tile keeps its original 3 × 3 setup and movement curve. The other routes use a 6 × 6 board, with the same 2-unit tiles, 3-unit reference character, and default Table optical offset. Existing saved paths are kept.

At 1×, the defaults are 100 ms of anticipation at 10°, a 250 ms base tile duration using Walking with 30% motion blur, and 100 ms of settling from a 10° arrival tilt (802 ms total on Straight path). **Travel → Timing model** defaults to **Adaptive**, which multiplies the base tile duration by the number of traversed tile edges raised to **Distance compression** (default 0.80; range 0.40–1.00). **Linear** multiplies by the edge count directly. At 1.00 Adaptive matches Linear, and single-tile timing is identical in either mode. The summary shows path length, travel time, average travel speed in world units per second at 1×, and total duration including anticipation and settling.

With Legacy travel easing, longer paths ease only at departure and arrival; direction changes at shared tile anchors without a pause or pose restart. Straight and turning paths of the same length take the same time. On arrival, the idle pose appears at the configured tilt and eases back to neutral.

Choose **Linear**, **Ease In**, **Ease Out**, **Ease In-Out**, or **Legacy** independently per phase. The approved presets use Ease Out for anticipation and settling. Movement uses Ease In-Out for Travel and Cross, Ease Out for Ascend, and Ease In for Descend. Legacy remains available for the V0.8.2 timing curves. **Rebound strength** defaults to 0%; at 100% the single visual overshoot is one quarter of the initial tilt and deformation. It does not change the slide, anchor, elevation, or settling duration.

**Anticipation → Pullback distance** and **Follow-through / Landing → Slide distance** move the figurine along the world direction without moving the logical anchors. A zero distance or zero duration disables the corresponding translation. Default pullback: Travel and Descend 0.05 u; Ascend and Cross 0.10 u. Slide defaults to 0 u for all presets, so movement ends at the destination anchor. The slider remains available for experiments.

The same phase accordions, plus **Travel / Airborne**, offer **Horizontal scale**, **Vertical scale**, **Preserve apparent area**, and **Reset proportions**. Travel uses 1.11× / 0.90× in Anticipation, 0.98× / 1.02× in Movement, and 1.18× / 0.85× in Follow-through. Ascend uses 1.18× / 0.85× in Anticipation and 1.25× / 0.80× in Landing. Descend and Cross use 1.05× / 0.95× in Anticipation and 1.11× / 0.90× in Landing. All these defaults preserve apparent area. Inactive Constant Airborne deformation remains unlinked at 0.95× / 1.05×. Linked axes use exact reciprocals and display two decimals; the lowest linked input is 0.77× so the other axis stays in range. The axes return to 1.00× by the end of settling. **Reset proportions** affects only the two axes in that section. Existing saved tuning is kept; **Reset to defaults** loads the new calibration.

Squash and stretch is a local sprite transform around the registered root. It does not change the trajectory, root clearance, registered artwork, or world scale. Cast shadows use the scaled billboard silhouette, not a 3D model; contact shadows still project onto the ground. Terrain clipping remains out of scope.

Play, Reset, Loop, Reverse, and playback speed stay beneath the inspector tabs as the properties scroll. **Travel / Hop** switches the scene and property groups while keeping separately saved presets. Changing a scenario or movement parameters resets the figure to the source; speed can change while playing. Looping pauses on the destination, then cuts back to the source. **Reset to defaults** restores the active mode's movement settings without changing the other mode.

Use **Copy Travel configuration**, **Copy Ascend configuration**, **Copy Descend configuration**, or **Copy Cross configuration** beside **Reset to defaults** to capture the active performance as versioned plain text. The snapshot includes unchanged values, playback settings, and the Hop preset actually playing when Reverse is on. It excludes other presets, camera, global lighting, and character registration. Copying does not change or reset any settings.

**Performance → Hop → Ascend / Descend** uses a 3 × 3 board with a one-unit step between adjacent 2-unit tiles. Ascend and Descend save their parameters independently. Reverse swaps the endpoints and uses the other direction's settings rather than reversing time. All Hop variants default to 100 ms preparation, Running with 20% motion blur, 100 ms settling from a 15° landing tilt, and 80 ms recovery. Ascend anticipates for 100 ms at 5° and flies for 280 ms with a 10° airborne tilt, 0.60-unit height and 35% apex (660 ms total). Descend anticipates for 50 ms at 5° and flies for 240 ms with a 5° airborne tilt, 0.60-unit height and 50% apex (570 ms total). Heights are measured above the higher surface. Preparation and recovery hold the registered idle pose still.

**Cross** hops four world units between level land anchors, over one water tile half a unit below the land. It defaults to 150 ms anticipation at 10°, 300 ms airborne with a 10° tilt, 1.50-unit height and 50% apex (730 ms total). Reverse swaps banks without switching presets. Cross saves its own motion and presentation settings, and **Reset to defaults** in Cross leaves the step presets alone.

New Hop presets start with **Ballistic** vertical motion and **Velocity-driven** deformation. Existing saved presets without these fields retain **Legacy** and **Constant**; switch to Constant to see or edit their original airborne proportions. Velocity-driven stretch defaults to 15% on launch and descent with apparent area linked, and is neutral at the apex. It scales around the registered root without lifting it.

Ballistic uses the same quadratic shape as Legacy when the authored arc clears terrain. It joins two parabolas at zero vertical speed; acceleration can differ on either side to honor the authored apex and unequal elevations. Ballistic holds apex timing and raises height if needed; Legacy can also retime the apex. **Horizontal easing** never changes Z: if the chosen timing would enter a bank too early or leave it too late, the lab limits that timing and reports the correction. Clearance is a root and foot-envelope approximation, not a test of the full deformed sprite. Cast shadows use that sprite’s scaled silhouette, while airborne contact-shadow fade still uses root clearance.

The V0.8.3.1 defaults keep the same ballistic solver, authored heights, apex timing, and flight durations. On the bundled terrain and character registration, the new offsets change the clearance-adjusted lift above the higher surface: Ascend changes from 2.34 u to 1.51 u, Descend from 1.74 u to 1.58 u, and Cross stays at 1.50 u.

The [travel sampler](src/components/tile-movement-performance.ts) and [hop sampler](src/components/tile-hop-performance.ts) are independent of the lab. Hop uses a procedural arc over known terrain boundaries, not mesh collision or a physics simulation. Contact shadows fade with clearance and return on landing. Cast shadows project onto land and the lower water surface using the same light. This does not add gameplay traversal or mixed Travel/Hop paths. Terrain occlusion and character clipping remain in the Character Lab backlog for a dedicated pass.

The character tilts around the registered root. Contact shadows stay on the ground, the cast mask tilts with the sprite, and directional blur is a short alpha trail only during Travel or the airborne phase. There is no stepping cycle, tile selection, or pathfinding. Reduced motion removes tilt and blur while keeping the explicitly played motion. The camera stays fixed during playback; Hop refits after trajectory edits settle.

### Shared performance vocabulary

These are recommended authoring starting points, not engine restrictions. Choose movement duration, hop height, apex timing, and movement easing for the action and its terrain. Preserve apparent area by default.

| Property | Recommended values |
|---|---|
| Anticipation | 50, 100, 150 ms |
| Transition duration | Multiples of 20 ms where appropriate |
| Settle duration | 100 ms |
| Preparation | 100 ms |
| Recovery | 80 ms |
| Tilt | 5°, 10°, 15° |
| Pullback | 0, 0.05, 0.10 u |
| Landing slide | 0 u by default |
| Rebound | 0% by default |
| Airborne stretch | 15% |
| Motion blur | 0%, 20%, 30% |
| Anticipation easing | Ease Out |
| Follow-through easing | Ease Out |

| Squash intensity | Vertical scale | Horizontal scale |
|---|---:|---:|
| Light | 0.95× | 1 / 0.95 |
| Medium | 0.90× | 1 / 0.90 |
| Strong | 0.85× | 1 / 0.85 |
| Heavy | 0.80× | 1 / 0.80 |

Future work, not implemented: reuse presets across characters, use preparation and recovery holds in movement sequencing, consider scaling motion blur by actual velocity, and add gameplay consumers of the stationary performance sampler.

### Stationary Pose performances

Select **Performance → Pose** to play one registered pose into another on the same tile. **Source pose**, **Destination pose**, and **Performance preset** are independent. Changing a preset keeps the chosen sprites. **Direction of attention** uses a fixed world-ground axis: Right points along world +X, Left along −X and mirrors the figurine. Positive directional displacement moves toward attention; negative moves away. The visual root can move or pop, but the center tile remains occupied and the ground anchor does not change.

| Preset | Suggested pairing | Anticipation / transition / settle | Sprite switch | Pop |
|---|---|---:|---:|---:|
| Snap | Chop Windup → Chop Impact | 100 / 80 / 120 ms | 10% | 0.05 u |
| Pop | Idle → Celebrate | 100 / 180 / 100 ms | 0% | 0.25 u |
| Recoil | Idle → Alert | 50 / 80 / 100 ms | 0% | 0.05 u |
| Sink | Idle → Resting | 100 / 120 / 180 ms | 50% | 0 u |
| Shift | Idle → Consider | 100 / 60 / 100 ms | 50% | 0 u |

There are no preparation or recovery holds. The existing playback clock samples [the stationary performance](src/components/pose-performance.ts), which shares easing, rebound, scaling, and ballistic primitives with locomotion. **Sprite-switch timing** is measured against transition time, independent of easing. It swaps the bitmap at 0–100% while maintaining the same world-space root; it does not blend artwork. A nonzero pop follows a level-to-level ballistic arc with apex at 50%; Pop uses 15% velocity-driven stretch. A zero-height transition stays on the terrain.

After forward playback the destination stays visible at neutral on the original anchor. Reverse samples the same timeline backward and ends at the original source. Loop explicitly returns to its playback start pose before replaying. **Reset to defaults** in Pose resets the active motion preset without changing the paired sprites; **Copy configuration** includes the pose pair, attention, and the active preset.

The Young Farmer library keeps the existing Idle master, Idle Candidate, Walking, Running, Carrying, Resting, and Alert. Expressive poses are Welcome, Offer, Explain, Consider, Refuse, and Celebrate. Seasonal skills are Digging, Gathering, Carrying Logs, Hammering, Fishing, and Watering. Woodland poses are Chop Windup, Chop Impact, Chop Follow-through, Gather Reach, Gather Pick, and Gather Hold. The Woodland poses are registered as individual sprites, not sequences. Registered poses are selectable in Pose, in the Registration library, and in the Island formation slots and Table population preview. Table's automatic variety still uses its existing Core Behaviour rotation.

The imported PNGs retain their original transparency and baked-in props. The Woodland sheet was re-spaced along a fully transparent seam before cropping; the original sheet is unchanged. Starting scale corrections use anatomical head landmarks instead of fitting every silhouette to the same box. New contacts and head bounds are starting estimates, not approved rig calibration: review the feet in Gathering, Carrying Logs, Chop Impact and Chop Follow-through, and the seat-relative ground pivot in Fishing. A rock, tool, or other opaque baked-in prop travels and casts a silhouette shadow with its sprite; the renderer cannot detach a prop or recover a separate body-only shadow.

### World and lighting

**World → Island** preserves the original 2.5-unit tiles, 3 × 3 and 6 × 6 boards, and formations of one, two, or three figurines. Click a tile or use the arrow keys to reposition the preview formation. For fresh settings, spacing starts at 0.6 and depth offset at +0.35 units toward the camera. The lab displays the effective offset if tile edges limit it.

**World → Table** defaults to a 6 × 6 board, 2-unit tiles, and a 3-unit reference character at 1×. Tile width adjusts from 1 to 2.5 in 0.05-unit steps without changing character size. Existing saved widths are kept; double-click the slider thumb to restore the new default. **Character depth offset** starts at +0.35 units toward the camera along the tile surface, separate from Island's formation offset. At narrow widths the control shows the limited offset needed to stay on the flat tile top. Neither offset changes which tile a figure occupies.

**Single**, **Adjacent**, **Scattered**, and **Dense** show one figurine per occupied tile; the variety switch mixes registered poses and facing without making the result random. Table is a static preview with no tile selection or movement. Its spatial and guide settings save independently from Island; registration and the Lighting tab's light settings are shared. Table's horizontal and vertical art offsets add to the selected pose's registered offsets.

The lab's automatic framing and **Fit** include terrain, complete sprite images (including props), and visible ground shadows. Spatial changes ease to the new framing after slider interaction settles; reduced motion uses an immediate fit. Manual zoom remains available between spatial changes.

Both contexts mix the supplied plain grass and exposed-soil grass cube artwork using the same fixed scatter. Blocks stay 1 unit high at every tile width. On Table, narrower tiles fit the existing artwork to a smaller footprint without changing its alignment; this is a scale preview, not a new terrain system.

**Show neighbouring formations** adds a copy on each in-bounds orthogonal neighbour. Each figurine mirrors about its own root and has its own shadow. The roots determine the depth order across all occupied tiles. The guides mark the selected tile's geometric center with a cross, the formation center with a ring, and the roots with dots; a line joins the two centers.

**Image height at 1×** calibrates the master PNG canvas, including transparent padding. The working values remain 3 world units and 1× scale. Each pose has a separate scale correction and registration offsets; World keeps the existing master offset controls and lets you pick a different pose for each formation slot. Changing a pose does not move its logical root, affect sorting, or reset the camera. Neighbouring formations reuse the same slot assignments.

**Lighting** shares the World scene and camera. Tune contact, cast, and character occlusion independently; **Enable runtime lighting** compares the same scene with all three effects bypassed. **Occlusion intensity** defaults to 40%; double-click the slider thumb to restore it. The World tab's **Show shadows** controls the two ground layers together. Settings save with the lab preferences, not in the character manifest. Azimuth and elevation affect the projected ground shadows, not the colors baked into the PNGs.

The inspector uses compact icon tabs and collapsible sections. Poses, Terrain and Formation, and Runtime lighting and Character occlusion start open in their respective tabs. Folding a section doesn't change its values or the scene.

Contact shadows use small gradients under active registered contacts. Cast shadows project each pose's alpha away from the shared light onto the flat tile tops. Each ground layer combines coverage before applying its intensity, so more characters don't keep deepening the same shadow. Character occlusion weights softened neighbour silhouettes by world distance and camera depth, then darkens only the receiving sprite's visible pixels. This is a 2D approximation: cast shadows clip at tile-top boundaries, extreme settings can make the projected silhouette obvious, and the renderer doesn't infer the shape or lighting of the wood.

The project manifest is the production source of truth. **Export character metadata** downloads a reviewable `young-farmer.json` in the same schema; compare it to the existing manifest and then merge the intended changes. Browser drafts and settings survive reloads on the same origin/profile; they do not write to the checkout. **Replace PNG** remains a local single-image preview and is excluded from manifest export. To add production artwork, use the [character asset preparation skill](../.github/skills/character-asset-preparation/SKILL.md), not the lab. The [Pixel Frog Character Lab](http://127.0.0.1:5185/#/character-lab) is unchanged.

## Reuse Character Lab assets

[Character Lab](http://localhost:5185/#/character-lab) previews the same rendering components that demos can import from `src/components/`. Mounting the Lab is not required.

- **Characters:** `createCharacterArt(await loadCatalog(signal))` from `components/characters` creates a loader with a per-instance image cache. `await art.load('archer', { color: 'red', bowColor: 'blue', clip: 'run' })` returns a character with `draw(ctx, { x, y, size, hue, mirrored, elapsed })`. Omit optional props for defaults; placements use the sprite's foot anchor.
- **Rowboat:** `drawRowboat(ctx, [hullImage], { heading, x, y, size, crew, formation })` from `components/rowboat` draws the hull and invokes the provided rider callback for each occupied seat in depth order. Load the hull with `art.loadSheet(boat.variants[0].sheet)`. Pass `undefined` for an empty seat; provide matching seats in `formation` to change capacity or placement. Change a rider by swapping the character drawn by that callback.
- **Tiny Swords pack:** `await loadPackArt(signal)` from `components/pack-catalog` exposes `assets`, `get(id)`, and `select('Buildings', 'Wood Tower', { variant: 'Red', clip: 'Idle' })`. `createPackArt(asset, { size, hue, label })` from `components/pack-art` returns a DOM visual (`element`) and `draw(elapsedMs, size?)`. Mount one per placement, or use one inside an existing game control for interactive UI. These are visual components, not building, resource, or input rules.
- **Cards:** `createGameCard({ kind, title, art, width, faceColor, textColor })` from `pilot/game-card` provides the shared frame. For an animated person card, use `createCharacterCard({ kind: 'person', title, art: canvas }, signal, { trigger, enabled, selected })` from `pilot/character-card`, then `setPortrait({ unit, layers, animation, hue, mirrored })`. Hover or selection loops the same clip; call `sync()` after changing selection or availability. Otherwise, or with reduced motion, the card shows the first frame. Gameplay supplies only idle and owns selection, targeting, and card effects.
- **Gameplay hexes:** Import `hexTileGeometry`, `loadTerrainTileArt`, `terrainTileVariants`, and `drawTerrainTile` from `components/terrain-tile`. Create the geometry with `{ terrain: 'beach', x, y, width, height, colors, neighbors }` and load art once. Draw with `drawTerrainTile(ctx, tile, project, position, { art, scale, details: { variant: 'pebble-patch', rotation: 0, elapsed: 0 } })`. Use the stable variant ID in `terrainTileVariants[tile.terrain]`; omit `details` for a bare tile. Pass `state: 'eligible'` or `'hovered'` to draw the shared highlight in place of decoration, and use `drawTerrainMarker` for the center marker. Callers still decide eligibility and draw route lines. Neighbors use `HEX_CORNERS` edge order; `shore` contains only water-facing edges.
- **Tree tiles:** Load the optional `trees` layer with `loadTreeTileArt(signal)` from `components/terrain-tile`, then pass `art: { trees }` and `details: { variant: 'pine-grove' }` to `drawTerrainTile` for a land hex. `treeTileVariants` lists the separate tree recipes; the ordinary terrain art loader does not fetch trees.
- **Tile catalog:** `src/components/tile-catalog.json` defines places and occupants with readable IDs; `src/gameplay/island-tiles.json` defines the island ground grid and where places are used. `resolveTile({ ground: 'land', recipe: 'watchtower', occupants: { rooftop: 'villager' } })` resolves a placement without changing its ground. Omit an override to keep the default; `null` empties a slot. The resolver rejects incompatible occupants, ground and unsupported rooftop placements. Both Gameplay and Character Lab use `drawTileRecipe`. In **Gameplay tiles**, choose a place, change an occupant by name, and click the preview or **Inspect tile**. Lab changes are temporary; only changes to the data files affect the starting island.
- **Joined shoreline:** `joinShoreEdges` and `drawJoinedShore` are exported from the same module. Join shared `tile.shore` segments in world space, project the resulting loops, and draw them before the terrain. Use `loadWaterFoam` once for the whole shoreline.
- **Water:** `loadWaterFoam()` and `drawWaterFoamEdge(ctx, foam, a, b, { elapsed, phase, depth, opacity })` from `components/water-foam` let a demo opt in on those edges. Supply clockwise screen endpoints and draw foam before terrain. Character Lab's **Gameplay tiles → Small island** compares synchronized and staggered foam. The Rowboat preview does not use this effect.

In [Gameplay](http://localhost:5185/#/gameplay), the rowboat starts on water hex `6,17`, four hexes from the nearest land and to the left of the card hand in the desktop opening view.

[Gameplay: Island Tiles](http://localhost:5185/#/gameplay-tiles) is in V5 on Home. It keeps the same logical hex layout and draws grass using the nine shared World Art Lab PNGs. All grass tiles sit at the same level. Fixed spacing follows their common top footprint, and variants are stable by cell. The pasture and homestead reuse the World Art Lab Villager component at its lab scale, with contact and cast shadows clipped to the tile top. Other occupants and props are not drawn. Beach, water, and rock cells remain blank; there is no scene lighting, rotation, or asset warping. The original Gameplay stays in Shared and keeps its existing renderer and camera.

[World Art Lab](http://localhost:5185/#/world-art-lab) previews a shared 2D grass footprint through **Show tile footprint**, which is off by default. The outline is the proposed walkable top, the dots mark joining edge midpoints, and the cross is the same foot anchor used by the figurine preview. All nine variants use the same surface geometry in source-image coordinates (`components/world-tile-surface.ts`); the artwork and rocky sides are unchanged. The dots do not indicate that an edge is passable. The island would decide that from neighboring tiles. The overlay is not wired into Gameplay or physics.

**Terrain → Forest floor** previews the nine bare forest slabs alongside the existing **Grass** family. **Forest**, below **Characters**, shows nine finished Conifer Woodland 01 presets: three each for Sparse, Medium, and Dense. Each preset pairs a forest floor with separate tree sprites (`src/world-art-lab/forest-compositions.ts`). **Forest cluster** arranges six connected slabs with two different presets of each density. **Regenerate cluster** changes the mix without moving the slabs or changing the framing. Trees draw in shared ground-contact order, and the sprite-shadow painter receives all six slab tops. This is a preview, not a tree editor or a change to the island generator.

**Terrain → Forest floor** uses the regenerated `Tiles/Forest.png`, sliced at native resolution on the original grass-template grid by `scripts/extract-forest-terrain.py`. The sprites keep their original pixels and positions relative to the template, so the existing footprint overlay can show where their painted edges still deviate. The separate Forest presets and cluster retain their original intact floor sprites. The legacy `Tile Templates/Grass Hex Template.png` is only for matching those existing World Art Lab assets: red marks the top and blue the visible slab sides. Sources now live under `~/Downloads/A Long Table/Art Lab/`; see the [reference inventory](../design-bible/06-research/art-reference-index.md). New reference artwork uses [master geometry](../design-bible/02-art-pipeline/master-geometry.md).

In **Characters**, **Shadows** starts at **Contact + cast**. **Off** and **Contact** compare the same composition without some or all of the shadows. The shared `components/sprite-shadows.ts` painter takes the sprite, its ground pivot, scale, and a receiving surface. It supplies one soft contact by default; optional `contacts` give separate source-image positions and radii for feet, trunks, or other supports. The villager uses a wider, denser contact patch under each boot, with the cast shadow adding direction rather than replacing those contacts. Both layers clip to the receiving polygon. No shadow files are needed, and the component does not alter the artwork or Gameplay.

To add a figurine, put its transparent PNG in `src/world-art-lab/characters/` and add a `WorldSpriteAsset` entry in `src/world-art-lab/characters.ts`. Give it a stable ID, label, PNG dimensions, ground pivot in source pixels, and `displayHeight` in scene units. Specify `contacts` only when the default contact at the pivot is not enough. The lab creates the selector from that catalog; `components/world-sprite.ts` places and scales the image and keeps its shadows in sync on the supplied surface. No new preview code or shadow PNG is needed.

## Integrated island review

The November 15, 2026 integration brings the parallel island work into the main project:
gullies-only V2 terrain, the shared beach-road network and circular village commons,
concave sand-covered entrances and junction cleanup, continuous beach boundaries
with the inland-beak fix, varied drifting cloud shadows, optional cloud reflections,
and revised water absorption, lagoon shelves, optical ripples and caustics.
Existing tree-outline controls are retained. The original feature checkouts remain
available for comparison; they are no longer required to see these features together.

Run the main project on port 5185 and open
<http://127.0.0.1:5185/#/island?seed=902479&mainRoad=1&clouds=1&cloudReflections=1&cloudMotion=animated&water=animated>.
Roads, clouds and reflections retain their explicit on/off comparison controls and
URL persistence; this link enables all three without changing their defaults.
Use `cloudMotion=still&water=still` to pause both independent animation clocks.
Reload an already open tab to apply the integrated build.

The current water pass uses 0.78 near-surface bed transmission, a 1.5-to-5.5-unit
depth fade and warm seafoam/aqua bottom tint, with submerged vertical risers hidden.
These current values supersede older water-pass descriptions below. Water and
cloud CPU/GLSL paths are integrated together. Environment creation uses named
`mainRoad` and `clouds` options so the two formerly separate fourth-argument
booleans cannot accidentally enable one another.

Beach-road identity follows the final, unified sand mask. For example, seeds
902479 and 902486 now each have two eligible connected beaches rather than the
former three and four; adjoining sandy regions no longer create redundant
entrances. Newly enlarged or separated eligible regions can still report an
unsupported grassy connection rather than crossing protected terrain.

## Settlement placement study

The first settlement pass is an opt-in footprint study, not building or road
generation. In Whole island, enable **Settlement placement study**, or open
`#/island?seed=902479&mainRoad=1&settlements=1&water=still`. The existing commons
stays fixed. A gold circle marks a supported main-village envelope; blue circles
mark the smaller farming-settlement envelopes supported by the island's land budget.
The former fixed limit of two smaller settlements is superseded. Circles describe the whole
potential settlement, not another filled road-material commons.

The initial targets are a 24-unit main radius, 16-unit smaller radius, a two-unit
terrain margin, and a 16-unit gap between envelope boundaries. These are adjustable
layout-study choices, not physical village dimensions. Main radius (18–64),
smaller radius (12–48), gap (8–64), and countryside reserve (0–90%) are editable in
the shared panel and persist as `settlementMain`, `settlementHamlet`,
`settlementGap`, and `settlementCountryside` URL parameters.
Each smaller site also requires nearby connected field opportunity of at least
twice its disk area. Reserved field opportunity is analysis only, not visible
crops, field geometry, ownership, or a promise of future agricultural simulation.

Placement uses the final top mesh and grassy-ground classification. Full buffered
disks must fit level lowland outside sand, water, gullies and raised terrain.
Road-width-safe access is checked separately; a walkable gully landing does not
become settlement land. Existing roads remain reserved access space. Selected
envelopes stay separated, and smaller sites do not share the same reserved field
pixels. Constrained seeds return fewer sites with an explicit readout. A main
envelope that cannot fit is reported, not moved or silently reduced.

**Capacity-based count (November 16, 2026):** The default countryside reserve is
50% of reachable, buildable lowland excluding existing roads. This is a tunable
rural-composition choice, not a population or agricultural productivity model.
The intended main envelope is reserved first, including its supported land even
when the complete envelope cannot fit. Each smaller site spends its buffered
footprint plus exclusive, connected field squares from the remaining allocation.
Footprints, fields and the main reserve are not double-counted. The budget reports
usable area, each commitment, open land remaining and any countryside shortfall
already caused by the fixed main reserve. That reserve is never silently relaxed.

The planner collects terrain-safe candidates across the island before choosing
the count. Nearby alternatives in a connected clearing form an opportunity;
larger clearings can support several sufficiently separated opportunities.
It compares up to three deterministic greedy layouts, using separation, room
around the site and a modest roadside preference. The preferred layout maximizes
the count within the land/field/spacing constraints, then favors distribution.
This is a bounded layout search, not a globally optimal packing guarantee.
Roads may pass through settlement envelopes and organize their later lanes;
off-road sites remain valid too. No new road is generated in this pass.

Selection stops at land capacity or supported opportunities, not a target count.
A 32-site technical safety ceiling remains explicit in the settings and reports
a partial result if reached; it is not the normal density rule. Bounded candidate
sampling is distributed across the map instead of taking only the first region.
**Show other settlement opportunities** (`settlementCandidates=1`) adds dashed
grey outlines for unselected terrain opportunities, with budget, spacing or field
exclusions in the panel. These are alternatives, not extra villages or proven
farm-supported sites. Toggling them does not change the selected layout.

The study can run with road visualization off, using the existing road planner
only as an access/commons reference. It never changes that planner's result.
Outlines share world-space placement across software, WebGL, rotations and the
elevation plan, with normal terrain occlusion. Geometry, material, checker and
ground-mask inspections suppress the overlay. Disabling it restores the prior
presentation. The read-only snapshot includes `settlements`, settings, circle
IDs, roadside flags, field-opportunity areas, the land budget, terrain opportunities
and exclusion counts. All areas are square world units of the sampled lowland,
not total island area.

Implementation follows the terrain-suitability distinction in
[Emilien et al.'s village-generation research](https://inria.hal.science/hal-00694525),
the boundary-clearance principle described by
[Mapbox Polylabel](https://github.com/mapbox/polylabel), and connected-region
analysis explained by
[Amit Patel](https://www.redblobgames.com/pathfinding/distance-to-any/).
The implementation reuses the bounded raster-distance helper for candidate
ranking and verifies complete footprints independently; it does not add Polylabel
or claim the helper is an exact Euclidean distance transform.
Shape distortion, internal lanes, connecting paths, buildings, castle placement
and terrain changes remain separate later passes.

The fixed-commons main-envelope constraint remains independent of settlement
count. It is not permission to relocate the approved center. An explicit comparison,
`#/island?seed=5&mainRoad=1&settlements=1&settlementMain=18&water=still`,
fits the main envelope with the smaller requested radius; smaller settlement
count still follows land capacity. Defaults never shrink automatically.

## Cloud-reflection variation

The isolated reflection review runs from `a-long-table-cloud-reflections/browser`
with `npm run dev -- --port 5191`. Open
<http://127.0.0.1:5191/#/island?seed=902479&clouds=1&cloudReflections=1&cloudMotion=animated&water=animated>.
This original isolated review is preserved; reflections are also available in the
integrated main preview above.
Updates are held per tab; applying an update or reloading resets animation clocks
and retains URL settings.

**Cloud reflections** is opt-in and requires cloud shadows plus lit water's
**Surface ripples and sheen**. Unchecking it restores the prior water response.
The same seeded height-120 cloud field is sampled along the reflected viewing
ray, not along sunlight. Shape, density, per-cloud variation and drift remain
shared with shadows. A filtered version of the existing water normal preserves
broad silhouettes instead of fragmenting the reflected clouds into small shards.
Three neighboring samples lightly filter the pixel-stepped edge. Pale
blue-green cloud radiance replaces the clear-sky contribution in linear light,
using the existing angle-dependent reflection weight and sky fill. There is no
extra surface opacity, foam, geometry, texture, sampler or render pass.
The lazy JavaScript budget adds a bounded 6 KB raw / 2 KB gzip allowance for
the shared CPU/GLSL treatment and comparison controls; Home limits are unchanged.

GPU, software island water, displaced beach water and the software ocean
backdrop share the treatment. Cloud movement follows the independent cloud
clock; ripple distortion follows the water clock. Pause both for an exact still.
Unlit diagnostics, mesh inspection and elevation plans suppress reflections.
Land shading, sun shadows, water depth colors, optical transmission, wave timing
and all geometry remain unchanged.

References inspected before implementation:
[Nimue's water design breakdown, including its RiME comparison](https://80.lv/articles/how-to-build-stylized-water-shader-design-implementation-for-nimue)
for restrained stylization and separation of foam, reflection and transmission;
[GPU Gems, chapter 1, sections 1.4.1-1.4.2](https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-1-effective-water-simulation-physical-models)
for reflected eye vectors, wave normals and view-angle-dependent blending.
The reduced reflection-normal slope is an artistic filter, not a claim of
physically exact rough-surface transport.

## Run

### Scoped V2 terrain demo defaults

New terrain demos built on the Base Shapes V2 stack reuse its relief, water plane, visible seabed, cloud shadows, Custom sea fog, and Textures V2 cliffs from their shared sources. V2 renderer hosts use `APPROVED_LIGHTING_V2` through `renderLightingV2Terrain` with the host's own seed, terrain and camera; add the lighting panel and sun guide only when requested. An explicitly scoped comparison may use a different preset. Do not retrofit existing baseline studies. The individual opening defaults below remain scoped to the named routes.

**Cloud Shapes (V2)** opens at
<http://127.0.0.1:5185/studies/cloud-shapes/index.html#/cloud-shapes>.
It starts in one Oblique view on seed `902479` with clouds and waves paused.
The original clouds keep their size, placement, and drift. **Edge breakup**
(on by default) uses the coast's seeded noise to cut the perimeter at several
scales, with smaller, detached fragments confined to a narrow band around
the main cloud, like the offshore reef groups. Turn it off to compare the
original outline without moving the camera or regenerating the island.
Shadows and reflections read the same field. This study does not render
overhead cloud geometry or change the original Cloud Shadows prototype.
The **Clouds** panel shows a large, unprojected sample of the same cloud
field. **Edge strength** controls the depth of cuts, **Noise scale** changes
their size, and **Offshoots** controls the amount of detached fragments.
**Reset noise** restores the original breakup values without changing the
seed. **Generate cloud** changes the cloud field and thumbnail, not the
island or camera. Until you generate a cloud, the field follows the island seed.
Use **Top-down** to inspect the outline and **Animate clouds** to see it drift.
The URL retains both seeds, view, noise, edge breakup and motion settings; reload
does not retain zoom, pan or elapsed drift time.
Rebuild this study alone with
`node scripts/build-v2-studies.mjs public --only cloud-shapes` from `browser/`.

**Contours (V2)** opens from Home or at
<http://127.0.0.1:5185/studies/contours/index.html#/contours>.
It starts on seed `129547` in a single Oblique view with the shared seed
and camera controls and the Base Shapes V2 lighting, cliffs, water and fog.
Its sidebar exposes height and contour settings, plus the node editor. Contours mode keeps
land flat and traces the draft heights; Elevation shows the same height field
in 3D. Switch to Top-down to see the guides on a raised island, or open
<http://127.0.0.1:5185/studies/contours/index.html#/contours?coastView=plan>.
**Open node editor** shows a screen-space graph over the live island. Drag
a node title to move it, or focus the title and use the arrow keys. The
curved wires stay attached, and the study URL saves node positions. Drag
empty canvas to pan, or scroll or pinch to zoom. **Fit graph** and **Close**
are in the canvas's upper-right toolbar. Close it or press Escape to return input to the island
camera without resetting it. Previews fit the projected island silhouette,
redraw at the current graph zoom and display density, and follow the island's
rotation and Top-down or Oblique view without applying terrain elevation.

The default graph is **Base shape → Directional Distance → Erosion 2 → Terrain Output**.
Base shape supplies the existing island footprint, with its extra controls
under **Coastline options**. Directional Distance raises the footprint into
angular slopes. **Terrain Output → Peak height** sets the vertical scale
without changing the outline. The 3D island and contour tracer use the same
heightfield. Directional Distance starts from the tutorial settings but is
an independent approximation, not the Gaea solver.
[Review the result in Elevation mode](http://127.0.0.1:5185/studies/contours/index.html#/contours?seed=927319&reliefMode=elevation).
Aperture and Shear are not in the active graph. **Erosion 2** routes runoff
downhill, cuts channels, and redeposits sediment as flow loses carrying
capacity. Set **Duration** to zero to compare with the exact input. The node's
**Preview map** can show Height, Flow, Wear, or Deposits without switching the
terrain output. The erosion pass protects water, beach and coastal boundary
cells. The shoreline, terrain renderer, and contour tracer remain shared.

The browser implementation is inspired by the documented behavior of
[Gaea Erosion2](https://docs.gaea.app/reference/nodes/simulate/erosion2.html),
its [erosion guide](https://docs.gaea.app/using/using-gaea/understanding-erosion/erosion_2/index.html),
and [Gaea 2.2's precipitation update](https://docs.gaea.app/history/gaea-2.2/2.2.0.0.html).
It is a separate hydraulic solver, not a port of Gaea's internal algorithm.
It exposes duration, channel depth and scale, sediment discharge, shape
preservation, and repeatable rainfall variation. Gaea's independently
adjustable sediment classes, precipitation masks and rain shadows are not
implemented in this pass.

The [legacy graph](http://127.0.0.1:5185/studies/contours/index.html#/contours?contoursGraph=legacy)
remains available as a comparison. **Base shape** shows the finished
land mask for the current seed, including channels and islets. **Distance
from coast** previews the existing inland clearance field in world units,
measured from water or the back of a beach, with interpolation for display only.
**Guides** draws the same inland loops, ridges, valleys, and cliff tops as
Contours. Coast outlines and guide paths render as vectors. Select a node to
open its parameter inspector; click empty canvas to return to the study controls.
Base shape exposes the seed, coastline sampling and breakup controls. Distance
from coast exposes beach reach. Guides exposes the three inset and pocket
settings. The GPU computes the coastline, per-bank distance, and the main
inset field used by both the previews and the island. The CPU still generates
seed footprints, traces paths, and fits ridges and valleys. If floating-point
render targets are unavailable, the editor reports that its distance and guide
fields use the CPU fallback. Edits stay in the study URL.
While a slider moves, the island uses a coarser inland height field for its
relief and contour lines. Node previews still render at display resolution.
Releasing the slider restores the full field; keyboard edits settle after a
short pause. Guide-only edits reuse the existing coast and beach clearance.
The preview does not lower coastline, beach, cliff, or mesh resolution.
**Ridged Noise** generates a repeatable height field with its own seed,
feature scale, octaves, and persistence. **Base shape** remains the island
input, and **Terrain Output** supplies one final field to both contour tracing
and 3D elevation. Previous study URLs still open the existing guided terrain,
but changing a Ridged Noise control activates it as the height source. Use
**Terrain Output → Height source** to return to the guided comparison.
Inactive wires are dimmed. Guide influence at zero shows noise without the
guided profile; at 100% it excludes the noise. Coast distance
keeps the existing coastal strip unchanged and fades relief in farther inland.
Hydraulic erosion is not part of this pass.
**Copy setup**, beside the editor action under the seed form, copies every node
value, the graph connections, terrain settings, and a link that reopens the
study with those values. Camera pan and zoom are included in the text for
reference but are not restored by the link.
**Base Elevation Shapes** runs for every seed. It fits a crest to the dry
interior and varies the widths of its two slopes; it adds a lower summit
and a valley only where both fit, and can leave narrow banks flat. A valley
broadens into the lowland without moving the shoreline or cutting the beach.
[Review the legacy range in Oblique](http://127.0.0.1:5185/studies/contours/index.html#/contours?contoursGraph=legacy&seed=129547&reliefMode=elevation&view=1&topoHeight=26&topoSlope=21&topoInterval=7).
`129547` is a comparison seed, not a special generator path. Also review
`760784` for a single ridge, `15507` for a narrow peninsula, and `114949`
for independent ridges on two banks. **Peak height** is an upper limit
for the mountain layer; an island with less room can remain lower.
**Lowland height** sets the rolling terrain separately (default 8 world
units), even with Peak height at zero. **Slope run** changes how
far a slope extends, up to what the bank can fit. **Show ridge guides and
labels** and **Contour interval** affect the display only. **Whole-island relief**
extends the lower mountain contours into broad shoulders that continue
under the mountain flanks and blend into them, then taper toward the shore.
Seeded noise varies the width of those slopes, not the placement
of individual hills. Wide banks without a ridge use a lower version guided
by their own outline; narrow land can still stay flat. The peaks, valley
outlet, beach, and cliff rim are held. Turn the pass off to compare against
the approved peaks pass (`lowlandRelief=0`). Contours and Elevation read the
same height field. Use a smaller contour interval to inspect the shoulders.
No drainage or erosion is applied.
To update this study without restarting the shared preview, run
`node scripts/build-v2-studies.mjs public --only contours` from `browser/`.

Base Shapes and Water V2 uses the same default lighting and cliff material as
Card Placement V2 and Camera V2: Lighting V2 with hard terrain shadows and
Textures V2's World-space volume cliffs. The Base Shapes terrain, water,
fog, and comparison controls are unchanged. Rebuild just the local terrain
study with `node scripts/build-v2-studies.mjs public --only terrain` from
`browser/`; reload the study to see the new defaults.

Base Shapes V2 opens with **Custom** sea fog: **Haze strength** 40%,
**Clear-water reach** 90%, and **Low mist strength** 30%.

**Base Shapes V4** opens from Home or at
<http://127.0.0.1:5185/studies/base-shapes-v4/index.html#/base-shapes-v4>.
It starts on seed `902479` in a single Oblique view, with the V2 Lowlands relief
defaults, World-space volume cliffs, water, visible seabed, cloud shadows, and
Custom sea fog. It uses `APPROVED_LIGHTING_V2` and the opt-in `mountCameraV2`
component, including responsive framing, fixed-pivot rotation, and the
fog-covered Generate transition. The side panel uses the shared Seed and
Random / Generate controls. **Open node editor** shows the V4 terrain chain:
Island → Coastline → Coastal Breakup → Base Relief → Cliff Shape → Beach
Shape → Seabed → Terrain Output. Select a node to inspect its terrain
settings. Its eye bypasses that stage without losing its values; Island off
removes the source land, and Terrain Output off hides the result without
changing upstream previews. **Copy setup** includes every node, connection,
setting, and bypass. **Reset** on a node restores its defaults and turns it
back on. **Reset all**, next to **Copy setup**, restores every node and the
opening seed without moving the camera or rearranging the graph. Home, camera,
and graph controls share the bottom-center dock, including in the node editor.
V2 and V3 are unchanged.
To rebuild only V4 on the existing preview, run
`node scripts/build-v2-studies.mjs public --only base-shapes-v4` from `browser/`.
Reload only the V4 tab to load the new bundle; unsaved camera state resets.

**Water** in Base Shapes V2 anchors the shallow, shelf, and deep color blend to
the calm waterline. The transition follows the entire coastline, including
cliffs and islets, with broad seeded bends. Visible seabed depth can lighten
shelves and reefs, but wave height and wave normals don't shift the tint or
smear seabed color. **Deep water color** still controls the open-ocean tint.
**Shallow water width** and **Shelf water width** set the reach of the coastal
bands; **Deep water transition width** sets how far the shelf-to-ocean blend
extends. The final water defaults are 5 units of shallow water, 3.5 units of
shelf water, 9 units of deep-water transition, 0% color breakup, and 36%
opacity. Raising **Water color breakup** adds clustered, world-aligned patches
without changing the widths or offshore color.

In Base Shapes V2, **Waves** has separate **Shore wake thickness** and
**Moving wake thickness** controls for the attached band and the outer ribbon.
Defaults are 100% strength, 1.25 units thick at the shore, 1 unit of edge
softness, 4 units of travel, 1.5 units thick on the moving wake, and 100% wake
speed. Wet sand strength remains 100%. The sidebar accordions start collapsed.
Both bands follow the same continuous waterline. Their width tapers gradually
into the shore before beaches, separately from the opacity fade. The outer
ribbon blends four- and six-second release cycles along the coast at default
speed, so nearby stretches can release or rest at different times.
**Shore wake travel** at zero removes
the outer ribbon; **Shore wake speed** at zero freezes it without changing the
beach surf. **Animate waves** pauses both; **Show waves** hides only breakers.

**Lighting (V2)** opens from Home or at
<http://localhost:5185/studies/lighting/index.html#/lighting>. It uses the Base
Shapes Lowlands with seed `902479` by default, the Textures study's **World-space
volume** cliff material (wet-rock height measured from beach level), and Base
Shapes' water, arc-driven surf, still sea fog, cloud shadows, and cloud
reflections. The pinned **Lighting** header uses the space previously occupied
by the Home link for a live sun guide. Its island map shows the sun's direction
relative to the camera. The side view shows its height above the horizon.
Both sun markers respond to **Direct sunlight**, **Sunlight color**, and the
**Sun lighting** toggle. Turning the camera rotates the map without changing
the world-space sun angle. Sliders show plain-language endpoints and retain the
existing exact values and URL parameters.

The approved Lighting opening uses oblique view `2` on seed `902479`, with
Sun lighting on, direction `50°`, height `70°`, direct sunlight `1.25`,
sunlight warmth `0.5`, sky light `0.5`, and sky coolness `0%`. Terrain shadows
use **Softer farther away**, with `100%` depth and `2°` edges. Recess shading
is `100%` at `1×`, and reflected ground light is `0%`. The shared lighting
preset is also the default for new terrain demos that use the V2 renderer,
without inheriting Lighting's seed or camera. Explicit URL values take precedence.

**Reuse Lighting V2.** A demo can use the approved light without adopting the
Lighting study's island, seed, camera, environment, or panel. Add
`...lightingOverlays` to the demo's `studies` entry in
`scripts/build-v2-studies.mjs` before applying its demo-specific overlays.
That stages the existing V2 lighting renderer and the reusable components.
Keep the demo's own scene inputs and pass `APPROVED_LIGHTING_V2` to
`renderLightingV2Terrain(surface, scene, lighting)` from
`src/texture-study/lighting-terrain.ts`, using the existing
`createFlatLowlandsTerrain` surface. The scene supplies its own viewport,
camera, terrain, water, fog, and wave inputs. For a renderer adapter that
already owns the render call, `lightingV2RenderInputs(lighting)` exposes the
same sun, terrain shadows, sky tint, recess shading, and bounce inputs.

The preset, input mapping, and URL helpers live in `src/lighting-v2/settings.ts`.
Use `readLightingV2(params)` for tunable settings based on the approved preset,
or pass the demo's own defaults explicitly. `writeLightingV2` updates only
lighting keys. To expose controls, use `createLightingV2Panel` from the staged
`src/shape-study/lighting-controls.ts`; mount its `guide`, `sessionControls`,
and `controls` in the matching panel slots. The host owns the settings,
passes edits back through `update`, and supplies its mesh and camera through
`updateView`. The Lighting study is the reference integration.
Contours reads the approved Lighting V2 preset and accepts the same lighting
URL overrides, without adding lighting controls or inheriting Lighting's
opening angle. Base Shapes retains its own opening lighting.

**Terrain shadows** compares **Off**, **Crisp edges**, and
**Softer farther away** (the default). The shadow comes from the rendered contour, relief and
tapered cliffs. **Softer farther away** uses the cached blocker distance to keep
nearby edges crisp and widen the transition farther away. **Cast shadow edges**
sets the angular sun diameter (0–8°); zero gives the crisp result exactly.
**Cast shadow depth** controls direct light removed, not edge width or sky
light. Water and foam receive the same terrain visibility without changing the surf,
seabed or reflections. The world-space field refreshes for terrain or sun-angle
changes, not for mode, softness, strength or camera changes. This is a bounded
approximation, not a ray-traced penumbra.
Cliff faces trace direct-light visibility from the visible rock surface instead
of sampling the interpolated blocker map at the wall. This avoids false
self-shadow patches on sun-facing cliffs at low sun angles. Hard mode uses the
central ray; Contact hardening also samples the sun disk. Ground, water and
foam retain the cached field.
**Light color** compares **Neutral daylight** with **Late afternoon**. These
presets change only **Sunlight color** and **Sky light color**, not light direction, elevation,
intensity, sky fill, shadows, or the camera. The afternoon preset pairs pale
yellow sunlight with cooler fill instead of recoloring the rock, sand, or water.
Both sliders remain editable. **Reset sun** restores the approved direct sun,
sky, and shadow slider values without changing the shadow mode. Base Shapes and Textures keep their
own settings and baselines.

**Recess shading** (ambient occlusion) defaults to 100%. It reduces sky light on exposed terrain and rock
where nearby land obstructs the sky. Ground occlusion is baked in world space
from the final terrain and cached; cliffs sample the same geometry in front of
the visible face. Open slopes and exposed cliff crests are not darkened just
because they are near the coast. Direct light, cast shadows, the water shader,
and submerged surfaces are unchanged. **Recess shading boost** (1–5×) is under
**Advanced** and amplifies the same occlusion without extending its reach;
1× preserves the original response.
The multiplier retains at least 15% of the existing sky contribution in the
most occluded areas. Changing the sun, strength, or multiplier does not rebuild
the AO field. Both controls are disabled with no sky fill or with Sun lighting
off; the multiplier is also disabled at 0% strength. Color presets and Reset sun
keep both AO settings.

**Light reflected off the ground** defaults to 0%. Exposed rock faces can receive one local,
diffuse contribution from nearby sunlit sand or grass. It samples the existing
beach mask, surface color, and terrain; blocked paths and submerged sources
do not contribute, and grass reflects less than sand. Direct terrain and cloud
shadows affect the source. It adds light separately from sky fill and AO, with
no changes to terrain, water, fog, or the material palettes. It is not full GI.
The control is inactive without direct sun and is retained by Reset sun and
the color presets.

For a fixed comparison, add `?seed=902479&waveMotion=still&cloudMotion=still` to
the Lighting hash. Add `&sunAzimuth=135&sunElevation=15` for a lower side light,
or `&terrainShadows=0` for the same scene without cast shadows. For the cliff
self-shadow comparison, use seed `902479`, `view=3`, `sunElevation=12`, and
compare azimuths `112` and `238` with motion paused. Try seed `138560`
with that lower side light and `&shadowMode=contact&shadowSoftness=8` to compare
the offshore edge at the rocky point. Sun settings and the shadow comparison
are stored in the URL. For the color comparison, try `sunAzimuth=235`,
`sunElevation=24`, `sunIntensity=1.35`, `skyFill=0.4`, `shadowMode=contact`,
and `shadowSoftness=3` with motion paused. `sunWarmth=1&skyCoolness=0.75`
selects Late afternoon; `sunWarmth=0&skyCoolness=0` selects Neutral daylight.
Add `&aoStrength=65&aoMultiplier=3` to compare stronger ambient occlusion at the
same light and camera. Omit the multiplier or set `aoMultiplier=1` for the
original response.
For bounce, use the same light on seed `902486` with `bounceStrength=100`
and compare against 0%. The effect is intentionally local; islands without
a visible rock face near directly lit ground can show little or no change.
Reloading resets the
camera and animation clocks. To rebuild only the local Lighting bundle without
rebuilding the other studies, run `node scripts/build-v2-studies.mjs public --only lighting`
from `browser/`.

Requires Node.js 22.12 or newer.

```sh
cd browser
npm ci
npm run dev
```

Open <http://localhost:5185/>.

**Current V2 ascent rule:** Gullies only. Generated stairs and their fitting/fallback code are retired. Earlier dated notes mentioning V2 stairs describe superseded behavior; the gully-only decision below is authoritative. The shared road now continues through a reachable gully onto its upland; it never targets an unbuilt source connection.

**Current beach-road origin rule:** Only connected coastal sand patches of at least 512 square world units qualify for roads. Smaller shores remain untouched and do not influence commons placement or count as failed connections. The road readout counts eligible beaches and separately reports small shores skipped. This supersedes the earlier one-road-from-every-beach rule; beach and island geometry are unchanged.

**Current beach-road connectivity rule:** The beach network and village commons do not require uplands or a supported gully. Flat islands also receive a shared lowland center. A reachable gully adds an optional shared approach and climb; it never gates beach-road generation. Each commons mouth has an aligned outer lead-in so a valid route is not rejected because its final grid step points sideways or back out. Roads may share an existing mouth when no additional spaced entrance fits, rather than dropping an otherwise reachable beach. Full-width grassy clearance, settlement frontage and the small-shore exclusion remain unchanged. The earlier gully-required behavior is superseded.

**Commons-region correction (November 16, 2026):** Among regions with equal eligible-beach access, prefer one containing a reachable gully before comparing approach distances. A region without gully access must not win by treating its missing approach as zero distance. Within the selected region, retain the existing beach-distance and gully-proximity scoring. Seed 902506 covers this regression: both beaches connect to commons near the gully, and the road climbs to the sixteen-unit summit. Its constrained crest still reports a partial result because no open arrival meets the existing clearance rules; terrain and arrival standards are unchanged. Flat islands retain their lowland-only network.

**Beach entrance rule, corrected November 15, 2026:** The earlier small-flare and road-fading-onto-sand treatment is rejected. Each path opens into a concave funnel: quarter-circle shoulders widen from the four-unit road toward the beach, with an eight-unit fillet radius. Their width follows distance to the actual dry-sand boundary, not a straight invented beach edge. Only supported lowland grass is overlaid; the beach itself is never recolored or reshaped. Beach sand covers the mouth and thins inland over the road, reaching farther along the edges than the center. It uses the existing dry-sand texture and finish, not a new sand tint. Small deterministic variations affect the inland reach rather than adding scattered grain. Shared trunks, commons, wet sand, lower treads and island geometry remain unchanged by the entrance treatment. Oblique views, turns and the elevation plan share the same world-space shape and sand field; diagnostic masks retain the original materials.

The visual target is Bharat's concave funnel and sand-carry direction. The inspected [sandy dune-path photograph](https://commons.wikimedia.org/wiki/File:Sandy_path_leading_to_the_sea_shore.jpg) supports a continuous sandy entrance, not a separate road tip painted onto the beach. This replaces the earlier pass without changing its bounded 4 KB raw / 1.5 KB gzip allowance or Home budgets.

**Junction and commons correction (November 15, 2026):** The village commons is now a true twelve-unit-radius circle, sampled on the one-unit pixel grid. Seeded radial lobes and the former two-unit outline quantization are removed. This supersedes the irregular-commons description below; the conservative site/frontage reservation remains unchanged. Road mouths still attach to its boundary rather than crossing its interior.

Beach approaches reserve an eight-unit inland lead before searching or merging. The road-to-mouth tangent may curve within a 45-degree inland cone; the cubic mouth preserves its road tangent and still meets the beach boundary normally. Full widened-footprint fitting, rather than a rigid near-straight heading cutoff, remains required. Up to eight spaced entrance candidates per connected lowland region can be tried. The complete widened footprint is checked with the same coverage routine used to draw it, so a supported centerline cannot hide a clipped shoulder. Unsupported sites are rejected rather than straightened into elbows. Remaining abrupt approach corners are rounded with terrain-checked tangent joins, preserving already shared tails; candidates retaining turns of sixty degrees or more are rejected. A three-unit morphological closing of the combined beach/road outline fills small reentrant grass wedges locally at beach junctions, without blurring the pixel grid, changing sand, crossing protected terrain, or modifying the commons. The approved broad concave funnels and inland sand carry are retained. The lazy-loaded fitting and outline code has a bounded additional 2 KB raw / 1 KB gzip allowance; Home limits are unchanged.

**Ground-level gully junctions (November 16, 2026):** A gully's visible, flat terminal pocket at height zero is walkable ground shared by the lowland road network, not an obstacle to route around. The shared approach begins at the uphill edge of that landing, where the actual grade starts. Beach branches can merge across the landing into the same commons-bound trunk; the uphill continuation starts at that same network endpoint. This removes artificial beachward hooks caused by excluding the entire gully footprint, without adding separate crossing road strips. The exception is limited to the last flat, zero-height pocket: slopes, banks, raised pockets, beach sand and unsupported mesh remain blocked to lowland planning. Commons and settlement frontage remain outside the landing. Terrain and beach masks are unchanged.

**Current road-layout rule (November 15, 2026):** Roads form a shared network rooted at the commons, not independent overlapping beach-to-center lines. Aligned approaches within 45 degrees seek a merge when they remain within six road widths for six road widths of travel and can retain at least six road widths of shared trunk. Actual road contact joins immediately, even when the original commons mouths differ. Only the new branch is curved into the junction; it then follows the existing root-directed geometry without splitting again. Crossings encountered during shaping are absorbed into the first existing road rather than left as X junctions or triangles. Roads terminate at the commons boundary and blend into its filled surface. Full-width clearance is required for every merge, so nearby roads across cliffs or sand never snap together.

Long approaches prefer open lowland corridors over cliff-hugging shortcuts. New, unshared stretches can take a broad, deterministic bow into clear ground, capped at five road widths of displacement and 25% additional length per shaping operation. The bow fades at its ends and contracts near obstacles; short roads and constrained corridors need not curve. Shared trunks are never reshaped independently for each beach. This supersedes the earlier same-mouth-only merge and shortest-distance-led appearance; commons siting and island geometry remain unchanged.

**Upland road continuation (November 15, 2026):** The optional shared commons-to-gully branch continues over the existing gully floor to an open arrival on the reached upland. This supersedes the earlier stop-before-the-climb rule, not the shared-network rules or gully geometry. The lowland branch normally reserves a terrain-checked four-to-eight-unit aligned lead at the foot. A nearby commons can connect directly at its facing perimeter instead of rejecting an otherwise aligned short approach. If a gully's nose meets beach sand, candidate side exits from its flat lower pocket are retained across connected lowland regions; the road does not cross sand or reshape the gully. The four-unit road follows the slope sections at their actual heights. Its internal turns now use true tangent circular arcs, preferring a three-road-width radius and never shrinking below two road widths. Straight-run space is reserved along both adjoining legs, with neighboring turns sharing the available length. This supersedes the earlier small quadratic rounds and quarter-size fallback, not just at the summit but throughout the climb. A side-entry bend uses the selected entry's position along the flat terminal pocket rather than detouring through its midpoint. Full-footprint fitting keeps the complete road width plus a half-unit spare shoulder on floors at least three road widths across; narrower gullies retain a quarter-unit shoulder instead of rejecting an otherwise supported broad turn. Banks, cliff faces, beach sand and other elevations at the same map coordinates are not painted. Full-climb circular fitting has a bounded additional 2 KB raw / 1 KB gzip lazy-code allowance; Home limits are unchanged.

At the crest, the arrival is fitted as one heading-continuous road rather than a short lead connected to a separately chosen endpoint. Candidate curves preserve the outgoing gully tangent, use a minimum centerline bend radius of two road widths, and meet any final straight tangentially. Turning is capped at 120 degrees and travel at twelve road widths. Short optional leads are tested as part of the complete curve, never as forced elbows. Endpoints are ranked together with turn and curvature costs; candidates requiring tighter bends or unsupported road footprints are rejected and alternatives tried. The arrival endpoint must still have ten world units of clear ground in every direction, keeping the road edge at least eight units from higher tiers or drops. This supersedes both the earlier straight stub and the grid-connector-then-rounding approach. The rules apply to all seeds without seed-specific overrides. No castle footprint, gate, courtyard or second commons is placed. A constrained summit retains the fitted climb with an explicit partial result rather than forcing an extension. Missing connections to existing lowland gullies also report a partial result instead of describing the island as having no gully approach. The existing road toggle controls the entire route, including software, WebGL and elevation-plan rendering; material and ground-mask diagnostics stay unchanged. `mainRoad.ascentRoad` in the read-only snapshot reports status, height-bearing points, the summit entrance and any supported arrival; `mainRoad.uplandIssue` explains a missing lowland connection. Flat islands and gullies disconnected from the lowland network do not gain invented climbs.

**Main-road prototype:** In Whole island, enable **Main road prototype**, or open `#/island?seed=902479&mainRoad=1`. Four-unit-wide beach approaches meet a filled village commons on broad lowland grass below the uplands. The commons uses the same sunlit road material and a true twelve-unit-radius circle with one-unit pixel-stepped edges. Site selection prioritizes reachable beaches, then balances their approach distances with proximity to a supported gully. Six units of surrounding frontage are required, beyond the commons boundary and road clearance; this is a planning allowance, not a building placement. Roads use spaced, gently flared mouths, with nearby approaches sharing a trunk and entrance. Searches stay outside the commons until their assigned mouth. One optional shared upland branch continues through the gully as described above. No circle is squeezed into narrow terrain and no fallback gully is invented: disconnected beaches and unsupported sites are reported explicitly. This is a provisional settlement anchor only, with no buildings, props, fields, bridges or terrain changes. Planning uses the visible top mesh, final sand mask and full-width clearance. The toggle defaults off, persists in the URL, and restores original ground when disabled. Oblique views, quarter turns, and the elevation plan share the same world-space network; the plan retains its elevation colours outside the roads. Blockout and material/mask diagnostics retain their existing meanings. This is a visual layout test, not gameplay navigation integration. Shared-network junction and curvature planning add a bounded 2 KB raw / 1 KB gzip to the earlier 9 KB / 2 KB prototype allowance, for 11 KB raw / 3 KB gzip total; initial-load budgets are unchanged.

Home groups the library into V5, V4, V3, V2, V1, and Shared. Cards open the demos directly. Alternate views are linked below their related cards, and old `#/demo?id=<id>` bookmarks redirect to the demo. When adding a demo, update `src/pilot/demo-catalog.ts` and add a real capture to `public/demo-thumbnails/`. The build writes the standalone studies to `dist/studies/` alongside the main app. Run `npm run build && npm run preview` to exercise all of them locally without starting separate servers. Home does not mount a game scene. Old `#/foraging` and `#/trees` links open Foliage. Hash destinations and assets work in static project subdirectories. In `#/foliage?tab=trees`, the ground always matches the preview backdrop; **Sun and shadows** starts enabled and controls the cast shadows on the existing individual and layered tree previews. It shares the island sun's settings, defaults and URL parameters, but uses a 2D pixel approximation rather than the island's terrain shadow map. The transparent tree PNG export remains unchanged; this does not yet place trees on the island.

The first plant-family pass updates only `#/foliage?tab=moss`: muted tree-adjacent palettes, broad upper planes, shaded lower skirts and fewer surface marks, while retaining the three moss shapes, seed recipes, sizes and mirrored facing. Other plants and the approved trees are unchanged.

The berry-bush pass gives `#/foliage?tab=bush` its own tree-adjacent foliage and berry palettes, quieter bark and seeded crown masses built from the approved tree lobe outline. New leaf silhouettes move berry positions, but the same seed still reproduces each bush and the crop count, growth, gathering, wind and 40-by-48 export remain available. Grass, other plants and the approved tree artwork are unchanged.

The approved right-panel UI was migrated into this main project on October 28, 2026. `src/pilot/` is the shared application shell and adapters, not a separate app or checkout. Character includes Bunny, Bear and Cat with Creation, Motion and Customization. Foliage contains all 16 asset editors, including Trees. Island retains V1, V2 and their journals, all inside the shared shell. Navigation retains terrain editing and route inspection. Generate stays pinned above each explorer's scrolling controls. There is no global experience tab strip.

The retired standalone UI and frozen UI deployments have been removed. The `a-long-table-web` development entry is only a loopback redirect to this app, not an alternative UI. Its old port 5193 preserves the route and seed while forwarding to port 5185. Use this main project for all feature work.

Island Explorer defaults to V2's whole-island generator at `#/island?seed=77`. Every normal generation runs procedural coastal placement as well as the seeded terrace-composition and connectivity rules. The experimental winding channel belongs to the separate Base shapes demo, not Island Explorer. There is no coast-study dropdown, fixed-seed enablement or extra cove/neck focus control. Old `coast=cove` and `coast=coordinated` browser URLs now open the normal generator too. Explicit `version=v1` retains the historical terrain. The standalone Landform study, comparison sheet, shape-review storage UI, exclusive generator, duplicate reference renderer and thumbnail have been removed. Old `version=v2&source=reference` links report removal with a Home recovery link. Shared geometry, mesh and rendering helpers remain in use by Island Explorer; no package dependency was exclusive to the removed study. V2 remains non-playable and contains only the environment, without the former rabbit scale references.

The V1 Island generator (`browser-seeded-highlands-v4`) preserves the first 24 highland layouts. If none connect, it tries 24 deterministic mass-placement variations while retaining the seed's elevation-coverage targets and coastline. This repairs cramped summit layouts such as seed 71 without relaxing ramp clearance or substituting a flat island. Exhaustion still reports an explicit error.

V2's Whole island preview selects seeded height compositions from **0, 8, 16, 24, 32 world units**, with summits capped at 32 and adjacent height gaps at 16. Islands vary their maximum height, terrace count and coverage instead of always using the V1 20/48-unit proportions. Supported islands receive one to three raised tiers; some are intentionally flat. Each selected tier is a coherent, sufficiently broad landform, not per-cell height noise. Masses can be offset, elongated or lobed, with separated raised landforms where space supports them; dense multi-tier stacks use tighter placement constraints. The chosen composition stays fixed across bounded connectivity retries, and every selected tier must be present. The subsequent coast pass can reshape unprotected lowland coast and expand sand without changing this height composition, raised terrain or stair supports.

`world.elevations` contains logical terrace indices; `world.elevationHeights` supplies their actual world-space heights. Mesh generation, surface queries, stair rise/count, shadows, scale placements and elevation-plan colors all use this mapping. V1 and legacy fixtures without this metadata retain `[0, 20, 48]`; malformed V2 height metadata fails explicitly. The **Terrace heights** readout lists the current composition, and seed URLs reproduce it through reloads and projection changes.

Whole island now defaults to **Environment**: V1's habitat field drives world-space turf, meadow, moss and worn earth, with wet/dry sand and calm, terrain-led coastal water. Terrain receives directional light from its actual triangle normals and a geometry-based sun-view depth map. The same sun lights beaches, cliffs, stair treads and risers, submerged shelves and the full-scene ocean, including island shadows cast beyond the shoreline. Sky fill remains separate from shadowed direct sunlight. Supported 3D Environment views use the same GPU presentation at rest and during turns; the software rasterizer remains the art reference, elevation-plan renderer and explicit unsupported-graphics fallback. Normal water has gentle surface motion, updating at most eight times per second at rest without re-shading land or resampling shadow visibility. Earlier streaks and shore ripples remain available only through layer inspection; normal sandy shores use the beach wash described below. Hidden tabs stop animating, paused water schedules no idle frames, and navigation disposes the animation.

**Cloud-shadow prototype (November 15, 2026):** `#/island?seed=902479&clouds=1` enables drifting cloud shadows without cloud geometry. The **Cloud shadows** controls enable the effect and pause its motion independently of water; `cloudMotion=still|animated` persists the motion choice, with reduced motion starting paused. Clouds remain opt-in for review. Following the user's visual correction, rounded, scalloped silhouettes replace the rejected two-octave noise and nested transmission bands. Each cloud unions seven overlapping lobes into one flat mask with 0.63 sunlight transmission; overlaps never accumulate darkness or show internal lobe boundaries. Seeded size, orientation and placement vary the shapes. The single field drifts at (3, 1.5) world units per second, roughly eleven times the previous primary wind, without a second moving layer or shape evolution. It tiles every 3072 world units and loops seamlessly every 2048 seconds. Projection along the sun onto a height-120 cloud plane and the one-unit sampling grid are retained. Sunlight dims while sky fill is preserved. Terrain uses a cached ambient-only companion atlas and linear-light interpolation; water and foam attenuate direct light and sun highlights with the same field. GPU animation changes uniforms only, with no new draws, animation-time texture uploads, surface bakes or shadow-map samples. When enabled, each terrain atlas gains one RGBA companion texture and the terrain shader uses two samplers; water retains its existing eight. The software fallback caches sunny/ambient terrain and uses the matching field. Unlit diagnostics, mesh inspection, blockout and elevation plans suppress the treatment. Terrain, beaches, material palettes and water geometry are unchanged.

**Cloud scale revision (November 15, 2026):** The field now uses a 2x world-space scale for both silhouettes and gaps, reducing cloud count per unit area to one quarter of the preceding version. Cloud centres are spaced on 384-unit cells instead of 192-unit cells. The repeating tile is now 6144 world units and the seamless loop is 4096 seconds, superseding the dimensions above. Drift remains (3, 1.5) world units per second; single-tone shading and the one-unit projected sampling grid are unchanged.

**Cloud variation revision (November 15, 2026):** Each cloud now retains seeded variation in size (75-130% of the nominal silhouette), proportions (0.85-1.15 width factor with reciprocal height), outline fullness (0.85-1.10 lobe-offset factor), and direct-sun transmission (0.55-0.75). Placement jitter increases to +/-88 world units per axis around the existing 384-unit cell centres, producing wider and narrower clear gaps without increasing cloud count. Traits depend only on cloud identity and world seed, never time or terrain height. Every cloud still has a single flat tone across its unioned lobes; separate clouds that touch use the darker transmission once, never additive shading. Speed, direction, crisp one-unit stepping, ambient fill, spatial tiling and the seamless time loop remain unchanged. CPU and GPU use the same traits and overlap rule.

The isolated review preview runs with `npm run dev -- --port 5189` from the cloud-shadow worktree's `browser` directory. It retains the existing held-per-tab update behavior; applying updates or reloading resets runtime clocks while preserving URL settings. Main's port 5185 and the road prototype's port 5188 are not changed. Cloud integration adds a bounded 12 KB raw / 3 KB gzip aggregate JavaScript allowance; initial-load limits are unchanged.

**Base-water redesign, pass one (November 13, 2026):** V2 uses restrained blue-green offshore water, depth-tinted shallow formations and a small dark contact at rocky edges. Seeded offshore variation spans at most four byte levels per channel; it no longer invents turquoise depth channels. Earlier surface streaks, shore ripple shading and foam default off, without a new comparison mode. `water=still` and older animated links remain loadable.

**Water surface, pass two (November 13, 2026):** Normal V2 adds three long, predominantly aligned analytic wave normals, soft sun highlights in broad broken groups and a restrained angle-dependent sky sheen. These are surface-lighting effects, not displaced geometry, scrolling color streaks, mirrored land or screen-space reflections. The camera-to-surface direction is derived from each orthographic projection and rotated into world space during turns. Direct response uses the existing sun direction, intensity, warmth and cached shadow visibility; sky reflection follows Sky fill and adds no glow with both light sources off. A weak Fresnel blend overlays the existing depth/transmission composite, retaining shallow sand, squared shelves and deeper gaps. The same equations drive GPU, software reference and full-scene software backdrop. Animation adds uniforms and shader arithmetic, with no textures, samplers, render passes or animation-time bakes. Pausing freezes the surface exactly; reduced motion starts paused. **Water Surface ripples and sheen** in Layers can disable this treatment; when all motion treatments are off, the motion button is disabled and no idle frames are scheduled. Water level, terrain, seabed geometry, depth fields, transmission, camera behavior and sun defaults are unchanged.

**Beach wash, revised pass three (November 13, 2026):** Normal V2 uses a visible 5.12-second local run-up and slower retreat, with seeded phase offsets between beach groups. A height-aware implicit shoreline surface rises by up to 2.15 world units locally, covering and uncovering the existing low beach treads and risers within eight units of the coast. Water depth over the sand controls its transmission; a broken foam edge and short, deterministic wet-sand afterimage make the retreat readable. This replaces the earlier faint, four-unit overlay restricted to the lowest tops. The offshore sea level, terrain/seabed geometry, underlying material palettes and shelf depth colors stay fixed. Only local foam changes submerged shelf appearance; there is no animated shallow-color wash. This is analytic water coverage, not a displaced mesh or fluid simulation. GPU and software share height, coverage, foam and wetness equations. Eligibility uses the existing terrain alpha marker on GPU and a visible-beach mask in software, without new GPU textures, samplers, render passes or animation-time bakes. **Water Beach wash and foam** in Layers controls the complete treatment, including URL persistence; `layers=water:shoreFoam=0` disables it. It shares the existing water clock, exact pause, reduced-motion default and turn behavior. Mesh inspection suppresses wash. Signed coast distance remains encoded from -8 through 24 world units. Distance and phase now use paired 16-bit values across the existing linearly sampled coastal/detail channels so steep water-height intersections do not amplify byte quantization. The independent depth field and 128-unit optical sampling reach are unchanged.

`island-water-depth.ts` reuses the terrain's top-down rasterizer to cache vertical depth from actual top faces, independent of the viewing camera. Existing shallow tops retain their depths; gaps and regions beyond the finite seabed deepen through a bounded 32-unit continuation to the 16-unit optical range. Dry land is not a continuation source. The field is limited to 4,194,304 samples, and replacement geometry invalidates it; camera and sunlight changes do not. This is rendering data, not added seabed geometry.

The shared water-color module contains both software and GLSL absorption/transmission equations. Body color samples world-space foundation depth in the whole-island coastal slope pass below; isolated optical fixtures retain their actual-depth reference. The actual visible surface depth controls sand/rock transmission, without the former 12-unit shore-distance cutoff or beach-weight visibility mask. The GPU packs vertical depth into the existing coastal texture's alpha channel, without adding texture samplers or render passes. Exposed terrain, beaches, seabeds, material boundaries, water level, sun settings and camera behavior are unchanged. Offshore displacement, persistent wet-sand history, land reflections and caustics are deferred.

**Beach-local water geometry (November 13, 2026):** This supersedes pass three's compositing-only water coverage. A procedurally tessellated, non-overlapping beach band extends eight units inland and eighteen offshore, with one-world-unit vertices. Signed shore distance provides the across-beach coordinate and its gradient provides the local orientation, so opposite shores receive approaching waves from opposite directions. Phase noise is sampled at the projected coastline, keeping each crest synchronized across its approach and run-up rather than introducing a second timing gradient offshore. A single shared shader displaces that geometry using the existing 5.12-second wash phase; the approaching crest, run-up, foam and retreat stay connected. The ocean remains at its existing level. Terrain depth clips the moving water against treads, risers and foreground land; mesh depth/culling handles water self-occlusion. Global analytic wave normals fade toward calm near sandy shores while the local mesh supplies its own normals. Cliff contacts and offshore shading are preserved. The older optional shore-ripple pattern now travels shoreward rather than offshore.

The mesh adds one cached vertex buffer and two draws (a depth prepass and one transparent color pass) when **Water Beach wash and foam** is enabled, with no new textures or samplers and no animation-time CPU samples, mesh uploads or bakes on the GPU path. The depth prepass prevents overlapping projected crests from accumulating extra transparency. It shares pause, reduced motion, turn timing, layer visibility and inspection suppression. The software reference rasterizes the same displaced mesh, discarding transparent fragments before depth writes; this path is deliberately more expensive than GPU presentation. Terrain/seabed arrays, material palettes, depth-field generation and the optical equations are unchanged. Local coverage, foam and added water depth can change the appearance of covered sand, not the underlying material. The aggregate JavaScript allowances increase by 10 KB raw and 3 KB gzip for mesh generation, shared shader integration and the software reference; initial-load limits are unchanged.

**Water optics, pass four (November 13, 2026):** The first 0.75 units of water retain their previous clarity. A smooth depth fade then reduces middle-shelf contrast and completely hides the bottom at 5.5 units, without recoloring seabed materials or changing body-water colors. Surface normals gently refract the bottom, capped at 1.5 world units and faded out at shore contacts and in very shallow water. The local beach mesh uses its own normals; offshore water uses the existing analytic normals. Four-tap, depth-guarded sampling rejects exposed/foreground land, missing bottom, different surface markers and shelf-height jumps instead of dragging those pixels into the water. GPU and software use the same offsets and sampling rules. Refraction follows **Water Surface ripples and sheen**, independently of sunlight; disabling it retains depth fading. There are no new textures, samplers, render passes or animation-time GPU bakes. Pause, reduced motion, rotation, local crest/foam/run-up timing, terrain geometry and the underlying palettes are unchanged.

**Gentler, coherent shore fronts (November 14, 2026):** This supersedes pass three's widely staggered beach timing. Seeded local phase variation is capped at 0.01 of the existing 5.12-second cycle, so even the full phase range arrives within 51.2 ms rather than sweeping along a beach. The offshore crest is lowered from 0.95 to 0.78 world units, broadened, and established earlier offshore instead of growing a hump during its visible approach. Maximum run-up drops slightly from 2.15 to 2 world units; the highest marginal sand tread is no longer fully flooded. Vertex displacement, local normals, foam and sand contact use the same cycle in GPU and software. Wave period, reach, slower retreat, depth fading, refraction, terrain/seabed geometry and underlying palettes are unchanged.

**Staggered beach groups (November 14, 2026):** Separate beaches now receive different seeded cycle offsets instead of all breaking together. Groups follow connected exposed sand edges, including corners, rather than tiles or a continuously varying coastal timing field. A seeded starting offset and golden-ratio step spread their arrivals around the existing 5.12-second cycle without a repeated coastwise order. Every point on a connected beach shares exactly the same phase, preserving its coherent incoming front and synchronized offshore approach/run-up without a sideways sweep. Mesh displacement, normals, foam, wet sand and terrain contact all consume that same phase in GPU and software. The gentler crest shape, run-up height, period, reach, retreat, optics, terrain and palettes are unchanged. Connected-beach timing adds a 1 KB raw aggregate JavaScript allowance; initial-load and gzip limits are unchanged.

**Shoreline integration (November 14, 2026, in review):** The approved wave geometry and connected-beach timing stay fixed. Foam begins as a narrow broken front, then leaves weaker, world-anchored porous patches in the covered water behind it; those patches thin and dissolve before the wash cycle ends. Three bounded analytic history samples retain a fading wet-sand trace without storing runtime history. Coverage, foam and wetness feather out between beach weights 0.6 and 0.9, avoiding a hard overlay edge at mixed beach/cliff contacts. Rocky water contacts receive a separate broken pulse capped at 0.14 foam coverage, confined to the first 1.8 world units on the water side, without displacement or run-up onto rock. Both contact treatments follow **Water Beach wash and foam** and the existing inspection/layer suppression.

The local mesh now adds its own slope to the same coast-damped offshore normal used by the underlying sea. A flat local edge therefore matches the base-water normal, and the outer flank gradually retains offshore surface motion instead of replacing it with a different sheen/refraction direction. GPU and software share the foam, wetness, rock-contact and normal-composition equations. No textures, samplers, render passes, mesh uploads or animation-time GPU bakes are added. Crest height, run-up height, reach, wave period, per-beach offsets, depth absorption, refraction limits and guards, terrain/seabed arrays and underlying material palettes are unchanged. Shared CPU/GLSL contact logic adds 3 KB raw and 1 KB gzip to the aggregate JavaScript allowance; initial-load limits are unchanged. This batch is a visual-review candidate, not user approval.

**White surf and softer seabeds (November 14, 2026, in review):** This supersedes the weak foam and 5.5-unit optical cutoff above, not the approved wave geometry or connected-beach timing. Breaking foam has a broad, dense near-white interior, an irregular porous fringe and larger world-anchored trailing patches that erode into lace before the cycle ends. Foam is lit as a separate diffuse surface and composited after bottom transmission, refraction and water sheen; dense foam therefore hides blue water and seabed detail rather than inheriting their transparency or gloss. Foam can supply its own coverage within the existing local water mesh. Sunlight, cast shadows and sky fill still affect it, with no emission when both light contributions are off. Rocky contact remains narrow and weak.

The first 0.75 units retain their transmission and sharp bottom detail. Beyond that, stronger depth attenuation hides the bottom completely at 3.5 units. A five-world-unit feather suppresses finite seabed silhouettes before the mesh ends, using the reconstructed bottom position rather than the water-surface position so it stays attached through views. It does not fade a bed just for meeting dry terrain. A cached seven-by-seven world-space depth average softens body-water color transitions without changing actual bathymetry. Bottom detail uses a depth-dependent five-position filter, each position guarded and bilinear, with a radius capped at 1.8 source pixels. Every tap rejects exposed or foreground land, missing bottom, different submerged markers and shelf-height jumps. This softness and depth attenuation remain active when **Water Surface ripples and sheen** disables animated refraction.

GPU and software share the optical, foam and coverage equations. The finite-bed mask occupies the previously unused red channel of the existing ocean-shadow texture; its alpha remains shadow visibility. No new GPU texture, sampler, render pass, mesh upload or animation-time bake is added, but visible submerged detail costs additional guarded samples. Cached optical fields invalidate with geometry and reuse the existing bounded depth allocation. Terrain/seabed arrays, material palettes, wave displacement, run-up, period, per-beach offsets, wet-sand history, pause, reduced motion and held per-tab updates are preserved. Aggregate JavaScript allowances increase by 4 KB raw and 1 KB gzip for these shared optical fields and shaders; initial-load limits are unchanged.

When `OES_standard_derivatives` is available, the local water shader reconstructs pixel-center shoreline attributes from the projected triangle plane. This removes hardware vertex-subpixel snapping from high-contrast foam interpolation without moving vertices or changing raster coverage. `data-shore-interpolation="pixel-center"` identifies this path. Without the optional extension, WebGL retains raster interpolation and nearest terrain detail, reports `data-shore-interpolation="raster"` and emits a warning; foam details can differ from the software reference on that path. GPU/software comparisons exclude only a measured `SUBPIXEL_BITS` bound around individual mesh triangle edges, where hardware may select an adjoining triangle, while retaining white-coverage, mean-error and protected-land checks.

Research basis: [Crest foam generation, shading and dissipation](https://docs.crest.waveharmonic.com/Manual/Appearance/Foam.html), [depth-dependent underwater fog rather than sheet transparency](https://catlikecoding.com/unity/tutorials/flow/looking-through-water/), and [Epic's water absorption, scattering and softened underwater sampling](https://dev.epicgames.com/documentation/en-us/unreal-engine/single-layer-water-shading-model-in-unreal-engine). The particular thresholds and analytic foam pattern are this project's stylized implementation, not values prescribed by those sources. This remains a visual-review candidate.

**Softer foam trail and slower arrivals (November 14, 2026, in review):** This supersedes the bright porous residue and 5.12-second timing above. The breaking front retains its dense white core and irregular fringe, but the trailing foam is now a low-contrast continuous blend back into blue water, feathered over 7.6 world units rather than thresholded into white speckles. Its opacity fades progressively through retreat, with only four-percent broad cell modulation and no high-frequency pores in the trail. The trail holds its furthest run-up position during retreat, avoiding a second moving band. The complete beach-wave cycle now lasts 8 seconds, slowing approach, run-up and retreat together while retaining coherent fronts and the same per-beach phase offsets. Eight seconds divides the shared 2560-second water clock exactly, preserving continuity at wrap. Crest shape, displacement height, reach, wet-sand history equations, rock contact, offshore motion, optics, terrain, seabeds and material palettes are unchanged. GPU and software share both changes; pause, layers, reduced motion and held per-tab updates remain intact.

**Depth palette, quiet variation and tapered wave ends (November 14, 2026, in review):** Normal water now has three editable encoded-RGB anchors: shallow blue, middle blue and the retained offshore colour. A continuous cubic/quintic blend follows the existing smoothed, camera-independent terrain depth, including its bounded offshore continuation. Hiding the seabed does not remove this colour geography. The original seeded scalar patch field is reused for gently moving, bilinearly sampled world-space colour variation. Noise strength blends from shallow to deep using the same depth response; conservative initial amplitudes are two shallow and half a deep colour byte, not white marks or moving depth contours. Drift closes continuously over the shared 2560-second clock for every supported speed and scale. The existing sunlight/sky response remains separate.

**Water art** exposes three native colour pickers, depth-blend softness, shallow/deep noise strengths and wave-tip softness. **Advanced water** adds middle/deep anchor depths, patch size and drift speed. Values are validated, saved in the URL and shared by GPU presentation, software reference and the full-scene fallback backdrop. **Reset water** changes only these settings; it does not regenerate terrain, change sunlight/layers/view/zoom or restart paused water. Noise contributes to motion eligibility independently of sheen and foam; zero speed, zero amplitudes or disabled colour patches remove that contribution. Pause, reduced motion, hidden-tab suspension and held per-tab updates remain intact.

Local waves reuse the existing continuous beach-support field to soften their ends. Crest/run-up, coverage and foam each apply the support attenuation once, leaving full-strength beach interiors and the eight-second phase groups unchanged. The shared analytic normal includes both across-shore and beach-support derivatives. The cached mesh appends two beach-gradient attributes; GPU pixel-centre shoreline reconstruction includes them. No new terrain geometry, ribbon mesh, texture sampler, render pass or animation-time GPU upload is added. This is support-field tapering, not an explicit along-beach endpoint-distance model.

**Seed 153028 submerged-shelf regression:** The apparent shelf protrusions were reproduced in both GPU and software output; the submerged geometry never exceeds the fixed sea level. Disabling bottom visibility removes the patches, while disabling refraction does not. The added displaced-water column previously attenuated only by vertical height, leaving shallow shelf silhouettes too readable behind the wave. Its transmission and underwater blur now account for the added column along the viewing ray. Flat-water clarity, real shelf heights, underlying materials and the finite-bed feather remain unchanged. Regression coverage uses a neutral water palette so a brighter new colour cannot merely hide this issue.

The aggregate JavaScript allowance increases by 20 KB raw and 6 KB gzip for settings, controls, shared palette/noise, taper derivatives and wave-column optics. Initial-load budgets are unchanged. Palette and strength defaults are review settings, not final visual approval; fish, caustics, mirrored land and a day/night cycle are not introduced.

**Whole-island coastal slopes (November 14, 2026, in review):** Body-water colour now follows a continuous submerged foundation around the entire landmass, including rocky coast, rather than the smoothed depths of finite beach shelves. A seeded broad field varies the slope's reach; sandy coasts and accepted coves broaden it further. Slope widths are cached on an eight-world-unit grid and interpolated continuously, so presentation sampling does not repeat nearest-coast searches or noise generation. A shallow inner grade descends quadratically through a long outer transition into the retained offshore sea, completing before 120 world units and inside the existing 128-unit water-field border. The rocky-coast reference retains shallow-anchor water beyond 40 world units, rather than concentrating the full transition in a narrow outline. The default shallow and middle anchors are more saturated turquoise, with less red; the offshore anchor remains `[45, 100, 113]`.

This foundation is rendering bathymetry, not a new visible seabed mesh. Actual submerged tops, their stepped geometry, bottom transmission, refraction and finite-bed visibility still use the existing optical geometry. Finite bed edges cannot stamp their silhouettes into body-water colour. GPU and software sample the same foundation; the GPU continues to pack depth into the existing coastal alpha channel, with no new texture, sampler or render pass. The full-scene fallback reaches its unchanged deep-water backdrop before the coastal field ends. The eight-second beach-wave geometry, white surf, connected-beach offsets, terrain, source world arrays, seabed palettes, sunlight, pause and held-update behavior are unchanged.

Existing explicit water-colour URL settings remain overrides. A fresh URL without water-art parameters or **Reset water** selects the new turquoise defaults; reset still leaves terrain, sunlight and the paused clock alone. This is a visual-review candidate, not final art approval.

**Projected pixel water and seed 153031 (November 14, 2026, in review):** The broad whole-island coastal-slope direction is approved; this finish replaces its blurry continuous RGB ramp. Foundation colour depth and texture masks use one-world-unit XY texels, independent of mesh density, camera rotation and zoom. Seventeen neighbouring palette shades retain the shallow/middle/deep anchors. Seeded coherent noise irregularly shapes colour zones; a separate stationary fine-noise threshold dithers between neighbouring shades rather than blurring their edges. Low-amplitude coherent tone variation still drifts using the existing noise-speed control, without moving the zone shapes or dither mask. Palette, softness, noise strengths, patch scale and URL overrides remain editable. GPU presentation, software reference and the deep-water fallback share the projected colour helper; optical geometry and wave coordinates remain unsnapped. The existing eight-bit GPU foundation can select an adjacent shade near a dither threshold; controlled checks bound these differences to fewer than one percent of sampled water pixels.

Seed 153031 exposed the earlier regression's missing case: the lower approaching crest, not just the full two-unit run-up, still transmitted the sea-level shelf silhouette. A lifted water surface now replaces the underlying flat-water composite; only dry-sand run-up uses wash coverage as opacity. The added coastal wave column also includes an authored turbulent extinction term in the shared optical-depth equation, suppressing bed transmission and increasing underwater blur during approach. This is an art-directed optical treatment, not simulated aeration or a change to seabed heights. Flat-water clarity, dry land, seabed materials, whole-island slopes, wave geometry and eight-second timing are preserved. Neutral-palette GPU regression checks include the full cycle and lower crests on seed 153031, four views and both projections, alongside seed 153028's full run-up.

**Submerged shelf contours (November 14, 2026, in review):** The dark outlines behind the surf were reproduced as real submerged vertical rock faces, not seabed geometry above the wave. The earlier crest regression excluded flat water and low wave flanks; those still retained strong shallow-bottom contrast. The cached five-unit bottom-visibility feather now also starts at internal underwater height discontinuities of at least 0.5 world units per bathymetry sample, suppressing the riser and progressively restoring bottom detail away from each step. Both sides of a step seed the existing distance field before its sweeps. Dry shore contacts, coplanar joins, gentle continuous slopes and broad shelf interiors retain their previous visibility. This is an art-directed reduction of underwater contour contrast, not additional geometry or simulated scattering.

GPU and software already sample this shared mask at the reconstructed bottom position. Dry cells now carry zero bottom visibility, preventing interpolation from restoring dark risers where a wet step ends at a dry corner; dry cells still do not seed or propagate a wet-bed fade, and exposed terrain never uses this mask. No new texture, sampler, render pass, cached buffer or animation-time bake is added. Actual depth, projected whole-island water colours, source seabed/terrain arrays, material palettes, lighting, wave geometry, eight-second timing and inspection remain unchanged. Neutral-palette regression coverage now measures every GPU-owned visible seabed riser across all 17 half-second frames, both projections and four cardinal views on seeds 153031 and 153028, without a crest-height or neighbouring-wave filter; it also checks that shelf interiors remain visible and dry land is unchanged.

**View-aware refraction and submerged shelf interiors (November 14, 2026, in review):** The internal contour fade above remains, but its preserved shallow interiors still read as brown patches. Seabed transmission now starts at 0.4 rather than 0.9, keeping water colour dominant even over sea-level shelves; dry-sand run-up retains its separate transmission. The same existing depth attenuation, 3.5-unit cutoff and bed-visibility mask still apply.

Bottom refraction now bends the orthographic viewing ray using air-to-water Snell refraction (water index 1.333), intersects the visible bottom's height, and samples relative to the original camera ray. A flat surface therefore refracts oblique views rather than requiring a tilted normal. The offset scales with actual water depth; only normal-induced distortion receives three-times art-directed strength, while the flat-water ray bend remains unexaggerated so it does not consume the retained 1.5-world-unit cap and erase ripple motion. The earlier 0.25-to-2.5-unit depth-strength gate is removed. Contact fading and every guarded bilinear/blur tap remain. Optical normals retain 35% of the existing analytic offshore ripple slopes within the beach-support band, independently of the coast-damped sheen normal, and combine them with the local wave slopes. GPU and software share these equations. Refraction still follows **Water Surface ripples and sheen**, works without sunlight, and freezes with the shared water clock.

Only submerged scene detail is refracted. Empty offshore water has no bottom image to distort; projected water-colour zones, dither, foam, exposed land and sky sheen are not warped to imitate it. Terrain/seabed geometry, materials, wave displacement, eight-second beach timing, palette settings and held per-tab updates are unchanged. No new textures, samplers, render passes or animation-time uploads are added. Aggregate JavaScript allowances increase by 3 KB raw and 1 KB gzip for the shared ray and optical-normal equations; initial-load budgets are unchanged. This is a visual-review candidate, not final approval.

**Earlier water finish (November 14, 2026, superseded):** This finish was subsequently rejected as insufficiently visible: seabeds on/off looked too similar, refraction was not convincing, and fringe motion was difficult to see. It changed only the default water anchors and the dithered transition fringes. Shallows are cleaner turquoise `[54, 191, 193]`, middle water is richer cyan-blue `[31, 153, 176]`, and offshore water is bluer `[27, 113, 146]`. These anchors remain in the final scoped pass below. Explicit water-colour URL settings remain overrides. A fresh URL or **Reset water** selects the new defaults, without changing terrain, lighting, view or paused time.

The one-world-unit texels, coherent zone shape and independent fine dither masks stay anchored. A small coherent modulation changes only the fractional coverage between the same two neighbouring shades, strongest within their transition and zero at shade boundaries. Its envelope cannot select another shade pair or move the broad depth geography. Local phases reuse the existing coherent shape, so sparse fringe clusters evolve rather than the entire boundary pulsing together. The cycle is 32 seconds and closes at the shared 2560-second clock wrap, independently of the unchanged eight-second surf. Coverage excursion is capped at 0.12 of a palette step; existing noise strength and drift speed scale its excursion up to that cap, not its period. Zero drift speed, zero noise amplitudes or disabled colour patches remove this motion. The existing integer tone drift remains separate.

GPU presentation and software use the same coverage equation; the fallback backdrop retains the exact deep anchor because the coverage envelope vanishes there. Pause, reduced motion, hidden-tab suspension and held per-tab updates remain intact. No new controls, textures, samplers, render passes, geometry or animation-time uploads are added. Regression coverage isolates animated coverage from tone drift, verifies sparse changes, neighbouring-shade confinement and cycle/wrap closure, and retains the neutral-palette shelf and refraction checks. This final colour/motion finish remains a visual-review candidate.

Historical validation caveat for the earlier finish: the retained seed 153028 internal-shelf check exceeded its eight-byte contrast limit in Chromium oblique views 2 and 3. An in-memory pre-finish palette/shader baseline reproduced the same 17- and nine-byte maxima and sampled pixels in the same browser; that finish did not introduce the discrepancy. Edge Canary's earlier baseline stayed within one byte. This is superseded by the final scoped pass and its validation below.

**Final scoped water pass (November 14, 2026):** This supersedes the earlier optical suppression and 32-second finish above. The acceptance target is visible bottom detail, underwater distortion and gently evolving fringes at normal whole-island scale, not merely nonzero shader differences. It is the final implementation pass requested before moving to other work; visual acceptance still belongs to the user.

Real seabed texture and lighting now modulate the brightness of the local water colour instead of transmitting brown material hue. The bounded luminance treatment preserves the water hue even at the brightness limit. Clear-water bed transmission starts at 0.85, attenuates continuously with depth, and fades from 0.75 through 5.5 units; middle shelves therefore contribute rather than disappearing at 3.5. Only submerged tops supply visible bottom detail. Vertical underwater risers retain their geometry, shadows and inspection appearance but do not transmit into the normal water composite. GPU atlas alpha distinguishes top/riser markers, and the software raster records the same winning-primitive distinction. This removes the dependency on a spatial fade to hide every wall pixel on every rasterizer. Finite outer silhouettes retain their five-unit feather. Internal underwater steps use a narrower 2.5-unit feather on adjacent tops. The additional wave-column extinction rises from four to eight so approaching crests still obscure the bottom and retreat reveals it again. Dry-sand wash, exposed materials and actual seabed geometry are unchanged.

Static Snell bending and animated normal distortion have separate displacement limits: 1.5 and 2.25 world units respectively. A deep oblique flat bend cannot exhaust the ripple's limit. Ripple displacement has twelve-times art-directed strength before that bound, coastal optical normals retain 75% of existing ripple slopes, and bottom filtering is reduced to a depth-dependent maximum of 0.65 pixel so it does not erase the detail being refracted. Every tap still rejects dry land, gaps, mismatched markers and large bottom-height jumps. No water-colour band, foam, exposed terrain or sky reflection is warped to impersonate refraction.

Transition coverage now evolves over 16 seconds with a bounded 0.25-step excursion and a wider spread of coherent local phases. At this bound the coverage envelope cannot cross either shade anchor, including fractions arbitrarily close to an anchor. It still chooses only between each texel's existing neighbouring shades; the grid, broad depth geography, seventeen-shade ramp and eight-second surf remain unchanged. Zero noise speed/amplitudes or disabled patches remove the motion. GPU and software share the tint, transmission, blur, ray and coverage equations. Existing controls, URL overrides, reset, pause, reduced motion, hidden-tab suspension and per-tab held updates are preserved. Refraction-only motion remains eligible when water lighting is disabled and a visible seabed supplies detail. The additional step-distance field is cached CPU bathymetry only; there are no new GPU textures, samplers, passes or per-frame uploads.

The shared optical finish and exact top/riser markers receive one additional KB of aggregate raw JavaScript and 768 additional bytes of aggregate gzip allowance. Initial-load budgets remain unchanged; no dependency is added.

Real-scene regression coverage uses seeds 153031 and 153028, both projections and all four views. It compares identically lit normal/no-bottom/no-refraction output at every second of the surf cycle and subtracts the no-refraction result at each time to isolate animated distortion from sheen, surf and palette motion. Each view must retain more than 100 distinct bottom pixels with at least four byte levels of visible bending during the cycle, and more than 50 pixels with at least three levels of changing refraction over two seconds. This tests moving detail, not a static shift alone. The default seabed on/off comparison must visibly change more than 30% of the sampled shallow interiors. GPU primitive markers and GPU-reconstructed height classify beds and protected land so software raster-edge disagreements cannot masquerade as dry-land changes.

The suite separately measures default fringe changes over four seconds with other surface motion disabled, checks zero-speed freezing and records ordinary-scale render comparisons. Software/GPU refraction equation comparisons use identical raw scene colours and an input window covering the full bounded displacement plus filtering, rather than confusing differently rasterized checker edges with optical errors. Packed-depth palette differences remain bounded after the known tint gain. The existing full-cycle neutral-palette edge/crest limits and zero-change protected-land assertions remain in place.

Final validation passed: 261 scoped unit checks, 13 Edge Canary optical checks, eight Chromium optical/compatibility checks, and 39 final browser checks covering controls, reduced motion, pause, software fallback, all-view/zoom presentation, white surf and persistent-renderer work limits. The renderer-cache unit case timed out under parallel diagnostic load and passed in isolation without changing its timeout. Seed 153028's formerly failing Chromium oblique riser comparison now has zero direct riser contrast in all four views across all 17 half-second frames, while tops remain visible. Build/type checking and resource budgets pass. Live normal-fit reviews with default shadow quality on seeds 153031 and 153028 also confirmed visible seabed on/off differences and exact pause; these checks do not claim a device-independent frame rate or substitute for the user's visual acceptance.

**V2 fixed views**

Whole island has four fixed views. The bottom **Rotate island left** and **Rotate island right** buttons turn the view by 90 degrees with a short eased transition, without free orbit, tilt changes or island regeneration. Left/right arrow keys do the same when the island frame is focused; inputs elsewhere retain their normal keyboard behavior. The sun and materials remain in world space. `view=0` through `view=3` saves the selected side in the URL. Elevation plan temporarily disables rotation and preserves the selected side for the 3D views. Reduced-motion preferences skip the animated turn.

Turn timing starts on the first animation frame and uses that frame clock throughout, so an input event occurring after the current frame timestamp cannot produce negative elapsed time or disable smooth rotation.

The persistent presentation uses depth-tested GPU triangles with cached world-space surface lighting, shadows and coastal coverage, rather than rotating a flat image or resampling the sun map every frame. There is no canvas handoff or software rasterization at either end of a turn. Terrain atlases use the existing material/normal/shadow sampler, and submerged shelves use depth-led transmission. World-space coastal fields remain bounded texture approximations; raster-edge and subpixel coverage can differ from the software reference.

The first coastal-quality pass anchors the 1024-square shore field to the generation bounds plus a fixed border, rather than refitting it to the viewport. Distance, beach weight, shallow width and ocean-shadow visibility use linear data sampling; scene colors, terrain textures, depth, shelf markers, foam eligibility and pixel-ocean patterns retain nearest sampling. A separate bounded shadow field includes vertex projections onto the water plane plus a 32-unit margin, so low-angle shadows cannot lower coastal resolution. Outside its bounds, water receives unoccluded sunlight. Pan, fit, resize and projection changes reuse the water bakes; light or geometry changes invalidate them. Submerged-shelf markers always enter the water composite, even at the water-plane tolerance, except during geometry inspection. This pass does not change terrain geometry, cliff palettes, grass, AA, framing or the water clock. Legitimately shaded cliff faces remain dark.

**Grass removed (November 15, 2026):** Both grass-mark passes were rejected and removed. Green and yellow-green land tops retain their pre-grass flat patch colours, without strokes or extra crevice density. Beaches, cliffs, seabeds, ground patch shapes, lighting, water and the standalone foliage explorers are unchanged. Grass work is paused until revisited.

**Base grid decision (November 15, 2026):** The main island base stays on its original four-world-unit grid. The finer coastline experiment was rejected and retired, including its comparison control, URL option and build allowance; no follow-up phase is planned. Existing two-unit beach treads and seabed structures, legacy chamfer code, uplands, ascents, materials and water are unchanged.

**Lit ground colours (November 14, 2026, in review):** Normal 3D Environment views map the unchanged white/off-white mask to warm green `[125,157,67]` and yellow-green `[174,181,65]`, and the two edge tones to deeper greens `[94,130,58]` and `[65,103,49]`. Base and upland tops share this palette. These crisp colour fields replace top texture detail for this colour-only pass, receive the existing geometry shadows and respond to sun direction, intensity, warmth and sky fill through the shared CPU/GPU surface shading. No grass blades or tufts are added. Sand, cliff lips/sides, submerged materials, geometry and water remain unchanged. `groundMask=1` retains the unlit greyscale diagnostic; use `groundMask=0` to review the colours. Layer material/lighting controls and diagnostic overrides remain available.

**Ground patch mask prototype (November 14, 2026):** Whole island's **Surface diagnostics > Ground patch mask**, also reproducible with `groundMask=1`, replaces only green land tops with unlit white and two greys. The grey footprint is an irregular skirt on the lower side of actual mesh height junctions, including junctions within uplands and along gully banks. Mesh wall triangulation edges cancel before lower boundaries are extracted; same-height joins produce no patch. Seeded noise varies the skirt width from two to ten world units. Dark-grey masses subdivide that unchanged footprint: connected lower wall edges supply cumulative path distance, and seeded forty-unit intervals contain longer wall-attached patches followed by lighter-grey gaps. The masses swell and narrow outward; fine noise roughens their reach rather than selecting scattered interior clusters. A small detached fragment follows each mass, farther from the wall but still inside the existing skirt. White (255), grey (120) and dark grey (64) are hard choices, without blending. Ground textures are bypassed only on these tops; sides, sand, shores, submerged surfaces and water retain their normal appearance. The flag persists through reloads, generation, projection changes and the reference-study round trip. Disabling it restores the lit green ground palette without grass marks. Raised tufts remain deferred.

The revised white-area variation pass uses only white (255) and low-contrast off-white (245) outside the existing wall-patch mask. A single 64-world-unit noise field forms broad areas; this replaces the oversized 256-unit trial and remains larger than the original twenty-eight-unit scale. The third tone and five-unit boundary noise remain removed. There is no RGB blending or grass texture. Logical terrace IDs offset the pattern so shapes do not continue unchanged across height steps. Gully ascent IDs supply a stable pattern along the whole route instead of introducing seams at source-grid rank changes.

**Single upland-seam layer (November 15, 2026):** This supersedes the two-grey skirt above. Only the lighter grey (120), mapped to the existing green `[94, 130, 58]` in normal views, remains. The darker tone, interval-based inner masses and detached dark fragments are removed, not recolored. The retained skirt broadens from a nominal 5.5 to 9 world units, bounded to 3-16, with 64-unit primary and 32-unit secondary noise forming broader curved lobes instead of the former five-unit edge breakup. The broad white/off-white base field, height-junction eligibility, beaches, sides, terrain geometry and water are unchanged. Grass marks remain removed.

**Ground-boundary coordination (November 15, 2026, in review):** Base green and the retained crevice tone now share a continuous wall-distance composition rather than independently overlapping masks. The existing broad base field modulates crevice reach, and a twelve-unit outer influence grows base-green lobes around the junctions, connecting them to the inland pattern and keeping yellow-green slivers out of the crevice boundary. Crevice reach remains capped at sixteen units. A bounded, eight-neighbour distance field reads the final curved sand classification: crevices ease down between twelve and three units from sand and stop before the beach, avoiding crowded three-colour contacts. This setback applies only at base height, not to uplands above lowland sand. Sand coverage, all three ground colours, untouched broad base areas, cliff lips/sides, terrain geometry, shadows and water are preserved. Normal shading and the unlit diagnostic use the same composition; no blur, transition colour, grass or bushes are added.

The revised sand-to-grass seam reshapes the original ground/sand classification with a twenty-unit separable triangular filter and two independent sixty-four-unit coordinate-warp fields, each bounded to sixteen world units. Bilinear sampling of that continuous field creates flowing boundaries, followed by a hard turf-or-dry-sand choice. The former neighbouring-cell and coastal-region clips are removed from top selection. A separately smoothed flat-ground mask sets the grass back from lower beach treads before the curve reaches them, rather than clipping it into slivers at the tread boundary. Terrain geometry, upland surfaces, the approved ground fields and water geometry/timing are unchanged. The internal `roundBeachSeams: false` argument retains the preceding finish for regression comparisons; it is not a browser mode.

**Continuous beach correction (November 15, 2026):** Green pockets and shoreline ribbons inside the sand are rejected. The classification now extends sand into adjacent beach water rather than treating that water as grass. Existing broad curves and width variation remain on the inland boundary; the first eight units of flat beach frontage stay sand, with existing wet sand preserved. The retired noisy green sand-edge finish is removed from beach sides as well as tops, while rocky/earth cliff materials remain unchanged. Ascents, raised terrain, beach/seabed geometry, grass colours, lighting and water animation are unchanged. No bushes or grass geometry are added.

**Beach harmony (November 15, 2026, in review):** Before the existing twenty-unit rounding and seeded broad curves, an eighteen-unit sand closing pass joins short gaps between nearby beach ends and removes narrow grass fingers. Broad headlands remain separate. The same bounded eight-neighbour distance helper drives this classification and the existing ground-colour setback. Mixed shoreline contacts no longer clip the curved classification at the eight-unit frontage boundary; actual sandy frontage still stays sand. Wet sand, lower beach treads, ascent reservations, raised terrain, island outlines, beach/seabed geometry, palettes and water remain unchanged. Curves retain the existing crisp one-world-unit material steps, without colour blending or a finer island grid. This isolated preview is a visual-review candidate. The aggregate build allowance adds 2 KB raw and 768 bytes gzip for continuity and shared pixel-mask distances, without changing Home's limits. The unmodified baseline already exceeded the preceding raw gate by 899 bytes; this pass adds 540 raw bytes. The resulting aggregate limits match the previously documented totals below.

**Beach beak correction (November 15, 2026):** The seeded seam displacement now uses an eight-unit amplitude over a 128-unit noise scale, replacing sixteen units over 64. The lower-tread sand setback is combined with the source mask before rounding, instead of intersecting a separate unwarped contour with the finished curve. Together these changes remove folded inland sand tongues and sharp shoulders where the two contours met. Seed 153035 has a regression for the affected bend. Sand continuity, protected lower treads, island geometry, wet sand and water behavior are preserved.

**Top-only earth removal (November 14, 2026):** inland projected tops now select only turf, meadow and moss. Former earth patches and gully-centre overrides resolve to the existing green habitat selection, without changing green palettes, moss clusters or turf/meadow grass-stroke textures. Cliff lips retain the original material field, including earth where previously present; soil, rock, sand, shore coverage, submerged materials, geometry and lighting are unchanged. The earth field and texture remain solely for the preserved side treatment and older render paths. This step does not add grass strokes to moss or restore raised grass tufts.

Low coastal wall shading uses 1.75 times the existing sky contribution so tiny soil/rock faces do not read as near-black shoreline dots. This local fill applies only to vertical level-zero walls, excluding stairs and submerged faces, in both GPU material bakes and the software reference. It follows the Sky fill control and adds no light when sky fill is zero. Direct sunlight, cast-shadow visibility, upper cliffs, ground/sand textures, water, diagnostic palettes and the jagged geometry are unchanged.

Terrain minification uses an optional four-tap pixel-footprint filter inside each face's atlas bounds. Its strength follows the largest singular value of the UV derivative matrix, avoiding yaw-driven strength changes on level ground. Hardware sampling remains nearest, magnification and unit footprints remain unfiltered, and the center sample alone supplies the submerged marker. Checker, wireframe, material-region and plan views bypass texture filtering. No full-scene AA, temporal history, mipmaps, new texture allocations or extra render passes are introduced. `OES_standard_derivatives` is optional: without it, a console warning and `data-detail-filtering="nearest"` identify the retained nearest path; normal WebGL presentation remains available.

Controlled detail checks use the production renderer on a flat 128-square-world-unit fixture and require zero tufts and zero grass-colored pixels across 33 quarter-turn yaw poses in both projections, with and without a foreground occluder. Software checks also require no raised grass pixels above flat ground. A separate one-unit checker fixture compares against 64 CPU coverage samples per output pixel at five yaw poses: mean red-channel error fell from approximately 10.4–10.7 to 3.4–4.1 byte levels. Tests require more than 50% error reduction at every pose, exact unit-footprint colors, and no blending between contrasting atlas faces. These are bounded synthetic sampling checks, not a measured percentage reduction in real-island shimmer.

Offshore patches/palette and signed wave crests are uploaded once per island. The water shader matches the reference's one-world-unit snapping and bilinear wave drift (X 0.2 / Y 0.4 world units per second); offshore and coastal water use the same advancing clock during the 480 ms eased turn, unless paused. Only uniforms and draw calls change on animation frames: no CPU surface/shadow sampling, texture rebakes or mesh uploads. Surface/light bakes invalidate for actual material/diagnostic/light changes; view coverage/framebuffer preparation runs on projection, pan, fit or resize changes, not quarter-turn boundaries. Blockout and browsers without WebGL depth textures, eight fragment texture units or high-precision fragment floats switch sides instantly. Graphics failures retain usable software views, with a console warning and a tooltip on the view readout.

Rotation is centered on the terrain's XY footprint bounds, not the surrounding generation rectangle. Fit uses a yaw-independent envelope with a 24-source-pixel ocean margin and the available fractional display scale, rather than rounding down to an integer. One uniform CSS transform magnifies the source framebuffer; excess rounded source pixels are clipped rather than stretched independently in X/Y. The scale remains fixed throughout turns; this is screen framing only and does not change world dimensions or terrain generation.

Bounded production-preview measurement (2026-11-11): Playwright Chromium 156 headless on macOS, ANGLE/SwiftShader Vulkan software rendering, 1440 × 960 CSS pixels, DPR 1, shadow quality 512, one worker. Fresh-page readiness includes generation, loading and initial bakes; the first turn below occurs **after** preparation. Times are MutationObserver presentation-state timings, not hardware GPU timestamps or an FPS guarantee.

| Seed | Fresh-page readiness | First turn / largest observed gap | Following three warm turns | Endpoint gaps across all four |
| --- | ---: | ---: | ---: | ---: |
| 12 | 1039 ms | 496.9 / 26.4 ms | 497.0–498.0 ms | 16.7–17.9 ms |
| 153025 | 1007 ms | 497.0 / 26.6 ms | 496.6–497.8 ms | 15.9–17.7 ms |
| 902479 | 996 ms | 496.3 / 26.0 ms | 497.3–497.4 ms | 16.2–16.9 ms |

Across these twelve measured turns there were **zero** island CPU image rasterizations and **zero** additional texture/mesh uploads (initial uploads were approximately 16.3–16.7 MB per island). Tests additionally check actual visible-canvas identity through turn boundaries, water advancing in intermediate rotation frames, exact paused water, no idle GPU draws while paused/hidden, world/pivot/scale stability, and explicit context-loss fallback. The prior diagnostic run reported 126–181 ms endpoint gaps for seed 153025; the table is a new bounded measurement, not a controlled cross-device comparison. Pixel readback tests compare offshore water to the CPU sampler at static/advancing times, and compare terrain/coastal colors against the software reference on seeds 12 and 153025. Screenshots remain test artifacts; these numeric checks do not certify every seed, sun setting or GPU's visual output.

After the first coastal-quality pass, a repeat under the same bounded configuration across the same three seeds measured twelve turns at 496.3–530.9 ms, with endpoint gaps of 16.0–33.2 ms and again zero turn-time rasterizations or uploads. This is a separate run, not evidence of a hardware FPS improvement. Regression checks also verify no coastal-field uploads during pan, zoom, fit, resize or projection changes, and that submerged shelf markers cannot take the GPU's exposed-land shortcut within its waterline tolerance.

After the detail-stability pass, another run under that configuration measured twelve turns at 495.2–513.1 ms, with endpoint gaps of 16.8–17.1 ms, a largest observed intra-turn gap of 58 ms, and zero turn-time rasterizations or uploads. Readiness was 1082–1157 ms. Initial mesh uploads grew by about 0.22–0.26 MiB for per-face sampling bounds; upload counts and texture allocation counts are unchanged. These results do not guarantee hardware frame rates or eliminate unrelated scheduling stalls.

**V2 sun and shadows**

Layer visibility also controls shadow casting. Hiding or soloing meshes rebuilds the shared terrain and water shadows from the visible geometry, including any standalone foundation or upland faces. Restoring layers restores their shadows without regenerating the island. Appearance and inspection toggles do not change which meshes cast shadows.

**Sun and shadows** controls direction (azimuth), elevation, intensity, sky fill, warmth, shadow strength, softness, filtering mode and shadow-map resolution. **Reset sun** restores the starting light. Edits retain the seed, geometry, material masks, stairs, water clock and camera; they do not regenerate the island. Sun settings persist through seed changes and reloads in the URL: `sunAzimuth`, `sunElevation`, `sunIntensity`, `skyFill`, `sunWarmth`, `shadowStrength`, `shadowSoftness`, `shadowMode` and `shadowQuality`. Malformed settings report an error rather than silently substituting defaults.

**Hard** uses geometric depth comparison. **Filtered** uses a fixed world-space filter radius. **Contact hardening** estimates blocker separation and varies the penumbra using an angular sun diameter; its softness is measured in degrees, not the distance to a fictitious lamp. Zero softness gives a hard boundary. These are deterministic raster-shadow approximations, not ray-traced lighting. Resolution controls quality independently of intended softness. A fixed world-space shadow projection avoids camera-driven refitting; the CPU map is rebuilt when its light-space geometry changes. Terrain materials and ocean patterns are retained between sun edits, and water lighting is cached into byte lookup tables for animation.

Blockout, Elevation plan, Projection checker and Material regions remain lighting diagnostics rather than sun-editing views. Returning to the normal Environment view restores the selected sun. Water combines upward-facing base lighting and depth-tinted seabed transmission with animated normal-based light response and an analytic sky sheen, not a physically simulated or displaced wave surface. Earlier pixel crests remain inspection-only. This pass introduces no new actors, object-linking controls, navigation, global illumination or game-wide renderer migration.

V2 terrain uses distinct, one-world-unit material masks instead of broad blended tints. Inland land tops currently have a uniform turf mask, including uplands and gullies: meadow, moss and earth patches are not applied to tops. Meadow and moss palettes and textures remain available for future patch logic. The original habitat field and boundary noise remain only for existing cliff-lip selection and grass-placement inputs, preserving the sides. Wet and dry sand remain separate shoreline materials. Each region samples a cached, locally generated 256 × 256 pixel texture with a restrained material-specific palette, sparse grass/moss clusters, earth flecks, sand granules or irregular rock facets. Texture coordinates come from world position: XY on level ground, YZ / XZ on cliffs, with the same normal-weighted projections used by the checker on slants. Lighting is applied after texture sampling. Cliffs retain a thin surface-material lip and exposed-soil band above the rock. Material projection itself requires no image downloads, mesh UV unwraps or texture-driven subdivision.

**Material regions** in Whole island's Surface diagnostics shows the exact unlit material masks, without texture detail, grass tufts or lighting. It also works in Elevation plan. `regions=1` retains this inspection mode through seed changes and reloads. Checker takes priority, and material inspection is disabled in Blockout; the setting is retained when returning to Environment. Turning it off restores normal projected textures.

V2's beach-aware shoreline shares one world-space field between coastal materials and water. Only low, non-ramp sand at the actual coastline is classified as beach; other coast sections receive cliff contact. Wet sand follows a narrow seeded distance band and tapers at beach/cliff junctions, while inland sand and ramps stay dry. Shallow-water influence is approximately 9–15 world units at beaches and 3–5 at cliffs, replacing the former uniform halo. Broken foam approaches eligible beaches only; cliff water has a narrow dark contact edge instead. Shore geometry and seeded variation are fixed per island; render frames cache their water samples. Animation updates visible water surfaces at the existing maximum of eight updates per second. Wet sand is static. The shoreline field itself does not modify source world data, inland grass/meadow/moss/earth masks, V1 or camera controls.

The water-and-immersion pass adds a full-scene, world-anchored pixel ocean rather than a flat background beyond the shoreline. Broad blue/teal patches and sparse broken crests share one sampler and clock. The supported GPU path composites land, submerged geometry, nearshore and offshore water into one opaque, scene-covering canvas, eliminating a separate ocean/island seam. The software fallback retains transparent far-water pixels over a clipped, cached ocean backdrop. Both paths track projection, zoom and pan. Water pause, reduced motion, hidden-tab suspension and teardown apply to the entire presentation; idle water retains the eight-update maximum, while an active turn draws its shared clock on animation frames.

Sandy lowland beaches descend over shallow square-edged terraces to the water plane at **−2.5 world units**, followed by bounded submerged sand shelves. Rocky coast remains abrupt and coastline XY stays jagged. These profiles protect stairs, inland terrace conditioning and source world arrays; point-height queries and shadows use the same beach geometry as the mesh. The renderer reconstructs terrain height from projected depth, leaves exposed land and actors untouched, and tints submerged faces and seabed with depth-based attenuation. `EnvironmentFrame.waterMask` identifies visible water, including water over finite submerged geometry; a finite terrain depth no longer means that pixel must remain dry. Checker, wireframe and material-region inspection expose the geometry without immersion fog; plan and Blockout remain diagrams. Land mesh and submerged shelf triangle counts are reported separately.

**Default procedural coasts:** Normal V2 generation places seeded coves and open lowland beaches where the terrain has room, leaving deliberate rocky stretches elsewhere. Placement budgets use a 24-world-unit (six-tile) inland transition and continuous waterline contact. Placement must protect narrow connections, highlands, stairs and their support buffers instead of compressing a full beach into a steeper ramp. Accepted regions are reported as actual cove/beach counts in the existing island statistics, not as optional study modes. Different seeds choose different locations and shapes; a rocky or constrained island need not contain a cove.

The Beaches layer owns each accepted coastal sand footprint, including its flat dry back, rather than only triangles below ground level. Explicit layer identity survives mesh optimization; inland sand and stair surfaces are not reassigned. Beach terraces retain a zero-height contact strip beside protected ground rather than pinching the drop into one triangle. Sandy shelves begin at the -2.5 waterline and meet the existing coastal face near rocky ends. Coastline XY, source world arrays, Uplands, stairs and water-color equations remain unchanged.

**Beach terraces, pass one (November 13, 2026):** The smooth beach grade is replaced by flat two-world-unit treads at heights 0, -0.5, -1.25, -2 and -2.5. Seeded broad noise varies transition width; finer noise offsets the terrace boundaries so neighboring treads broaden, merge or disappear rather than forming evenly spaced contour rings. Existing coastal placement supplies the broad 24-unit regions; small legacy shore grades use a 12-unit minimum before seeded width variation. Sand remains continuous inside the existing land mask, with no new holes, offshore sand fragments or coastline edits. Narrow connections, dry reservations, stair bounds and their two-unit support buffers remain protected.

Beaches share `steppedLandformSurfaces` and `resolveSteppedLandformContacts` with the seabed volume builder. Terrain-patch contact cleanup preserves occupancy and protected dry anchors; it does not apply the seabed's fragment removal. Flat beach tops enter the existing island column mesher with Base and Uplands so it emits the real risers and joins, without overlapping separately built beach blocks. Height queries return the exact tread height and choose the upper incident tread at a vertical-riser boundary, including boundaries between source cells. They do not interpolate across a riser. Complete Beaches ownership, Solo Beaches, reversible Base restoration, material masks and water appearance equations are retained. The approved seabed cells, meshes, heights and fragments are unchanged. This first beach pass awaits visual approval.

**Stepped seabeds, pass one (November 13, 2026):** Normal generation now replaces the smooth sloping underwater sheets with solid, square-edged formations on a two-world-unit grid aligned to the four-unit land grid. An attached waterline band meets existing beaches/coastal walls. Seeded broad and fine noise shape variable-width shelves, lower outcrops and sparse detached clusters, rather than a constant-width island halo. Existing coastal influence supplies the broad shelf extent in coves; flat tops occupy depths of 0, 0.75, 2, 3.5 and 4.75 units below water. Volumes close at seven units below water, with exposed rock sides and wet-sand tops. Detached four-neighbor clusters smaller than four or larger than 48 cells are rejected. Rocky stretches without sandy-coast influence remain open water.

`core/stepped-landform.ts` is the reusable topology/mesh builder: caller-supplied occupancy and height levels, four-neighbor components, anchor-aware fragment filtering, exposed sidewalls, closed bottoms and coplanar optimization through the existing column/mesh helpers. Diagonal-only contacts and height saddles are resolved by lowering/removing unanchored cells for standalone volumes; incompatible diagonal anchors report an error rather than emitting non-manifold walls. Joined beach patches reuse contact cleanup without removing their footprint. `core/island-seabed.ts` owns coastal eligibility, deterministic noise and the seabed-specific height/width rules. Beach-specific height sampling remains in `island-beach-shelf.ts`; Upland shoulders reuse flat surfaces with their own single-height placement and rejection rules. Source land arrays and ascents remain unchanged. Layer boundaries inspect top-surface rims without treating vertical volume edges as invalid XY surface edges.

Use the existing **Solo Seabed** control to inspect the whole formation, then add Base and Beaches to inspect contact and turn through all four sides. Normals, mesh boundaries and wireframe work on the new geometry. Water appearance equations and transmission attenuation are unchanged, so deeper fragments are intentionally less visible through normal water than in exposed geometry. Bharat approved this seabed pass on November 13, 2026; it is the accepted visual baseline, not a playable seabed/coral system.

The surface finish applies to every generated coastal region. Sand grain contrast is reduced by up to 40%. A seeded world-space noise mask selects complete sand or neighboring ground materials at the land boundary, using the existing grass-patch noise source and scale. Land boundaries must remain crisp, irregular material patches, never sand/grass RGB crossfades. Material diagnostics show those selected patches. Padded atlas shadow receivers stay on their actual faces; remaining false curved-surface occlusions are checked against the real mesh with cached visibility, retaining real cast shadows and sun controls. Seabed visibility tapers toward rocky ends beyond the former twenty-unit contact band too. CPU fallback and GPU presentation share the same profile.

Review at `http://localhost:5185/#/island?seed=153025&water=still&view=3`, then press **Generate** or enter another seed. No coast setting is required. Apply pending updates in **Preview settings** first; applying/reloading resets unsaved runtime state. Rotate through all four views, use **Fit** and the existing zoom controls, and inspect with **Elevation plan**, **Projection checker**, **Material regions** and **Triangle wireframe**. Use **Solo Beaches**, or hide Water, to check shallow treads, their risers and exact joins with the approved seabeds. Check beach breadth, dry connections and unchanged stairs. Seed, sun and edge settings persist through reloads. The former manual cove and width-budget implementations remain internal regression fixtures, not browser modes. Coastal geometry still does not establish playable traversal; navigation/collision integration remains separate.

**Blockout** preserves the flat-palette comparison on the identical geometry and framing. `appearance=environment|blockout` and `water=animated|still` reproduce the visual settings in the URL. Reduced-motion preferences start water still unless the URL explicitly requests animation. Elevation plan remains an untextured diagnostic. V1 generation, textures, movement and cameras are unchanged.

V2's Whole island has **Surface diagnostics** toggles. **Projection checker** replaces terrain colors with unlit gray checker squares, eight world units wide: XY projection on horizontal surfaces, YZ / XZ on vertical cliffs, and normal-weighted triplanar blending on slopes. This is a mapping diagnostic, not stored mesh UVs or a change to the environment materials. **Triangle wireframe** overlays depth-tested visible edges of the actual mesh, including triangulation diagonals; hidden faces do not show through foreground terrain. Both work together, in every projection, and retain the same geometry and zoom. Grass details are hidden while either diagnostic is active. `checker=1` and `wireframe=1` reproduce the settings through reloads and seed generation. Turning both off restores the selected appearance.

The Whole island render mesh is independent of the simulation grid. Coplanar top, ramp and cliff triangles are joined into boundary polygons, with collinear interior grid edges removed, then triangulated with Earcut, including holes around raised ground. Coastline steps, elevation boundaries, ramp slope breaks, outward normals and cliff lip shading are retained. The world cells and navigation queries are not simplified. Surface diagnostics reports the actual rendered triangle count against the unmerged cell-and-ascent mesh; the wireframe draws the optimized triangles, not a filtered subset of old edges. Materials remain sampled in world space, so fewer triangles do not reduce texture detail. The core builder's `optimize: false` option retains a reference mesh for equivalence checks, not a second runtime renderer.

Whole island uses strict 90-degree terrace corners and orthogonal gully cuts to preserve the stepped pixel-art silhouette, without generated staircase geometry. Old `edges=conditioned` links load the square geometry and normalize to `edges=grid`; there is no chamfer toggle in the explorer. Seeded terrace shapes, heights and source elevation connections are retained. Inland cliff rims use a thin grass lip and a soil band scaled to the actual cliff drop, while coastal contact materials retain their existing treatment. Wall-top and wall-bottom metadata keep the bands consistent after triangulation and merging.

**Terrain direction (November 13, 2026):** Bharat wants as few added height layers as possible. Squared geometry is a silhouette language, not a requirement to build repeated voxel-cube stacks. Favor broad coherent masses, irregular horizontal outlines and sparse local shoulders; retain deliberate sheer faces instead of wrapping every landform in terrace rings. This constrains the proposed Upland work and supersedes any implication that more supporting tiers are the goal. It does not change existing beach or seabed geometry.

**Upland shoulders, pass one (November 13, 2026):** Normal generation adds at most one attached, single-height shoulder per four-neighbor connected raised mass. A mass includes all its existing upper tiers; the pass does not add a shoulder to each tier. Existing summit footprints and heights remain intact. Seeded boundary selection and a broad noise-shaped lobe extend into nearby level-zero grass on the existing four-unit grid. Each accepted shoulder has at least 16 cells, no more than 40% of its parent's footprint, and contacts no more than 35% of the parent's perimeter. Its one flat height is approximately 35% of the parent's lowest raised height, snapped to two-unit increments. There are no new contour stacks, complete rings or detached fragments. Unsupported or constrained sites stay unchanged.

`core/island-upland-shoulders.ts` owns placement and exclusions; `steppedLandformSurfaces` supplies its flat cell tops. The original island column mesher joins shoulder tops, parent walls and lower ground in one surface mesh, then optimizes coplanar faces. A two-source-cell land/sand/beach clearance protects coastal terrain and narrow ground, and stair bounds retain a two-cell support margin. Shoulders do not bridge to another raised mass or an existing shoulder. Bounds, connectivity, a minimum four-edge attachment and diagonal-contact rejection prevent isolated scraps and non-manifold joins. Beaches, seabeds, source world arrays, material fields, summit tops and stair geometry remain unchanged; real lighting/shadows respond to the new shoulder geometry.

Shoulder surfaces belong to Uplands in normal and Solo views. Hiding Uplands restores the complete shoulder footprint to Base at zero height, without leaving a second Base surface underneath visible shoulders. The precomputed `shoulders` field is also required by `islandSurfaceHeight`; shoulder queries return the exact flat source-cell surface, with source-cell ownership at cliff boundaries. `uplandShoulders: false` is an internal baseline/regression option, not another browser mode. Internal conditioned-edge comparisons omit shoulders. The existing readout reports the actual partial-shoulder count.

The bounded generator adds approximately 3.5 KB of raw JavaScript to the lazy island code. The total raw build budget increases by 5 KB, to 2,755,000 bytes; Home and gzip budgets are unchanged. Terrain merging keeps its existing beach-era reduction targets plus a shoulder allowance of at most two triangles per shoulder perimeter segment, reflecting real silhouette faces rather than hidden grid subdivisions.

Base inspection fills only the footprints of hidden layers. With Beaches hidden, their complete coastal footprints return to flat ground at zero height; with Uplands hidden, their footprints return to the same foundation height. Solo Base covers every land cell with the original square coastline and walls down to -4. Visible beaches retain their shallow treads and dry backs, and visible uplands retain their stair openings without a second coplanar Base surface underneath. Hiding Beaches also replaces sand on Base with the existing ground-material sampler; restoring layers restores the authored materials. These are cached inspection meshes, not regenerated islands.

Mesh-boundary inspection cancels partially shared edges at their actual 3D height. A long edge joined to multiple shorter edges is not an opening; a partially exposed edge highlights only its exposed segments. CPU plan/Blockout and GPU surface inspection use the same segments, while Triangle wireframe continues to show every rendered triangulation edge. With the new beach risers, regression mesh budgets retain at least 68% geometry-only and 66% layer-preserving reduction from unmerged terrain; real tread/riser silhouette edges cannot be merged away. The CPU reference uses half-open triangle coverage so a pixel exactly on a shared edge has one consistent owner, rather than changing sand/soil shading when coplanar optimization reorders adjacent walls.

Surface-height callers pass the island's precomputed `ascents`, `edges`, `beach` and `shoulders` fields. The low-level `conditionEdges: true` builder option remains only for internal regression comparisons, not normal explorer generation or legacy URL behavior. V1 is unchanged.

**Gully-only decision (November 15, 2026):** Generated V2 stairs are removed, including broad/compact/terraced recipes, riser and tread constraints, stair corridor fitting, fallback stairs, stair readouts and stair-count diagnostics. This supersedes earlier descriptions of retaining stairs. The island keeps its four-unit grid, square-stepped terrain masses, beach terraces and submerged shelves. V1 and authored reference studies are historical views and are unchanged.

`createIslandAscentSources` derives bounded planning reservations directly from the source world's elevation connections, without generating steps or relocating corridors to fit stair proportions. The source world's `ramps` remain connectivity descriptors, not visible routes. Coastal and shoulder passes protect these candidate sites. Only a successfully placed gully enters `island.ascents` or the render mesh; unused reservations return to ordinary source terrain. Beach roads can target actual gully mouths only and retain explicit partial/unsupported results when no route fits. Source arrays remain unchanged by gully placement.

**Grade-limited flank ascent:** Normal generation places at most one supported gully. A short upper gully leads into one to three contour traverses with square, level turn pockets. Sloping legs target 25% grade, with a hard maximum of one unit of rise per three horizontal units; flat pockets never count as climbing run. Longer routes are tried before accepting the steeper limit, and tall climbs prefer return traverses at that limit. The entrance can move toward an outer corner. The same sections drive surface-height queries, shadows and Solo Uplands. **Ascents** readouts expose rise, run, widths, maximum slope and return traverses; **Focus ascent** zooms to the route and **Fit** restores the whole island.

Downhill banks extend toward an existing rim, choosing an unobstructed side at turns. Lower traverses own overlapping banks, so an upper bank cannot bury a return leg. Bank cuts are decomposed back into ordinary rectangular sections, retaining the shared query and meshing contract. A local half-source-cell check compares the mass before and after the cut: newly thin fingers and small disconnected remnants continue adjacent bank planes, while substantial severed pieces, protected overlaps and unsupported cleanup reject that candidate. A second connectivity check catches intermediate-height bank blades, not just summit-height pillars: a bank piece stranded from its own route plane is lowered only when small and adjoining the existing lower ground; otherwise the candidate is rejected. Pre-existing narrow outcrops are not globally smoothed away. Worn earth marks only the route. Gully edits remain subtractive and introduce no terrain tiers. If no gully fits, the preview explicitly reports that no route is forced; it never substitutes stairs. Flat islands have a separate no-ascent message. `naturalAscent: false` is an internal no-gully regression baseline, not a browser mode; low-level `buildIslandLandform` callers still request gullies explicitly. This remains a visual preview, not gameplay navigation integration. Apply a pending preview update or reload to load changes; this resets unsaved runtime state.

**Comparison cleanup (November 13, 2026):** The approved lower-upland version is now the only normal V2 generator (`browser-seeded-terraces-v2-masses-v2`). The height selector, alternate height palette and relief option have been removed without adding tiers or changing the approved final geometry. Old `relief=original`, `relief=lower`, `ascent=stairs` and `ascent=natural` links all open the final island and are normalized out of its URL. Unknown values still report errors. V1 and authored reference shapes are unchanged. This remains a geometry preview, not character locomotion validation.

The aggregate JavaScript build allowance is 2,822,000 bytes (962,768 gzip), including the shared software/GPU water models, configurable palette/noise, beach-local wave mesh and fallback. Home's initial-load budgets are unchanged.

Single-choice dropdowns share a 16px chevron inset 12px from the right edge, with reserved text padding. They retain native menus and keyboard interaction; forced-colors mode restores the system arrow.

`npm run dev` holds updates independently per tab on port 5185. Apply an update explicitly in Preview settings. Private Character, Foliage, world-family, Home/UI and Play changes notify only their matching routes; shared or unknown files notify all routes. Old chunks remain available until the preview exits. After a server restart, apply an update before navigating to an experience not previously loaded. `npm run dev:hot` opts into Vite HMR on port 5187. `npm run preview` serves the production build on port 5186 without update controls. All servers bind loopback and fail if the port is occupied.

Each route starts a fresh session. Seeds reproduce generated choices, not manual edits. Reloading, leaving a route or applying an update discards unsaved state; download recipes first when needed. Category changes and tabs within an explorer preserve its manual edits. This migration adds no save system.

## Original simulation and rig reference

The following details describe the retained Play model and original rig implementation. The integrated explorer-family adapters above supersede the old page layouts and route-specific controls below. Character-family, foliage-family and world-family modules are versioned inside this repository; they do not depend on sibling project folders.

- **Play:** select the character, click ground to walk, or click a ripe bush to gather. Gathering takes 0.8 seconds and yields 3 berries. Bushes regrow after 20 simulation seconds.
- **Island Explorer:** seeded low/middle/high terrain, ramp connectivity, elevation inspection and authoritative walkability. Experimental relief is not enabled in Play.
- **Character Explorer:** one top bar and one panel, with separate Creation and Motion controls. Creation opens an eight-part trial rig of the approved 18 x 29 rabbit, with exploded inspection, part selection, pivots, angles and joint pads. Motion performs the expressive articulated hop shared with gameplay, with independent head, ears, arms, feet, eyes and nose. Open `#/character?tab=motion` directly for Motion. Zoom uses integer source-pixel magnification; Fit restores the largest view that fits.
- **Foraging Explorer:** the real gathering system with bush selection and ripe/depleted/growing fixture controls. Pause freezes simulation time.
- **Navigation Explorer:** an editable terrain fixture or either island mode. Existing EasyStar handles weighted path search; our adapter preserves cliff rules, clearance, continuous destinations and safe route simplification. The fixture editor changes only this session.

Use +/- or the wheel to zoom; F fits the view. R generates another island, or resets the authored navigation/character fixture. Seed changes validate input and preserve the previous world on failure.

Island V1 uses snappy, pointer-anchored wheel/trackpad zoom with a short elastic settle, bounded from the full-island fit to 32 CSS pixels per world unit (or the fit scale on unusually large displays). This replaces the longer, non-spring easing from the first October 28 camera pass. Wheel magnitude and pixel/line/page units determine the zoom amount. Hold Space and left-drag to pan directly, with grab/grabbing cursors. Pan limits on all four sides keep the viewport inside the original fitted view, including its ocean margin; at minimum zoom the island stays centered. Bounds also apply during zoom and resize. Panning cancels pending zoom and never selects or moves the character. Releasing Space, pointer cancellation, lost capture, blur and teardown release the drag. Buttons and +/- zoom around the current view center; Fit / F restores the centered island and cancels pending camera motion. Zoom and pan work while the simulation is paused. Navigation, Character and V2 studies retain their existing cameras.

Sessions are intentionally temporary: Home/reload starts a fresh simulation. This migration does not add saved inventory or offline progression. Seed, inspection and pause options can be reproduced in the URL, for example `#/island?seed=42&levels=1&paused=1`.

The October 28 V1 sensitivity correction triples the zoom gain per scroll distance without extending the animation: a 120-pixel upward wheel delta now requests about 2.05x zoom instead of 1.27x. Small trackpad deltas remain proportional; individual extreme events stay capped at 3.32x. Zoom limits, pointer anchoring, elastic settling and bounded Space-drag panning are unchanged.

## Character rig exploration

The first experiment uses layered cutout parts, not a mesh deforming the entire sprite. Body is the root; head follows body, ears follow head, and arms and feet follow body. Transform parenting is independent from attachment draw order. The supplied sprite has no separately visible elbows, knees or tail, so this recipe does not invent them.

Creation supports clicking a visible part or choosing it in the panel. **Squash / stretch**, **Angle**, **Position X/Y** and **Pivot** edit that selected part. The separate **Whole rig** section contains **Explode**, **Range test**, **Joints**, **Joint pads** and **Rig data** / **Download rig**. Explode spreads the pieces for inspection; Range test previews all joint angles. Editing an angle ends that preview without overwriting other parts' saved angles. Joints draws the hierarchy and pivots; Joint pads highlights authored joint fill and hidden torso outlines. R or **Reset rig** restores the initial setup. Creation freezes the shared motion clock; switching modes preserves each mode's zoom and controls.

Creation always supports **Position X/Y** for the selected part, from -3 to +3 source pixels in half-pixel steps, relative to its parent's axes (positive X is right; positive Y is down before parent rotation). Positioning is the sole rig model; the Original comparison was retired on 2026-10-25. Moving the head also moves its ears; moving the body moves the whole hierarchy. Setup pivots and rotation behavior are unchanged. **Reset position** clears only the selected part's offset. **Reset rig** or R clears all edits. Offsets survive visits to Motion within the same Character Explorer session, but not Home/reload. The position range is exploratory, not a gap-free guarantee; translation does not reconstruct hidden joint artwork. Motion and gameplay are unchanged.

**Squash / stretch** edits the selected part, with independent values remembered for all eight parts. This selected-part rule replaces the body-only control (2026-10-25). Its exaggerated endpoints are intended for single-frame squash and stretch experiments: full left is 20% height and 200% width; center is the exact neutral shape; full right is 250% height and 40% width. Intermediate values interpolate linearly from Neutral. These endpoints replace the mild trial range (2026-10-25). Scaling happens around that part's current pivot. With Head selected, the head changes shape, ear attachments follow, and the body, arms and feet stay unchanged. Children keep their own artwork scale; their separate shape edits are preserved. With Body selected, head and shoulder attachments follow while foot poses stay fixed; selecting a foot explicitly reshapes that foot. This is not IK, and manual edits can expose gaps. Shaping never rewrites pivots, local angles or offsets; manual offsets and Explode spacing are not scaled. **Reset rig** or R restores all parts to Neutral; **Reset position** clears only the selected part's offset. Shape values survive selection changes and visits to Motion in this session but do not alter Motion or gameplay. Pose edits preserve the current zoom. **Fit** / F frames the actual deformed, rotated and exploded bounds; zoom controls can still magnify the pose for inspection.

The recipe lives in `src/core/character-rig.ts`; its Phaser attachment renderer is `src/render/character-rig.ts`, and creation controls are isolated in `src/character-creation.ts`. The recipe partitions existing visible pixels and samples the original palette for joint underpainting. The complete forehead, including the shared outline at source row 6, belongs to Head. Ear cutouts contain only their stems above that row, and their default pivots sit on the shared boundary at Y = 6. This prevents forehead strokes from remaining rigid inside independently positioned ears during head deformation. Arm cuts follow their actual stepped silhouettes instead of rectangular torso slices. Body has its own hidden fill, side strokes and lower hip border behind the arms and feet, so its contour deforms with Body rather than borrowing fragments from independently shaped limbs. The feet retain their original cutouts, pivots and shaping behavior. Joint pads also highlights the authored torso underpainting. These hidden pixels are authored, not recovered. The assembled zero-angle, Neutral layers reproduce the original RGBA image without changing either PNG. Explode is an inspection offset only: it never changes bind pivots or exported geometry.

**Limits:** hidden pixels are inferred, not recovered artwork. Trial angles are deliberately small: body +/-6 degrees, head and feet +/-12, arms +/-18, ears +/-22. These are exploration limits, not a guarantee for every combination of manual edits. The on-screen check samples nine points in a 1 x 1 source-pixel area at each of seven assembled joint centers; it does not certify the surrounding silhouette, outlines, arbitrary pivots or every possible pose. Pixel-art rotations still need visual review and potentially hand-corrected replacement frames. Motion and gameplay now use the same cutout artwork with their own authored pose curves, not Creation's temporary edits.

Downloads contain a versioned JSON recipe with source registration, ownership priority, attachment order, hierarchy, rounded pads, ordered torso underpainting, edited pivots, trial limits and the current effective pose. The source `rabbit.png` is required separately. There is no arbitrary-sprite import, hidden-art reconstruction, rig re-import, paint editor, IK, timeline or mesh editor in this first experiment. Edits remain in this tab until Home/reload unless exported.

Downloads use version 5, include parent-local pose offsets and their trial limit, and keep setup pivots separate. Each layer's optional `underpainting` records ordered source-palette samples and rectangles, applied after rounded pads but before owned source pixels, only where the original image is opaque. This is required to reproduce the completed torso behind its limbs. `partShape` records the scale endpoints and attachment inheritance rule. Each part's pose records its normalized `squashStretch` amount (-1 to 1) and current local scale, including zero / unit values at Neutral. Children inherit rotation and attachment displacement, not artwork scale. Body shaping leaves foot attachments unscaled. Explode remains inspection-only.

### Shared expressive hop

The shared hop is now articulated instead of scaling a single flat sprite. Its authored cycle has a grounded windup, quick push, floating apex, reach, compressed contact, rebound and settle. Body leads the impulse; head follows later. Both ears follow one shared world-space head response with slightly different compliance, rather than opposing inward/outward wave tracks. Arms hang toward gravity while carrying the body's motion, and feet push, tuck and reach. Eyes squint into effort and contact, open on takeoff, and move with the head; the original three-pixel nose has its own delayed bob. The supplied blink drawing and 4.7-second cadence remain in use. Head has no duplicate facial marks under those moving features.

Animation-specific ankle and shoulder pivots keep the moving limbs seated. A gravity-biased, critically damped angular response is sampled in seconds from primary head/body motion. The upright ear support and hanging arm response have different restoring behavior, but left/right pairs share a world-space direction. There are no separate mirrored angle or translation tracks pulling the ears together. Secondary angles are converted back to parent-local coordinates before rendering, with soft joint limits and an eased return to Neutral.

`src/core/character-kinematics.ts` solves single-link attachment and endpoint targets against the actual rig transforms. During grounded poses the feet keep flat soles on the contact plane while the body leans above them. They release smoothly into flight, follow the stretching hip with a small tuck, then return to contact without penetrating the floor. Targets are relative to the rabbit's current ground anchor; physical path traversal is unchanged. These are constrained cutout attachment solves, not a new multi-bone skeleton, terrain foot-placement system or soft-body simulation. Creation's setup pivots and independent manual positioning model are unchanged.

`src/core/character-motion.ts` samples smooth cyclic curves from an explicit, elapsed-time hop clock. Cadence eases toward actual travel speed rather than jumping immediately to it; physical `gaitDistance` remains the exact travelled distance. The steady-state cycle now spans 14 nominal world units (about 0.64 seconds at normal speed), replacing the crowded 9-unit cycle. Landing begins at 62% of the cycle, leaving about 0.24 seconds for grounded recovery at full speed. Maximum visual lift remains 2.4 world units. Shallows ease into a slower cadence naturally.

The recovery pass (2026-10-25) preserves the expressive launch but removes the rapid late head/ear counter-swings. Shape-preserving primary tracks and the shared secondary response settle to exact Neutral with zero endpoint velocity. A committed hop finishes its flight, landing and recovery after movement stops; a cancelled grounded windup eases out without inventing a jump. Head, appendages and face still recover with delayed follow-through. The subsequent gravity/contact pass replaces mirrored secondary poses with coherent world-space response and foot endpoint constraints. These changes do not move the ground anchor or change navigation, physical movement speed, harvesting or collision terrain. `characterPose` exposes the body summary; selection bounds include the articulated silhouette rather than a flat scaled rectangle.

`src/core/motion-clock.ts` analytically integrates eased speeds in elapsed seconds, including the distance under the speed curve. This avoids frame-dependent interpolation. Phaser's frame-count-based delta averaging is disabled via its supported `fps.smoothStep` setting. The view advances each visible frame with actual elapsed time instead of quantizing poses into 60 Hz steps; `GameSimulation` retains its existing internal movement substeps. Pause and hidden tabs do not accumulate catch-up time. A frame stalled longer than 0.25 seconds discards the excess instead of replaying a backlog. Timing is checked through the engine update path at 15, 30, 60, 120 and 144 Hz and with irregular frame intervals, including start, stop, restart and live speed changes.

`src/core/character-face.ts` separates the supplied eyes and nose only for Motion. `src/render/rabbit-motion.ts` attaches those features to the transformed head and renders all eight cutouts with nearest-neighbor filtering. At a fresh neutral pose the assembled drawing still reproduces the approved source pixels. Neither PNG is rewritten. Creation keeps its eight-part model, edit values, overlays, export and separate zoom.

Motion adds **Speed** (1x, 0.5x, 0.25x), **Frame** and **Cycle**. Live speed changes ease in elapsed time; changing speed while paused sets the rate for the next playback. Frame pauses and advances exactly 1/60 second of animation for inspection, independent of playback speed or display refresh rate. Cycle pauses and inspects a normalized hop pose without changing the character's ground position; choose Hop or Shallows to use it. Idle finishes an already committed hop and settles into a grounded bob, disables cycle posing, and can still be stepped to inspect recovery, idle or blinking. Slow playback affects only this Character Explorer tab, not gameplay. These controls and Creation edits remain session-local; reload/Home resets them.

Motion uses one gravity-biased **Follow-through** animation, shared with gameplay. The Stiff and Exaggerated experiments and their selector were removed on 2026-10-26. Head translation retains its two-dimensional cubic path with shared vector tangents, avoiding a stop at every pose key. The existing camera frame, floor-contact solve, non-mirrored pairs, facial attachments, elapsed-time clock and playback controls are unchanged. Creation's trial limits, edits and exports are unchanged.

The centering/idle pass (2026-10-26) centers the resting 18 x 29 silhouette in both Character Explorer tabs. Motion keeps a stable, symmetric frame with room for the full hop rather than following the idle or jumping pose.

The approved [Pinterest-reference revision](https://www.pinterest.com/pin/360288038962695642/) (2026-10-26) replaces the earlier 2.4-second elastic breath with a quicker 0.8-second grounded bob. The original Neutral drawing is the high pose; the torso settles 1.95 source pixels down over planted soles before pushing back up. The follow-through refinement increases the head/ear translation delays from 0.02/0.04 seconds to 0.11/0.16 seconds: the body drops first, then the head, and the body rises before the head catches up. The difference between the current body pose and delayed head pose also rocks the head gently in each direction; ears inherit that rocking 0.05 seconds later. The head and ear artwork keep their original proportions. An additional 0.45-pixel head dip seats the lowered pose, while torso height changes only from 100% to 99.04% as supporting squash. This direction supersedes the previous request for stronger head/torso deformation; no reference artwork is copied. Curves use elapsed animation time with smooth endpoints and an exact Neutral start, not frame-count-based or stepped playback. Locomotion weight blends the bob and wobble out on movement and back in after recovery. Gameplay gets the same idle; Creation remains a frozen editable rig. The hop, camera, pausing, stepping, slow playback, blinks and physical navigation retain their existing behavior.

The fast-hop smoothing pass (2026-10-26) reduces the torso squash-and-stretch amounts by half at normal running cadence (22 world units/second). The reduction eases in with zero endpoint slopes between Shallows cadence (9.9) and running cadence, so live terrain/speed transitions do not switch shapes abruptly. Shallows and slower cadences retain their exact authored shape tracks; Idle is unchanged. Jump height, flight timing, head shaping, head/ear follow-through angles, facial tracks, ground anchor, physical travel and playback controls are unchanged. Feet and arms continue solving against the softened torso instead of using stale attachment targets.

Character cutouts, facial features and Creation overlays use a dedicated single-texture WebGL batch through Phaser's render-node API. Phaser 4.2.1's multi-texture shader compares interpolated texture IDs with exact equality, which can discard fragments of rotated quads. Keeping these images on texture unit zero preserves their pixels without changing poses, artwork, filtering or the engine. Terrain and other scene objects retain their default multi-texture batching.

### Research basis

The recommended direction is a hybrid: rigid layered parts and rounded overlaps first, replacement drawings where rotations break the intended pixel silhouette, and selective mesh deformation only if a specific part requires it. No additional runtime dependency was added.

- [Spine: preparing assets](https://esotericsoftware.com/blog/How-to-cut-your-assets-for-animation) recommends drawing hidden portions, rounded overlapping ends, and separate front/back layers. A flattened sprite does not contain the artwork behind an occluding part.
- [Spine: images](https://esotericsoftware.com/spine-images) requires a separate image for each independently moving part. [Slots](https://esotericsoftware.com/spine-slots) decouple draw order from bones.
- [Spine: weights](https://esotericsoftware.com/spine-weights) describes weighted mesh deformation and recommends testing maximum motion ranges. Meshes add deformation controls, not missing artwork.
- [Spriter: getting started](https://brashmonkey.com/spriter_manual/getting%20started.htm) covers shoulder pivots, extreme-pose ordering checks and aligned image swaps.
- [Aseprite: rotation](https://www.aseprite.org/docs/rotate/) demonstrates different raster rotation algorithms. Nearest-neighbor sampling keeps hard colors but does not preserve every pixel cluster at arbitrary angles.
- [PixiMelon: pixel art idle animation](https://piximelon.com/guides/pixel-art-idle-animation/) describes a small chest rise, shoulders following and delayed secondary motion. [Sprite AI: idle loops](https://www.sprite-ai.art/guides/how-to-animate-pixel-art) illustrates rest/exhale/inhale poses. The initial breathing implementation used these principles. The subsequent approved Pinterest comparison shifts the existing cutout rig toward shape-stable vertical posing with continuous timing, rather than copying artwork or adopting fixed-frame playback.

## Shared code and parallel development

### Bush patch demo

Open [`#/bush-patch`](http://127.0.0.1:5185/#/bush-patch) (also linked under Foliage → Plants → Bush patch study; `#/foliage?tab=bush-patch` redirects). This independently lazy-loaded study designs an entire irregular low patch, not an enlarged berry bush. Each seed mixes two or three independently shaped canopies: compact, elongated/tapered, curved, and unequal joined lobes. Crown-shaped silhouettes still define the outer boundary, but the renderer merges each group into one opaque foliage mass instead of drawing and shading every dome separately. Enclosed interior gaps are filled; open gaps between groups and bent arms remain. Sparse partial crown creases, small leaf strokes and broad colour regions suggest many plants without outlining every one. The initial smooth footprint-only canopy was rejected as geometric; the corrected canopy preserves the earlier irregular crown perimeter rather than turning the guides into rounded tubes or disks. Existing tree artwork remains the family reference, not a silhouette copied onto bushes.

Generate a new patch or apply a seed number/name. Pause/resume, wind mode/preset/strength/speed/direction use tree settings. Reduced-motion starts paused; hidden tabs do not accumulate elapsed wall time. Each canopy has a shared volume field with a few broad rises, not an independently lit dome at each construction site. Its surface, internal marks, colours and shadow-casting heights move together under wind, with the lowest row anchored. Sun lighting and cast shadows default on, with the same controls as trees. Incoming-light occlusion and cast shadows use the same height field; direct light, not sky fill, is attenuated by occlusion. Directional shading uses crisp tone bands; seeded colour regions and creases remain independent. Turning off cast shadows retains sun-facing volume; turning off sunlight or setting its intensity to zero removes directional shading. These are 2.5D demo fields, not physical island lighting. Ground always matches the preview background, even when shadows are off. Same-scale unmodified tree art is optional; zoom and PNG export support review. The URL preserves settings and paused time. The read-only snapshot reports the actual `canopyCount`, `foliagePixels` and `creasePixels`; `bushes` are retained construction sites, not separate render objects.

**Demo only:** no island placement, gameplay, harvesting or changes to existing trees/berry bushes. `src/bush-patch/**` has its own `/bush-patch` held-update scope. Shared routing changes may announce an update to other tabs but never apply it automatically while held. A preview process already running before a scope definition change keeps its loaded scope table until its next ordinary restart; do not restart a protected process for this demo. Newly opened tabs load the completed build; existing demo tabs require their own **Apply update**.

Generation is deterministic and capped at 256 scene attempts. Exhaustion reports an explicit error asking for another seed, without silently substituting a different patch. Failed seed changes retain the last valid scene and URL.

**Patch arrangement** defaults to **Stacked** in the demo. It translates the same prepared canopies into a connected, partially overlapping group; **Spaced** restores the original layout. Shape, colour regions, creases and wind phase are not regenerated by this comparison. Placement checks actual pixel-mask overlap, keeps substantial rear foliage and warm pockets visible, and uses a bounded wider search for difficult shapes. Unsupported placement reports an error rather than silently returning a spaced scene. Foreground compositing follows each canopy's ground baseline, and shadow receiver masks remain separate so hidden rear shadows cannot be painted onto a front canopy. The URL preserves `layout=stacked|spaced`. The snapshot reports `canopyOffsets` and `canopyOverlapPixels`; `bushes` retain the original construction coordinates before those offsets. Direct renderer calls default to spaced layout for compatibility.

Year-round accents add one small connected pocket of muted ochre/tawny foliage at a cluster edge. Green remains dominant. No more than eight construction sites, 10% of a scene or 25% of the selected group, locate that pocket. Both the warm pocket and the two or three green shade groups use actual merged crown silhouettes, composited back-to-front so foreground green foliage can overlap brown. The elliptical brown stencil and unrelated sinusoidal green colour masks were rejected. Each shade group contributes a small rise to the shared height field, giving it sun-facing volume and coherent shadows without adding separate render objects or tracing every dome. Other groups remain green, and some seeds have no warm pocket. Colour selection uses a separate seeded stream after layout. Warm shades do not depend on depth or calendar date. **Warm shrub pockets** defaults on; turning it off changes colour only, retaining the crown contours and raised volume without regenerating the scene. The URL preserves this comparison setting. Seasons, trees, berry bushes and island placement are unchanged.

`src/core/contracts.ts` defines world, traversal and actor data. World generation and terrain classification live in `world.ts`, pathfinding in `navigation.ts`, and character/gathering state in `game.ts`. `src/render/` is the shared Phaser adapter. Destinations compose these modules instead of copying them.

The world and character family paths for `sandy-steps`, `island-steps` and `island-contour-field` re-export the identical, stateless implementations in `src/render/`. This keeps one production copy while preserving family import paths, pixel recipes and generator isolation. Their shared source retains the default shared held-update scope; private family files retain their existing route scopes.

`src/pilot/directory.ts` is the Home and route registry; `src/main.ts` mounts one explorer at a time and disposes its renderer and listeners on navigation. Home uses a live island. Hidden tabs pause simulation rather than replaying elapsed wall time.

The family modules were integrated from the approved UI pilot's source snapshots. Provenance records and `source-baseline.sha256` document the captured origins, not current live links. Island V1 and V2 use only the shared panel. Standalone UI source and archived UI deployments have been removed from the main and retired migration worktrees. Future edits target this project's modules, not sibling copies.

Use separate branch worktrees and preview ports for simultaneous source edits. Worktrees do not share unfinished edits. Integrate contract changes first, then reviewed module changes. Only one writer should change contracts, package/build configuration or the central destination registry at a time.

## Baseline and compatibility

Fixtures in `src/fixtures/reference-*.json` are captured terrain baselines. They contain capture hashes and version identifiers:

- Coastline references: seeds 42, 43 and 12345.
- Separate experimental relief references: seeds 42 and 12345.

These JSON files are plain data, not executable engine code. Production imports only `packed-worlds.json`: shared coastlines are stored once, heights use lossless little-endian float32 bytes, masks/elevations are bit-packed, and ramp IDs are sparse. `npm run fixtures:pack` regenerates it from the original references; builds fail if it is stale. Tests compare every decoded array and ramp against the original data. The historical capture sources are retained separately in a recovery archive, not as a development dependency.

Those seeds preserve the captured terrain arrays exactly. Other seeds use the explicitly versioned browser OpenSimplex2S/Mulberry32 generator. Reference and procedural terrain are separate sources; seed numbers do not imply parity between generators. Seed 43 with relief preserves its reference coastline but uses browser-generated relief. The UI reports which source was used.

Bush placement is deterministic within the browser implementation. The source PNGs are copied unchanged. Permission recorded for the supplied character reference does not imply a broader artwork license. The branded source reference is not part of the browser public assets.

The favicon uses `public/assets/rabbit-head.png`: the first 19 rows of the original rabbit, including its ears, scaled uniformly 3x with nearest-neighbor sampling and centered on a transparent 64 x 64 canvas. The full-body game sprites remain unchanged.

## Validation and builds

### Island shapes complete

November 15, 2026: island shapes are done by explicit user decision. Both
bending-ascent experiments are retired; the original pre-experiment ascents and
four-world-unit island grid are restored. No further shape or geometry work is
planned. This closes the visual shape review, not playable generation or traversal.

```sh
npm run build
npm test
npm run test:browser
npm run test:world-family
npm run test:preview
npm run test:production
npm run check
```

The browser suite uses a task-owned production preview and covers complete explorer families, real input, gathering, editing, teardown and narrow viewports. `tests/pilot/` is the integrated UI acceptance suite; obsolete standalone UI layout tests and capture tooling have been removed. `test:production` builds and checks every family and asset requests under `/a-long-table/`, with no development update controls. The read-only `window.__pilot` inspection surface supports interaction checks, not simulation mutation. `test:preview` changes disposable fixtures only. `check` runs the full sequence with one build. Browser checks accept `PLAYWRIGHT_CHANNEL=msedge-canary` to use installed Edge Canary; otherwise install the test browser with `npx playwright install chromium`.

Family acceptance traces go to `test-results/pilot/`, held-update traces to `test-results/preview/` and deployment traces to `test-results/production/`. The GitHub Actions workflow runs `npm run check` on browser changes and deploys passing `main` builds to GitHub Pages. Pull requests and other branches never deploy.

`npm run build` creates `dist/`, verifies reference freshness and strict types, and enforces JavaScript budgets: initial entry <=35,000 bytes (<=12,000 gzip); all chunks combined <=2,853,000 bytes (<=977,072 gzip). The combined budget includes the integrated complete explorer families, Phaser, reference data, water-surface model, beach-local geometry/timing, shared two-color ground masks/controls and the lazy bush-patch demo. The bush-patch allowance is bounded at 26,000 raw and 12,000 gzip bytes, including 3,000 raw and 1,500 gzip bytes for the continuous canopy renderer, 1,000 raw and 500 gzip bytes for crown-contoured colour regions, and 3,000 raw and 1,500 gzip bytes for stacked comparison and independent receiver shadows. Separate allowances remain 1,000 raw and 512 gzip bytes for wall-path anchoring, 2,000 raw and 1,024 gzip bytes for rounded beach-mask filtering, and 2,000 raw and 768 gzip bytes for beach continuity and shared pixel-mask distances. None relaxes the initial-entry budget. The live Home loads its scene asynchronously; the initial-entry budget still rejects static engine/data imports. Gzip figures are computed locally, not a claim about a host's transfer encoding.

Deploy `dist/` rather than committing generated output. The live site is <https://nagbharat92.github.io/a-long-table/>. GitHub Pages uses the Actions build source and the `github-pages` environment. Push browser changes to `main`, or manually run **Browser checks and Pages** on `main`, to check and publish the site.
