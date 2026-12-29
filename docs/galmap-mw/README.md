# The Milky Way on the galaxy map: from a shell to a barred spiral

The owner (2026-12-28): "fix our Milky Way galaxy map. It does not look correct and looks more like a shell."

Built and checked on SwiftShader (the container has no graphics card). Frame times below are SwiftShader's, which is the processor
pretending to be a card. They say nothing about the RTX 3060 Ti. The real-card command is at the end.

## What was wrong (two causes)

The before shots are in `before/`, one per zoom in the standard and REALISTIC views, plus `before/sheet.png`.
`before-after.png` puts the standard view's before and after side by side for each zoom.

1. **The whole galaxy was a nautilus shell** (`before/whole-face-std.png`, `before/whole-tilt-std.png`). The baked top-down map
   (`src/space/milkyway.js galaxyMap`) drew each of Reid et al.'s (2019) arms with its own kinked pitch, and only over the stretch of
   azimuth listed for it (`from`..`to`, about -60° to 290°). Those fits only hold near the Sun. A log spiral gets wider as its azimuth
   *falls*, so every arm's outer half was cut off. All four arms began beside Sol and wound inward on one side of the core, and the far side of
   the outer disk had no arm at all. Past their kinks, Sagittarius-Carina (pitch 1°) and Norma-Outer (pitch -1°) bent into near
   circles about 6 and 4.4 kpc out: concentric rings round a big round bulge (8,000 ly gaussian). Seen from above, that is a snail
   shell, not a barred spiral. The map's own channels show it (dumped to an image: R the old stars, G the arms): all the green is
   on one side. `tests/mw2-galaxy.test.mjs` measures it: in v1, 3 or more of the 12 outer-disk sectors have no arm, and its arm
   pattern barely matches itself turned 180°.
2. **The middle zooms were hollow** (`before/mid-1200-std.png`, `before/region-3000-std.png`, `before/spur-12000-std.png`). The map
   draws real systems only within the *camera set*: within 150-200 ly of the camera's eye, in its view and within the disk's 550 ly
   half-height (`galview.js CAMERA_SET_LY`, a deliberate, tested choice: `tests/galmap-camera-set.test.mjs`). Beyond that, the galaxy is
   only the 195 ly-per-texel glow, dimmed close in (`diskGain`), plus 24,000 proxy points spread over the whole galaxy. So from a few
   hundred to a few tens of thousands of light-years out, the stars showed as a cap round the camera (at 1,200 ly the lower half of the
   view was stars, cut off on a curved edge) and the place you were looking at was an empty grid over a faint wash.

Ruled out: the stars' own placement (`starsInCube`: 20 ly cubes filled by Poisson draws from the density, nothing on a sphere), the
height model (a thin disk thickening into the bulge, plus a thick disk and a halo), the bubbles and haze (off in these shots, and
the hollow is there without them), and the camera or scale (the camera set is the same at every zoom; the hollow is what lies beyond it).

## The fix

### A new version of the map: `milky-way-v2` (new careers)

`src/space/milkyway.js`, docs in its header:

