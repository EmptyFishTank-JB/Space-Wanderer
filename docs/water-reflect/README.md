# Water reflections (card only)

The owner's queue (2026-12-30, `docs/TODO.md` "Effects queued by the owner"): the sea, lakes and leads mirror what stands over them (ships, stations, the floating craft, the shore and its rocks and trees), not only the sky and the star's glitter. Graphics setting **WATER REFLECTIONS** (OFF, LOW, HIGH; the presets: LOW off, MEDIUM low, HIGH and ULTRA high; a new player starts on HIGH). The processor's path draws what it drew before. `?reflect=off|low|high` overrides the setting (for tools).

Built and checked on SwiftShader only (the cloud container has no card). Untested on a real card and in play: the pictures and times below are SwiftShader's.

## How it works

- **The plan** (`src/flight/water-reflect.js`, pure, `tests/water-reflect.test.mjs`): the nearest world with water under the eye (a sea: its lakes are sea-level basins the sea draws; Nyxar's lakes and Kelvaris's leads), the eye's height `h` over the water, the eye mirrored under the water's plane (the plane tangent to the water's sphere under the eye), the mirrored axes (each one's up component turned over), the clips, and the camera's axes in the water's local frame.
- **The reflected view** (`src/flight/water-reflect-view.js`): drawn before each main frame by a flight renderer of its own (a `GraphicsRenderer` subclass, as the Beetle's aft camera is), into a `GpuFrame` of its own (`frame.js withFrame`), from the mirrored eye, at half the picture's size on HIGH (160 x 90 at 1X) and a quarter on LOW. It draws the near world's ground (rings, rocks, plants, rock shapes) and the models (ships, stations, buoys, herds), nothing else: no sky (the water keeps its own sky term, which knows its roughness), no world's ball, no sea, no lakes, no clouds, no cockpit, no effects. The frame is cleared on the card, so nothing goes up from the processor. With the mirrored axes its picture lines up with the main view pixel for pixel (a test proves it on a point over the water); no pass culls faces by winding, so the left-handed axes are safe.
- **The clip under the water** (`src/render/gpu/clip-plane.js`): one more uniform in the ground's `PROJECT` (`gpu-ground-glsl.js`) and the models' vertex shader (`gpu-models-glsl.js`), all zeros except in the reflected view, and one `discard` in each fragment shader that reads it (rings, rocks, plants, rock shapes, models). The ground's follows the water's sphere (`s² / 2R` over the tangent plane). Without it the seabed, a shore's wet slope and a hull's keel would stand between the mirrored eye and what is over the water. Each draw site calls `applyClip` after `useProgram`; the value goes up only when it changed (a generation count).
- **The resolve** (`RESOLVE_FS`, `water-reflect-glsl.js`): once a frame, just before the first water pass, one full-screen triangle at the view's size. Where the planar view was drawn it takes that; with the eye over 1.5 to 2.5 km (HIGH only, to 60 km), or where the planar view has nothing, a screen-space march: the ray off the mean water's sphere, 24 growing steps over the main frame's depth as the water finds it (the ground, the world's ball, a far coast), then 5 halvings. Faded with the water's distance (9 to 45 km) and toward the picture's edges. At night a lamp's reflection is stretched into a short vertical streak (the waves' glitter path). Out: one RGBA texture, premultiplied, alpha the sky's share, mipmapped.
- **The water's side** (`REFLECT_GLSL`): one `textureLod` per pixel. The waves a pixel shows move the lookup (the normal's tilt, in the camera's right and up); the waves too small to draw blur it (their slopes' spread picks the mip: a rough sea gives a smeared reflection, a calm lake a sharp one). The reflected scene replaces the sky's share of the water's reflected light, so Fresnel, roughness and the haze stay the water's own. An unbound unit reads (0, 0, 0, 1), which is "nothing reflected": the water is never darkened by a missing texture.

## The edits in shared files (kept to a few lines)

- `src/flight/gpu-sea-glsl.js` (reworked by the D3D rounds): 4 lines. The import, `${REFLECT_SEA_GLSL}` in `COMMON`, `SKY = reflSky(SKY, n, u, sig2);` after the sky term in `seaLightN`, `fc = reflSeaFar(fc, mu);` in `seaPixel`'s far branch.
- `src/flight/gpu-sea-draw.js`: the import and `uRefl: REFLECT_UNIT` in `SEA_SAMPLERS` (unit 26; the sea's mesh and far programs now hold 15 samplers, under Direct3D's 16).
- `src/flight/gpu-lakes-glsl.js`: the import, the library after the block, `mirror = reflLake(...)` in Nyxar's and Kelvaris's branches; `gpu-lakes-draw.js`: the sampler's unit.
- `src/flight/gpu-ground-glsl.js`, `gpu-rock-pool-glsl.js`, `gpu-models-glsl.js`: the clip (above); `gpu-ground-draw.js`, `gpu-models-draw.js`: `applyClip` at the draw sites.
- `src/flight/render-post.js`: `reflectBefore` first thing in `render`, `reflectBind` before the sea's and the lakes' draws.
- `src/render/graphics.js`, `src/flight/panels.js`: the WATER REFLECTIONS row and the presets.

