# Master geometry

**Status:** Phase 1 specification

One pure geometry module defines both topologies, vertices, edge order, neighbours, anchors, exposed walls, projection and inverse picking. Generate reference images and metadata from this module. Do not derive geometry from AI art. Canonical boundaries are exact; artistic bevels and lips are later visual layers. At equal heights shared edges must coincide; at unequal heights the horizontal edge endpoints coincide and the exposed wall spans the difference.

![Geometry pipeline](../diagrams/pipeline.svg)

Phase 1 uses neutral un-bevelled geometry. Future game renderer and correction tools consume the same module; existing gameplay is not migrated yet.

The [Geometry Lab artwork workflow](../03-development-tools/geometry-lab.md#fixed-artwork-source-and-clipping) registers artwork at a fixed 2.50-unit source height and derives shorter destination blocks in world space. This does not change canonical topology or gameplay elevation.
