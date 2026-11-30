# Latchwing hull and interior geometry

This addendum accompanies [the integration handoff](WIRING.md). Use the revised [geometry](geometry.json) and [walk-through](index.html) to check how the deck, pressure shell, and external equipment fit together. The walk-through runs at 320×180 and uses local preview controls. The flight, save, and career hookups are described in the original handoff.

## Geometry and collision

All geometry is in the same ship frame: +X fore, +Y starboard, +Z up, in meters. The current exterior mesh bounds are 16.95 m long, 9.89 m wide, and 5.69 m tall with its gear down. Use the revised `ship.bounds` for the clearance calculation in WIRING. The room outlines and portal segments identify the inner faces and clear openings of the connected walking spaces. [Structure helpers](structure.js) generate the deck and ceiling slabs, bulkhead returns, recessed window frames, gaskets, and beveled props. They use 0.16 m partitions, 0.22 m cladding, 0.14 m deck slabs, and 0.13 m overheads. The inner pressure hatch uses two 0.14 m sliding leaves. The outer collar uses a 0.19 m hinged slab. Use the same openings and solid footprints for movement and reach checks. A thick pressure door has a visible edge and frame and moves clear of the same opening the walker crosses. Both sides of the engineering-to-airlock aperture must obey the existing interlock.

The native small-ship `interiorLayout()` path builds room boxes, so bring over the authored polygon footprint or clip the visible and walkable rectangles to those outlines. Keep a shared wall's thickness centered on its boundary. Preserve the clearance at the `recovery_service` shortcut and around the work-bay gantry. Wires and high brackets can share the visible shell without adding floor-level collision. [Native interior layout](../../src/walk/shipint.js) · [Walk world](../../src/walk/world.js)

## A view through the actual hull

All eight window apertures have corresponding cuts in the exterior mesh. The `windows` records give the clear inner `segment`, outward `normal`, outer opening `outerSegment` and height limits, and matching `outerFaces` mesh IDs. Use those records to build the reveals so a view can pass through the glazing and toward the sky. The aft airlock uses `outerHatchSegment` for the inner opening and `outerHatchOuterSegment` for the collar plane. Rotate the parts named in `outerHatchExteriorParts` about `outerHatchHinge`, and use `dockingCollar` for the EVA reference point. The deck position remains `airlockEntry`.

In the native renderer, `outside()` already sets the view from the walker's position in the ship and renders the live space scene. It currently excludes the player's craft from `models()`. Compact interiors set `world.noHull`, which also bypasses the survey ship hull draw. For Latchwing, add the authored near-hull geometry in an aperture-aware exterior pass behind the walk layer. Use the same cutouts from the seat and when walking. A hull panel seen from inside may need a separate inward face or deliberate two-sided rendering. Draw opaque hull and interior surfaces before blending the laminated glass, and use one pane in each composite where inner and outer glazing overlap. [Flight window view](../../src/ui/pilot.js) · [Walk composition](../../src/walk/render.js)

Check the result by moving laterally at the bridge and bay windows. The deep frame and visible hull should shift against the sky. Test the closed shutter and outer collar from both sides. In the exterior and shipyard views, check that the same apertures and their frames read at typical distance.

## Equipment anchors

The seven `landmarks.mounts` records pair an exterior `plate` and mounted `parts` with a `point`, a cable or pipe `route`, and the `serviceRoom` and `internalPart` it reaches. `comms` links the mast to engineering. `forward_radar` links the nose array to the avionics drop. `drive_port` and `drive_starboard` share the engineering inverter. `recovery_jaw` feeds the gantry control. The two auxiliary service mounts are supplied with blanking plates and may accept fittings using the existing ship-type conventions. Their mount coordinates are the base of a fitting, so calculate a fitted tool's working tip from its own geometry. Route antenna effects from their mounting surface and thrust through the paired nacelle outlets. Keep the physics-space conversion at the flight transform, following the meter-based mesh and hardpoint conventions. [Models](../../src/flight/models.js) · [Ship registry](../../src/flight/shiptypes.js)

## Materials

The revised [material atlas](materials.json) includes recessed glass and gasket finishes, brushed access panels, deck tread, wire looms, and a set of eight individual 32×16 instrument patterns. Preserve the `projection: fit` handling described in WIRING and use each display's physical face and material together. Use the lighting finish on actual fixtures as the source for a room's light level. A live instrument can use its supplied texture as the fixed face and draw changing values over the corresponding region.

## Deck compass

Keep the map's orientation obvious. The fore-right deck plan matches the game's current map: +X projects right and +Y projects down. Plot the walking position and heading through that same transform. With the walker facing fore, stepping right moves the marker toward starboard, which is down in this view. The chart room and cockpit are ahead along the right-pointing heading arrow. [Deck map renderer](../../src/walk/render.js)

## Checks before wiring into a save

- Walk the seven-room route and the engineering shortcut. Make sure each portal and console can be reached with the normal controls and camera height.
- Use the clamp and crane controls, then cycle the collar. Inspect the hatch leaf and frame from both directions when open and sealed.
- Confirm the same glazing, collar, and mount locations in the exterior view. Inspect hull parallax through the bridge and bay apertures and check that the seated instruments and eye line still align.
- Face fore from the main passage. Move right and compare the minimap with the ship's starboard side, then reverse the move and compare the marker again.
