# Flying inside gas giants: gusts, the great storm, auroras (2026-12-28)

Three things for flying in a giant (Mavis 1102 first; every generated giant gets them too). The gusts are the flight's (processor). The great storm is weather, so the processor's face and the card's face both draw it, from the same field. The auroras are drawn on the card only. Built and measured on SwiftShader. **Not tried on a real card.**

## 1. Gusts and turbulence (`src/flight/giant-gusts.js`, `craft.js gustStep`)

The owner said: "It feels like there's only turbulence when traveling. When no thrust is being applied, the ship is calm as if no wind is there at all." There were two causes:

- `buffetOf` scales mostly with dynamic pressure, which is the airspeed against the wind. A ship drifting with the wind has almost none, so it barely shook. The buffet also only turned the ship and never pushed it.
- With flight assist on, the thrusters drive the velocity straight to the throttle's goal every step (up to 30 m/s² of authority). Anything the air did to the velocity was undone on the next step, the mean wind included.

What it does now:

- **`gustAt(body, p, mt, air?)`** is pure, built on `atmosphere.js turbulenceAt` (so the great storm counts too), and returns `{ gust, gustMS, intensity, couple, turb, storm, depthK, windMS, airK }`. `gust` is the turbulent part of the wind as a body-fixed vector in km/s. It is five smooth sinusoids per axis, from 0.11 Hz (a shove of several seconds) to 3.7 Hz (rumble). Their phases come from the world's seed, and their pattern moves with the place, so flying through it brings the gusts faster. `intensity` (0..1) comes from the shear, the storms, the wind speed and the depth (`depthK`: 0 at 0.1 bar, 1 at 100 bar). It is zero out of the air. The gust's size is `intensity * (6 + 30 * intensity)` m/s, up to 36 m/s in the great storm's eyewall. `couple` (1/s) is how hard a gust drags a craft at rest, by density (0.4/s in Mavis 1102's 1-bar air). `couplingAt(density, airspeed)` gives it at speed, up to 3 times harder.
- **`craft.js gustStep`** runs in `airStep` after the drag and leaves the hull pressure code alone. Each step:
  - **Flight assist off:** the gust's acceleration (`gust * coupling`) goes into the velocity and stays until drag or the stick takes it out.
  - **Flight assist on:** the push is kept apart in `c.gv` (km/s), moves the ship, and is caught by the thrusters over `GUST_CATCH_S` (1.2 s). So even a ship "holding still" lurches and is brought back.
  - Small turns about all three axes by the intensity, at rest as much as at speed. The speed-based buffet stays on top of all this.
  - `c.shake` up to 0.55 times the intensity (the existing pixel jitter and the haptics).
  - `c.gust = { k, ms }` for the camera.
- **Camera:** `gustShakeCam(cam, k, t)` turns the view by a smooth lurch and a chop, up to about 0.9° and 0.25°. `src/ui/pilot/view.js spaceView` applies it while `c.gust` is set (one line).
- **Measured** (`tests/giant-gusts.test.mjs`): Mavis 1102, ten seconds coasting with the wind, no stick, throttle 0:

| where | intensity | gust (m/s) | pushed off the wind's path, assist off | the same, assist on | turned | shake |
|---|---|---|---|---|---|---|
| calm cloud tops, 10 km up | 0.26 | 3.2 | 9.5 m | 2.7 m | 3.7° | 0.14 |
| a jet's edge at the deck | 0.75 | 15.7 | 79 m | 30 m | 12° | 0.41 |
| 40 km under the deck | 0.29 | 6.9 | 14 m | 4 m | 4.0° | 0.16 |
| the great storm's eyewall | 1.00 | 29 | 174 m | 81 m | 20° | 0.60 |

