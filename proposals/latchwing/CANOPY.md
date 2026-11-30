# Latchwing canopy and pressure closures

Use the revised [geometry](geometry.json) together with the [structure helpers](structure.js). The [integration handoff](WIRING.md), [structure notes](STRUCTURE.md), and [fit checks](FIT.md) describe the rest of the ship. The earlier blunt-nose build is preserved at commit `5337daf` on `archive/latchwing-blunt-nose`. [Archived proposal](https://github.com/EmptyFishTank-JB/Space-Wanderer/tree/5337daf/proposals/latchwing)

## View from the flight deck

The flight blister has nine wraparound panes. The center sill is 0.685 m above the deck and the side sills rise toward 0.98 m. The geometry also adds two chart-station windows and an aft window in the work bay. The pilot's eye stays at `landmarks.pilotEye`. The floor remains a structural deck at its authored elevation. Carry over the cockpit outline, sill levels, matching exterior apertures, and the per-window `frame` widths as a set. The revised exterior measures 17.6492 m long, 9.89 m wide, and 5.69 m tall with gear down. Use the latest `ship.bounds` to size the flight collision envelope. The narrower frames should surround the actual glass and clear the eye-to-window sight lines. Keep the top console within its revised profile so the lower panes remain useful from the seat. From the walking camera, the sill and deck should retain their depth all the way to the nose.

In the native renderer, use the same aperture coordinates for the seated and standing views. Draw the exterior hull behind the opening geometry and use the actual game sky behind both. Keep the near hull and glazing occlusion consistent when the player looks sideways or down. The current compact-ship fallback supplies a rectangular hole at the forward wall when no custom opening exists. Latchwing should use its own set of canopy openings instead. [Pilot camera and exterior pass](../../src/ui/pilot.js) · [Walk renderer](../../src/walk/render.js)

## Vertical rake

The glass leans about 38° from vertical toward the pilot at the top. The center sill stays at Z = 0.685 m and its top stays at Z = 2.145 m, with the finished X coordinates at 8.276 m and 7.137 m respectively. The pilot's eye is behind the start of the rake and stays at its original coordinates.

`canopyRake` specifies the fore-aft deformation. For an authored point `[x,y,z]`, compute `k = clamp((x - start) / (end - start), 0, 1)` and `x' = x + k * (atDeck - perMeter * z)`. Preserve Y and Z. Use `rakePoint()` for static points and the matching transform after the moving parts have taken their pose. Apply it consistently to the hull, windows, bulkheads, decks, fittings, and position markers. The shutter slats need to slide vertically in the authored coordinates first, so their fore-aft position then follows the fixed raked tracks. A vertical offset applied to an already raked mesh would move them away from the tracks. Keep the cabin subtraction and actuator tests in their shared authoring coordinates, and use the finished footprint and bounds at the flight boundary.

The three feet stay at Z = −1.51 m because the rake affects X only and starts ahead of the gear. Ground clearance stays 0.00151 km, with the new nose length used for hangar and pad clearance.

## Canopy shutter

Use the chart-station shutter switch or the **Raise shutters** control in the helm preview. The opaque visor rises from the bottom of the glazing. Its visible upper edge moves toward the head of each pane, staying inside that pane's outline. Leave the glass, sill, and frames fixed. The fixed lower drum and guide tracks returned by `rollerShutter()` conceal the slats at the open stop. Clip the moving slats behind the sill as they retract. Use the same progress value for the shutter geometry, console feedback, and both camera modes. A depth-tested opaque visor should cover the sky progressively from the bottom while the moving edge remains visible in the aperture.

## Aft pressure hatch

At the closed stop, `pressureSeals()` supplies the center and perimeter gaskets behind the staggered leaves. The seals draw during the last 1.2% of closing travel and clear when opening starts. Both leaves telescope into the starboard pocket on parallel tracks. The starboard reveal extends 0.18 m into the pocket so the ends of both parked leaves can remain visible beside the walking route. Keep the pocket inside the bulkhead. Use the same visible stops for collision. `deckThresholds()` supplies one 0.30 m flush tread strip per interior opening and a 0.15 m strip at the outer collar. Cut the adjacent deck faces to the strips so there is no overlapping face or visible step. Test opening and closing from both sides, then operate the collar controls in order and confirm that the inner hatch stays sealed while the outer is open.

## Verification

- From the seat, check the central, port, and starboard views. Look down past the control deck and confirm the cockpit floor stays continuous.
- In exterior inspection, look at the ship from the side and confirm the top of the glass sits aft of its sill. Confirm the openings line up with the glass seen from the cabin and that no exterior plating crosses the walking area. Check the finished nose envelope and gear contact on a pad.
- Cycle the visor while looking through the nose and side panes. Check the top edge moves upward on closing and downward on opening, the slats stay between their sloped guides, and the glass frame remains visible.
- Walk through the cockpit, chart station, hub, work bay, crew space, engineering, and the airlock, including the service shortcut. Confirm the sealed hatch blocks movement and both open leaves clear it.
