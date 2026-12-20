# Xyren: one of the Xyren Accord, for the game

`assets/characters/xyren/`: a rigged figure, 2.3 m tall, standing at rest. No animations yet. Nothing in the game reads it; the game draws people as sprites today (`CHARACTERS.md`), which can be rendered from it once it has its moves.

Meters; **+X fore, +Y starboard, +Z up**. Corners are listed as the vehicles' are: Newell's normal points out of the solid.
The ground is at z 0.

- `geometry.json` (118,000 triangles), `geometry-lod1.json` (31,000), `geometry-lod2.json` (6,400): `vertices` are whole numbers, divide by `scale`; `parts`: `body`, `cables`, with faces `[material, corner, corner, corner, ...]`.
- `bones`: 45, each `{ name, parent, head, tail, x }` at rest; `x` is the bone's own x axis, the bone itself its y.
- `skin`: `bones` and `weights`, four to a corner; the weights of a corner add up to 255. Every armor plate is fixed to one bone, the cables bend between two.
- `materials.json`: plain colors; the glowing red ones are `emissive`.
