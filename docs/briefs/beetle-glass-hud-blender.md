# Beetle glass HUD: what the Blender session needs to provide

The rover's HUD moves off the screen and onto the Beetle's windshield in cockpit view. The game projects each HUD block onto the bent glass from the driver's eye. That already works for the six readout tiles in `assets/vehicles/trailglass-beetle/layout.json` → `readouts`. Please extend the handover with the following, in the same files and format.

## 1. The glass itself
- **Glass part:** keep the windshield as its own part, named `cab_glass`, with the glass material, `kind: glass`.
- **Inner surface:** smooth, faces pointing into the cab. Subdivide it enough in the HUD area (about 10–15 cm quads) so the projected HUD doesn't kink across big flat facets.
- **Obstructions:** frame pillars, wipers, sensor housings and anything else that blocks the view from `driver_eye`, so the HUD can keep clear of them. If they're already separate parts, just list their part names.
- **HUD area:** the clear part of the glass that is usable for HUD, as an angular box seen from `driver_eye`: `hud_area: { right_degrees: [min, max], up_degrees: [min, max] }`, plus a second box for `mate_eye` if the passenger side gets its own readouts.

## 2. HUD block positions (`readouts.tiles`)
Same format as now: `right_degrees`, `up_degrees`, `width_at_1m`, `height_at_1m`, seen from `seen_from` (the driver's eye). Keep the six that exist (`pips_speed_hull`, `waves`, `wheels`, `map`, `aft_camera`, `ship`) and add:

| tile id | what it shows | suggested place | rough size at 1 m |
|---|---|---|---|
| `heading` | compass tape with heading and the waypoint's bearing tick | top center | 0.30 × 0.03 |
| `nav` | waypoint name, distance, ETA; lat/lon under it | upper left of center | 0.14 × 0.05 |
| `attitude` | pitch and roll, slope under the wheels, a tip-over warning | lower center, near the horizon | 0.12 × 0.06 |
| `comms` | the last 3–4 message lines (ship, companion, stations) | lower left | 0.22 × 0.07 |
| `prompts` | context prompts (for example LEAVE SEAT, STOW AT LIFT) | lower right | 0.16 × 0.03 |
| `status` | kit, scanner and work-light state, warnings | upper right | 0.12 × 0.05 |

Move them as the cab's design suits. The game reads whatever the file says. If a block doesn't fit on the glass, say so and it can go on a dash screen instead (give that screen's part name and its corner points).

## 3. Conformal markers (no tile needed)
The waypoint diamond, the ship and lift markers and contact brackets are drawn on the glass where the real thing sits outside. They need only the `hud_area` above, so they're never drawn over a pillar.

## 4. Look
- **Glass tint:** the color and strength of the glass tint, if any, so the HUD color reads against it.
- **HUD color:** a suggested HUD color (the game defaults to the rover's amber or green).
- **Combiner strip:** if the cab has a separate darker strip on the glass for readouts, its part name and bounds.

## 5. Already in the handover, keep as is
`points.driver_eye` [2.317, -0.472, 2.7], `points.mate_eye`, axes (x fore, y starboard, z up), meters.
