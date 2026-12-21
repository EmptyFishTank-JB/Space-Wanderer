# FIELD OF VIEW

A setting for how wide the 3D views see, across the picture: **60 to 110 degrees in steps of 5, default 71.6** (the game's own lens, exactly 1.25 rad,
so nothing changes for a player who never touches it).

- **Where:** the VIDEO screen, the first row of the display's rows (above UI SIZE): `FIELD OF VIEW`. Left/right (the keys, the D-pad, the stick) step 5 degrees;
  the default shows as the nearest step with a note (`70 DEG (DEFAULT)`) and steps to 75 up or 70 down. Kept in the browser like UI SIZE (`space-wanderer.fov`,
  src/render/fov.js); the presets don't carry it (a matter of taste, like the film look). One value for every view.
- **How:** celestial.js `FOV`/`FOCAL` are now the lens *of the frame being drawn* (live bindings), set by `setLens` at the start of each flight frame
  (src/flight/render.js: the frame's `o.fov`, else the setting) and each walk frame (src/walk/render.js). The processor and the card both draw from
  `R.focal`, so they follow together; the HUD, the picks and `SpaceRenderer.project`/`projectPicture` read the same number, so a marker is on its target at any lens.
  `FOV_REF`/`FOCAL_REF` are the fixed reference lens (71.6) for what is composed at pixel positions.
- **Views with a lens effect of their own:** the speeder's widening with speed (src/flight/racesession.js, tubesession.js) is added as an *offset* on the setting
  (`fovOffset()`, 0 at the default, so racing at the default is unchanged). The free camera starts at the setting and its zoom is absolute from there.
- **Texels:** the Beetle's glass HUD (tiles and marker sheet) is sized in texels to a picture pixel at the live lens (`texelsPerM1(k)`, `texelsPerDeg(k)`, k = focal over the
  default's): a wider lens makes fewer, a narrower more. Its textures are made again when the setting moves a step (src/ui/pilot.js `roverScreens`).

## Pictures (960x540: the picture's 320x180 at 3x, the game's own HUD on it; the card's path, SwiftShader here)

Made by `node tools/fov-shots.mjs` (ship views; the setting is changed live in one page, so each row is the same moment at a new lens) and
`node tools/beetle-shots.mjs --fov DEG --prefix beetle-fovDEG- --out docs/settings/fov` (the Beetle's cab). The `ring-` pictures lay a magenta ring on the page at
where `SpaceRenderer.projectPicture` puts the target (the ship turned 22 degrees off it so it is off the middle): the ring is on the station at every lens, and the HUD's own
`screenOf` gives the same pixel to a thousandth (printed by the tool). The tool's numbers at 60 / 110: target at x = 267.5 / 203.5 (helm), 237.5 / 191.3 (chase), 272.4 / 205.4 (orbit).

| | 60 | 71.6 (default) | 90 | 110 |
|---|---|---|---|---|
| The helm, docked (survey ship's walk view) | ![](helm-docked-60.png) | ![](helm-docked-71_6.png) | ![](helm-docked-90.png) | ![](helm-docked-110.png) |
| The helm near the station, target Ferreira Haven | ![](helm-near-station-60.png) | ![](helm-near-station-71_6.png) | ![](helm-near-station-90.png) | ![](helm-near-station-110.png) |
| The same, the ring on the target | ![](ring-helm-near-station-60.png) | ![](ring-helm-near-station-71_6.png) | ![](ring-helm-near-station-90.png) | ![](ring-helm-near-station-110.png) |
| Chase near the station | ![](chase-station-60.png) | ![](chase-station-71_6.png) | ![](chase-station-90.png) | ![](chase-station-110.png) |
| Chase, the ring | ![](ring-chase-station-60.png) | ![](ring-chase-station-71_6.png) | ![](ring-chase-station-90.png) | ![](ring-chase-station-110.png) |
| The helm in orbit, 1500 km up | ![](helm-orbit-60.png) | ![](helm-orbit-71_6.png) | ![](helm-orbit-90.png) | ![](helm-orbit-110.png) |
| The Beetle's cab, glass HUD | ![](beetle-fov60-glass-day-ahead.png) | ![](beetle-fov71_6-glass-day-ahead.png) | ![](beetle-fov90-glass-day-ahead.png) | ![](beetle-fov110-glass-day-ahead.png) |
| The Beetle's cab, a waypoint set | ![](beetle-fov60-glass-day-waypoint.png) | ![](beetle-fov71_6-glass-day-waypoint.png) | ![](beetle-fov90-glass-day-waypoint.png) | ![](beetle-fov110-glass-day-waypoint.png) |
| The Beetle's cockpit | ![](beetle-fov60-cockpit-day.png) | ![](beetle-fov71_6-cockpit-day.png) | ![](beetle-fov90-cockpit-day.png) | ![](beetle-fov110-cockpit-day.png) |

## The FOCAL audit

Every use of celestial.js `FOCAL` (37 files import it; `src/models/hd/*` only contain the word in packed data), and what became of it.

**Live (follows the setting and the frame's lens):**
- `src/render/celestial.js`: `project`, `angToPx`, the sky and starfield painters (drawSpaceScene's callers), the sky picks.
- `src/flight/render.js` (65 uses): its own per-frame `FOCAL` (`setLens`, then `W / 2 / tan(FOV / 2)`, times the render scale): the worlds, rings, ocean, sea, giants' air, haze and shafts, lens flare, the black-hole lens, belts, culling, `project`, `projectPicture`, the speed cues and the GPU packers' `view`.
- GPU path, from `R.focal` of that frame: gpu-worlds, -giant, -rings, -ocean, -sea, -cloud3d, -fx, -last (the cab art's `v.FOCAL` sizes), -overlays, -models (LOD by pixels, station parts, rocks), -track, -props, -ground, -terrain, render-post.js, leftovers/post shaders (`aoPass`, haze). Nothing there reads the constant.
- `src/flight/hud.js` (`screenOf`, the distance ticks, the target's, slot's and pad's brackets, the pitch ladder's rays) and `src/flight/hudworld.js` (the style HUDs' world layer): the live binding times `UK`.
- `src/flight/speedcues.js`, `gpu-fx.js`, `gpu-overlays.js`, `gpu-last.js` (`begin(cam, W, H, FOCAL)`): the frame's own.
- `src/walk/render.js`, `src/walk/raster.js`: the walk views (the helm, walking, the rover on foot) set the lens each frame (`setLens(fovRad())`, `R.focal = FOCAL * scale`); the raster's `scale` is passed, no longer `focal / FOCAL`. `src/render/terrain.js` (the voyage scene behind the walk view) is live.
- `src/render/hull3d.js` `renderShip`: the reference lens by default, `focal0` from the walk view (the ship's hull seen from the helm).
- `src/flight/freecam.js`: starts at the setting.
- `src/vehicles/beetle-hud-layout.js`, `src/flight/glasshud.js`: texel sizes follow the lens (`TEXELS_PER_M1`, `TEXELS_PER_DEG` stay as the default's values).

**Fixed on purpose (`FOCAL_REF`):**
- `src/flight/menuscene.js`, `menustages.js`, `menustages2.js`, `menurender.js`: the main menu's backdrops, laid out at pixel positions on the reference lens.
- `src/flight/preview.js`: model previews. `src/render/exterior.js`: hull cameras and feeds (the whole feed is drawn at the reference lens).
- `src/flight/gpu-last.js` `REF`: the picture the cab art was drawn on (the art keeps its view angles: a wider lens draws it smaller; `CABOPT.cabPinned` pins it).
- The galaxy and system maps (`galview.js`, `sysmap.js`) have cameras of their own, not the game's lens: left alone. `src/city/view.js` takes its view as an argument.

## Left on the fixed lens
- The processor's flat cab art (the suit's visor, the old rover cab) is drawn in the picture's pixels; it does not widen. The Beetle (the card's cab) is real geometry and follows.
- The menus' backdrops and hull cameras, as above.

## Tests
`tests/fov.test.mjs`: the default exact and unstored; clamping, storage and a restart; the steps (70 and 75 from the default, the ends); the renderer, the HUD and the picks project
the same pixel at 60, 71.6, 100 and 110 degrees and at render scales 1 and 2; the frame's `o.fov` over the setting; the free camera's default; the racing offset (ground and tube
sessions); the glass HUD's texels. `tests/mainmenu-pages.test.mjs`: the two pinned counts of the VIDEO rows, with the new row.
