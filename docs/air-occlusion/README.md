# The effects and the far ships in a giant's air

*(2027-01-02, on SwiftShader; untested on a real card and in play.)*

## What the owner saw

On the RTX, in Mavis 1102's great storm and at 71.7 km up:

1. **Ships outside the giant showed through the cloud decks.** A far ship was drawn crisp over the clouds, with its starburst glare, as if in front of them.
2. **Lasers did not show at all angles or over all backgrounds.** Near the giant, with its limb and dark body behind, the beams showed against open space and stopped in a straight cut at
   the limb. The trails (boost, cruise, Redline) and the plumes had the same cut.

## Why

Within 600 km of a giant's cloud tops (`render.js CLOUD_KM`) the card marches the giant's air and lays it over the frame in one pass (`gpu-air-draw.js over`). The pass fogs each pixel
by the frame's depth there. The effects (the beams, the plumes' discs, the lamps' halos) are records in the particle list (`gpu-fx.js FxList`). They are added into the frame's color
and write no depth, and they were laid in at the first laying of the layers. That came just before the air's pass (`render-post.js airLay` calls `forCard`). So the pass took
each effect's pixels for whatever was behind them:

- over open space the ray out is thin upper air and the effect survived;
- over the giant's disk, or in deep cloud, the ray runs through all the air and the effect was painted out. That is the straight cut at the limb, and the lasers missing entirely
  deep in the air.

The trails had been moved after the air by the trails work (`trailsLate`), but they were fogged by a single reach and color, probed from one ray. The plumes' discs (the trails
agent's note) and the halos were still laid in before the pass.

A ship in gravitational cruise is a streak, and the streak is an overlay of the frame's end. It was tested only against the depth, so it kept its full brightness over the decks
wherever the air let even a little through. The processor's glare and flashes already took the air's `through`, but the streaks did not.

## What changed (card only; the processor draws what it drew)

- **The effects wait for the air's pass** (`render-post.js`: `fxHold` from the card's march to `airLay`; `flushLayers` leaves the particle list alone meanwhile). Then they are laid in
  over the air, each dimmed by the air between it and the eye.
