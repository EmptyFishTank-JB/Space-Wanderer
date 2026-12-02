# Space Wanderer Asset Editor

Open the [Asset Editor](https://emptyfishtank-jb.github.io/Space-Wanderer/ship-editor/)
or serve the repository root over HTTP and visit `/ship-editor/`. The catalog
lists ships, ground vehicles, buildings, stations, and props. Each proposal
opens in the same editable viewport.

## Review and hand off an asset

1. Pick an entry in **Asset catalog**. Use **Orbit**, **Deck**, and **Cutaway** to
   inspect the asset. Click a part to edit its placement or finish. The Trailglass
   entries show the two roof kits. Lantern Crown has separate concourse and
   exterior entries so each can be inspected at its own scale.
2. Choose **Copy preview link** to share the catalog version. For example,
   `/ship-editor/?asset=trailglass` opens the survey rover directly.
3. Choose **Export asset** to share your changes. Claude can open **Import** and
   select the extracted `project.json` to inspect editable geometry, materials,
   transforms, and wiring. Keep the other exported files in the handoff for
   game integration. **Save locally** restores the last local draft when the
   editor opens without a catalog link.

## Register a new proposal

1. Put `geometry.json` under `proposals/<asset-id>/`, with optional
   `materials.json` and `actions.json`. Use the editor's exported geometry format
   for vehicles, buildings, stations, and props. Use `preview.exteriorOnly` for an
   exterior or prop with no walkable rooms, or `preview.interiorOnly` for a layout
   without exterior geometry.
2. Add its ID and display name to the appropriate group in
   `ship-editor/asset-library.js`. To publish a complete editor draft, put the
   exported `project.json` in the proposal folder and set `projectFile: true`
   on the entry. This preserves editor wiring, materials, and saved transforms.
   An entry can also load an existing game mesh or legacy layout through an adapter.
3. Review the result at `/ship-editor/?asset=<asset-id>` before handing it off.
   The editor previews geometry and its own wiring. Vehicle movement, live
   camera feeds, station services, and gameplay interactions use runtime adapters
   in the game.

## Build and test a ship

1. **New** starts with a room and a working lighting circuit. **Import** accepts an editable `project.json` or a selection of proposal JSON files.
2. Use **Scene** to add rooms and **Library** to place hull panels, equipment, switches, lights, consoles, and structural openings. Pick a preset for a door, hatch, or window and enter its clear dimensions. For a ladder well, add a room above another, then select both rooms and the mounting wall. The well cuts the lower ceiling and upper floor.
3. Select an object in **Scene** or click it in the viewport. Use **Placement** or drag an axis handle to move it. Use **Deck** for plan view and **Cutaway** for fixtures. Drag to orbit around the selection. Clear the selection to orbit the model when it fits, or the center of the viewport when zoomed in. Right-drag to pan. Scroll to zoom.
4. Use **Surface** to assign a texture, paint or resize a tile, import an image, and set UV rotation, repeat scale, and offset. **Clear texture** applies a plain material. **Reset surface** restores the authored finish.
5. Add a device or control under **Wiring**. A light needs power and can take a separate enable signal. **Connect two ports** joins matching power or signal ports. Select a switch, button, or power supply to test it. The connections list also lets you disconnect wires.
6. Use **Add exit airlock** or **Add SRV bay and rover** in the Scene sidebar. Each can add an adjoining compartment or fit its hardware in a suitable room. In **Wiring**, select the assembly's context node to set landing or docking conditions. The airlock validates hatch and pressure states before EVA or concourse access. The rover needs landing, clear ground, and an open bay hatch before the lift and rover move. Turn the deploy request off to return them to the bay in the preview.
7. Choose **Walk** to explore an asset that has rooms. Use **WASD** to move and click the view for mouse look. Hold **Shift** to run, use **C** to crouch, **E** to use a control or climb up, **Q** to climb down, and **P** for the deck plan. **Esc** returns to the editor view. Gamepad bindings and the touch movement stick are available. The compartment menu jumps to another part of the layout. Switches use the same preview state as the Wiring panel.

## Latchwing drives

Open Latchwing and use **Placement → Thrust direction**. The editor reads the integrated ship's `driveAngles` and `exhausts` from `src/ships/latchwing.js`. The twin drives share a lateral hinge axis, split for roll control, and use the game’s gear-dependent travel limits. The editor slews at the flight code’s 2.2 rad/s rate. The nozzle and its exhaust move together. Positive vertical thrust angles the exhaust downward.

The Library also includes an original gimbaled thruster with a fixed armored mount and four moving nozzle petals. Its travel limits, hinge, exhaust origin, and moving parts ship in the export. Select the mount to position, rotate, or scale the assembly.

## Trailglass Beetle rear kits

Open **Trailglass Beetle · bay assembly**, select the rover, and use
**Placement → Rear mount → Rear kit** to fit the cargo pallet, passenger pod,
xeno-biology lab, or bare deck. Each kit is a separate fixture on the same deck socket and
travels with the rover during the bay deployment preview. The export records
the socket, its rover-local offset in meters, the installed kit, and the
fixture ID under the rover's native binding. Player refits and passenger or
cargo capacity belong to the game's rover adapter.

Select the rover or its canopy and choose **Placement → Cockpit access →
Raise canopy** to lower the rover on the lift and inspect the driving position.
The bay export includes the canopy fixture ID, hinge offset, rotation axis, and
opening angle. The editor
exports the canopy closed regardless of the current preview position.

In **Placement → Rover suspension and entry**, **Deploy to terrain**, then
select a wheel and change **Terrain at tire** to preview independent contact
travel. **Lower for access** drops the hull and rear module while the tires stay on
their contact planes. Select the exterior handle and press **E** in the viewport
or click **Use exterior handle**. The boarding circuit requires a deployed,
parked rover and a player outside. It requests the lower stance and open canopy
and exposes the boarding and drive interlock outputs. In the preview the rover
settles first, then opens the canopy. Closing it returns the rover to ride height
after the canopy seals, unless **Lower for access** is still on.

**Headlights** and **Canopy floods** have separate switches in the same panel.
Deploy the rover and close the canopy to see both beams on the ground. The
flood lamps turn with the canopy, and the export includes each light's
fixture-local origin, aim, beam range, and circuit binding.

The export includes all six tire and arm fixture IDs, their rover-local pivots
and limits in meters, and the exterior interaction and access nodes. The shared
`src/flight/beetle-suspension.js` solver accepts six terrain heights in the
unscaled model frame. The game adapter can convert contact heights using the
binding's scale and use the exported outputs to sequence physical motion.

For future ship canopies, use the Beetle's structural frame and individually
shaped panes as the design reference.

## Save and hand off to Claude

**Save locally** keeps one draft in the current browser. **Export asset** downloads a ZIP with:

- `project.json` for further editing, including the circuit, transforms, surfaces, and component groups.
- `geometry.json`, `materials.json`, and `actions.json` in the repository's proposal format.
- `editor-wiring.json` containing the circuit, native assembly bindings, shaft definitions, and movable drive groups.

For integration, extract the proposal files to `proposals/<ship-id>/` and run `node tools/ship-import.mjs <ship-id>` from the repo root. The generated data can be consumed by a ship adapter such as `src/ships/latchwing.js`. The adapter owns collision, camera and hull registration, and gameplay state.

- Review the **Validate asset** results. A new or moved window opens the cabin wall in the editor. If covered by authored exterior plating, update the exterior skin and glass registration to match it. Room-level UV transforms and geometry surface metadata are exported for consumption by the game renderer.
- The editor previews existing cabin controls through `src/ships/controls.js`. Route new graph controls through the action IDs and ports in the wiring export. The original Latchwing game module already implements its own controls and interlocks.
- Use the primary personnel hatch landmark and `spots.outer` for egress. Connect the airlock to `useControl` and dispatch to `goOutside` when landed on a planetary body or `goConcourse` when docked. Keep the game's timed pressure cycle. Sync the actual hatch and boarding geometry to the chosen hull.
- Register the SRV bay and rover through the exported bay binding and fixture IDs. Use the hatch-side lift anchor and ground clearance to feed `liftPoint`, then route deploy and recover through `boardRover` and `stow('rover')` in `src/ui/pilot.js`. The graph previews those conditions and movement. Add the corresponding built-hull actions to the game adapter.
- Ladder wells export `geometry.shafts` in the survey ship's ladder format. Connect the stops to the built-hull walk adapter and use the survey ship’s ladder traversal in `src/walk/walker.js` and `src/walk/world.js`.
- Reuse the Latchwing pattern for the new drives. Apply the pitch to the moving nozzle pieces, keep the mount fixed, and rotate the exhaust origin and direction with the nozzle. Check clearances against the hull and landing gear before setting travel limits.

The editor changes a draft in your browser. Wiring and game bindings in the export are the handoff for connecting each new ship to the live game.
