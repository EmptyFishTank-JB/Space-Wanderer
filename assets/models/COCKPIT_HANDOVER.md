# The hover racer's cockpit and its pilots

In `assets/models/hover-racer/`, in the racer's own frame (as `geometry.json`: meters, +X fore, +Y starboard, +Z up). Nothing here is
read by today's `tools/model-import.mjs`; the racer itself is unchanged.

| File | Triangles | For |
|---|---|---|
| `cockpit.json` | 20,153 (9,943 polygons) | the graphics card. As modeled, less the faces that can never be seen from the seat |
| `cockpit-lod1.json` | 2,999 | the processor fallback; the switchboards are pixel textures |
| `cockpit-lod2.json` | 400 | seen from outside through the canopy. No moving parts |
| `pilot-m.json`, `pilot-f.json` | 10,348 / 10,391 | the graphics card |
| `pilot-*-lod1.json` | 1,424 | the processor fallback |
| `pilot-*-lod2.json` | 272 | seen from outside |
| `cockpit-materials.json`, `pilot-materials.json`, `textures/cockpit_*.png` | | as the racer's `materials.json`; `texture` as a track's |

The earlier "13.5k" and "6.5k" were polygons, not triangles: 13,002 and about 5,950 polygons came to 26,891 and 11,820 triangles.

## Both kinds
`exterior` and `parts` are the vehicle's lists, with the same winding and at most 4 decimals. Faces of a textured material, and the screens, carry
`"uv": [[u, v], ...]`, one a corner, 0..1, **(0, 0) the picture's top left**. Colors marked `emissive` glow; `alpha` is glass.
Every turn (a control's, a bone's) is `turnAbout(p, { point, axis }, degrees * Math.PI / 180)` from `src/vehicles/model.js`, as a pivot's and the skids'.

## Cockpit (`assetType: "cockpit"`)
- `replaces`: the racer's part `cockpit` (the plain old inside): leave that out where one of these is drawn.
- `markers.eye` (the same point as the racer's `seat` landmark) and `markers.seat` (the cushion; there is one seat, so no `seat_l`/`seat_r`).
- `hideWhenSeated`: the seat's empty straps (`seat_harness`).
- `screens`: `screen_1` main, `screen_2` status (port), `screen_3` map (starboard), `screen_4` rear view. One flat quad each, material of the same name.
- `moves`: `{ name, parts, point, axis, min, max, rest, input, angle }`. The model is at angle 0. `angle` maps the input to degrees, linear between:
  steer -1 is +25, +1 is -25; throttle 0 is 46 and 1 is 0; boost_ready 0 is 62 (guard shut) and 1 is 0 (open); skids_down 1 is 48; brake (`pedal_l`) and drift (`pedal_r`) 1 is 8.
- The text on dials, buttons and boards is the part `labels` (1,550 polygons): the first thing to skip at 320 x 180.

## Pilots (`assetType: "pilot"`)
- `bones`: `{ name, parent, head }`, parents first; `parts` have a `bone` (and its name). 21 bones, **15 ever move**. Both pilots and all levels share the names; each pilot has their own heads and
  poses (they are of different height), so take `poses` from the pilot's own file.
- **The rest pose is sitting with both hands on the yoke**, so `center` is empty and an unposed pilot is already right.
- `poses`: `{ pose: { bone: { axis, deg } } }`: a bone turns about its `head`, then is carried by its parent:
  `for (b = bone; b; b = parent(b)) if (pose[b]) p = turnAbout(p, { point: b.head, axis: pose[b].axis }, deg)`. Scale `deg` by the input to blend.
  `steer_l`, `steer_r` (arms), `pedal_l` (the left foot comes over to the brake), `pedal_r`, `boost` (the left thumb on the yoke's red button), `look_l`, `look_r`, `look_up`, `look_down` (neck and head; 60, 60, 24, 30 degrees).
  These use different bones (arms, each leg, thumb, head), so one of each kind can be on at once.
- `hideInCockpitView`: `head`.
- No pose for the console throttles or the skid lever: a pilot leaning back cannot reach them.
- The hands stay within 6 mm of the grips at any steer when the angle is blended.

Checked with this repo's `turnAbout`: every control and every pose is within 0.05 mm of Blender.

## On foot
`assets/sprites/pilot-m/` and `assets/sprites/pilot-f/` (branch `model/pilots-sprites`): `space-wanderer-sprite-char` v1 from `tools/blender/render_sprites.py`,
8 yaws, the five standard height bands, 48 pixels a meter. `idle`, `walk`, `run`, `talk`. Four sheets each, about 3.5 MB on disk.
