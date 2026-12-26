# Continuum: the gravity cross to a near neighbor

The owner's TODO item (2026-12-21, "Continuum travel"): "*Gravity drive between near systems:* the in-system drive can carry the ship across
to a close enough neighbor, with the target system loading in as you near it. Choose the range limit so a trip stays under a few minutes."
Built 2026-12-26 by Claude on the jump's state contract and its sky on the card (`docs/continuum/README.md`). The code is
`src/flight/gravity-cross.js` (pure), with the pilot's side in `src/ui/pilot/travel.js`; tests are in `tests/gravity-cross.test.mjs`.

## How a cross goes

1. **The target.** Two ways to pick a neighbor within the gravity drive's reach (6 ly):
   - On the galaxy map, J on the picked star. Its panel gives the trip's time and fuel for any star in reach ("Gravity cross (J): about
     2:37, 4% of a tank").
   - On the navigation list (1). The neighbors in reach are listed last, as `SYSTEM` entries with their distance in light-years. Enter on
     one makes it the cross's target, with the controller too.

   The target is the ship's jump target marked as a cross (`jumpTo.cross`). The HUD says CROSS where it said JUMP, and the marker shows
   the way. A plotted route is dropped. Holding Enter on the map still plots a warp route as before.
2. **Setting off.** In gravitational cruise, lined up on the marker (within 7 degrees, nothing in the way: the jump's own check), press J.
   There is no charge. In normal space the first J charges the gravity drive and the second sets off. The fuel must cover the trip and
   the reserve. The pre-cross save is packed: the ship where it set off, its tank as it was, the target still set.
3. **The climb.** The ship flies out through the live system along the line to the neighbor, the system drawn as ever: Earth falling
   behind, then the Sun shrinking to a point. The trip's speed is the gravity drive's own law: a quarter of the distance to the nearest
   surface (`craft.js wellLimit`), built up at e^0.75 a second and let fall at e^1.6. Out of the wells it reaches thousands of c.
4. **The departure** (60 AU from the star, `CROSS.edgeAU`). The system is smeared out over 1.3 s and the stars stretch out, the jump's
   own departure scaled to 40% (`CROSS.stretchK`). From here on the jump's sky draws the picture: the real stars at their true
   distances from the camera's place on the line, the star ahead a point growing brighter. The mode chip says DEEP SPACE.
5. **Deep space.** The speed is held to the drive's cap, 5 ly a minute (2.6 million c). From half way (`CROSS.prepAt`) the destination
   is prepared a slice a frame, as the jump does it: `continuum.js destinationJob` (its system, scene and sky), then its worlds around
   the drop point. If it isn't ready when the switch is due, the trip holds just short of it (CHARTING). Over the last 1.6 s the stars
   shrink back in.
6. **The switch** (60 AU from the star ahead). `continuum.js planArrival` and `commitArrival` hand over the system state in one step:
   the scene, the sky, the system id and system-local state together, the Beetle left behind lost (the jump's warning asked at J), the
   visit counted. The career's jump count is not changed: a cross is not a jump. The ship keeps its attitude in the galaxy's frame (no
   turn) and its place on the line. The new system fades in under the snapped stars. Its star is a point here: a twentieth of a pixel
   across, with its glow.
7. **The way in.** The ship flies on in the new system, the star growing from a point to a disc: 1.9 px at 1.3 AU, 37 px at 0.07 AU.
   The drive drops it at the jump's arrival distance (`arrival.js`: six radii and 200,000 km for a star like the Sun) into ordinary
   gravitational cruise at 30% throttle (`ARRIVE_THROTTLE`, the owner's arrival throttle), still at the speed it had. The drive lets
   that fall to the throttle's own speed. If a world is in the way on the line in (rare, the worlds aren't known when the trip is
   worked out), the drop comes short of it.

No encounters are rolled while a cross is under way, nor at rest between the stars (`combat.js encounters`). The golden run's own flight
never crosses, and it turns encounters off anyway.

## The range limit and how it was chosen

- **The law alone does not limit the distance.** The well law makes the climb out and the fall in logarithmic: about 115 s for any
  distance at all (1 ly 115 s, 36 ly 144 s, 1,000 ly 171 s, uncapped). So the cap between the stars is what makes the trip grow with the
  distance, at 12 s a light-year at 5 ly a minute.
- **The range is set by where the neighbors are.** In the game's galaxy round Sol, the nearest neighbor's distance is 3.5 ly at the
  median, under 5.2 ly for 90% of systems and under 6.7 ly for 99% (measured over 300 systems). Within 6 ly, 97% of systems have a
  neighbor, and four on average. From Sol: Proxima (4.25), Alpha Centauri (4.37) and Barnard's Star (5.96).
- **The cap is set by the budget.** The budget is "under a few minutes", taken as three. The standard trip (`standardSeconds`) starts in
  gravitational cruise at its 30 km/s floor, 1 AU from a star like the Sun with nothing else near, and ends at the arrival distance of
  another such star. These are its times:

  | cap (ly a minute) | 2 ly | 4.37 ly | 6 ly | 7 ly |
  |---|---|---|---|---|
  | 3 | 140 s | 187 s | 220 s | 240 s |
  | 4 | 132 s | 168 s | 192 s | 207 s |
  | **5** | **128 s** | **157 s** | **176 s** | **188 s** |
  | 6 | 126 s | 149 s | 166 s | 176 s |

  5 ly a minute is the slowest whole number that keeps 6 ly within 180 s. A light-year more goes over the budget.
- **Starting deep in a world's well takes longer.** The climb starts at the well's own pace. Measured in the game, from gravitational
  cruise 30 Earth radii from Earth, Sol to Alpha Centauri took 3:06 (186 s), against 2:37 standard. A ship already moving fast in
  gravitational cruise starts sooner.

## Cancelling, deep space, fuel, the save

- **J during the climb or the way in** stops the cross where the ship is. It drops into ordinary gravitational cruise at its speed, and
  the drive lets that fall to the well's limit. The ship is in a live system then: nothing special happens.
- **J in deep space** stops the drive. The ship coasts to rest at the drive's falling rate (e^-1.6 a second, about fifteen seconds, a twentieth
  of a light-year at most) and stays there. You see the sky of that point (the real stars where they sit from there, the two stars of
  the cross), and the HUD gives the distance each way. Nothing happens there: no encounters, no fuel burned, the system left still the
  live one under the hood (not drawn).

  From rest, J goes on to the target. To go back, target the system left on the navigation list (in deep space it lists just the two
  systems of the cross), then J. The way back turns the trip's sky round (the field rebuilt at once, the ship at rest) and ends
  with the system left fading back in and the same drop near its star. No system is changed.

  A cancel is refused once the coast would end within 1.5 edges of the star ahead (`CROSS.keepClear`): the switch is near. The HUD
  drops its J prompt there.
- **A destination that can't be prepared** (three failed tries: the jump's rule) turns the drive back for the system left by itself.
- **Fuel.** The cross burns gravitational cruise's fuel twice over (`CROSS.fuelK`: no well to ride between the stars), about 3.7% of a
  tank for Sol to Alpha Centauri. Setting off needs the trip's fuel and 1% left over. A leg begun from rest never fails for fuel (the
  drive's reserve): the tank goes to empty but the ship arrives. It can't be stranded between the stars.
