# World units and scale

**Status:** Locked core; prop sizes proposed

Character reference height is 1 world unit. Square width is 2.5 units; area is 6.25 units². Equal-area hexes allow fair density comparison. A 2.5 square has 56.25% more area than a 2-unit square. Fractional world coordinates are normal; grid addresses remain integers. Source pixels do not determine world scale.

![Scale comparison](../diagrams/scale.svg)

Proposed reference sizes: hut 1.5–2 units high, tree 2–4, large building 3–4, boat 2–3 long. Validate actual silhouettes and three-character occupancy; capacity is a gameplay decision. Billboard character display height must be explicitly calibrated, rather than inferred from transparent canvas bounds.
