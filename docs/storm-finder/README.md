# Finding the storms in a giant, the GC meter, and the hull's voice (2026-12-31)

From the owner's notes on the review list (RTX, Electron/Chrome build, in the ice giant Gauss 2724 f beside Mavis 1102 and in Mavis 1102):

- "I hadn't heard them" (the hull's creaks and groans).
- "The SC meter needs to be updated as it still says SC instead of GC."
- "Is the planet map and the actual planet the same? Looking for a storm on the map doesn't look like what is going on during gameplay so it's a little hard to find a storm." (twice: "how do I find the storms?"). He wants the storms for their lightning.

## 1. The hull's voice: why nothing was heard

The hook was fine. `src/ui/pilot/redline.js hullVoice()` runs every step from `pilot.js`'s tick, and every ship has a pressure rating (`c.ratedBar = (type.ratedBar ?? 8) * pressureK`
in `applyShip`, the survey ship's 10 bar; `craft.js airStep` writes it into `c.air.rated` whenever the ship is in a giant's air). The guard passes the sounds through unchanged. The flight sound
has no separate wind-roar layer in a giant; the bed is the engine and its thrust.

The sounds themselves were far too quiet. `tools/hull-voice-levels.mjs` renders the game's own `FlightAudio` in an OfflineAudioContext (the flight bed at 40% throttle, no music) and
measures each hull sound alone against it (K-weighted momentary loudness, 400 ms):

| sound (survey ship, 10 bar) | tops 1 bar | NH4SH 2.7 | water deck 5.7 | past rating 11.5 |
|---|---|---|---|---|
| creak before | -25.7 LU | -23.5 | -20.6 | -17.9 |
| creak after | **-3.9** | -3.0 | -1.5 | +0.6 |
| groan before | -7.4 | -6.3 | -5.1 | -3.7 |
| groan after | **-2.8** | -1.8 | -1.0 | -0.1 |
| pop before | -23.6 | -22.0 | -19.2 | -16.9 |
| pop after | **-8.3** | -8.0 | -6.4 | -4.7 |
| tick before | -41.5 | -40.9 | -40.1 | -39.4 |
| tick after | **-14.7** | -14.1 | -13.3 | -12.5 |

Before, mixing any of them into the bed moved its peak no more than the engines' own wobble (about 0.8 LU): nothing was audible. At full throttle (bed -19.9 LUFS) the creaks sit
about 5 LU lower than at 40%. The pops and ticks are short, so a 400 ms window reads them low: a pop at -6 is about +2 over its own length.

What changed:
- `src/audio/flightsound.js`: `HULL_GAIN` (creak 1.55, groan 0.9, pop 4.5, tick 11, set from the table above). A creak is now stick-slip, a sawtooth's run of clicks slowing from
  36 to 22 a second rung through three hull resonances (640, 1530, 300 Hz) with grit, held 0.22 s. The groan swells (0.35 s up, 0.6 s held, 1.2 s down) where it used to be a 0.3 s thud
  (its envelope fell 80 dB in 1.8 s). The tick gains a small ring. `tone`/`burst` take an optional hold (default 0: every other sound is as it was).
- `src/audio/hull-voice.js`: `loudOf(name, f)` with a floor heard over the engines near the cloud tops (creak 0.6 + 0.4 f, was 0.3 + 0.7 f).
  The schedule is unchanged: near the tops a creak every minute or so; with the survey ship's 10 bar hull, at the water deck (f 0.57) a creak every ~11 s and a groan every ~90 s; with an
  8 bar hull, every ~7 s and ~25 s, as the hull-voice note says. A stronger hull groans less.
- Walking about aboard (`flying` null) the hull is heard too; it used to be silent there.
- Hear it on demand: the audio test page (`dev/audio.html`, "Flight layers"): **The hull near a giant's cloud tops**, **at the water deck** (10 and 8 bar), **past its rating**, **in a fast
  dive, then leveling off**. Each runs the real schedule over the engines at 40%.

## 2. GC on screen

