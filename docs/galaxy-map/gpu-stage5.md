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

NUMBERS

## 3. Pictures

PICTURES

## 4. Left, and for the owner

LEFT
