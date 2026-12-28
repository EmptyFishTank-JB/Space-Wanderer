# The navigational grid of a world

The owner (2026-12-28), on the pitch ladder's lines:

> I think it depends on where you are. If in a gas giant, there is no land to show the lines on. On a land planet, the lines could be on both land and on the hud depending on where the ship is facing. Facing the ground, you would see the lines on the surface from a distance. Up close would be more difficult to see the lines. From the air facing away or to the horizon, you would see the lines on the hud as if being projected from the surface onto the atmosphere. With the ship aligned with a longitude line, you would see that line as well as others before they fade out of view. Latitude lines would be seen as well as crossing lines in the sky/atmosphere as long as they are decently within view. You could face up from near ground and see the grid lines projected up above you. A crossing point for both longitude and latitude would be directly above you and the lines would fade out before they meet the horizon like how orbit lines do.

Earlier in the same thread: a cross or marker at the poles, and the prime meridian and the 180th drawn differently, so you can tell which is which.

The first pass (the ladder's own "meridians" of heading meeting straight up and down, faint "latitudes" carrying the rungs on, UP and DOWN crosses) was the ladder's frame, not the world's. It is gone. What replaces it is the world's real grid, in the frame `src/flight/geo.js` already gives every coordinate in the game (north along the spin axis, longitude 0 on the world's first basis axis, east positive; the same numbers as the readout under the compass and the system map's graticule).

## What you see

| Where | What |
| --- | --- |
| A rocky world from orbit, or high up, facing the ground | The lines on the ground and the sea (on the card): 30 degrees apart from far out, finer as you come down (10, 5, 1, 0.5, 0.1 ...), each finer set fading in over the one before |
| Coming down (25 km to 3 km over the ground) | The ground's lines fade out, the sky's fade in (the two always add to one: never the same line twice) |
| Low, facing the horizon or up | The grid in the sky (the HUD): projected up from the surface onto a dome over you; your own latitude and longitude cross straight overhead; the grid's lines round them; every line fades out before the horizon: a set of lines fades where its lines would stand closer than 3 to 7 pixels, so near the horizon only the wider sets are left (1, 5, 10 degrees ...), and nothing is drawn within 3 degrees of it |
| Along a meridian | That meridian running up the sky ahead of you, its neighbors beside it, the latitudes across |
| At a pole | A ring and a dot on the ground at the pole (from high up); low down, a cross and N or S in the sky over it |
| A gas giant | No ground grid. In its air (below 150 km over the 1 bar level) the dome over you, quiet deep in the air (below 40 to 80 km: fewer, shorter, fainter lines, kept to the middle of the screen, clear of the HUD's panels; `docs/deep-giant-perf/README.md`); above it (from 500 km) the lines on its cloud tops, faded toward the limb (the HUD, both renderers) |

Colors: the HUD's green (150, 240, 190) for the grid; the prime meridian amber (255, 190, 90), solid; the 180th blue (120, 170, 255), dotted. All fainter than the pitch ladder's rungs (rungs 0.4; grid 0.26, your own lines 0.34, the two named meridians 0.38 and 0.36; the same on the ground). Lines one picture pixel wide at the 320 x 180 base whatever the render scale.

**NAV GRID** (the VIDEO screen, after DITHER, ON by default, kept with the graphics settings) turns both off. `?navgrid=0` does the same for a comparison.

## How

`src/flight/planet-grid.js` (pure, tested in Node: `tests/planet-grid.test.mjs`):

- `gridSpacing(R, h)`: the wanted spacing on the ground is 2.2 times the height over the ground (at least 250 m), in degrees, held between 0.001 and 30. It falls between two of `GRID_LEVELS` (30, 10, 5, 1, 0.5, 0.1, 0.05, 0.01, 0.005, 0.001: each divides the one before, so a finer set holds every coarser line); the coarse set is drawn whole and the fine one at `k`, which runs from 0 (the wanted spacing at the coarse level) to 1 (at the fine level, where that set becomes the next coarse one at 0): no step anywhere.
- `groundShare(h)` and `skyShares(body, h)`: the hand-over by height (`GRID_BLEND_KM` 3 to 25 km for a rocky world; `GIANT_BLEND_KM` 150 to 500 km over a giant, from the dome to the cloud tops).
- `skyGrid(body, eye, h, proj, mode, share, focal, look)`: the HUD's lines as screen segments. 'dome': a sphere `DOME_K` (2.5) spacings above the eye, centered on the world, so the point straight overhead has your own latitude and longitude, the next lines stand at about 68, 51, 40 and 32 degrees up (a grid overhead), and the lines converge toward the horizon as the ground's do. On the dome every set from the fine one up to 30 degrees is drawn, each line once with the fade of the widest set it belongs to: a set fades out where the next of its lines up the dome would stand fewer than `CROWD_PX` (3 to 7) picture pixels away (that is L km x sin^2(elevation) / the dome's height, in radians, times the focal length), so the fine lines fill the sky overhead and the wide ones carry on down toward the horizon; and everything is gone below `SKY_FADE_DEG` (3 to 8 degrees). Meridians are left out where they crowd together (toward a pole), the prime and the 180th never. A fine set is left out until it is a tenth faded in. 'ball': the world's own sphere from outside, a piece's strength its facing (gone at the limb). `look` skips the pieces far off the view (beyond its corner and 20 degrees).

The ground's grid is the card's alone (the owner's rule: new visual work is card only; the processor draws nothing new). `src/flight/gpu-grid.js` plans it, `gpu-grid-glsl.js` draws it, `gpu-grid-draw.js` runs it: **one full-screen pass over the frame, once the worlds are in** (`render-post.js worlds()`, after every world's ball, ground, sea, clouds and the unified terrain, before the alien air's veil, the orbit lines and anything that stands in front: ships, stations, the city, its lights). Each pixel's point is the eye plus its ray to the frame's depth (1/z along the view's axis), in meters, in the world's latitude-longitude frame; where that point is within the world's relief of its radius (up to the cloud tops over it) it gets the lines; anything else the frame holds there (a moon in front, a ring, the sky) is left alone. The line's distance in pixels is the coordinate's distance over its screen-space rate (`dFdx`, `dFdy`, the longitude's taken from whichever side of the 180th is smooth), so a line is one pixel wide everywhere, and a set whose lines would come closer than 4 to 10 pixels fades out by itself (toward the horizon, toward the poles). The 180th's dots are anchored to the world (a twelfth of the spacing along its latitude), so they don't crawl as you fly. The pole's ring is 4 pixels across the pole at the base. The depth is written back as it was; the color is the frame's with the lines mixed in (float frames keep their values over 1).

### Why one pass over the frame, not in each ground shader

The brief asked for the lines in the terrain and sea shaders. The ground the card draws comes from six programs today (the ball from orbit, `gpu-worlds` without seas and `gpu-ocean` with them; the near ground's rings, `gpu-ground`; the near sea's mesh and its far sphere, `gpu-sea`; the unified terrain, `gpu-terrain`, behind its flag; the lakes), each with its own haze and handoff band. One pass over the finished frame by its depth gives the same result in all of them, with the same occlusion as a shader of their own would have for everything that matters (it runs before anything that stands on the ground is drawn), costs one full-screen triangle of a few instructions, needs no readback, and leaves the six as they were. What it cannot do that a shader of their own could: go under the clouds. **The lines are laid over the clouds the world's ball and the near sea's sheet draw** (the clouds are part of the frame by then). From orbit that reads as a chart over the world; a later step could put the pass between the sea's water and its cloud passes (`gpu-sea-draw.js draw`, between the far sea and `drawCloud3d`) and in the ocean ball's cloud sheet. Noted in `docs/TODO.md`.

### The HUD

`hud.js gridSky` draws `skyGrid`'s segments under the ladder's rungs (`drawHud`, just before `ladder`), with the pitch ladder's own `line`, for both renderers. It reads `o.horizon.alt`, the height over the ground (`src/ui/pilot/hud.js`, from `groundUnder`, as the altitude gauge has it). The rungs, the compass on the horizon line and the pitch markers are as they were.

## Cost

The card's pass is one full-screen triangle of a handful of arithmetic per pixel (an `asin`, an `atan`, four derivatives) with two texel reads, no loops. See "Numbers" for what was measured; the CPU side is planning one block of 40 floats a frame (one `relief()` call for the height over the ground).

The HUD's dome works out about 1,300 points a frame (lines of 16 pieces, your own and the named meridians 24, the 180th 72) and projects only those in view: 0.33 ms a frame in Node on this container under a load average of 13 on 4 cores (`skyGrid` timed warm, 2 km up facing the horizon), so likely about a tenth of a millisecond on an ordinary machine; then the HUD's `line` draws the few hundred pieces on the screen, the same kind of work as the ladder's old meridians and latitudes it replaces.

## Numbers

(SwiftShader here, so the frame times say nothing about a card; the real-card run is the coordinator's.)


- **The card's pass, `tools/scene-perf.mjs --scene handoff-300km --renderer gpu --gpureal --preset HIGH --scale 1 --seconds 10`** (Earth at 340 to 260 km, the ground grid on), against the same with `--query navgrid=0`, taken turn about: frame median 84.6 ms with the grid against 93.2 and 100.4 ms without (the first run, a warm-up, left out). That is SwiftShader's noise, both ways: the pass is not measurable here. Its CPU side (planning and the draw call) is 0.05 to 0.07 ms a frame (`passes.gpuGrid`). On a card it is one full-screen triangle at 320 x 180 (57,600 pixels at 1X), a few dozen ALU instructions and two texel fetches each: well under 0.05 ms on an RTX 3060 Ti by its size, to be confirmed on the owner's card (`docs/TODO.md`).
- **Readbacks:** none added. Every view in `shots/shots.json` reports `readbacks: 0` for the frame (the pass reads and writes only the card's own slots).
- **The HUD's dome:** `skyGrid` 0.33 ms a frame warm in Node here, under a load average of 13 on 4 cores (2 km up facing the horizon; about 1,300 points worked out, a few hundred pieces drawn).

## Shots

`node tools/planet-grid-shots.mjs [--realgpu] [--off] [--only orbit,pole-low]` flies the ship by hand to each view (the HIGH preset at 1X, the card's frame) and writes `docs/planet-grid/shots/<view>.png` and `shots.json` (each view's place and the card pass's numbers): `orbit` (900 km facing the ground), `middle` (14 km: both halves of the hand-over), `horizon` (2 km facing the horizon), `up` (400 m facing up), `meridian` (1.5 km along the prime meridian), `pole-orbit` (700 km over the north polar cap), `pole-low` (1.5 km by the north pole), `mavis-air` (inside Mavis 1102's air) and `mavis-tops` (above it, looking down at its cloud tops). `--off` takes the same views with NAV GRID off.
