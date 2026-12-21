# The Trailglass Beetle as the game's rover (2026-12-21)

The user's Blender model (`assets/vehicles/trailglass-beetle/`, handover `assets/vehicles/TRAILGLASS_BEETLE_HANDOVER.md`) wired in as the rover. Pictures are taken by `node tools/beetle-shots.mjs`
(the game in headless Chromium on SwiftShader with `?gpureal=1`, so the card's whole frame and the models pass run as on a real card, the sun put right for each picture) and
`node tools/rover-rock-shots.mjs --gpu`; `classic-*` are the same views with `?beetle=classic`. The headless ground is dark in the pilot's own cameras (it is in the classic cab too), so the
cockpit pictures show the cab; the exterior ones use the free camera, where the ground is lit.

| Picture | What it shows |
|---|---|
| `chase-day.png`, `three-quarter.png` | the rover on terrain at its real size, from the chase distance (18.5 m back, 6.5 m up) and close |
| `classic-chase-day.png`, `classic-three-quarter.png` | the old hand-coded rover, the same views (the old vs the new) |
| `side-doors-open.png` | the port door open, the steps folded down, kneeling 0.25 m, six wheels |
| `outside-scale.png` | on foot beside it, in the suit, at the open door: the real size against a person |
| `cockpit-day.png`, `cockpit-down.png`, `cockpit-left.png` | the driver's eye: the real cab (roll hoop, windshield frame, dash), the six live readouts on the glass (map, aft camera, ship above; speed and power and hull, wheels below), head look |
| `night-cockpit.png`, `night-chase.png`, `night-front.png` | at night with the lamps on (headlamps, markers, searchlights; the cabin lamps) |
| `walk-aisle.png`, `walk-door.png`, `walk-seat.png` | standing in the cabin: the aisle, the open door, at the driver's seat ("E TAKE THE DRIVER'S SEAT") |
| `rover-rock-beetle-*.png` | the wheels on rocks: a stone under one wheel (before, climbing, past) and a boulder (approach, stopped) |

## What it costs the card (`node tools/beetle-cost.mjs`, counted; the first look at a level also bakes it once, 150 to 300 ms)

| View | Meshes | Polygons | Triangles | Posed per frame |
|---|---|---|---|---|
| far, 400 m | lod2, its glass, roof kit | 10,357 | 19,510 | 0 |
| mid, 60 m | lod1, its glass | 25,514 | 56,468 | 0 |
| chase, 18.5 m | near (full), its glass, hooks | 59,266 | 158,308 | 0 |
| cockpit | near, cabin, hooks, readouts | 97,591 | 258,205 | 236 polygons (the steering wheel) |
| walking, door open, kneeling | near, cabin, readouts | 97,597 | 258,217 | 28,310 polygons / 70,529 triangles, kept (not baked again) while the doors and body hold still |
| chase over rocks, two wheels up | near | 59,266 | 158,308 | 28,060 / 69,023 for the two stations |

Mesh bytes (record table + vertices) 3.5 MB (lod2), 9.3 MB (lod1), 23.8 MB (near), 38.9 MB with the cabin.

Frame times on SwiftShader (a software card: the whole frame, every pass, at 320 x 180; the page's own cadence over 6 s; only a ratio means anything):

| View | Old hand-coded rover | The Beetle model |
|---|---|---|
| chase (free camera at the chase distance) | 67 ms median | 83 ms |
| close three-quarter | 50 ms | 83 ms |
| cockpit | 50 ms (the flat cab) | 117 ms |
| walking in the cabin | n/a | 117 ms |
