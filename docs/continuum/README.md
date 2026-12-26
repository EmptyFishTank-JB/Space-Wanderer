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
   there (phase `'waiting'`, the HUD says CHARTING) until it is. The ship's attitude is the one it went in with, buffeted and drifted
   by the trip's turbulence (below); there is no turn near the end (the owner, 2026-12-23).
4. **The switch** (`planArrival`, then `commitArrival`): the plan is built from the staged destination with nothing changed (a
   failure leaves the source as it was), then applied in one step: the ship placed (six radii and 200,000 km from the star on the side
   it came from for a star like the Sun; a giant closer in radii, Betelgeuse 1.7, and a hot star farther out, by its heat: `arrival.js`,
   "Giant stars" below; at 30% throttle, its attitude carried through unchanged in the galaxy's frame), the scene, sky, system id and system-local state
   replaced together, the jump and the staging cleared, the career's jump and visit counted once, a Beetle still parked in the system
   left behind lost (`rover-parked.js loseRover`). A second call, or a stale plan, does nothing (the jump's token).
5. **The arrival**: the stars have snapped to their exact places as the trip ended; the new system's worlds and its star's disc fade in
   under them over 1.6 s (`CONTINUUM.arriveS`), the trip's glow of the star crossing over with its disc, then the save writes the arrived
   state.

**Saves.** A save during the trip writes the pre-jump state, the same object however far in (deterministic); after the switch it
writes the arrived one. The career keeps the pre-jump tank too (`fuelForSave`). An old save from before Continuum, taken in the
tunnel (`mode 'hyper'`), resumes the trip from where it was.

**Interruption and abort.** A long frame (a tab coming back) moves the trip 0.1 s at most. A preparation that throws is started again,
three times, then marked failed (the HUD offers the abort; comms say why). J (the jump key, or the Y combination on the pad) aborts
before the midpoint, any time while waiting, or once failed: the ship drops back where it went in, the system fades back in, the
fuel stays spent. Past the midpoint the jump is committed.

## Turbulence, no turn, the stretch (the owner, 2026-12-23)

The owner: "for the live system jumps, add some jitter and turbulence to the camera view. When the ship lands in the new system, let's
have it land with the star where the actual position it would be with the jitter and turbulence. If the star ends up on the lower left by
the end of the flight, that's where it should be on screen. The stars and planets that are in view when jumping should stretch passed the
screen as the jump commences instead of fading out. Stars that appear when landing in the new system should also stretch into and snap
into place as the ship lands in the new system. Additionally, the rotating of the camera/ship when landing should be removed."

- **Turbulence** (`continuum.js turbulence`, `TURB`): the ship's own attitude moves, so both the cockpit's view and the chase camera's
  move with it (not a shake of the picture). Three layers of smooth seeded noise (quintic value noise, no white jitter), all a pure
  function of the trip's time and progress and the jump's seed (`turbSeedOf`: the galaxy's seed, the two systems, the tank it went in
  with), so the frame rate changes nothing and the same jump from the same save is the same trip:
  - *drift*: the nose wanders off the line it went in on and settles 3 to 9 degrees off it in a seeded direction, rolled 3 to 10 degrees,
    with 2.5 degrees of wander on the way (4 of roll); it moves as the trip's distance does (smootherstep), so it starts and ends at rest;
  - *buffeting*: 0.9 degrees of pitch and yaw and 1.4 of roll at full speed, four octaves (0.31 to 5.3 Hz), scaled by the trip's speed:
    nothing at either end, strongest in the middle;
  - *shake*: the chase camera's place moves by up to 2% of its distance to the ship (0.9 to 7.1 Hz, the same envelope), so the ship
    jostles in the frame (`jumpShakeCam`, one line in `pilot.js spaceView`). The cockpit's camera isn't moved.
- **No turn on arrival.** The near-end turn (`CONTINUUM.turnFrom`) is gone. The trip ends with the buffeting over and the drift settled;
  the switch carries that attitude into the new system's frame unchanged, so the star is on the screen wherever the drift left it (below
  and left of the nose, say, and behind the cockpit's dash if it's low enough; the HUD's target marker shows it). The ship arrives at 30%
  throttle (`ARRIVE_THROTTLE`: the owner, 2026-12-24, as before the follow-up; the follow-up had it at 0). Gravitational cruise works from there as anywhere.
  The developer's direct switch (pilot's `arrive` with no plan: `?system=` and the dev tools, no trip flown or shown) is the placement
  whole instead (`commitArrival`'s `o.placed`: `arrivalPlacement`'s attitude, turned in, and its 0.3 throttle), as before this follow-up:
  there's no trip's attitude to carry, and the golden run's start relies on that throttle (2026-12-24, `tests/continuum-direct-arrival.test.mjs`).
- **The stretch** (`gpu-jump.js STRETCH`, `stretchOf`, `streakEnds`; card-only). Radial streaks from the point the trip heads for (the
  star ahead on the screen). A thing r pixels from it is drawn from r(1 + sIn) + push sIn to r(1 + sOut) + push sOut.
  - *Departure:* the trip's pass draws the sky's stars and band from the first frame (the live sky's own stars and band are left out of
    the picture, `gpu-sky.js fixedK`), so at the first moment they are exactly the raster's. The stars then stretch out over 2.2 s,
    faster and faster, to streaks from 1.8 r to 7 r, most of them past the frame's edge, and stay so through the trip (their places still
    the real ones, moving with the parallax). The live picture beyond the cockpit (the worlds, the star's disc, the nebulae and the
    constellation lines) is smeared out radially over the departure's 1.3 s (`MIX_FS smear`: the brightest of what the stretch carries to
    each pixel, fading toward the streak's tail) until even its middle is past the edge. A world's disc streaks out along its line from the
    point ahead. The orbit lines aren't drawn in a jump (they smeared into walls).
  - *Arrival:* over the trip's last 14% the streaks shrink back in, the heads first, faster and faster, and snap onto the stars' exact
    places as the trip ends, which are the new system's sky's (the existing no-cut check). After the switch the new system's worlds fade
    in under them. Smearing those in from the edges too was tried and dropped: the new star six radii off has a corona over half the
    picture, and the smear washed the whole picture with it.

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
- **The departure and the arrival:** the stretch above (the system left smeared out over 1.3 s, its star's glare fading with it; the new
  system's worlds fading in over 1.6 s under the snapped stars).

The processor's renderer keeps the old tunnel (the owner's rule: no new work on the processor path).

