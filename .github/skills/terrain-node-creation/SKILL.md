---
name: terrain-node-creation
description: Create or change a terrain node in A Long Table's Contours editor, including its inputs, parameters, live preview, and setup export.
---

# Terrain node creation

1. Give each node, connection and parameter a stable ID. Register the node and every adjustable parameter in the Contours node parameter schema. Declare defaults, valid ranges or choices, and units there when they aren't already owned by a shared setting. Don't expose implementation constants as if they were controls.
2. The selected node owns the sidebar inspector. Use the existing control components. Put a short, plain-language explanation below **every** parameter and associate it with the control for assistive technology. Describe what changes and in which direction or units, not just the control name.
3. Keep defaults unchanged unless the pass explicitly changes them. Wire edits to the real operation and downstream outputs. Previews render live data at the current display density and graph zoom; changing the camera does not regenerate the terrain.
4. Include every node's effective values, including defaults and unselected nodes, in **Copy setup**. Include graph links and the study settings needed to reproduce the result. Use the same parsed values for the inspector, the generator and serialization. Don't include unrelated browser or user data.
5. Verify click and keyboard selection, blank-canvas deselection, live edit behavior, and copying values across at least two nodes. Reopen the copied study URL and check that it restores the changes. Check a default seed and a narrow or split-bank seed when the operation changes terrain.
