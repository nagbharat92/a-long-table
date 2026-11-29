---
name: a-long-table
description: Use for all A Long Table game work, including chat-only brainstorming and recaps, game and procedural design, terrain, water, fog, materials, UI, demo previews, code, reviews, handoffs, and releases. Read before giving advice, delegating, or editing.
---

# A Long Table

Design the form before adding noise. Build shared components from one source, not matching copies. The goal is to spend less time repeating decisions and more time making the game better.

## Start with the right context

1. Apply this skill when the user names A Long Table or the context clearly identifies one of its studies, even if they only ask to brainstorm, recap, or review. Do not apply it to unrelated games or a generic graphics question without project context.
2. Read the [project README](../../../README.md), the relevant portion of the [browser notes](../../../browser/README.md), and any decision log or handoff for the study. For existing behavior, inspect the current route, code, or approved reference; do not treat an old chat or another checkout as proof of the current baseline.
3. Before editing, identify the demo and version, checkout or worktree, baseline revision, preview URL and port, and what must not change. V1, V2, V3, and Shared identify different baselines, not interchangeable names. Similar names are not enough: a procedural island study and a terrain sculpting study can both be called Base Shapes. If the target is still ambiguous after inspection, ask before writing.
4. Distinguish brainstorm, technical study, visual review, implementation, and release. Stay in planning until Bharat explicitly asks to implement the agreed pass. Agreement with a sketch or a request to record a plan is not approval to edit game code, build a prototype, or update a preview. "Done," "pause," or "abandon" closes that pass; don't revive it as a side effect of another task. A later decision supersedes an earlier one only within the same scope.
5. Give collaborators the target, baseline, relevant constraints, what stays untouched, and the acceptance bar. Point them to this file instead of paraphrasing it as a new set of rules.

## Draw the plan before building it

- Use simple, labeled ASCII sketches in chat as the default for A Long Table plans. First say what Bharat would see. Use a top-down sketch for placement and connections, a side profile for changes in height or slope, or a short sequence for motion and interactions. Include only views that clarify the proposal and mark sketches as schematic, not to scale.
- Label the important features directly on the planning map so it can be read without cross-referencing a paragraph. For an eventual terrain review overlay, plan the same short, plain-language labels and distinguish intended guides from measured elevation lines. Keep labels selective so they don't obscure the shape or the contours. Do not add them to a live map during planning.
- Define unfamiliar terms in plain language the first time they matter, next to the sketch or in a short key. For terrain, a crest is the high line along a ridge, a saddle is the low point along that ridge between higher points, a spur is a smaller ridge branching off it, and an outlet is where a valley opens into lower ground or toward the coast. Distinguish the valley floor from the saddle and placement guides from true equal-elevation contours.

## Design the world before generating it

- Describe what the player should see or do at the normal game camera before proposing an algorithm. Start with composition, silhouette, large masses, openings, and connections. Work from large to small: structure, transitions, then texture and motion. Distill useful relationships from reference images rather than copying the surface treatment.
- Use deterministic, seeded variation within designed bounds. Noise can vary placement, width, contour, density, or edge breakup; it should not be the only thing giving a feature its shape or deciding where it belongs. Look for meaningful quiet areas, an obvious dominant form, and smaller forms that support it. If the shape isn't convincing with detail or animation turned off, fix the structure first.
- Derive related features from the same world data: final geometry, height, surface type, shoreline, and water level as applicable. Define which source owns each boundary. Let materials, effects, and gameplay read that source instead of inventing overlapping copies. Invariant examples: a traversable gap has real width; wet rock stays attached to water; surf catches sand rather than arbitrary coastline. Do not solve topology with shading or a bad join with another overlay.
- Use separation to diagnose a problem: silhouette vs. material, mesh vs. normals, water surface vs. surf, fog shape vs. drift, visual plausibility vs. navigability. Make the smallest pass that actually tests the cause. Examples are not implementation mandates for every version:
  - **Fog:** Shape a bank with a clear passage and tune its width and density. Check it still with competing effects off before adding edge breakup or drift.
  - **Water:** If only the approach changes, inspect the guides across varied shores before wiring in the existing waves. Preserve the approved foam, run-up, and retreat unless changing them is the point of the pass.
  - **Terrain:** Check the opening from above and the actual bank and landing in oblique view. A painted path and a grade test cannot make a poor transition believable.

## Build components, then assemble demos

