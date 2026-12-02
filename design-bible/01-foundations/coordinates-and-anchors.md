# Coordinates and anchors

**Status:** Agreed conventions; metadata implementation proposed

Grid space uses integer addresses. World space uses X/Y horizontal and Z vertical; origin is tile (0,0) center at sea level. Screen space uses projected pixels. Local object offsets are continuous world coordinates, not hardcoded slots.

![Anchors](../diagrams/anchors.svg)

Terrain anchor: top center. Character: ground contact between feet. Tree: trunk base. Building: ground footprint center. Boat: footprint center at waterline. Image padding, shadows, branches and weapons do not determine anchors. Animation frames preserve registration. Asset-local pixel coordinates and world coordinates must be distinct. Use explicit image-to-world scale and anchor metadata. Picking requires inverse projection with known surface or ray intersection.
