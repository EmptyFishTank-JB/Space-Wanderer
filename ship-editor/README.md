# Space Wanderer Ship Editor

Open the [Ship Editor](https://emptyfishtank-jb.github.io/Space-Wanderer/ship-editor/) or serve the repository root over HTTP and visit `/ship-editor/`. The editor runs entirely in the browser. It opens on Latchwing the first time and restores your last locally saved draft on later visits.

## Build and test a ship

1. Open Latchwing, Glassjack, Sounder, or Lantern Crown Station from **Open proposal**. The station option loads its walkable concourse and lower service deck. **New** starts with a room and a working lighting circuit. **Import** accepts an editable `project.json` or a selection of proposal JSON files.
2. Use **Scene** to add rooms and **Library** to place hull panels, equipment, switches, lights, consoles, and structural openings. Pick a preset for a door, hatch, or window and enter its clear dimensions. For a ladder well, add a room above another, then select both rooms and the mounting wall. The well cuts the lower ceiling and upper floor.
3. Select an object in **Scene** or click it in the viewport. Use **Placement** or drag an axis handle to move it. Use **Deck** for plan view and **Cutaway** for fixtures. Drag the backdrop to orbit. Right-drag to pan. Scroll to zoom.
4. Use **Surface** to assign a texture, paint or resize a tile, import an image, and set UV rotation, repeat scale, and offset. **Clear texture** applies a plain material. **Reset surface** restores the authored finish.
5. Add a device or control under **Wiring**. A light needs power and can take a separate enable signal. **Connect two ports** joins matching power or signal ports. Select a switch, button, or power supply to test it. The connections list also lets you disconnect wires.
6. Use **Add exit airlock** or **Add SRV bay and rover** in the Scene sidebar. Each can add an adjoining compartment or fit its hardware in a suitable room. In **Wiring**, select the assembly's context node to set landing or docking conditions. The airlock validates hatch and pressure states before EVA or concourse access. The rover needs landing, clear ground, and an open bay hatch before the lift and rover move. Turn the deploy request off to return them to the bay in the preview.

## Latchwing drives

Open Latchwing and use **Placement → Thrust direction**. The editor reads the integrated ship's `driveAngles` and `exhausts` from `src/ships/latchwing.js`. The twin drives share a lateral hinge axis, split for roll control, and use the game’s gear-dependent travel limits. The editor slews at the flight code’s 2.2 rad/s rate. The nozzle and its exhaust move together. Positive vertical thrust angles the exhaust downward.

The Library also includes an original gimbaled thruster with a fixed armored mount and four moving nozzle petals. Its travel limits, hinge, exhaust origin, and moving parts ship in the export. Select the mount to position, rotate, or scale the assembly.

## Save and hand off to Claude

**Save locally** keeps one draft in the current browser. **Export ship** downloads a ZIP with:

- `project.json` for further editing, including the circuit, transforms, surfaces, and component groups.
- `geometry.json`, `materials.json`, and `actions.json` in the repository's proposal format.
- `editor-wiring.json` containing the circuit, native assembly bindings, shaft definitions, and movable drive groups.

For integration, extract the proposal files to `proposals/<ship-id>/` and run `node tools/ship-import.mjs <ship-id>` from the repo root. The generated data can be consumed by a ship adapter such as `src/ships/latchwing.js`. The adapter owns collision, camera and hull registration, and gameplay state.

- Review the **Validate ship** results. A new or moved window opens the cabin wall in the editor. If covered by authored exterior plating, update the exterior skin and glass registration to match it. Room-level UV transforms and geometry surface metadata are exported for consumption by the game renderer.
- The editor previews existing cabin controls through `src/ships/controls.js`. Route new graph controls through the action IDs and ports in the wiring export. The original Latchwing game module already implements its own controls and interlocks.
- Use the primary personnel hatch landmark and `spots.outer` for egress. Connect the airlock to `useControl` and dispatch to `goOutside` when landed on a planetary body or `goConcourse` when docked. Keep the game's timed pressure cycle. Sync the actual hatch and boarding geometry to the chosen hull.
- Register the SRV bay and rover through the exported bay binding and fixture IDs. Use the hatch-side lift anchor and ground clearance to feed `liftPoint`, then route deploy and recover through `boardRover` and `stow('rover')` in `src/ui/pilot.js`. The graph previews those conditions and movement. Add the corresponding built-hull actions to the game adapter.
- Ladder wells export `geometry.shafts` in the survey ship's ladder format. Connect the stops to the built-hull walk adapter and use the survey ship’s ladder traversal in `src/walk/walker.js` and `src/walk/world.js`.
- Reuse the Latchwing pattern for the new drives. Apply the pitch to the moving nozzle pieces, keep the mount fixed, and rotate the exhaust origin and direction with the nozzle. Check clearances against the hull and landing gear before setting travel limits.

The editor changes a draft in your browser. Wiring and game bindings in the export are the handoff for connecting each new ship to the live game.
