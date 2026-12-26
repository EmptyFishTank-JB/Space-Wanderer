# The galaxy map on the card, stage 5: the stars on the card (2026-12-26)

The owner's decision: the galaxy map runs fully on the graphics card. Stage 4 (`gpu-stage4.md`) left the processor recording each frame's stars
(every one of the field's 12,000 projected, sized, faded and written as instances, a REALISTIC glint a box a pixel: 0.3 to 0.8 MB sent up a frame),
the bubbles' inputs worked out afresh, the world update while panning, the labels drawn glyph by glyph, and the fill's worker untested as the desktop
build loads it. The goal of this stage: the processor's per-frame recording under about 4 ms in every view on the owner's RTX, with no readbacks.

## 1. What stage 5 does

### The stars on the card's deck (`src/render/gpu/mapstars.js`)

- **A slot a star, kept on the card.** Every star of the field has a slot of the deck (12 floats: its place relative to an origin near the camera,
  its radius in ly, its aura's numbers, its glint's flare and flags, its color and brightness). A slot is written only when a star comes into the
  field or its record changes (its reach, its map mode's color, its population, a new view, the POPULATION SCALING row, the camera 256 ly from the
  origin); the written slots go up as runs. Each frame sends one float a slot, the star's strength (the field's fade; the pick's, the jump's and the
  exempt stars' marked), and only the range that changed. A frame whose deck and camera are the last frame's is that frame again (the card keeps it).
  A newcomer takes a slot at the end (a pan's newcomers are one run to send); the slots let go are reclaimed when the deck is compacted (more than half of it let go, a new view's field).
- **Placed and drawn by the shader** (`STARS_VS`, `STARS_FS`), stage 4's rules rule for rule: the projection, the window a star is drawn in
  (`inWin`), the depth's fade, the radius on the screen (`screenRadius`: perspective, the soft knee, the dimmer one-pixel speck), the strength, the aura
  by class (`auraOf`); in the standard view the star's light at its exact place (a dot half a pixel across, `SPLAT`, or the soft-rimmed disc).
- **The REALISTIC glint is one instance.** Stage 4 drew it as `lookPixels`' boxes, one instance each, plus an aura instance. The fragment shader now
  sums the same boxes (a pixel overlaps at most two along each axis, so four are looked at, each by `lookAt`: the disc, its dimmer rim, a black hole's
  rim alone, a dot's four soft neighbors, the cross flare a pixel shorter past 30 and past 90 ly), clipped to the raster as `addPx` clips them, with
  the aura in the same instance.
- **The processor's pass is lean.** Where the stars are on the screen is still the processor's (the pick, the sight's snap, the names and the marks need
  it, and the card is never read back), so one pass over the field remains, with the projection inline and an array made only for a star on the screen.
  A star's drawn radius is worked out only when something asks (`starRpx`: the names, the pick's ring, the route's stops). The same pass gathers the
  stars that get a bubble (`gal.mwBub`) and finds the star under the sight (`gal.mwOver`, pickAt's rule and order), which were two more passes. The
  settled marks and the stems close in stay the processor's drawing (few stars).
- **The fallback.** A frame the card fails replays the deck's stars by stage 4's code (`deckFallback`); `setStarDeck(false)` (and `deck: false` in
  `dev/galmap-shot.js`, `--deck off` in `tools/galmap-rec.mjs`) draws stage 4's way, for the comparisons.

### The rest of the frame

- **The bubbles' set is kept while it stands** (`galview.js bubbleSet`): the frame's settled stars the last frame's (the same records, populations and
  factions) and the last frame's very `{ spheres, facs }` object comes back, so its hashes (`setHash`, the fill's `fillSignatures`) are worked out once,
  not every frame; when it changes it is built in one pass with each star's sphere kept. Where you are among the stars is looked up once (the map's
  stars never include it: every frame scanned all 12,000 for it, twice).
- **The route's stops by id** (`panels.js starsById`) are kept while the deck holds the same stars (its epoch), the stars not found as well.
- **The world update while panning** (`bubbles-world.js`): the matching's arrays are kept from sync to sync, and while the filled regions stand only
  the walls added or dropped are written (was every wall's texels, compared, on every update).
- **The haze's shown-count check** (`haze.js hazeCount`): it walks the spheres and the pockets' balls without joining them into a fresh array, and
  stops once past the cap (all the card's path asks is whether it is under it).
- **The grid** is laid with no array a point (`layGrid`: the same numbers).
- **Text: a string's texels are worked out once** (`mapgeo-pack.js GeoRec.text`, hooked from `gfx.js text` on the map's recorder alone): the boxes a
  string makes, by the font, the string and the UI's texels to a unit, are kept and laid again at each place, the very boxes in the same order (both the
  3 x 5 font and the finer stroke font); each color string is parsed once.
