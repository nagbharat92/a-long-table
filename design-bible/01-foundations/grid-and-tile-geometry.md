# Grid and tile geometry

**Status:** Locked candidates; final topology open

Compare regular square and regular point-up hex, not the legacy stylized hex. Square side L=2.5. Hex circumradius R=sqrt(2 L²/(3 sqrt(3))) ≈1.5510; flat-to-flat width sqrt(3) R ≈2.6864. Use full precision, not rounded values. Hex vertices at angles 30°+60°i; axial centers x=sqrt(3)R(q+r/2), y=1.5Rr. Square centers x=Li, y=Lj. Derive shared edges from common canonical coordinates or stable vertex IDs. Use tolerance for floating-point comparisons.

![Connected grids](../diagrams/grids.svg)

Square has four edge neighbours; diagonal movement remains open. Hex has six. Equal area does not imply equal projected width or movement distance. Compare both before migrating gameplay. Legacy guide is a historical asset reference only.