- **Four arms wound all the way round** (`ARMS2`): each is one log spiral at a common pitch of 11° (`MW2.pitch`), from near the bar's ends
  (`rin` 3.4-3.9 kpc, fading in over 1.5 kpc) out to the rim, more than a turn each. Each one crosses Sol's azimuth exactly where
  Reid's arm does (`R0 = armRadius(Reid's arm, 0)`). That puts Scutum-Centaurus and Perseus, the major pair, 182° apart, which is the
  two-fold symmetry of the real galaxy's major arms. Sagittarius-Carina and Norma-Outer are the minor pair (Norma becomes the Outer arm
  a turn farther out). The Local Arm (Orion Spur) is v1's, a short spur through Sol between Sagittarius and Perseus.
- **A barred core, no blob:** the bulge on the map is 3,800 ly round (v1: 8,000), and the bar has flat ends (its brightness falls off
  along it as a fourth power, 2,700 ly half-width, 13,500 ly half-length, its near end at longitude +28° as before). The disk falls
  off over 13,000 ly and matches v1 at Sol's radius.
- **The same stars round Sol:** within `MW2.keepLy` (8,000 ly) of Sol, v2's texels are v1's to the byte. From there they blend to v2's
  own over the next 8,000 ly. A cube's stars are drawn from the map at its middle, so every star within about 7,400 ly of Sol is
  identical in both versions (`sameInBoth`). That covers all the settled space, every catalog star but Sagittarius A*, and every test's
  stars. The star ids keep their `mw1:` prefix, and the map's seed name (`MW.id`) is unchanged.

The map is drawn by the card's disk march, the processor's `renderMacro`, the proxy points and the sky's band (`skyband.js`), all from
`galaxyMap()`, so all of them follow. Every cache built from the map is now kept per version: the map itself, the macro texture and
points, the card's disk (rebuilt when the version changes), the cube cache, the band maps and skies, Sol's band light, and the map
pictures' keys. The arm labels come from the version in use (`armMarks`).

### Careers keep their galaxy (`src/space/world.js careerGalaxy`)

- A career's version is kept in its own store (`terrarium.mw1.galaxy`). It is decided once, as the career loads (`pilot.js`, one line).
  A new career gets v2. A career already under way when this shipped (a pilot's record or a flight, no version kept) moves to v2
  **only if every star its saves name** (`mw1:` ids and `real:` keys, in the record and the flight) is in the region the two share
  (`savesFitV2`). Its stars, systems and positions are then the same in v2, so nothing it knows changes. Otherwise it stays on v1,
  whose map is kept unchanged (its bytes are checked against the old code). A sandbox reads but writes nothing. NEW CAREER clears the
  version with the career (`clearCareer`). The game's export carries it, and an export made before it existed comes in on v1.
- So the owner's own career, if it has stayed within about 7,000 ly of Sol, sees the new galaxy on its next load without a single star
  of its own changing.

### Field stars between the drawn systems and the glow (card only)

`src/render/gpu/galdisk-glsl.js FIELD_VS / FIELD_FS`, `galdisk-gl.js`: the galaxy's own stars, made on the card in the galaxy pass from
nothing but the vertex number. There is no buffer and nothing is sent up per frame, only uniforms.

- Two levels of a 128 x 128 grid of cells on the plane round the camera's target. A cell's side is a power of two that follows the zoom
  (the grid spans 3 times the zoom), and the finer and coarser levels are crossfaded (`fieldCells`), so nothing pops as the zoom moves.
- Each cell has one candidate star at a hashed place (pcg3d of the cell and its size: the same view gives the same stars). It is kept
  with a chance equal to the map's density there against Sol's, so there are more and brighter stars in the bulge and arms and none past
  the rim. It is raised off the plane by the thin disk's own height profile. Its color is hashed, with blue-white more common in the arms.
- They fade in past the camera set's reach (`microTier.depth`), so a drawn system is never doubled. They come in from 150 ly, are at
  full strength from 600 ly, and go out by 70,000 ly, where the whole galaxy's glow and proxy points carry it (`fieldGain`).
- Each star is a point sprite laid with the proxy points' half-pixel splat at its exact place, so nothing twinkles as the map turns.
  The first version used instanced quads (four vertices a star) and cost 50-85 ms on SwiftShader. Point sprites brought that down to the
  noise. The processor's map path is unchanged (owner direction: new visual work is card-only).

The generated (non-Milky-Way) galaxies are not touched. The game has only the Milky Way now (`world.js`), and neither cause is in
anything else.

## After

- `after/<view>-std.png`, `after/<view>-real.png`, `after/sheet.png`: the same nine views. These are the local bubble (60 ly), 400 ly,
  1,200 ly, 3,000 ly, 12,000 ly, the inner galaxy from 30,000 ly, and the whole galaxy face-on, tilted and edge-on, in the standard and
  REALISTIC views.
- `after-v1/`: an old career that has been far (v1) on the new code. It keeps the old arms but gets the field stars.
- `before-after.png`: the standard view, before on the left and after on the right, for every zoom.

The local bubble and 400 ly views are unchanged (the same stars). From 1,200 ly the field fills the view and the Orion Spur's
neighborhood reads as a star field. At 12,000 ly the Scutum-Centaurus and Sagittarius-Carina arms show up as denser bands. From
30,000 ly out it is a barred spiral: a warm bar and bulge, four blue-white arms with dust on their inner edges, and Sol in the spur
between Sagittarius and Perseus. Edge-on it is a thin band with the bulge standing out of it.

The harness's "NO STARS HERE" in the far views was the harness's own: it had no always-drawn landmark stars, while the game draws Sol
and Sagittarius A* at every zoom (`galaxy-map.js` adds `galview.js exemptIds` to the map's stars, never culled). The harness now does
the same when asked (`dev/galmap-shot.js`, `{ landmarkStars: true }`, which `tools/galmap-mw-shots.mjs` passes), so the far views
show the two stars and no "NO STARS HERE".

## A quieter grid at the middle zooms (card only)

At 3,000 and 12,000 ly the picture was grid-heavy: two or three power-of-ten sets of lines at once (at 3,000 ly the 1,000 ly set with
the 100 ly one 6 units apart under it; at 12,000 ly the 10,000 ly set over a 1,000 ly one 15 units apart, since `gridTiers` holds its
tiers at 10,000 / 1,000 from there out), drawn out to 2.75 times the zoom at an even strength, with the sector boundaries (every 1,300 ly)
as a second lattice over them and up to 14 sector names. The arms, the field stars and the glow read weakly under it. The fix,
on the card's path only (the processor draws what it drew):

- **One set of lines at a time** (`galview.js gridTiersCard`): each power of ten is weighted by its spacing on the screen at the focus
  (`gridLevelWeight`: full at 80 units, none a decade off; `smoothstep(0.25, 0.75, 1 - |log10(px / 80)|)`). Two neighboring decades'
  weights always sum to 1, so one set holds most of the zoom and the next takes over across the middle half of the decade: no popping,
  and never more than two sets at once. The 10,000 ly set is the coarsest and is held as the zoom goes out, so the whole galaxy keeps
  a 10,000 ly grid to read coordinates off. All lines are one width there (at 2X and finer the major/minor widths ease into one).
- **Lines fade with their distance from the focus** (`gridFocusFade`: full within 0.45 of the zoom, gone by 1.5 of it), like a chart's
  grid round what you're looking at, and lines that crowd toward the horizon fade earlier (6 to 13 units, not 2.5 to 6).
- **Labels follow:** the coordinates along the edges are the leading set's, fading with its weight as the sets hand over and with their
  line's fade from the focus where it leaves the view. The header gives the one spacing ("GRID 1,000 LY").
- **The sector boundaries** are 0.45 as strong at the middle zooms and gone once they come closer than about 20 units (by 12,000 ly), and
  they fade from the focus as well (`galmw.js sectorLineAlphaCard`). At most 4 sector names are drawn there, the nearest the middle.
- **The glow and the field stars are lifted** at the middle zooms (`galdisk-gl.js midLift`: up to x1.6 the glow and x1.3 the field
  between 3,000 and 10,000 ly, x1 close in and from 25,000 ly out). Only uniforms change. `diskGain`, the processor's exposure, is as
  it was.
- All of it blends in over 600 to 1,600 ly (`gridCardMix`), so the local bubble and 400 ly views are the same as before, to the pixel.

Shots: `midzoom/before/` (main, with the harness's landmark stars) and `midzoom/after/`, one per zoom in each view, and
`midzoom/before-after-std.png` and `midzoom/before-after-real.png` (before on the left). On the card at 3,000 ly the grid is now 179
segments, down from 1,163, and at 12,000 ly it is 76, down from 888 (`tests/galmap-grid-fade.test.mjs` lays the real grid out both ways).

`node tools/galmap-mw-shots.mjs --perf 24` (SwiftShader, the median frame, ms; the run-to-run noise here is about ±10 ms):

| view | before | after | after, again | the processor's share before / after (recMs) |
|---|---|---|---|---|
| local-60 | 68.3 | 60.6 | | 8.2 / 4.9 |
| near-400 | 66.6 | 66.8 | | 12.2 / 6.6 |
| mid-1200 | 89.2 | 94.9 | 91.2 | 3.6 / 3.4 |
| region-3000 | 82.3 | 89.2 | 73.0 | 1.2 / 0.8 |
| spur-12000 | 78.3 | 79.0 | 73.9 | 1.0 / 0.8 |
| arms-30000 | 85.1 | 77.5 | | 1.2 / 0.9 |
| whole-face | 81.3 | 80.2 | | 0.8 / 0.8 |
| whole-tilt | 85.8 | 80.0 | | 0.9 / 0.7 |
| whole-edge | 83.4 | 85.0 | | 0.8 / 0.6 |

The same draws (9 or 10 a frame) and, in every view, 0 readPixels, 0 getImageData, 0 processor pictures and 0 texture uploads. The
grid has fewer strokes to record, and the lifts are two uniforms.

## Numbers (SwiftShader, 320 x 180, the card's whole-map path)

`node tools/galmap-mw-shots.mjs --perf 24` runs each view with the field on and off, alternating 4-frame runs in one page, with the
camera turning (nothing reused):

| view | frame, field on (ms) | field off (ms) | field |
|---|---|---|---|
| local-60 | 112.5 | 130.7 | (not drawn; noise) |
| near-400 | 140.1 | 131.3 | +8.8 |
| mid-1200 | 251.1 | 226.3 | +24.8 |
| region-3000 | 165.0 | 163.2 | +1.8 |
| spur-12000 | 183.5 | 177.1 | +6.4 |
| arms-30000 | 223.4 | 218.4 | +5.0 |

The field is one draw call of 32,768 vertices, with one texture fetch and two hashes each. On this busy machine the run-to-run noise
is about ±25 ms (see local-60, where the field isn't drawn at all). In every view, per frame: **0 readPixels, 0 getImageData, 0
processor pictures, 0 texture uploads**. The buffers are the stars' deck, as before. The draws are 8 to 10 a frame (+1 where the field
is drawn).

## Checks

`tests/mw2-galaxy.test.mjs` (new):

- No shell: v2 has an arm in all 12 outer-disk sectors; v1 has 3 or more without.
- v2's arms correlate with themselves turned 180°.
- Arm contrast at four radii.
- All five arms named, and names in all four quadrants.
- The bar outshines its sides.
- The ring-averaged density falls outward from the core, with no hollow middle.
- The disk's scale height near Sol, and a thicker bulge.
- v1's texels unchanged round Sol, and the same stars in Sol's, Thal 9258's and 5,000 ly cubes; stars that differ far out.
- The career rules (new, old near, old far, kept, sandbox, NEW CAREER) and the export.
- The field's zoom range, its continuous cells, and its shader made from the vertex number alone.

## Rough, or for the owner

- **The look is for the owner to judge on the card.** Arm pitch (11°), arm widths, bar and bulge sizes, the field's density and
  brightness are first choices from the shots. So are the middle zooms' grid (80 units a set's spacing, the fade from the focus at 0.45
  to 1.5 of the zoom) and the glow and field lifts there (x1.6 and x1.3).
- An old career that has been past ~7,000 ly from Sol keeps the old (shell) arms. Moving it would change stars it has seen.
- v2's minor arms are not evenly placed (Norma-Outer and Sagittarius-Carina are 129° apart, not 180°). That is where Reid's masers put
  them at Sol's azimuth, kept so the arms round Sol are real.
- The edge-on dust lane is too thin to see at 1X.

## Real card (for the coordinator)

```
node tools/galmap-mw-shots.mjs --realgpu --out docs/galmap-mw/rtx
node tools/galmap-mw-shots.mjs --realgpu --perf 24 --json docs/galmap-mw/rtx-perf.json
node tools/galmap-mw-shots.mjs --realgpu --out docs/galmap-mw/midzoom/rtx
node tools/galmap-mw-shots.mjs --realgpu --perf 24 --json docs/galmap-mw/midzoom/rtx-perf.json
```