- **The names hold their places** (`panels.js NAME_HOLD`): a star named last frame counts as 12 units nearer the middle when the names are chosen, so
  turning or panning doesn't make the names trade places at every step. A still map names the same stars either way (each name shown fits again, and
  each left out is left out by one of them).
- **The fill's worker as the desktop build meets it.** Under Electron the page is `app://game/...`; the worker is
  `app://game/src/render/bubblefill-worker.js`, which the build carries and `electron/main.js serve()` serves (a standard, secure scheme). Where a
  module worker cannot load there (or anywhere), its error turns the worker off and the fill is worked out in the frames as before; a worker that
  answers with an error, or will not take a job, does the same now (it was posted again and again), and a job posted to a worker since gone is not
  waited for. Tested: `tests/galmap-stage5.test.mjs` (the worker's address resolved as Electron does, the file in the build's list, the module run in
  a thread with no page, its answer computeFill's own, and the three failures).

## 2. Numbers

### The processor's recording, Node (`tools/galmap-rec.mjs`), ms a frame, stage 4 (main, `b5071633`) and stage 5, runs interleaved

**The machine was loaded 14 to 20 on 4 cores throughout** (other agents' work): every number is two to three times what a quiet machine gives
(stage 4's route view took 6.7 ms here at the start of the session, load 1.2), and run to run they swing by half. Read the ratios. "cpu" is the
processor time the process spent in `drawGalaxy` (`process.cpuUsage`, new in the tool; steadier than the clock under load), "rec" the clock's; each
the best median of six runs (40 frames each); kB the frame's uploads (the instances, the deck's slots and strengths, the bubbles' texels), last run.

| view (territory) | motion | stage 4: cpu / rec | stage 5: cpu / rec | stage 4: up kB a frame | stage 5: up kB a frame |
|---|---|---|---|---|---|
| the whole galaxy (bubbles) | orbit | 0.75 / 0.76 | **0.69** / 0.69 | 135 | 135 |
| the whole galaxy (bubbles) | pan | 0.54 / 0.54 | **0.55** / 0.55 | 126 | 126 |
| a sector close (bubbles) | orbit | 3.86 / 7.27 | **3.44** / 5.79 | 261 | 147 |
| a sector close (bubbles) | pan | 3.93 / 7.44 | **3.44** / 5.51 | 277 | 183 |
| a plotted route (bubbles) | orbit | 6.16 / 9.39 | **5.09** / 8.70 | 294 | 216 |
| a plotted route (bubbles) | pan | 8.65 / 12.86 | **9.98** / 16.03 | 292 | 241 |
| a bubble (bubbles) | orbit | 4.46 / 7.94 | **4.05** / 7.71 | 251 | 190 |
| a bubble (bubbles) | pan | 4.89 / 8.11 | **4.27** / 7.11 | 256 | 232 |
| REALISTIC (bubbles) | orbit | 9.49 / 14.41 | **5.08** / 5.52 | 811 | 223 |
| REALISTIC (bubbles) | pan | 12.21 / 18.99 | **7.91** / 12.08 | 820 | 264 |
| a sector close (haze) | orbit | 3.97 / 7.18 | **3.86** / 8.37 | 262 | 147 |
| a sector close (haze) | pan | 3.53 / 6.41 | **2.40** / 5.47 | 279 | 185 |
| a plotted route (haze) | orbit | 6.97 / 12.39 | **4.97** / 8.04 | 294 | 216 |
| a plotted route (haze) | pan | 7.88 / 12.16 | **7.64** / 12.66 | 285 | 234 |
| a bubble (haze) | orbit | 5.56 / 9.46 | **3.34** / 6.19 | 251 | 190 |
| a bubble (haze) | pan | 4.10 / 7.35 | **4.25** / 7.91 | 255 | 231 |
| REALISTIC (haze) | orbit | 10.36 / 16.04 | **5.54** / 8.03 | 811 | 223 |
| REALISTIC (haze) | pan | 12.11 / 17.72 | **8.83** / 13.14 | 809 | 256 |

Readbacks: 0 in every frame of every view, before and after. What the numbers say: REALISTIC's recording is about halved (its glints were most of
its instances: 811 kB a frame to 223), the orbiting views lose 10 to 40%, the uploads fall by a quarter to three quarters; a pan is where the gain is
smallest and, in the route view, not measurable through this load (the bubbles' world update, which the set's change each frame starts, is the
largest part of a panning frame there). Scaled by this machine's quiet-to-loaded ratio, the orbiting views and the sector view are in reach of the
4 ms target and REALISTIC and the panning route view are not yet; the RTX run will tell (section 4).

### Where a frame's time goes now (a sampling profile of `drawGalaxy`'s frames, route view orbiting, under load)

The stars' lean pass and the deck's strengths (`drawMwStars`) about 1.0 ms, the bubbles' frame (the set kept: no rebuild, no hashes) about 0.9, the
grid 0.6 to 0.8 when the camera moves, the emblems 0.25 to 0.45, the text 0.2 to 0.35, the frame's present (one upload, its comparison with the last
frame) 0.2 to 0.4. Panning adds the bubbles' world update (1.5 to 4 under this load) and the set's hashes (0.3 to 1).

## 3. Pictures

`docs/galaxy-map/gpu-stage5/deck-<view>[-haze][-3x].png`: every stage 3 view on the card (SwiftShader), the bubbles and the haze, 1X and 3X, made
with `node tools/galmap-stage5.mjs --shots docs/galaxy-map/gpu-stage5` (the bubbles held at ray step 1, so two pictures differ only by what changed);
`stage4-realistic*.png` beside them, the same frames drawn stage 4's way. Against stage 4's own code (the checkout of main, `b5071633`, the same tool):

| view | bubbles 1X | bubbles 3X | haze 1X | haze 3X |
|---|---|---|---|---|
| the whole galaxy, edge-on, tilted | 0 | 0 | 0 | 0 |
| a plotted route | 0 | 0 | 0 | 0 |
| a bubble | 0 | 0 | 0 | 0 |
| a sector close | 68 (51 past 8 levels) | 612 (459) | 1 (1 level) | 9 (1 level) |
| REALISTIC | 6,311 (82 past 8, at most 25; 49 of them by the bubbles' history, as stage 4 against itself) | 56,511 (531, at most 17) | 6,314 (12 past 8, at most 11) | 56,826 (108, at most 11) |

pixels differing, of 57,600 (1X) and 518,400 (3X). **The sector view's bubbles** differ by the bubbles' own history, not the stars: stage 4's code
against itself, the same picture drawn twice in a row, differs in the same 67 and 603 pixels (the smooth groups' numbering, `gpu-stage4.md` section
4), and the deck's picture is the second of them but for 1 pixel by 1 level. **REALISTIC** differs by rounding: a glint was up to five box instances and
an aura instance, each added into the frame's 8 bits on its own; the deck adds their sum once. The sums are the same: the stars' pass worked out in
float64 both ways from the instances each path records, at the pixels that differ most, gives the same light to the hundredth of a level (124.14
both, at the worst pixel of the haze view). Most of those pixels differ by 1 level; SwiftShader's blending seems to cut each addition down rather than
round it (the deck's picture is the brighter by a few levels where stage 4 added five or six instances), so a real card may differ less. The names,
the labels, the grid, the route, the marks: no pixel differs anywhere (the names' hysteresis changes nothing on a still map, the text cache lays the
very boxes).

## 4. Left, and for the owner

- **The RTX run** is the owner's (no real card here): `node tools/galmap-stage4.mjs --realgpu --cpu --frames 30` and again with `--territory haze`
  (`--deck off` for stage 4's way in the same checkout), `node tools/galmap-stage5.mjs --realgpu` for the pictures with and without the deck (a real
  card's blending may round where SwiftShader cuts), and `node tools/galmap-rec.mjs` (no card needed) with and without `--deck off`. Whether every view
  is under 4 ms there is not known yet: here the machine was loaded 11 to 17 on 4 cores throughout, which inflates every number two to three times
  (stage 4's route view took 6.7 ms on this machine quiet, at the start of the session, and 9 to 12 under this load).
- **What the processor still does each frame**: the lean pass over the field's stars (their places on the screen, their strengths into the deck:
  0.5 to 1.5 ms here under load; the field's own choosing and the stars' records, the pilot's, are outside it), the grid laid again when the camera
  moves, the stems and settled marks close in, the labels' and panels' boxes (a string's texels are kept, but each box is still an instance sent
  up: the side panel's text is most of the 150 to 260 kB a frame left), and in a pan the bubbles' world update (the set changes each frame).
- **The text on the card**: the next step is a glyph atlas on the card, a string one instance, which would take most of what is left of the uploads.
- **A pan's world update** is still the bubbles' heaviest frame part: the matching of the set to the slots, the neighbor lists' sorting, the smooth
  groups' walks; stage 5 trimmed its arrays and its wall texels, not its shape.
- **The names' hysteresis** (12 units) is Claude's choice, for the owner to judge on the map in motion.