**For the Redline Burn:** read `gustAt(body, c.p, scene.mt, c.airSample?)`. `gust` is what the air is doing to the ship right now, and `intensity` is how rough it is (it overwhelms the autopilot near 1). `c.gust.k` is the value the craft last felt. No hull or pressure stress was added here. That stays with the Redline Burn work (`airStep`'s pressure code is unchanged).

**For the fauna (later, not done here):** `src/flight/fauna.js` sways a group by `swayOf(turb, storm, ...)`, its own sinusoids from the air where the group was met. It could read `gustAt(body, p, mt, air)` at the group's place instead: `gust` (km/s, body-fixed) added to its drift times a coupling (a light creature's `couple` would be several times a ship's), so a creature beside the ship lurches with the same shove the ship does, and the great storm's eyewall throws them about too. The air sample `fauna.js` already takes (`sampleAir`) can be passed as `air` so it costs one call more.

## 2. The great storm (`src/flight/greatstorm.js`)

Mavis 1102 and every generated giant have one giant cyclone, made from a seed. The real giants (Jupiter, Saturn, Uranus, Neptune) keep only their own storms. It is not a copy of the red spot: the red spot is an anticyclone, oval, with no eye. This storm is a round cyclone (aspect 1.12) that turns its hemisphere's cyclonic way. Its eye is clear and deep and you can see down into it. The eyewall towers round it, and it is where the winds are fastest (190 to 260 m/s). Two or three spiral bands feed it from far out. They are logarithmic spirals that trail outward against the turn: `cos(arms·θ + sgn·pitch·ln r) = 1`, pitch 4.2 to 5.8. The bands are a standing pattern, like a real cyclone's: the clouds stream through them, they don't turn.

- **Where:** generated giants get it from `strHash(seed:id:great)`: latitude ±(0.3 to 0.58) rad, kept clear of the weather's own storm, width 0.10 to 0.15 rad, eye 0.10 to 0.14 widths, wall at 1.75 eyes. Mavis 1102 has `great: 'seed'` in its look's weather, made from its own id and kept within `greatLat` (between its two dark southern belts, −0.5 to −0.38 rad). It is the same in every galaxy, like the rest of Mavis's authored look, which is unchanged elsewhere.
- **Weather** (`atmosphere.js`):
  - `sampleAir` adds the storm's winds: the turning wind, a fifth of it spiraling in past the wall, rising 22 m/s in the wall and sinking in the eye.
  - The storm's `storm` and `clouds` are high in the wall and the bands, which feeds the lightning odds (`render.js storm`) and `buffetOf`.
  - `turbulenceAt` and `windShear` count its turbulence. `windShear` also gives `geye` and `garm`.
  - `greatOf(W)` returns the storm.
- **Air** (`haze.js propsAt`): the eyewall and the bands count as a storm's wall, so they get towers and anvils, and the lanes between the bands are clearer. The eye (`geye`) is opened down to the lower deck, its floor sunk.
- **Face** (`giantflow.js`, and `gpu-giant-glsl.js` function for function): the field gets one more vortex (`v.great`). It bends the bands round it, its billows turn with it, and the ovals keep clear of it. `vortexAt`'s great branch (`greatFace`) gives:
  - a dark eye;
  - a pale eyewall ring;
  - the band crests sharp (`band⁴`) and paler than a storm's wall (+0.3);
  - the lanes between the bands and the moat round the wall darker;
  - its relief: the wall raised round the eye's own radius.

  The card's block carries the storm's radii, arms and pitch (`HEAD.GREAT`) and a flag per vortex. The cloud map the air reads (`gpu-cloudmap.js`) gets it from the same block.
- **Lightning:** the orbit's flash cells (`stormFlashes`) put four of their ten slots in the eyewall or on a band crest, more often than the storm's. Inside, the storm's `storm` value raises the strike odds.

## 3. Polar auroras (`src/flight/aurora.js`, card only)

Each giant has a magnetic axis a little off its spin axis:

- Mavis 1102: 7.5°.
- The real giants: their own values (Jupiter 9.6°, Saturn 0.1°, Uranus 59°, Neptune 47°).
- Generated giants: 2 to 12°, or 20 to 55° for an ice giant.

Round each magnetic pole there is an auroral oval at 12 to 20° colatitude, about 1° wide. Its arcs wander, it has bright patches, its rays drift, and a faint glow lies over the cap inside it. The air is hydrogen, so the colors are the Balmer lines': pink-red at the foot, violet at the top. Ice giants get violet-blue. None are green like Earth's oxygen aurora.

- **From orbit** (`GIANT_FS`): on the ball, the night side, washed out by day, brighter where the view slants through it. Over the limb, the curtains' shell (h0 ± 2 hw, 450 to 1,000 km up) glows edge-on.
- **From inside the upper air** (`OVER_FS`, the air's pass over the frame): in the sky only, where nothing is drawn. The way through the shell is marched in 16 steps (jittered per pixel). Each step's curtain is lit by height, with a sharp lower border and a long fading top (`curtainProfile`), and the curtains' fine rays (`fine` 1) show from below. The light is held under white with its hue kept, then laid behind the air like the stars. `auroraSeen` culls it on the processor: where no curtain can be in sight, the pass is handed none and pays nothing.
- `auroraField(A, b, t, fine)` is the processor's copy of the shaders' `auroraAt`, for the tests and the tools. `AURORA_GLSL` is the one GLSL function, used by both shaders.

## Pictures

In `docs/giant-polish/`, 3x nearest from the card's 320 x 180 frame on SwiftShader. `before-*` is main 1fd6eef1, `after-*` is this work.

- Generated with `node tools/giant-stages-shots.mjs <views> --out docs/giant-polish --tag after` (`--realgpu` for the machine's own card). The before pictures are the same tool run in a worktree of main, with this tree's dev page and the two new modules copied in so the cameras are the same (the cameras only use the new modules to know where the storm would be).
- **New views** in `dev/giant-shots.js`:
  - `greatorbit`: over the great storm from 1.45 radii.
  - `great2500`: the approach.
  - `great200`: the eyewall ahead, 200 km up.
  - `greateye`: in the eye, 12 km up.
  - `greatwall`: in the wall, 3 km up.
  - `aurorbit`: the night side's pole from 1.5 radii.
  - `aurlimb`: the curtains over the limb.
  - `aurin`: under the oval at night, 90 km up, looking up toward the pole.
- For the great storm views, the dev page turns the world for the shot so the storm is in afternoon light (it is on the night side at the stage's time).

## Cost (SwiftShader, not a card: the times say how the work is spread, not a card's ms)

`node tools/giant-air-cost.mjs --base <worktree of main 1fd6eef1> --reps 5`. The two trees take turns view by view on a loaded 4-core machine, which shares its memory with other agents. Times are in ms, the median of 5 frames.

**The twelve standard views** (none has the great storm or an aurora in sight): every picture is the same as main's (mean change under 0.6 of a level, worst 1, no pixel over 8). The costs are main's within the machine's noise:

| | frame | march | over |
|---|---|---|---|
| main, mean of 12 | 165.8 | 123.8 | 4.4 |
| this, mean of 12 | 160.0 | 117.5 | 4.2 |

0 syncs and 0 readbacks in every view. The great storm adds no work to the march (it only changes the settings the march reads). The auroras are culled on the processor (`auroraSeen`), so the over pass pays nothing where none can be seen. A first run without the cull had the over pass at 9.7 ms against 3.6 in every view; that is why the cull exists.

**The new views** (the base tree is the same camera with nothing there):

| view | frame main / this | march main / this | over main / this |
|---|---|---|---|
| mavis great200 | 127.7 / 134.5 | 93.6 / 99.2 | 5.6 / 4.6 |
| mavis greateye | 170.4 / 152.6 | 148.6 / 129.4 | 2.6 / 2.8 |
| mavis greatwall | 157.2 / 165.2 | 138.9 / 145.1 | 4.0 / 6.5 |
| gen great200 | 99.6 / 109.1 | 78.4 / 86.4 | 4.7 / 3.4 |
| gen greatwall | 97.0 / 97.6 | 73.9 / 77.5 | 4.8 / 6.3 |
| mavis aurin (12 steps) | 44.8 / 82.2 | 20.3 / 18.8 | 2.4 / 38.4 |
| gen aurin (12 steps) | 61.8 / 98.9 | 39.4 / 34.5 | 4.4 / 41.9 |

- **The great storm** costs what the existing storm's towers cost: the march takes its 49 layers where a grid point has a tower, as in the white spot, against 41 elsewhere. That is up to about 8% more march in the eyewall.
- **The auroras in the sky** are the one real cost: up to 40 ms of SwiftShader's over pass with the whole sky under the oval. That is 12 steps per sky pixel, each step a handful of hashed noises. It only applies near a pole on the night side, inside the air. A card does this kind of arithmetic a hundred times or more faster than SwiftShader, so it should be a fraction of a millisecond, but **only the owner's card can say**. If it is too dear there, the lever is a half-size aurora pass upsampled, or 8 steps.
- **The processor's side:** `setup` (`haze.js prepare`) is 0.8 to 1.7 ms in both trees; the great storm's two calls per grid point are cheap.

## On the owner's card

```
git worktree add ../sw-before 1fd6eef1
cp docs/giant-polish/giant-shots-base.js ../sw-before/dev/giant-shots.js && cp src/flight/greatstorm.js src/flight/aurora.js ../sw-before/src/flight/
```

`giant-shots-base.js` is this tree's dev page with a `greatOf` shim, so main's tree can take the same cameras. It is what the before pictures were taken with. Then run:

```
node tools/giant-air-cost.mjs --realgpu --base ../sw-before --reps 9
node tools/giant-air-cost.mjs --realgpu --base ../sw-before --reps 9 mavis:great200 mavis:greateye mavis:greatwall mavis:aurin gen:great200 gen:greatwall gen:aurin
node tools/giant-stages-shots.mjs --realgpu great aur --out docs/giant-polish/rtx --tag rtx
```

The first run checks that the standard views did not move. The second gives the new views by the card's timer, the over pass's aurora cost most of all. The third gives the look at 1X on the card.

## Not done, rough

- The great storm's bands from inside the air are as fine as the air's settings grid (209 points over the view). From 200 km up, the eyewall is a wall of towers ahead, but the individual bands are broad.
- The processor's face draws the great storm (shared field), but not the auroras (card only, by the owner's rule).
- Aurora curtains seen from inside are soft at 1X. Their arcs are about 1° wide, which is 2,500 km on Mavis 1102: the oval is to scale, the arcs are not thinner.
- Gust strength and the camera shake are numbers to tune in play. The flight assist's 1.2 s catch, in particular, is a feel number.
- No thunder for the great storm's own flashes beyond the existing storm's.
