# Shared lab workspace

Use the shared `browser/src/pilot/lab-workspace.ts` component for new development labs. Existing labs keep their current layouts until explicitly migrated. The workspace owns a full-height viewport, a floating bottom-center toolbar, and the collapsible inspector with its mode switcher above independently scrolling controls. The title names the workspace for assistive technology, not as visible chrome. The workspace does not own cameras, scene rendering, selection or tool state.

```ts
const workspace = createLabWorkspace(shell, {
  title: 'Example Lab',
  modes: [{ value: 'inspect', label: 'Inspect' }, { value: 'edit', label: 'Edit' }] as const,
  initialMode: 'inspect',
  onModeChange: updateMode,
});
workspace.viewport.append(canvas);
workspace.toolbar.append(cameraControls);
workspace.inspector('inspect').append(inspectSection);
workspace.inspector('edit').append(editSection);
```

Mount the renderer once into `viewport`. Register mode content once with `inspector(mode)`; switching modes hides the other inspectors without replacing their controls. Use the shell's `AbortSignal` for event listeners and use a `ResizeObserver` on the viewport, not `window.innerWidth`, to reframe on inspector collapse or expansion. `fitClearance()` reports the space covered by the floating toolbar so centered fitted content stays clear of it.

Use shared `section`, `action`, `choices` and `slider` controls from `pilot/ui.ts`, `createLabField` for labeled native fields, `createLabToggle` for boolean properties, and `createLabFileInput` for local import. Range sliders should declare their reset value. `createLabToolbarPopover` supplies a compact toolbar disclosure with Escape and outside dismissal. Viewport zoom controls can use `viewZoomButtons`. Use native control labels, focus, disabled states and a short accessible description when an action needs explanation.

`browser/src/pilot/lab-workspace.css` defines the graphite canvas, panel, controls, borders, density and shared interaction styling. Styling and control changes there propagate to each workspace consumer. Keep scene-specific paint, overlays and preview artwork styles in the lab, not in the shared workspace.

The inspector keeps its 320px desktop width and uses a shrinkable grid column with shared 16px inline padding. Header and scrolling panels reserve matching gutters on both sides when the browser uses classic scrollbars. This prevents tab labels or controls from setting a wider intrinsic column and keeps the header aligned with the active panel.

Inspector actions fill the available content width, with centered labels. A single button or file-picker action spans the full row. Two actions in a `.p-lab-control-row` share the row equally after the gap. Additional actions wrap in pairs; a final unpaired action fills its row. Use the shared layout rather than per-demo button widths. Tabs, selectable list rows, inline icon actions, and viewport toolbars keep their own layouts.

Keep repeat actions reachable when they change inspector height. Surface Lab opts into a fixed action footer: its settings scroll independently so repeated shuffle clicks do not move, even when algorithm-specific controls appear or disappear. This does not change the Geometry Lab inspector.

## Interactive performance

Responsiveness is a default for every demo, not a follow-up feature. Before handoff, measure input-to-preview and time to full detail separately on the default scene and a representative busy scene, including high-DPI. Exercise slider drags, orbit/pan/zoom, and any expensive preview control. Record the viewport, pixel density, browser and scene; report remaining stalls. Aim to keep interactive work within a display frame (about 17 ms at 60 Hz), not as a universal hardware guarantee.

- Keep input, selection and camera feedback independent from expensive rendering. Reuse prepared geometry and artwork; invalidate only the data that changed. Do not regenerate assets on camera moves.
- Coalesce continuous input to the latest state at most once per animation frame. For expensive demand-rendered previews, use `pilot/interactive-preview.ts` and bound the work during interaction, including a pixel budget independent of device density. Restore full quality on release or settle without changing camera, picking, exports or saved data.
- Do not redraw unchanged idle views or run preview work in hidden tabs. Cancel queued work on teardown. Check that the last input reaches the final frame and that the full-quality result matches the reference.
- Choose execution based on the bottleneck. Use an existing GPU path for sustained pixel work when practical, or move long independent CPU jobs off the UI thread when they still block interaction. Keep deterministic reference outputs and a usable fallback. Do not port unrelated logic to the GPU or add an engine just to meet a guess.
