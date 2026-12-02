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
