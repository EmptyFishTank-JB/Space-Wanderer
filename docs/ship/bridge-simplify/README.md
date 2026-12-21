# The survey ship's bridge, simplified for the helm view

The owner wanted less to draw in the cockpit view of the survey ship, since the HUD shows the information anyway.

## What changed
- **Removed:** the helm, nav and scanner console blocks (`NO_BOX` in `src/walk/furniture.js`; their flat drawing in the room feed,
  `src/render/rooms.js`), the three console screens on the nose shelf and the canopy's center rib (`noseGeo` in `src/walk/render.js`),
  and the canopy's mullions (`bare: true` on the canopy opening, `src/walk/world.js`). The outer canopy frame stays. The log terminal
  on the side wall stays (the recorder job and logs use it).
- **Added:** one bollard (`BOLLARD` in `furniture.js`): an 11 cm post 0.95 m tall with a 20 cm ball, plain colors, on the bridge
  centerline 0.6 m off the forward wall. It blocks walking (a 0.24 m box).
- **Seat:** with no helm console to key off, the helm seat is on the centerline, `HELM_SEAT_D` (2.9 m) back from the forward wall
  (`src/ui/pilot.js`), so the ball sits in the lower middle of the view. Before, it was 1.8 m back at the old helm, 1.5 m to port.
- Crew: the navigator's spot (-25.6, 2.6) was never at a console and is unchanged. `data/ship3d.json` was not touched (the consoles were
  furniture from the sim's room stations, not modules), so no DXF rebuild was needed.

## Pictures (`tools/bridge-shots.mjs`, the walk view's own 320x180 picture at 3x, no HUD)
`before-` and `after-` `helm-docked` (in the hangar), `helm-flight` (open space), `walk-bridge` (walking on the bridge, looking at the column).

## Draw count
Polygons handed to the walk raster per frame at the helm: 419 before, 405 after. The bollard
adds 40 (an 8-sided post and ball); the consoles, their screens, the rib and the mullion strips came out. The gain is mostly the textured console boxes and their pixel fill.