- **The save mid-trip** is the pre-cross state, as with a jump (`continuum.js jumpSave` writes the cross's too): the ship where it set
  off, its tank as it was, the target still set, the same object however far in. That holds at rest in deep space too. A save never
  holds a ship between the stars. After the switch the live state is saved: the ship in the new system in plain gravitational cruise. The
  cross's hold on the ship (`ship.cross` and its flags) is never written (`savegame.js packCraft`). Saves from before load as ever: the
  format is unchanged.
- **Determinism.** A leg's whole flight is worked out when it begins (`crossProfile`, a 1/60 s step), and where the ship is comes from
  the trip's own clock alone. The same cross from the same place is the same trip, whatever the frame rate
  (`tests/gravity-cross.test.mjs` flies it at 30, 144 and uneven frame rates). The turbulence is the jump's (`continuum.js turbulence`),
  halved, seeded by the two systems, the tank and the leg. The card reads nothing back: the trip's sky is the jump's pass.

## Shots (SwiftShader, 1X, from the cockpit)

Taken with `node tools/gravity-cross-shots.mjs` (`--realgpu` for the owner's card, `--view chase`, `--to <system>`, `--only cross,stop`).
The tool sets off from 30 Earth radii out, choosing the target on the navigation list and pressing J as a player would. It moves the
trip's clock on between shots and holds it there: the trip's place is a pure function of that clock. The switch and the drop are the
game's own. The files are in `docs/continuum/gravity-cross/`, each shot's state in `shots.json`:

- `cross-strip.png`: all of them, in order.
- `climb-start.png`, `climb.png`: Earth and the Sun falling behind.
- `departure-0.png` to `departure-2.png`: 0.3 s before the departure, then 0.5 s and 1.4 s after it (the smear, the stretch).
- `deep.png`, `deep-mid.png`: deep space; half way, at 2.6 million c.
- `arrival-in.png`: 0.8 s before the switch, the star ahead's glow, the stars shrinking in.
- `switch.png`, `switch-after.png`: 0.25 s and 1.2 s into the new system's fade in, 54 AU and 43 AU from Alpha Centauri. Its star is
  a point.
- `in.png`, `in-late.png`: the star growing.
- `dropped.png`: 2.5 s after the drop, in gravitational cruise.
- `stopped.png`, `resumed.png`: the second run, stopped in deep space 2.99 ly short of Alpha Centauri, then going on.

**Frame times** (SwiftShader on a loaded container, the median of the requestAnimationFrame gaps over 2.5 s, so quantized to 16.7 ms):
33 ms on the climb, 33 ms deep in the trip, 33 ms in gravitational cruise after the drop. A cross costs the processor 7 to 12 ms once, when
it sets off (the leg's profile: about 10,000 steps, the live system's worlds summed for the climb's part; 30 ms on a cold JIT in Node). It
also costs that once more when a leg is resumed from rest. The destination's preparation is the jump's (1.5 ms a frame; its slowest
slice in the shots' run was 3.1 ms, and 11 ms in Node). On the owner's RTX: not measured yet (`--realgpu`).

**The save check** (`shots.json`, `saveMidCross` and `saveStopped`): saved mid-climb at 0.81 AU from the Sun, the save had the ship where
it set off, near Earth in Earth's frame, with the tank as it was then (0.99979 against the live 0.99291). Stopped in deep space, the save
is the same pre-cross state.

## Decisions for the owner (defaults built in)

- **The range:** 6 ly (`CROSS.rangeLy`), with the cap at 5 ly a minute (`CROSS.vmax`). A shorter budget (2 minutes) would need a far
  higher cap, or a range of about 1 ly with this one. The climb and the fall alone take about 2 minutes.
- **The hand-over distance:** 60 AU from either star (`CROSS.edgeAU`), outside the planets of almost every system. A far world (Sedna,
  Sol's scattered disc) is out past it: it fades out with the departure.
- **The look:** the jump's stretch at 40% and its turbulence at half (`CROSS.stretchK`, `CROSS.turbK`). The gravity drive's own
  streaks go on through deep space, over the jump's.
- **Fuel:** twice gravitational cruise's burn and a 1% reserve. A full-range cross takes under 5% of a tank (a 6 ly warp jump takes 0.16%).
- **Deep space:** a stop rests there, and a save there is the pre-cross state (the ship back where it set off when the save is
  loaded).

## Rough or left

- The thresholds are Claude's, judged on SwiftShader frames only, for the owner to judge on the card: the stretch's strength, the
  turbulence and the hand-over distance.
- The navigation list puts the neighbors last. In Sol that is after about 160 entries, so the galaxy map's J is the quicker way there.
- The galaxy map's J has no controller button of its own. With a controller, the navigation list is the way.
- The deep-space view keeps the gravity drive's own blue-white streaks under the jump's sky. That reads as the drive still working, but
  it could be thought one effect too many.
- The way in is worked out from the destination star alone (its worlds aren't known when the trip begins). A world on the line in drops
  the ship short of it instead.
- No new audio: gravitational cruise's own sound plays throughout.
