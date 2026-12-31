# Parametric kit: brief for the Blender session

Goal: finely modeled station parts, built once as parametric assets, placed anywhere (the Sagan Spire first, then other stations, ship interiors and derelicts) at a consistent high quality, and cheap in the game because each part is drawn many times from one copy (instancing). Read `SPIRE_HANDOVER.md` alongside this: units, axes, names and export settings there still apply.

## 1. How to build each part
- **Geometry Nodes node groups**, one per part, marked as assets in a shared asset library file (e.g. `kit_library.blend`), so they drag into any file. Expose the sliders on the group's interface.
- **Real-world scale** (1 unit = 1 m), origin at a sensible attach point (a pipe's start, a truss's end center, a panel's corner), +X along the part's length.
- **Snap-friendly sizes:** lengths and spacings on a 0.25 m grid, so parts butt together without gaps.
- **Bevels and detail in the geometry, not in shaders**, kept at a density that reads at the game's resolution: small chamfers (1-3 cm), bolts as simple shapes, no detail below about 1 cm.
- **One output switch per part: `detail` 0 / 1 / 2** (far / mid / near). Level 0 is a few boxes or cylinders; level 1 keeps the silhouette and main features; level 2 has the full detail. The same node tree makes all three, so they always line up.
- **Materials:** a small shared set of named materials (`hull_paint`, `hull_metal`, `rubber`, `glass`, `emissive_white`, `emissive_amber`, `warning_stripe`, `grate`) with plain base colors plus roughness and metalness values. No procedural texture shaders the game can't read.

## 2. The parts to build first (with their sliders)
| part | sliders |
|---|---|
| Truss / girder | length, cross-section (square, triangle), width, bracing pattern (X, N, K), bracing spacing, member thickness, end plates on/off |
| Pipe run (follows a curve) | radius, flange spacing, support spacing, valve count, elbow radius, insulation band on/off |
| Hull panel field (on a surface) | panel size, seam depth, bolt spacing, vent/grate density, damage amount, seed |
| Hatch / door | width, height, frame depth, leaf count (single, double, iris), warning stripes on/off |
| Railing / walkway (follows a curve) | height, post spacing, rails count, toe board on/off, grate floor width |
| Stairs / ladder | rise, run, width, rails on/off |
| Light fitting | type (strip, flood, beacon, nav), size, housing depth; mark the light's point with an empty named `lamp_<color>_<n>` |
| Docking clamp / landing pad edge | pad class (S 40x30, M 80x60, L 170x127.5 m), clamp count, light ring on/off |
| Antenna / comms dish | dish diameter, mast height, strut count |
| Greeble set (boxes, conduits, tanks) | density, scale range, seed |

## 3. Using the kit on the Spire
- Place kit parts as **instances** (linked duplicates or Geometry Nodes instances): don't apply/realize them. The game's loader keeps instances as instances.
- Where the same part repeats, use the same part with the same settings, so they're one copy in the game.
- Keep the big hero shapes (the tower body, the rings, the hangar shells) as regular modeling, and dress them with kit parts.

## 4. Export for the game
- Export **`kit.glb`**: every part at each detail level as its own object, named `<part>__<variant>__L<detail>` (e.g. `truss_square_x__4m__L2`, `pipe_r015__L1`). A variant is a fixed combination of sliders used on the Spire.
- In the station files, each placed part is an **empty** named `kit:<part>__<variant>` with its transform (position, rotation, scale); the game puts the right detail level there by distance. Or, simpler for a first pass, export the instances directly with "Use GPU instancing" on.
- glTF binary, apply modifiers on, +Y up off, compression off (the game packs the files), custom properties on. Set a scene custom property `up` = `"Z"`.
- Add a short `README.md` next to the files listing each part, its sliders as used, and triangle counts per detail level.

## 5. Budgets per part (after modifiers)
- L2 (near): up to about 2,000 triangles for a large part (a 10 m truss, a door), 200-500 for small ones (a light, a valve).
- L1 (mid): about a quarter of L2. L0 (far): under 50.
- The station's own budgets (exterior far/mid/near, zones of about 300,000 each) count instances once per draw, so many copies of a cheap part are fine.

## 6. Checklist
- [ ] Each part is a Geometry Nodes asset with its sliders and a `detail` switch (0/1/2).
- [ ] Real scale, +X along the part, origin at the attach point, 0.25 m grid.
- [ ] Shared named materials only.
- [ ] Lights marked with `lamp_*` empties.
- [ ] `kit.glb` exported with the naming above, plus its README.
- [ ] Spire uses kit parts as instances, not applied copies.
