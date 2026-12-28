# The ice giant beside Mavis 1102

The TODO entry "An ice giant beside Mavis 1102" (Places made by hand), built 2026-12-27/28 on SwiftShader (untested in play and on a real card).

The next world out from Mavis 1102 round its star is an ice giant in every galaxy: light blue and turquoise, banded and streaked white, with touches of
other colors here and there, a cold methane haze over it and a few faint storm spots. It keeps the generated system's name for it: in the Milky Way it is
**Gauss 2724 f**, the world just past Mavis 1102 (0.37 AU), which was generated as a small icy world.

## Its numbers

From the owner's find, Wren 4061 g (`src/space/authored.js`, `ICE_GIANT`):

| | |
|---|---|
| Mass | 10.61 Earth masses |
| Radius | 29,113 km |
| Gravity | 0.51 g |
| Temperature | 161 K |
| Day | 16.1 hours |
| Axial tilt | 16° (toward where the generator would have leaned it) |
| Rings | none |
| Moons | one (`<id>i`, "Gauss 2724 f 1": a small icy moon 318,000 km out, no ports) |

Its orbit, its period and its place on the orbit are the generated world's. Where the generated world already had moons, it keeps them (moved out past
3 + n of its radii if they were inside) and gets none added. Where no generated world lies out past Mavis 1102 (seed 1, 2 and others: Mavis is the last
generated world), one is added there, `pi`, at 1.75 times Mavis's orbit (never past the ringed giant `pn` if that one is out past Mavis: then halfway
between, as a ratio), named for the next letter of the system after everything else, so `pn` keeps its letter.

## Its look: the card leads

`src/render/looks.js` `mavis_ice`: a face painted from bands of light blue, turquoise waxing and waning round the world in four bands, a soft ripple
between bands, white bands broken along their length (36°S, 24°N, 59°N, a thin one at 8°S), bright streaks in the middle latitudes, the north hooded
brighter; touches of a lavender sheen (50°S), a pale sea green (10°N) and a faint gold, a light violet here and there; a faint dark storm at 24°S with
white clouds along its southern edge, a smaller dark spot at 41°N with a bright core, three white ovals. Seeded by the look's name, so it is the same world
in every galaxy. The texture's colors (tests): about 14% turquoise (hue 165 to 188), 80% light blue, 7% white, 2% other colors.