## Shots (SwiftShader, 1X)

Taken with `node tools/continuum-shots.mjs` (`--realgpu` for the owner's card). Each strip is six frames at 6%, 13%, 40%, 70% and
95% of the trip and 0.25 s after the switch; `*-after.png` is the new system once the arrival is done.

- The departure and the arrival as frame sequences, from the cockpit, leaving from near Jupiter (so a world is in view):
  `seq-departure.png` (0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.3, 1.7 and 2.2 s into the trip) and `seq-arrival.png` (86%, 92%, 96% and 98.5% of
  the trip, then 0, 0.12, 0.25, 0.45 and 0.8 s after the switch); frames `seq-1.png` to `seq-18.png`.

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
  `noCutArrival`. In the follow-up's run of 2026-12-24: departure, 100% of the card's star pixels within 48 levels of the raster's and
  100% the other way (the live sky's stars and band are now the trip pass's from the first frame, and the orbit lines aren't drawn in a
  jump); arrival, away from the new star (beyond 35% of the picture's width from wherever the drift left it: its corona crosses over
  with the trip's glow by design), 100% both ways. (The first build's numbers: 99.7% and 95% at the departure, 100% at the arrival on
  the half of the sky away from the star.)
- **Where the star lands** (`shots.json`, each run's `starAfter`: from the ship's nose, at 1X): Sol to Alpha Centauri from the cockpit
  (167.9, 81.0), 3.1 degrees off the nose; from the chase view (169.5, 97.3), 3.1 degrees; to the generated system (176.9, 97.9), 4.8;
  the sequence from Jupiter (125.7, 90.6), 8.8 degrees, left of the nose. The drift's seed takes in the tank the jump begins with, so
  the same jump taken at another moment of a session lands elsewhere (an earlier run of the same cockpit jump: (149.4, 134.1), 11.6
  degrees off, low and behind the dash).
- **Frame times** are SwiftShader's (a software card on a loaded 4-core container, other agents' tests and browsers sharing it), the
  median of the requestAnimationFrame gaps over 2.5 s, so quantized to 16.7 ms. The follow-up's run: Sol to Alpha Centauri from the
  cockpit 67 ms deep in the trip against 83 ms in normal flight after it; from the chase view 50 against 50; to the generated system
  67 against 50. The first build's run gave 50/50, 67/83 and 117/100. The departure's smear is up to 48 texel reads a pixel for 1.3 s;
  the stretched stars are the same ~1,000 quads, longer. On the owner's RTX: not measured yet (`--realgpu`).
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

- The turbulence's and the stretch's numbers (`TURB`, `STRETCH`) are Claude's first choice, judged on SwiftShader frames only: for the
  owner to judge on the card.
- A star that ends low is behind the cockpit's dash on arrival (the dash's top is about 4 degrees under the nose). That is where the
  drift left it, as asked; the HUD marks it.
- The smear of the live picture takes the brightest of up to 48 samples a pixel along its line: a small world can come out dashed early
  in the departure, and a large one as a hard-edged band.

- No new audio: the existing two cues (`jump` going in, `arrive` coming out) play as before.
- Your ship's lighting in the chase view changes at the switch: in the trip's middle there is no star in the scene (the renderer's
  default light), after it the new star lights it from where it is (in the shots, from behind: a dark hull).
- A destination's first frame after the switch can still build things the renderer makes on first sight (a corona's tables, ring
  textures): not measured on the card.
- The constellation lines and the nebulae are the raster's: they smear out with the system left and fade in with the new one rather
  than moving with the stars.
- The gravity drive to near systems (the TODO's second Continuum item): built 2026-12-26, `docs/continuum/gravity-cross.md`.

## Giant stars (the owner, 2026-12-26)

The catalog's giants have their published size (Betelgeuse 764 R☉, Rigel 78.9 R☉ ...: `src/space/milkyway.js` `star`, `system.js realStar`),
and a jump's arrival distance goes by the star's size and its heat (`src/flight/arrival.js`, ARRIVE): six radii and 200,000 km up to two of
the Sun's radii as before, closer in radii for a giant (Betelgeuse and Antares 1.7 radii, their discs as wide as the view), and never where
the star would heat a ship flying straight in at 30% within 15 seconds; the star's heat itself by its surface temperature (`craft.js
starHeatIn`: σT⁴ (R/d)², the Sun's unchanged). The card draws a cool giant's convection cells and a red supergiant's envelope
(`src/flight/giantstar.js`). The rule, the numbers and what was chosen: docs/DECISIONS.md (2026-12-26). Shots, before and after, from the
bridge and the chase view: `docs/continuum/giants/` (`node tools/giant-arrival-shots.mjs [--root <main checkout> --tag before] [--realgpu]`),
their numbers in `before.json` and `after.json`.
