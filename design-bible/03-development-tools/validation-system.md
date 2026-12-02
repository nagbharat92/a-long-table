# Validation system

**Status:** Phase 1 requirements; art checks later

Automate equal area, neighbour reciprocity, shared endpoint coincidence within documented tolerance, no internal equal-height walls, correct exposed wall heights, anchor projection, inverse projection at known z, and consistent export frames. Fixtures: flat cluster (junctions), terrace, isolated raiser, coastline including negative heights, mixed materials, populated cluster. Run both topologies. Visual checks: readability, occlusion, seams, lighting, organic transitions, character scale. Later compare raw/rigid/warped assets at actual game zoom. Numerical tolerances and performance budgets to be documented by implementation agent; no claim of passing tests yet.

Phase 1 uses `1e-9` world units for geometric comparisons and depth ties, and `1e-7` pixels for raster edge coverage at the sample center. The lab runs the seven permanent fixtures for each of the two topologies. Unit tests also cover registered frame invariants and mask ownership; browser checks cover actual downloads, controls and route isolation. An exact shared edge does not establish that painted terrain, a bevel, or a production antialiasing method will match visually.
