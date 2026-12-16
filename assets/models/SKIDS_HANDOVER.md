# Retracting skids: what the game needs

New exports: `hover-racer`, `hover-saucer`, `hover-sphere` (same three JSON files each, same ids, landmarks, nozzles and pivots; the
sphere is 3 cm shorter at the front because its pads are). They import with today's `tools/model-import.mjs` and pass `tests/vehicles-*.test.mjs`
as they are: without new code the skids simply stay down.

## New parts
- `skid_fl` `skid_fr` `skid_rl` `skid_rr`: the pads (names as before)
- tile and saucer: `skid_leg_*`, `skid_ram_*` (barrels), `skid_rod_*`
- sphere: `skid_mid_*` (middle stage), `skid_rod_*` (inner rods)
- `skid_bays`: the recesses, fixed. Left out of the tile's and saucer's light model on purpose (the belly is whole there).

## The motion: `ship.gear` (the same in geometry.json and geometry-lod1.json)
```jsonc
"gear": { "seconds": 1.7, "ease": "smoothstep",
  "parts": [ { "parts": ["skid_leg_fl", "skid_leg_fr"], "point": [x, y, z], "axis": [x, y, z],
               "keys": [ [t, dx, dy, dz, degrees], ... 11 keys, t = 0 (down) .. 1 (stowed) ] } ] }
```
For a state t: interpolate the two nearest keys linearly, **turn** the parts about `point` and `axis` by `degrees`, **then move** them by
(dx, dy, dz). The turn is the same as a pivot's: `turnAbout(v, { point, axis }, degrees * Math.PI / 180)` from `src/vehicles/model.js`.
Checked that way against Blender at half way and stowed: within 0.1 mm for every part.
`ease` goes on time: t = s*s*(3 - 2*s), s = elapsed / seconds. Coming down is the same backwards.

## To do in the game
1. `tools/model-import.mjs` drops `ship.gear` today: carry it into the module, and check its parts are in both models.
2. Draw those parts posed, on the processor path and on the card. They are not steering pivots, so keep them out of `ship.pivots`.
3. The card path allows 15 moving groups a mesh (`GROUPS` in `src/flight/gpu-models.js`). Needed, thrusters included: tile 14, saucer 12,
   **sphere 21**, which is over. When t is 0 or 1 nothing moves, so a baked stowed mesh is one way round it.
4. Suggested use: up as the racer lifts off at the start, down after the finish as it settles. Stowed, the lowest point is the belly, so
   the collision boxes and the shadow could drop the skids too (the sphere has `gear_port` and `gear_stbd` boxes for them).
