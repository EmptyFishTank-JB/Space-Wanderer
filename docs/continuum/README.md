# Continuum: the jump between star systems

The owner's direction (2026-12-21): no loading screen, and the jump is a live trip from the cockpit. Built 2026-12-23 by Claude on
Codex's state contract (`claude_review/Space-Wanderer_Codex_Continuum-Travel-State-Contract_2026-12-21.md`), adopted in
`docs/DECISIONS.md`.

## How a jump goes now

1. **The charge** (6 s, `craft.js`, as before). While the drive charges, the trip's sky starts building: the system you're leaving
   has its half of it made a slice a frame (`pilot.js chargeWarm`, `gpu-jump.js jumpFieldJob`).
2. **Into the tunnel.** `craft.js` spends the fuel and sets the ship to `'hyper'`; on that step the pilot packs the **pre-jump save**
   (the ship where it went in, its fuel as it was, the jump target still set) and begins the trip (`continuum.js beginJump`).
3. **The trip** (10 s at least, `CONTINUUM.tunnelS`). Each frame `jumpTick` runs the destination's preparation for 1.5 ms
   (`CONTINUUM.budgetMs`, as world-prep's): `getSystem`, `systemScene`, the destination's sky as a job (`render/sky.js skyJob`:
   the 90 ly neighborhood cube by cube, the band's map and points by slices), the arrival plan; then the destination's worlds
   (`world-prep.js prepTick` on the staged scene) with what's left. The live system's own `prepTick` is off during the trip (the
   budget is the destination's). The trip's progress `u` moves by the simulated step only (clamped to 0.1 s a frame); the camera
   covers `k = smootherstep(u)` of the way, leaving and arriving at rest. If the destination isn't ready by `u = 0.9`, the trip holds
   there (phase `'waiting'`, the HUD says CHARTING) until it is. Near the end the ship turns to the attitude it will arrive in, so
   the switch moves nothing on the screen.
4. **The switch** (`planArrival`, then `commitArrival`): the plan is built from the staged destination with nothing changed (a
   failure leaves the source as it was), then applied in one step: the ship placed, the scene, sky, system id and system-local state
   replaced together, the jump and the staging cleared, the career's jump and visit counted once, a Beetle still parked in the system
   left behind lost (`rover-parked.js loseRover`). A second call, or a stale plan, does nothing (the jump's token).
5. **The arrival**: the new system fades in over 1.6 s (`CONTINUUM.arriveS`) at its real place, the trip's sky fading out under it
   (the two are the same stars in the same places at that moment), then the save writes the arrived state.

**Saves.** A save during the trip writes the pre-jump state, the same object however far in (deterministic); after the switch it
writes the arrived one. The career keeps the pre-jump tank too (`fuelForSave`). An old save from before Continuum, taken in the
tunnel (`mode 'hyper'`), resumes the trip from where it was.

**Interruption and abort.** A long frame (a tab coming back) moves the trip 0.1 s at most. A preparation that throws is started again,
three times, then marked failed (the HUD offers the abort; comms say why). J (the jump key, or the Y combination on the pad) aborts
before the midpoint, any time while waiting, or once failed: the ship drops back where it went in, the system fades back in, the
fuel stays spent. Past the midpoint the jump is committed.

## What you see (card-only)

`src/flight/gpu-jump.js` (pure), `gpu-jump-glsl.js`, `gpu-jump-draw.js`: one pass of the shared GPU frame, under the cab, the frame's
depth read so the cockpit and your own ship (nearer than 400 m) are left alone, nothing read back.

- **The real stars.** Every star of the sky left and the sky ahead (`render/sky.js`: the catalog's real stars at their real places and
  absolute magnitudes, the generated galaxy's within 90 ly) goes up once (32 bytes a star) with its place in light-years from the
  source star. The card works out each star's direction and magnitude from the camera's place on the line between the two systems:
  parallax by true distance, brightness by true distance. Each is drawn in the raster's own pattern (the pixel, the cross at
  magnitude 1.2, the halo; `render.js drawSky`) and with a streak back to where it was 0.14 s of trip earlier. The sky's magnitude
  limit (6.2) is the raster's hard cut at both ends and a soft edge in between, so stars crossing it fade.
- **The two stars of the trip.** The star left and the star ahead come within light-minutes of the camera at the ends, past a float's
  reach, so their directions and magnitudes are worked out in doubles each frame and sent as uniforms. At the start the camera is at
  the ship's real place in the system left, at the end at its drop-out point, so each is exactly where the scene draws its disc. The
  star ahead brightens all the way in, in its class's color, with a glow past any sky's brightest.
- **The band and the faint field:** both skies' points (no parallax at that range), the one left fading as the one ahead comes in.
- **The streaks streaming past:** 520 light streaks in a tube round the trip's line, as many and as long as the trip is fast, tinted
  by the star ahead; none at rest, so none at either end. A soft glow of the star ahead's color at the point the trip heads for.
- **The fades:** the system left fades out over 1.3 s as the trip starts (its star's glare with it), the new one in over 1.6 s.

The processor's renderer keeps the old tunnel (the owner's rule: no new work on the processor path).

## Shots (SwiftShader, 1X)

Taken with `node tools/continuum-shots.mjs` (`--realgpu` for the owner's card). Each strip is six frames at 4%, 14%, 40%, 70% and
93% of the trip and 0.8 s into the arrival fade; `*-after.png` is the new system once the fade is done.

- Sol to Alpha Centauri, from the cockpit: `sol-to-alpha-centauri-strip.png` (frames `sol-to-alpha-centauri-1.png` to `-6.png`).
- The same from the chase view: `sol-to-alpha-centauri-chase-strip.png`.
- Sol to a generated system (the nearest star to Sol not in the catalog, an M dwarf): `sol-to-generated-strip.png`.
- The no-cut check: `nocut-departure.png` and `nocut-arrival.png`, the same moment with the raster's sky alone (above) and the
  card's alone (below).

## Measurements

See `shots.json` for every frame's state and numbers.

- **The sky-motion check** (`tests/continuum.test.mjs skyMotion`, the card's math in doubles against the direction from the
  interpolated place and against `render/sky.js` at the ends), Sol to Alpha Centauri:

  | star | k | distance | magnitude | direction (galaxy frame) | error vs expected | vs the sky's own |
  |---|---|---|---|---|---|---|
  | Sirius | 0 | 8.600 ly | -1.460 (sky -1.460) | -0.67090, -0.72527, -0.15454 | 1.2e-6° | 8.4e-4° (Sol's ecliptic frame) |
  | Sirius | 0.5 | 8.815 ly | -1.407 | -0.83207, -0.53461, -0.14784 | 0 | n/a |
  | Sirius | 1 | 9.538 ly | -1.235 (sky -1.235) | -0.93296, -0.33415, -0.13391 | 8.5e-7° | 0 |
  | Procyon | 0 | 11.460 ly | 0.340 (sky 0.340) | -0.81055, -0.54061, 0.22527 | 0 | 9.6e-4° |
  | Procyon | 0.5 | 12.100 ly | 0.458 | -0.89698, -0.38598, 0.21550 | 1.7e-6° | n/a |
  | Procyon | 1 | 13.078 ly | 0.627 (sky 0.627) | -0.94953, -0.24051, 0.20136 | 0 | 0 |

  Sirius moves 14.3° over the first half and 12.9° over the second (27.3° in all); Procyon 10.2° and 8.9° (19.1°). Betelgeuse, far
  off, moves under 1°. The 8e-4° against Sol's sky is Sol's ecliptic matrix being orthonormal to a few arcseconds: a 250th of a pixel.
- **No cut** (SwiftShader, the card's own pictures compared in the top 40% of the frame): see `shots.json`, `noCutDeparture` and
  `noCutArrival`. In the final run of 2026-12-23: departure, 99.7% of the card's star pixels within 48 levels of the raster's (95% the other
  way: the raster also has the orbit lines and nebulae, which are the live scene's and fade with it); arrival, on the half of the sky
  away from the new star, 100% both ways.
- **Frame times** are SwiftShader's (a software card on a loaded 4-core container), the median of the requestAnimationFrame gaps over
  2.5 s, so quantized to 16.7 ms. The final run: Sol to Alpha Centauri from the cockpit 50 ms deep in the trip against 50 ms in
  normal flight after it; from the chase view 67 against 83 ms; to the generated system 117 against 100 ms. Earlier runs gave 33 to
  83 ms in the trip: it varies run to run with the machine's load (other agents' tests share its four cores). Turning the band (30,000 points) into GL points, one vertex each, and drawing only the sky that shows cut the
  trip's frame from 117 ms to 33 ms here. On the owner's RTX the pass is ~33,000 points and ~1,600 small quads: not measured yet
  (`--realgpu`).
- **The preparation's budget** in the browser (SwiftShader, Sol to Sirius): the median frame's preparation 1.5 ms, the 95th
  percentile 8 ms, the worst 21 ms, a single slice at the step from the scene to the sky (a garbage collection or the JIT, by its
  look: the work there is a few microseconds in Node). In Node, a slow fake preparation (400 steps of 0.3 ms on a hand-moved clock)
  never takes more than the budget plus one step (`tests/continuum.test.mjs`).

## Decisions for the owner (defaults built in)

- **The trip's length:** 10 s after the 6 s charge, the same for every distance. A trip by distance (say 6 s plus 1 s a light-year,
  up to 20 s) is one line (`CONTINUUM.tunnelS` per jump).
- **The abort:** allowed before the midpoint, any time while waiting for the destination, or once its preparation failed.
- **The abort's cost:** the fuel is spent (`CONTINUUM.refundOnAbort: false`).
- **A slow destination:** the tunnel holds with no time limit; no automatic abort.
- **The streaks:** 520 at full speed, tinted by the star ahead. Fewer, or none (only the real stars moving), if the owner wants it
  quieter.

## Rough or left

- No new audio: the existing two cues (`jump` going in, `arrive` coming out) play as before.
- Your ship's lighting in the chase view changes at the switch: in the trip's middle there is no star in the scene (the renderer's
  default light), after it the new star lights it from where it is (in the shots, from behind: a dark hull).
- A destination's first frame after the switch can still build things the renderer makes on first sight (a corona's tables, ring
  textures): not measured on the card.
- The constellation lines and the nebulae are the raster's: they fade out with the system left and in with the new one rather than
  moving.
- The gravity drive to near systems (the TODO's second Continuum item) is not started.
