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
  from 30 m to 3,000 km, for what the air before that point lets through (rgb) and scatters in. It takes the march's own steps (`alongRay`, the records the pass reads) and the clear
  air's aerial perspective (`apWay`, in 6 steps where the pass takes 12), combined as the pass combines them for a hull in the air, and fades with the painted sphere high up (`U_FADE`). It is two RGBA16F textures of
  (every other ray across x 12) x (every other ray down): 648 x 30 at 1X, about 300 KB. Nothing is read back.
- **The discs, lines and trails read it** (`gpu-fx-glsl.js AIR_FOG`). It is read between the four nearest rays (filtered) and the two nearest distances, by each fragment's own
  distance:
  - a disc's or an added line's light (a plume, a halo, a tracer, the boost's glow ribbon) is dimmed by what gets through. The air it scatters in is already in the frame behind it;
  - a mixed-in line (a beam) and the trails' smoke cover what is behind them, so they also get back the air's light before them.
  
  Without a map (out of a giant's air, the processor's air) the shaders are as they were, and the ribbons keep their single reach and color.
- **The streaks are seen through the air** (`render.js overlays`). Each one gets `A.through` toward its head (the same ray the star's glare and the flashes use), carried in the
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

## Open

- The owner's run on the RTX (the command is in `docs/TODO.md`, "Checks on the owner's real card"), above all the great storm with traffic about, and a ship in gravitational cruise
  crossing the decks.
- Lamp halos still test against the depth the pass leaves. Where a ray is too thick to see through, that depth is the cloud's half-way point, so a lamp beyond it is hidden by the
  occlusion test as well as the fog. This is intended, but it is the one place the fog map and the depth disagree at a cloud's soft edge.
