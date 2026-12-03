# Elevation and water

**Status:** Locked architecture

Integer elevation level k maps to z=0.25k. Sea level z=0. Terrain is logically solid columns; render exposed side segments only where adjacent terrain is lower or at a boundary. Equal-height shared edges have no internal wall. Material is independent of height. Water is a separate horizontal surface, intersecting terrain; submerged ground remains terrain. Define water visibility at z=0 explicitly in implementation to avoid z-fighting.

![Elevation section](../diagrams/elevation.svg)

0.25 permits gentle variation; 0.5 and 1.0 are multiples, not separate systems. Slab thickness, bevel, lip and elevation are distinct. Foundation depth, maximum height, walkable rises, shore appearance and water transparency remain open. Avoid stretching baked lip textures with height.

The [Geometry Lab modular terrain](../03-development-tools/geometry-lab.md#modular-terrain-construction) supports elevations from −4.00 to +6.00 units, with 0.25-unit steps for both elevation and block height. Support layers meet a derived common base. This does not change the world elevation convention or sea level.