## Pictures

`node tools/water-reflect-shots.mjs [--realgpu] [--debug] [--times [--parts] [--frames 30] [--warm 12] [--levels off,low,high]] [names]` (`dev/water-reflect.html`, all in Mavis 1102's system). Each `*-pair.png` is before (left) and after (right) at 1X; `*-before.png` and `*-after.png` 3X; with `--debug`, `*-view.png` (the reflected view) and `*-resolve.png` (the texture the water reads).

| Name | What |
|---|---|
| `pill` | the Pill afloat on Damian 1020's dive site, the chase camera behind it |
| `hover` | a ship hovering 5 m over Damian's open sea, a low chase camera |
| `station` | the ocean station on its legs in Damian's sea, a ship by it |
| `station-night` | the same by night: the lamps streak down the water |
| `coast` | Tamsin's shore 1.1 km off with a port base, trees standing in its shallows |
| `sunset` | the hovering ship toward the low star |
| `lake` | Nyxar's methane lake with a ship over it and its dark shore |

What they show: on Nyxar's calm lake the ship's mirror image is sharp and the shore's dark band repeats in the liquid; on Damian's wind sea the ship's and the station's reflections are smeared dark shapes under them (a wind sea scatters a mirror, and from above the water reflects little: Fresnel about 0.08 at 25 degrees); the shore's trees darken the shallows under them.

## Cost

Trips: every picture above has 0 readbacks and no syncs, with the reflections on and off; the reflected view itself uploads nothing and reads nothing back (its frame is cleared on the card). The view's processor time as `stats.reflect.ms` reports it: 2 to 58 ms on SwiftShader (that includes the emulated card's work, so it says little about a real machine).

Frame times (`--times`, median of 7 frames, the card finished each, SwiftShader on a shared 4-core container at load 25 to 38, 1X):

| Scene | off | LOW | HIGH |
|---|---|---|---|
| hover (run 1 / run 2) | 596 / 907 | 573 / 1244 | 1195 / 1091 |
| station | 570 | 643 | 588 |
| coast (run 1 / run 2) | 1122 / 1729 | 1442 / 1859 | 1471 / 1424 |
| lake | 128 | 112 | 136 |

The runs swing by hundreds of milliseconds with no steady sign (LOW below off twice, HIGH below off once): this machine cannot resolve a pass that should cost under a millisecond on the card. The real number must come from `node tools/water-reflect-shots.mjs --realgpu --times` on the RTX.

**The cost brought down (2027-01-02, `docs/engine/water-reflect-perf.md`).** The owner's RTX run found 5 to 6 ms in `coast` and `lake` (budget about 1 ms), most of it the page's work. The reflected view and the main view were making each other's ground records again every frame; now the view has its own (and no seabed), draws no ground over open sea, is drawn at half rate where nothing in it moves (the camera's turn taken out by the resolve), is not drawn with no water on the picture or nothing to show, takes the sky light, the planetshine and the far trees' list from the main view, and keeps its own memory of its models' levels of detail. The pictures are the same (the view and the resolve pixel for pixel). `--times` now warms each level first (the old seven cold frames put the view's first-draw checks into whichever level ran first: LOW's +4.9 ms), and `--parts` splits the time by part, the card's too on a browser with timer queries.

## Rough, or for the owner

- **Measure on the RTX** (`--realgpu --times --parts`, and `node tools/ocean-pack-shots.mjs rework --realgpu --reps 30`): the budget is about 1 ms. The reflected view redraws the ground's rings (where any stands out of the sea) and the models at a quarter of the pixels, at most every other frame while nothing in it moves.
- **Not reflected:** the clouds' volume (the sea's own sheet mirror stays), the city (Port Merrow's buildings), a race course's trackside pieces (their pass takes the race's own camera), the sky's other worlds, the star's disc (the water's glint stays), the cockpit's own craft from the seat, the unified terrain (`?terrain=unified`, opt-in: it has its own projection without the clip).
- **Rock pools:** in this code "rock pool" is the pool of rock shapes (`gpu-rock-pool.js`), not water. The rocks reflect in the water like the shore; there are no small pools of water to reflect in.
- **A mountain lake:** the game's lakes are Nyxar's and Kelvaris's (at the world's radius) and the living worlds' sea-level basins; there is no lake high in mountains. The plane is the sea's level (or the lake world's), so a lake at another level would need its own plane.
- The reflection's mirror is planar: past some tens of kilometers from a low eye the world's curve moves the far coast's image by about a pixel at 1X.
- The sun's glint and the cloud sheet's mirror are not hidden by a reflected ship standing in front of them.
