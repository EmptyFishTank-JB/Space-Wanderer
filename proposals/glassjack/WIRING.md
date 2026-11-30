# Glassjack integration notes for Claude

Glassjack is a compact interceptor built around a suspended pilot chair inside a glazed flight blister. The crew and equipment live aft along a working passage that connects the cockpit, systems bay, wing service room, engineering, and the airlock. Its shoulder roots carry visible mounting plates, and the runs from those plates to the interior service positions are modeled where the player can see them. The proposal runs as a self-contained 320×180 walk-through. The game's flight, equipment, and save systems supply the live behavior when Claude connects it. [Project contribution policy](../../README.md#ai-contribution-policy)

## Files

- [Geometry](geometry.json) defines the hull, polygon room outlines, openings, structural and equipment meshes, actual eye and egress positions, and interaction points.
- [Materials](materials.json) provides the pixel textures and instrument art. Use nearest-neighbor sampling. Unpack repeating tiles to the walk raster's `{w, h, data, wrap: true}` shape and use `tileMeters` for UV repeat scale. Fit textures map once onto the owning screen or marked panel. [Game textures](../../src/walk/textures.js) · [Walk rasterizer](../../src/walk/raster.js)
- [Structure](structure.js) turns the source openings and fixture data into renderable faces. [Actions](actions.json) supplies the preview state and interaction names.
- [Walk-through](index.html) lets you inspect the hull, walk aboard, and sit at the helm. Run `npm run serve` from the repository root and visit `/proposals/glassjack/`.

## Hull, apertures, and the seated eye

1. Add a new `glassjack` ship type with its own hull and cockpit IDs, handling, jump, power, cargo, and utility capacity in the current playable shipyard path. Derive `spec.box`, `spec.boxC`, and `spec.clear` from the delivered hull and contact points. The position vectors and collision half extents are in meters. The flight model uses kilometers for pad clearance and world motion. Register its separate exterior mesh in `shipTypeMesh()`. Convert faces to outward normals and the game's `ext`, `glass`, or `lamp` kinds. [Ship type registry](../../src/flight/shiptypes.js) · [Mesh dispatch](../../src/flight/models.js) · [Pad classes](../../src/flight/world3d.js)
2. Adapt the five room outlines to `interiorLayout()`. The current small-ship adapter expects `decks`, `rooms`, `doors`, `hatches`, `shafts`, `ducts`, `windows`, `modules`, `hull`, `npcs`, and placement `spots`. Clip the rendered and walkable floor to the same room outline. Keep the clear doorway and axis-aligned stock collision envelopes away from the furnished paths. Author the walker's boarding, inside-lock, and cockpit approach spots independently of the pilot's eye. [Small-ship walk layout](../../src/walk/shipint.js) · [World and collision](../../src/walk/world.js)
3. Use the authored cabin mesh and the same `pilotEye` in the seated cockpit and walking camera. The native cockpit mesh is relative to the pilot's eye. The current standing-to-cockpit projection assumes a fixed seated eye height, so derive this ship's offset directly from its authored eye. The chair, pedestal, support brackets, footrest, controls, and apertures must align from the seat and the aisle. [Pilot and walker camera](../../src/ui/pilot.js) · [Cockpit mesh contract](../../src/flight/cockpit.js)
4. Carry the cabin, upper glass, and underfoot glass into the same render pass. Cut the opaque overhead and deck faces around their actual aperture polygons. Keep their trim, seat supports, center access spine, and sight lines. In the native walk path, floor and ceiling openings mostly handle shafts and wells, so the overhead and deck glazing need an explicit polygon path. Walk guards and the load-bearing floor keep the player on the access deck while the seated sight line passes through the lower panes. Look high and low in the seat while the ship is on a pad and in open space. Extend the native own-ship exterior pass for this type so the sky, nacelles, and hull frame render behind the glass. The compact-ship path currently calls `models(session.ship, ...)` to exclude the player's hull and uses `world.noHull` to skip drawing the survey shell. [Walk composition](../../src/walk/render.js) · [Own-ship exterior view](../../src/ui/pilot.js)

## Mounts and equipment

The hull is 15.876 m long, 8.772 m wide, and 4.873 m high on its landing gear. The light-colored front structure is the pressure ring for the glass blister. The central seat and instrument cowl tie back to the solid aisle, with lower glazing on both sides of that support. The seated Underfoot shortcut adds a small lateral lean so the pilot can see past the armrest. The visor and cowl are Glassjack-specific, with low canted side pods and a projected plate mounted above the central display. Use the aperture dimensions and instrument art supplied here. Preserve transparent texels on the three combiner textures. Their lightly tinted backing is modeled independently of the graphics.