- **The air's fog map** (`gpu-air-draw.js fogMap`, `gpu-air-glsl.js FOGMAP_FS`, `gpu-air.js FOG`). After the pass, one draw asks each ray of the march, at 12 log-spaced distances
  from 30 m to 3,000 km (14 to 40,000 km since the far ships' work below), for what the air before that point lets through (rgb) and scatters in. It takes the march's own steps (`alongRay`, the records the pass reads) and the clear
  air's aerial perspective (`apWay`, in 6 steps where the pass takes 12), combined as the pass combines them for a hull in the air, and fades with the painted sphere high up (`U_FADE`). It is two RGBA16F textures of
  (every other ray across x 12) x (every other ray down): 648 x 30 at 1X, about 300 KB. Nothing is read back.
- **The discs, lines and trails read it** (`gpu-fx-glsl.js AIR_FOG`). It is read between the four nearest rays (filtered) and the two nearest distances, by each fragment's own
  distance:
  - a disc's or an added line's light (a plume, a halo, a tracer, the boost's glow ribbon) is dimmed by what gets through. The air it scatters in is already in the frame behind it;
  - a mixed-in line (a beam) and the trails' smoke cover what is behind them, so they also get back the air's light before them.
  
  Without a map (out of a giant's air, the processor's air) the shaders are as they were, and the ribbons keep their single reach and color.
- **The streaks are seen through the air** (`render.js overlays`; on the card this was replaced the same day by the fog map, see "The far ships in gravitational cruise" below). Each one gets `A.through` toward its head (the same ray the star's glare and the flashes use), carried in the
  overlay record (`gpu-overlays.js` float 10, `STREAK_FS * vK`) or as the canvas's alpha. A streak behind air that lets nothing through is not drawn.
- **Far ships in the air**: their hulls were already fogged by the pass, by their own depth. Their lamps' halos and plumes were not: they were laid in before the pass and fogged
  as whatever stood behind them. Where that was thin air (looking up, out toward space) a far ship's lights kept nearly full strength over the haze, and the glare's starburst
  grew from them. They are now fogged by their own distance, and so are the streaks, the likeliest "crisp ship with a starburst" over the decks (see Open).
- `SpaceRenderer.oldAirFx` brings the old order back, for before and after pictures.

## Cost

One small draw after the air's pass and four filtered fetches more per effect fragment. It adds no pass over the picture, no readback and no upload. The processor also stops
running the trails' fog probe (one ray it marched each frame). The fog map's program builds with the lightning's at the loading screen (`warm-list.js 'giant-lightning'`), not at
the start.

The fog map's draw alone, timed by the shot tool with a wait of its own (`fogMapMs` in `shots/run.json`), on SwiftShader at 1X:

| the map | ms a frame |
|---|---|
| every ray (107 x 60), the clear air in 12 steps | 20.0 |
| every ray, 6 steps | 16.5 |
| every other ray (54 x 30), 6 steps (kept) | 4.0 |

For scale, the march itself is about 110 ms a frame on SwiftShader (`docs/gpu-giantair-cost/README.md`), so the map adds about 3.5% of the air's work. Every other ray means the
effects' fog follows a cloud's edge at 6 px rather than 3 px at 1X. That is fine for a dimming factor: the hulls keep the over pass's own 3 px rays. SwiftShader's frame times in the air
(140 to 230 ms here) swing between runs by more than the map costs, so they are no measure. The RTX numbers are the owner's run.

## Pictures

`node tools/air-occlusion-shots.mjs [--realgpu] [--out docs/air-occlusion/shots] [--only ...]`: each strip is before (the old order) and after, SwiftShader.

- `shots/space-lasers-strip.png`: 450 km over Gauss 2724 f (inside the air), the survey ship climbing with the Redline Burn lit and its lasers fanned down across the limb. Before,
  every beam stops at the limb. After, they run on over the disk.
- `shots/space-far-strip.png`: 1,500 km up, no air marched (the control): the beams cross the disk in both.
- `shots/air-deep-strip.png`: 15 km up, from the side. Before, no lasers at all (painted out by the air behind them). After, they show and take the haze's tint with distance.
- `shots/air-farship-strip.png`: 71.7 km up, behind the ship. Before, the lasers are gone; after, they show. The courser 5 km ahead is a speck whose nav lights blink, so a
  single frame can't compare it. The ships 30 km off, under the deck and out in space, and the streak beyond the deck are hidden by the haze in both at this view. The owner's
  picture of a crisp far ship was not reproduced exactly here: a real-card run in the great storm with traffic about is the check.
- `shots/space-chase-strip.png`: 450 km, the chase camera nose down (the beams are small behind the ship here).

## The far ships in gravitational cruise (the owner's report, clarified)

*(2027-01-02, later the same day, on SwiftShader; untested on a real card and in play.)*

The owner made the report clearer: deep in Mavis 1102's air (in the great storm, 15 to 72 km), the ships in gravitational cruise out in space, hundreds to thousands of km away, were drawn
inside the cloud decks and over them: a crisp ship with a starburst, and its streak showing through the clouds.

### Reproduced

`tools/air-occlusion-shots.mjs` has four new scenes: `mavis-storm-15`, `mavis-storm-72`, `mavis-gap-15` and `mavis-gap-72`, inside Mavis's air at 15 and 71.7 km, in the great storm and 60 degrees
of longitude off it. Each places ships in gravitational cruise by their direction in the view and their distance:

- out in space over the cloud tops, 1,500 km;
- past the limb, 4,000 km;
- behind the giant, 2,500 km past where the ray leaves its sphere (about 91,000 km);
- far off in the air, 300 km;
- a hull 30 km off.

Each goes in twice: as a ship crossing the system (`o.scShips`, a streak), and as a station's traffic in gravitational cruise (a model with `sc: true`). The model is a point of light past 40 km, a hull
nearer, and its drive's plume. The tool also reads back, for the report only, what the air lets through to each far ship two ways: by the processor's ray the streaks used, and by the card's fog map.

The picture is in `shots-gc/mavis-gap-15-strip.png` and `mavis-storm-15-strip.png` (before). The ship 300 km off in the air is a bright head and tail over the deck at the horizon. On the HIGH preset
its head grows the glare's starburst, the owner's "crisp ship with a starburst". Here is what each way says gets through (`shots-gc/run.json`, HIGH):

| scene | ship | the processor's ray | the card's fog map |
|---|---|---|---|
| great storm, 15 km | 300 km off in the air | 0.82 | 0.15 |
| great storm, 15 km | out in space, 1,500 km | 0.49 | 0.21 |
| great storm, 15 km | the hull 30 km off (its plume) | 0.98 | 0.84 |
| clear gap, 15 km | 300 km off in the air | 0.82 | 0.25 |
| great storm, 72 km | out in space, over the decks | 1.00 | 1.00 |

### Why

A streak, a flash and the star's glare are overlays laid on at the frame's end (`render-post.js gpuTail`). On the card they were dimmed by `A.through`. In the card's air that is `airProbe`: **one ray
the processor marches on its own** through the thing's pixel, with the processor's `GiantAir`. That is not the card's march, and the two differ most in the deep, stormy air. The card's march has finer rays, its own
stage 2 to 5 clouds, the decks' layout at the giant's true scale, and 48-step rays in storms. So the processor's ray let four to six times as much through as the clouds drawn on the screen, and the
streak kept most of its brightness over the decks.

The other ways a far ship in gravitational cruise is drawn were already right:

- the traffic's point of light past 40 km (`render.js model`, `PT.dot`) and a hull nearer go in at their own depth before the air's pass, which fogs them by it;
- their plumes and the flashes' particle discs are fogged by the fog map after the pass (the first half of this note);
- a ship behind the giant is hidden by `occluder` (the giant's sphere: streaks, points of light), by the map (what reaches the floor is 0), and by the depth test.

The lensed streak's pass is only for a black hole's field, and there is none by a giant. The target's brackets and hologram are the HUD.

### What changed (card only; the processor draws what it drew)

- **The streaks, the flashes and the star's glare read the card's fog map** (`render.js overlays`). With a map this frame, each streak and flash carries its distance in its record
  (`gpu-overlays.js`: a streak's float 11, a glow's float 10; the glare the map's last distance), and no processor ray is marched for it. `STREAK_FS` and `GLOW_FS` (`gpu-overlays-glsl.js`) include
  `AIR_FOG` and dim each fragment by what the map lets through to that distance at that pixel. A streak's tail follows the clouds' edges, as the plumes and beams do. `gpu-overlays-draw.js` binds the
  map to the units the effects read it from (`AIR_UNITS`), and `overlays` hands it over in `OverlayList.air`. A streak bent by a lens still falls back to a canvas and takes the processor's
  ray there (`seenLazy`); with no map (out of a giant's air, the processor's air) everything is as it was.
- **The fog map reaches past a grazing ray's whole way through the air**: 14 distances from 30 m to 40,000 km (`gpu-air.js FOG`; it was 12 to 3,000 km). A ray skimming a giant runs through its
  600 km of marched air for up to 2 sqrt(2 R 600 km), which is 26,000 km at Mavis (R about 143,000 km). A ship past the limb at 4,000 km took what the air let through to 3,000 km and showed as a streak
  along the haze line. The step between distances is x2.96 (it was x2.85).
- `SpaceRenderer.oldGcAir` restores the processor's ray, for before and after pictures.

### Cost

Nothing is read back and no pass is added. There are four filtered fetches more per streak or glow fragment (a few hundred fragments a frame), and no processor ray a frame for each far ship
and flash in the air (each was a full `GiantAir` march of one ray). The fog map is 14/12 of its size: 756 x 30 at 1X, about 360 KB. Its draw timed 2.8 ms against 4.0 ms for 12 distances on
SwiftShader, which is within SwiftShader's noise.

### Pictures

`node tools/air-occlusion-shots.mjs --high --out docs/air-occlusion/shots-gc --only mavis-storm-15,mavis-storm-72,mavis-gap-15,mavis-gap-72 [--realgpu]`: the owner's HIGH preset, each strip before
(`oldGcAir`) and after, SwiftShader.

- `shots-gc/mavis-gap-15-strip.png` and `mavis-storm-15-strip.png`: before, the ship 300 km off in the air is a crisp head with the glare's starburst on the deck at the horizon, and the one out in
  space is a bright streak over the storm's clouds overhead. After, the far one is gone into the haze, and the one overhead is dimmed and takes the haze's tint.
- `shots-gc/mavis-storm-72-strip.png` and `mavis-gap-72-strip.png`: over the decks in clear air the ships out in space stay bright, as they should. The one past the limb leaves only a faint tail
  where the map lets light through along the haze line.
- In every scene the ship behind the giant and the traffic's points of light far off are hidden or fogged in both.

## Open

- The owner's run on the RTX (the command is in `docs/TODO.md`, "Checks on the owner's real card"), above all the great storm with traffic about, and a ship in gravitational cruise
  crossing the decks. The far ships' scenes: `node tools/air-occlusion-shots.mjs --realgpu --high --out docs/air-occlusion/rtx-gc --only mavis-storm-15,mavis-storm-72,mavis-gap-15,mavis-gap-72`.
- The explosions' glows, sparks and segments (`boomRecords`) still take the processor's ray in a giant's air. They are near things, where the two airs agree better, and their records have no spare
  float. They move to the map if a far explosion in the storm shows too bright.
- The processor's own streaks (its frame, not the card's) keep the processor's ray: it is the processor's own air there, so the two agree.
- Lamp halos still test against the depth the pass leaves. Where a ray is too thick to see through, that depth is the cloud's half-way point, so a lamp beyond it is hidden by the
  occlusion test as well as the fog. This is intended, but it is the one place the fog map and the depth disagree at a cloud's soft edge.