Its weather (`ICE_WEATHER`): a broad retrograde equatorial jet (-220 m/s) and prograde jets near ±60°, as the Sun's ice giants have, a narrow jet along the
southern white band, the dark storm an anticyclone; cloud tops at 80 K (the layers stand about twice as tall as Mavis 1102's: scale height from its low
gravity, `cloudBands` k = 2.04), haze 2.2 times thicker, the deck a little thinner, its clouds drifting slowly. The card's flow field (`giantflow.js`)
draws it from orbit as it draws Uranus and Neptune (the storm's paint turning with the storm, three small ovals, streaks and billows a little softer than a
gas giant's).

## Its air: the giant-air path, an ice giant's colors

Descending, the same air as every giant (`haze.js`, `gpu-air*.js`): the haze, the main deck, the trough's haze, the low deck and the murk, in its own
colors (a cold methane haze, a pale blue deck, a deep turquoise-blue under it). One thing new, card only: **methane takes the red out of the starlight
first** (`methane: 1` on its weather, the frame block's `DR2.z`): the star's light through the column overhead, and the light left under the decks, go
blue-green the deeper you are, where a gas giant's go red. The processor's march is as it was (owner direction: new visual work is the card's).

No Mavis fauna (`fauna.js hasFauna`: Mavis 1102 only), no aerostats (`aerostat.js`: Mavis 1102 only).

Planetshine (`planetshine.js`) lights a ship near it from its own map (pale blue) at a Bond albedo of 0.32 (Uranus 0.30, Neptune 0.29).

## Saves and other worlds

- **Other worlds**: every other body of Mavis's system is as it was (tested against the system with the world kept as generated, eight galaxies), and no
  other system changes.
- **Ports**: the ports are placed by the world as it was generated (`ports.js asGen`: the remade world keeps what it was as `generated`), so every station
  and settlement stays where it was (tested against the lists written down from main at 1fd6eef1). In a galaxy where a settlement stood on the world
  remade, it is not built (the first settlement moves to the next site); in the Milky Way none did.
- **A save sitting at that world** (`savegame.js sitsAtNextWorld`): a flight save from before the ice giant (no `nextWorld` in it) with a craft of yours in
  that world's frame or one of its moons', gliding down to it, it your target, your marks, probes or map run there, or a mission in hand sending you there
  (`unpackSession(o, space, missions)`: `pilot.js` passes the career's) keeps the world as generated (`authored.js keepNextWorld`). Saves now write
  `nextWorld: 'kept' | 'giant'`. Once you have left the system the kept world is let go (`releaseNextWorldsBut`, at the next save): the ice giant is there
  when you come back.
- **The voyage's snapshot**: `STATE_VERSION` 13. A snapshot from before parked at (or flying to) that world keeps it (`state.space.nextWorldKept`) while the
  voyage is still in that system.
- **Mission boards** (`missions.js`): rolled on the worlds as they were generated, so every board has the same jobs; a job that falls on the remade world
  is made for it as it is now (a survey of its cloud tops, a canister or a derelict off it, out past its radius), but a ground sample there is not offered.
  The war's zone near it (`conflict.js`, placed by the world's radius) and any traffic round it stand out past the giant now: in the Milky Way, Gauss 2724's
  second civil war zone (`tests/kelvaris-nyxar.test.mjs` pins it; the edit is commented there).

## Pictures

`node tools/giant-stages-shots.mjs ice:far ice:orbit ice:alt250 ice:tops25 ice:gap ice:deep ice:dusk icegen:far icegen:alt250 icegen:tops25 icegen:gap icegen:deep icewas:far --out docs/ice-giant [--realgpu]`
(`dev/giant-shots.js`: `ice` the ice giant; `icegen` the same world drawn as a plain generated ice giant, before; `icewas` the world it was made from, before;
the air's views are scaled by its layers' height, k = 2.04). SwiftShader, the card's frame at render scale 1, saved 3x.

`sheet.png`, a row a view: **orbit** (the world as generated | a plain generated ice giant | the ice giant), **upper air** at 510 km (plain | ice giant |
the ice giant over its storm from 1.55 radii), **in the air** over the deck tops (plain | ice giant | dusk), **deep** in the trough and under the low deck
(plain at the trough | ice giant at the trough | ice giant under the low deck).

![sheet](sheet.png)

Planetshine: `node tools/planetshine-shots.mjs --only ice-giant --out docs/ice-giant/planetshine [--realgpu]` (a ship 1,500 km over its day side, the
PLANETSHINE row off and on): its light on the hull linear [0.109, 0.242, 0.255] of the star's (pale blue-green from its own map, the eclipse factor 1),
the hull's mean change 2.2 levels, 6.8% of the pixels over 8; 0 readbacks.

![planetshine](planetshine/sheet.png)

Frame times on SwiftShader (median of 3, the whole frame with a one-pixel read; under a loaded machine; not a card's numbers): from afar 44 ms (the plain
ice giant 22, the icy world it was 18), over its storm at 1.55 radii 167 ms, upper air 137 ms (the plain one 144), over the deck tops 121 ms (115), in the
trough 120 ms (134), under the low deck 71 ms (87). The same work as any giant's air: 0 syncs and 0 readbacks in every view.

## Rough, and for the owner

- Untested in play and on a real card. The real-card run: the same shot command with `--realgpu`.
- The look is a first pass from the description and the find; the band colors, how much turquoise, the white bands and the storm's strength are one table
  each in `looks.js` (`ICE_BANDS`, `iceFace`).
- Seen from 500 to 900 km up, a patch of one band fills the view and looks plain; that is the field's softer streaks on a calm world.
- The processor's picture of its deep air is still reddened as a gas giant's (the card's is blue).