Apply the authored `canopyProfile` consistently to the walls, outside, fixtures, window guides, and pilot's eye. Coordinates and reference axes stay in the authored frame. `fitCanopy()` maps them into the finished shell and agrees with the shader transform. Apply the shutter travel in the pane's local frame before that transform. Use the final `ship.bounds` for padding and pad fit.

The two heavy shoulder cradles are capped. The four separately inspectable utility stations are the active scanner, countermeasure cassette, heat-sink pallet, and shield booster. Each has its own plate, exterior parts, and interior service anchor. Keep those identities if a player changes the installed equipment.

Use the authored mount points, base plates, and service routes to retain the physical connection between the exterior equipment and its interior service panel. Keep each mounting plate and cover cap in the exterior mesh. The active ship's game-ready hardpoints go in `SHIP_TYPES.glassjack.hardpoints`. The pilot's `shipGuns()` currently emits a beam from every entry in that array. Capped locations can stay visible in the model while Claude wires any new fitted-state behavior. Register utility capacity separately and use the current game's `util1` through `utilN` fitting rules. Delivery and restock should use the normal kit, cooldown, and station flows. Keep utility mounts distinct from the sensor and light fixtures unless those fixtures correspond to a fitted module. [Hardpoint transforms](../../src/flight/hardpoints.js) · [Utility kit](../../src/flight/kit.js) · [Power budget](../../src/flight/shipsys.js)

## Interactions and saves

Feed the labelled module interaction points into the normal on-foot action provider. Match the room, reach, visibility, and facing before advertising the action. Share the handlers between keyboard and controller. The live pilot command dispatcher selects an active craft, so on-foot module commands should receive `session.ship` explicitly when Claude binds them. Keep real values in the ship record and current career outfit, and use those values to draw the physical readouts. [Walk actions](../../src/ui/walk.js) · [Pilot module actions](../../src/ui/pilot.js)

| Action | Preview and native hookup |
| --- | --- |
| `pilot` | Sit at the existing take-helm transition. The demo cycles instrument pages. Bind the instruments to the active Glassjack ship and its fitted status. |
| `shutters` | Close the lateral rollers along their vertical guides and the overhead and belly covers along the pane outlines. Draw all covers from the same state. |
| `breaker`, `coolant` | Show the actual power and heat. Match preview main and auxiliary services to the game's power budget and module switch guards. Track a ship-specific coolant setting only if it has a defined use in the regular flight update. |
| `lighting`, `life_support` | Change ambient cabin lighting and show fitted service status. Keep cabin light modes separate from the native exterior lamp switch. |
| `loadout` | Cycle the service panel through SAFE, STANDBY, and READY. Main power is required to arm the preview panel. If this becomes a real guard, apply it consistently to any launch or use command that depends on READY. |
| `sensors` | Cycle PASSIVE, SWEEP, and TRACK. Display the actual sensor target and scan results. |
| `utility` | Inspect a named utility mount and show what is fitted. Use the usual outfitting, ammo, and cooldown paths for active equipment. |
| `shield` | Show the distribution bias. Bind any real change through the existing power-distributor limits and the fitted shield's health. |
| `inner_hatch`, `cycle_airlock`, `outer_hatch` | Share one chamber state. Apply the same rules to both inside-hatch controls and the native door interaction so the animated seal and physical passage agree. Use the existing dock, board, and EVA paths for safe exits. |

Save only stable cabin state with the active craft or the fleet hull that owns it. The flight packer already preserves plain data on the craft, while the fleet swap currently transfers fuel, hull, outfit, and cargo. Make any long-lived Glassjack configuration survive that swap if it should stay with the hull. Default the added fields when reading older saves. Restart interrupted lock movement from a single safe state. The existing walk save includes the room and position. Verify every compartment restores at its authored spot and both cockpit camera modes agree on the eye. [Flight saves](../../src/flight/savegame.js) · [Fleet swaps](../../src/flight/shiptypes.js)

## Verification

- Buy or select Glassjack at a station, confirm pad fit, and check landing contact and egress against the hull model.
- From the pilot chair, look ahead, above, and below. Compare the glass as seen from the aisle and from orbit and inspect the underfoot guards around the access route.
- Walk every room and use the systems, shield, and wing service panels away from the helm. Check the console and panel readings agree at the same ship state.
- Test a blocked airlock cycle, a complete cycle, and reboarding. Leave and reload from engineering, the chair, and the airlock.
- Test an older career and ship save. Check that adding this registry entry leaves the existing shipyard types flyable and that new module and utility state survives a voyage save and reload.