- Serve new demos on the existing A Long Table localhost preview (currently port **5185**), each at its own stable route. Iterate on that same demo and URL for later passes; do not start a new port or add a new demo for each pass. Isolate draft builds from live output and keep updates held in existing tabs. A separate preview port needs explicit approval.
- Start each new demo from the approved working baseline and reuse its shell, bottom viewport toolbar, and camera controls. New demos open in **Oblique** as a single view, with no split or multi-island layout controls. Use the complete **Base Shapes V2** side-panel header as the standard: demo title, one short description of its purpose, then the shared **Seed** field and **Random / Generate** action. An “empty side panel” means no feature settings below that header, not a stripped header.
- Check the new demo against the working reference before handing it off. When a request is about the scene or experiment, carry the established UI forward without asking Bharat to list it again. Change or remove standard pieces only when the request calls for it; don't retrofit existing reference demos.
- For new terrain demos, use the **Base Shapes V2** relief defaults from their source, not a copied set of numbers or a flattened preset. Enable the water plane, visible seabed, cloud shadows, and **Custom** sea fog. Use the latest **Textures V2** cliff material through the same shared source as Lighting.
- New terrain demos that use the V2 renderer default to the shared `APPROVED_LIGHTING_V2` preset and `renderLightingV2Terrain` adapter. Follow the [Lighting V2 integration notes](../../../browser/README.md#run) rather than copying slider values or renderer code. Keep the new demo's own seed, terrain, and camera. Add the Lighting sliders and sun guide only if requested. Use a different preset only for an explicitly requested comparison or experiment; do not retrofit existing demos.
- Inspect existing shared components before implementing. Reuse or extend the source within the approved scope. A copy with the same appearance is not a shared component. Fix the shared implementation when the behavior is shared; fix the consuming scene when the problem is local.
- Treat demos as composition and review surfaces. Keep world systems independently usable through clear inputs and outputs, such as seed, terrain classification, water level, time, and feature parameters. Keep feature-specific controls and logic private to their study; share the shell and proven primitives. Don't invent a framework, fork the generator, or retrofit historical baselines to make one demo.
- For UI, share actual components, tokens, styles, and behavior: viewport and navigation, sidebar and accordions, seed controls, buttons, sliders, selects, checkboxes, status, loading, and errors. A showcase imports the same source as the demos using it. Cover real rest, hover, pressed, selected, focused, and disabled states where applicable, plus keyboard use, visible focus, and reduced-motion fallbacks. Loading is indeterminate unless progress can actually be measured.
- Keep the game view primary. Put camera and viewport controls by the view, and feature settings under the thing they control. Where the canvas extends behind a sidebar, keep Fit, the camera pivot, and pointer interaction tied to the unobstructed view; using the panel must not move or sculpt the scene behind it.
- Adopt a shared change deliberately if it affects other in-scope consumers. Check at least one other affected consumer. If a demo needs a pinned baseline for comparison or compatibility, pin and document it instead of silently switching it to a new source.

## Make the system easy to art-direct

- For Contours graph work, follow the [Terrain node creation skill](../terrain-node-creation/SKILL.md): expose real node parameters, explain each below its control, and export the whole setup.

- Expose a small set of live controls with visible, named outcomes: launch distance in world units, shelf height, or wet-edge distortion. Use ranges that communicate the effect, with useful contrast at gameplay distance and safe limits. If the effect barely reads, widen the useful range or hide the control. Don't expose every noise octave or implementation detail.
- Keep independent properties independent: a stain-height control does not move the sea; opacity does not change geometry. Make dependencies visible. Disable inapplicable controls instead of pretending they work. Update only the systems the setting affects; changing the camera or layout should not regenerate the same seeds.
- Capture approved values as named presets or defaults in the relevant study. Use supported URL settings for reproducible examples where available, and provide a reset to the approved values. A reset for one feature should not reset the camera or unrelated settings.
- Prefer useful controls, presets, and reusable generators to a new authoring tool. A node canvas is worth reconsidering only if repeatedly recombining existing operations is the problem. More sliders or a node editor cannot fix a model that can't express the desired form.

## Iterate without destroying the comparison

- Define one question per pass and list what stays fixed. Keep an approved reference or checkpoint. Use the same seed, preset, camera, scale, and animation phase when comparing; pause competing effects when they obscure the change. Fix a regression instead of sweeping it into unrelated polish.
- Keep existing localhost previews running. Leave open tabs, unsaved edits, and other worktrees alone. Use a separate worktree or staged build for conflicting edits, not another user-facing preview by default. Use the existing held-update behavior when available: the user applies updates in the chosen tab. Say what Apply or reload will reset; do not promise camera, clock, or sculpt restoration unless verified. Don't restart a working server merely to reveal a change.
- A new capability does not automatically need a separate gallery card. When working on the library, use the existing version groups, open the real demo directly, put alternate views with the parent demo, and use real scene thumbnails without controls or browser chrome. Verify the destination in the intended environment, not just on a private dev port.

## Review at game quality

- **Visual:** Inspect full-detail terrain with normal defaults at the normal game camera first. Ask a concrete question tied to the intent, such as "Can I see the entrance, route, and landing without zooming?" Use close-ups, wireframe, top-down inspection, and debug overlays for diagnosis, not as the only evidence. Show the real preview and tell the reviewer what to look for.
- **Procedural:** Compare one known seed before and after, then try representative ordinary and difficult cases relevant to the feature, such as narrow channels, exposed shores, sheltered coves, offshore rocks, and seeds where the feature should not appear. Check invariants as well as appearance. Label one-seed proofs and synthetic fixtures for what they are.
- **Technical:** Run checks proportional to the change. Use targeted deterministic tests for rules and a real browser for visible behavior, inputs, and affected shared UI. Check an untouched behavior as a control. For release work, use the repo's build, production browser checks, and existing size budgets. Don't relax a budget, change a baseline, or call a failed release ready just to get a pass.
- **Handoff:** Say what changed, where to see it, the exact settings or seed to reproduce it, what stayed untouched, and any meaningful limit or blocker. Separate a technical proof from a visual pass and local verification from publication. Don't ask for an art review of something you already know misses the visual bar.

## Keep knowledge where the next agent can find it

- This skill owns durable working principles. The repo owns facts about the game: current build instructions, approved presets and baselines, decisions and their rationale, rejected or superseded directions, and in-progress handoffs. Update the relevant existing documentation alongside an approved change. A future agent should not need an old chat or a live tab to reconstruct the decision.
- For consequential decisions, capture the scope, decision and reason, alternatives rejected or superseded, and a reproducible reference. For unfinished work, capture the checkout and checkpoint, how to run it, what has been verified, and where to resume. Keep speculative ideas distinct from approved direction.
- Put durable changes to how we work here. Put per-demo choices in the relevant study notes. Chat launchers and repo instruction files should point here, not maintain a second copy.
