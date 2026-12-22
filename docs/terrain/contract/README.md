# Pictures for the terrain contract (`../contract.md`)

SwiftShader, `?gpureal=1&terrain=unified`, the free camera 45 m up, seen from 3 m on one side of a line (left) and 3 m on the other (right). `node tools/terrain-contract-shots.mjs --tag before|v1|v2` (`--query terrainv=1` for v1, `--root` for the tree before the change).

- `date-compare.png`: longitude 180 degrees. Before: the unified surface drew no rocks. Version 1's grid: a step across the line changes which rocks are there. Version 2: the same rocks from both sides.
- `edge-compare.png`: a cube edge. Version 2 the same from both sides; version 1 has no seam there (its grid does not know the cube).
- `plants-v2.png`: plants and trees of a living world placed on the lattice, on the unified surface.