`src/flight/hud.js` (the altitude tape's line), `src/flight/hudstyles/visor.js` (`GC READY`, `GC ABOVE ...`) and `src/ui/flytouch.js` (the touch button) now say GC. No other on-screen
"SC" or "supercruise" exists (`tests/gc-label.test.mjs` scans `src/`; the shield cells' `SC n` stays). The code's names and the saves' keys are unchanged (`ship.drive`, `sconly`,
mode `'gravity'`).

## 3. The map and the storms: what was wrong

The flight draws a giant from its field (`giantflow.js`): the jets, the weather's storm where the weather has it at mission time (`atmosphere.js W.storm`, drifting at `driftRadS`),
the great storm (`greatstorm.js greatCenter`), seeded small ovals. The lightning comes from the same weather (`render.js storm()` rolls bolts by how stormy the air is round you;
`stormFlashes` lights the storm's wall and the great storm's eyewall from orbit).

The system map's world view painted the ball from the world's **texture**:
- **Mavis 1102**: the painted white storm sits at the weather's starting longitude, but the storm drifts (-2e-6 rad/s). At the game's mission time (958 million seconds) it is 115°
  away from its paint, and the great storm isn't painted at all. The map pointed at a storm that wasn't there.
- **The ice giant** (`looks.js mavis_ice`): its dark storm doesn't drift, so the main one was in the right place. But the painting also has a second dark spot at 41°N and three
  white ovals that the weather has no storm for: no lightning there. The flight's ovals are seeded elsewhere.
- The map had no storm marked, and there was no way to target one.

What changed:
- **The map's giant is the flight's own clouds** (`src/flight/giant-mapface.js`): the field sampled over the texture's latitude-longitude grid at the weather clock and mission time,
  the same sampler the flight uses (`unlitAt`). It runs as a job of up to 6 ms a frame (about 0.4 s in all), is remade every 600 s of mission time, and the texture shows until the first
  one is done. Turned with the world's spin as before.
- **Storms are points of interest** (`src/flight/storm-finder.js`): each giant's storm and great storm, where the weather has them now. On the world view each gets a broken violet
  ring as wide as its clouds, labeled with its name and flashes a minute (`DARK STORM 35/MIN`). Q/E picks it and the world turns to bring it round. The panel shows its kind, lightning,
  winds, size, coordinates and distance. Hold Enter to plot a course to it.
- **In flight a targeted storm reads like any target**: brackets, name, distance and the off-screen pointer. A great storm's target aims at its eyewall, where its lightning is (its
  middle is the clear, calm eye). Dropping from gravity cruise glides toward it, as toward any place in a giant's air. The nav list (1) lists the storms of found giants.
- The target sits at the 1 bar level. Deep in the air, the brackets show it on the far-side color.

Lightning in them (`flashesPerMin`): about 35 a minute inside the ice giant's dark storm, about 31 in each of Mavis 1102's. The ice giant also has deep flashes under any sky
(`GIANT_LIGHTNING.uranus`), more toward the poles.

### Pictures (SwiftShader; `node tools/storm-finder-shots.mjs [--realgpu]`, before with `--root <main checkout> --tag before`)

| | before | after |
|---|---|---|
| Mavis 1102's map, faced as the flight view | `shots/before-mavis-map.png` (no great storm there) | `shots/after-mavis-map.png` (the great storm ringed, where the flight has it) |
| the flight's own view of the same | `shots/before-mavis-flight.png` | `shots/after-mavis-flight.png` |
| the ice giant's map | `shots/before-ice-map.png` | `shots/after-ice-map.png` (the dark storm ringed and listed) |
| the flight's view | `shots/before-ice-flight.png` | `shots/after-ice-flight.png` |
| low over the clouds: the meter and the target | `shots/before-ice-hud.png` (SC) | `shots/after-ice-hud.png` (GC, the dark storm targeted, 3,102 km) |
| | `shots/before-mavis-hud.png` | `shots/after-mavis-hud.png` (the great storm targeted) |

### Rough, or for the owner
- The map's colors are the flight's clouds unlit with the map's own light, so they read paler and bluer than the lit flight picture. The storms and bands are in the same places.
- The ovals the flight seeds (the field's small vortices) aren't storms in the weather (no lightning) and aren't marked.
- The lightning along the jets (`stormFlashes` k >= 6, at random longitudes each eighth of a second) isn't a place you can fly to, so it isn't marked.
- The first map face takes about 0.4 s of work spread over the frames. On SwiftShader at a few frames a second that is many seconds of texture first. On the RTX at 60 fps it should be
  about a second (not measured).
- The hull's loudness is measured against the engines alone. Under heavy thunder or the music it will be masked at times; say if the creaks want more.
