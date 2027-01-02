# The giants' storms as real storms (2026-12-31)

The owner, on Mavis 1102's system map world view (a red-banded gas giant): the great storm "shows as a spiral... That's not how they should look in game or on the planetary
map. The ring that circles the storm is fine but the representation of the storm itself is not. It looks like a swirl that was just overlaid on the planet surface."

He was right. The face drew every vortex as a hurricane: `giantflow.js vortexAt` laid a pale wall, a dark eye and log-spiral arms (`cos(2θ + 3.4 ln(r + 0.08))`) over the bands, and the
great storm (`greatFace`, `greatstorm.js bandsAt`) two or three tightly wound spiral bands into a clear eye. The bands themselves only bulged a little round it (a Gaussian bump in the
streamlines' label). On a giant that is the wrong storm: spirals with visible arms are rocky worlds' hurricanes; on giants only the polar cyclone clusters wind like that.

## What a giant's storm looks like

- **Jupiter's Great Red Spot**: an oval anticyclone about 1.3 to 1.5 times wider than tall; a smooth reddish core, a darker rim, a pale collar (the Red Spot Hollow) round it;
  embedded in the bands, which flow round it, crowded past its flanks; a long turbulent, filamentary wake downstream full of eddies and white puffs; inside, only faint flow round it.
  The white ovals the same, pale.
- **Neptune's Great Dark Spot**: a dark oval (a hole in the methane haze) with bright white companion clouds bunched on one edge.
- **Cyclonic regions** (Jupiter's folded filamentary regions, Saturn's storms): lumpy and chaotic, no clean edge and no clean spiral.

## What the card draws now (`src/flight/giant-storm.js`)

Card only, as the owner's rule has it: the processor's picture of a giant keeps what it drew (`GiantFace` and `unlitAt` without its new last argument are unchanged).

- **The flow round the storm.** Outside its oval the bands' label (chi) is read at the latitude of the far-field streamline through the point, `Y (1 - 1/ρ²)` in the oval's own axes
  (the flow past an obstacle), tapered off by six of its radii. Bands part round the storm, crowd past its flanks (just past the edge a streamline comes from a third of the way out)
  and close behind it; none runs through it. Inside, the label is the storm's own latitude's. This replaces the processor's bump (`chiK`) on the card.
- **Its kind** (`stormKind`): a gas giant's great storm a **red oval**; a gas giant's own storm a **white oval** if it turns the anticyclonic way, a **cyclone** if not; the seeded small
  ovals white (one in five brown); every storm of an ice giant a **dark spot** (its small ovals white). Mavis 1102's great storm is a red oval, its storm a white oval; the ice giant's storm a
  dark spot; the generated giant (p9 of mw1:0.0.0.14) a white oval and a red great storm.
- **Its colors** come from its own band's (the field's colors by streamline at the storm's latitude: the mean, the lightest and darkest fifths) and the weather's pale edge and
  dark trough: a core, a darker ring inside its edge (at 0.86 of its radius, soft), a pale collar outside it fading into the band by 1.3. Red: the band's darker colors deepened toward
  brick; white: the lightest fifth toward the edge color, its collar a little darker; dark: the darkest toward the trough at about half, its collar paler (the companions do the rest).
  A storm the look paints (`stormPaint: 'bake'`, Jupiter's red spot) keeps its paint as its core, except a dark spot (a hole in the deck: the ice giant's look bakes, but its paint has no
  spot where the weather's storm is).
- **Its shape**: semi-axes 1.45 x 1.0 of its width for a great storm (the Red Spot's), 1.25 x 0.85 for the rest (1.3 x 0.9 a cyclone), its edge wandering by 7% (a cyclone's 22%).
  Its middle is the vortex's, where the weather has it (`atmosphere.js`, `greatstorm.js`): the lightning and the storm finder's rings sit on it (`tests/giant-storm.test.mjs`).
- **Inside**: arcs of its turning flow (noise on circles round its middle, fine across its radius, long round it, turned as one by each of the field's two phases' age: never wound
  into a spiral, no reset), faint. The band's billows show through, turned as one inside the oval on the card too (the processor's turn falls off with the radius, `exp(-r²)`,
  which winds them into a spiral over a phase's life).
- **The wake**: on the flank where the jets shear past it hardest (`stormWake`, from the field's jets), streaming downstream at the speed the air passes it there (5 to 120 m/s), for
  seven of its lengths (a small oval's three and a half), widening: noise carried downstream for each phase's age, domain-warped into curls, folding the bands' label into filaments and eddies (`STORM_FOLD` of its
  minor axis). A weaker shear collar of the same turbulence round its edge, more of it on the wake's side. A cyclone is turbulence all through.
- **Convective puffs**: bright white tops (thresholded noise, two sizes) round its edge and in the near wake; a dark spot's companions bunched on its equatorward edge.
- **Lit as the bands are**: the same `shade()` (the terminator's shoulder, the limb, the haze, the rim). Its relief for the light a dome (an anticyclone's tops stand high) or a hollow
  (a dark spot -6, a cyclone -2), in the old wall's units and with the old fade while the storm spans few grid cells.
- **LOD-safe**: every octave of the wake's, the puffs' and the arcs' noise is faded out as its cells fall under three pixels (as the billows are), so nothing is left to shimmer in
  gravity cruise; the ripple fix (`giant-lod.js`) is untouched.

The block carries one more vec4 a vortex (`gpu-giant.js STORM_AT`, after the flashes: [kind, the wake's speed km/s signed, its side, a hash]); 256 vec4s, 4 KB.

## The map and the air

- **The system map** paints a giant from the flight's own field (`giant-mapface.js`); its storms now through the float64 twin (`stormCard`, passed to `giantflow.js unlitAt`), so
  the map's great storm is the card's oval, whichever renderer the flight uses.
- **The air from inside** reads the cloud map (`gpu-cloudmap-glsl.js`), which runs the face's own functions, so it has the new storms too: their colors, the puffs towering (+10 in the
  decks' height, as the old wall), the dome raised and the hollow sunk. **The cloud map hadn't compiled since the ripple fix** (2026-12-30): `compose` took the streaks' footprint as
  a new argument and the map's call was left without it, so `CloudMap` threw, `gpu-air-draw.js` caught it (a console warning) and the air was marched without the map. It compiles
  again (the same fix landed on main in parallel; `tests/giant-storm.test.mjs` checks the call); the air reads its map again, as stage 4 made it.
- **What stays**: the weather's own great storm (`greatstorm.js`) is still a cyclone with an eye, an eyewall and spiral bands for the winds, the air's deck cover (`haze.js`: the
  eye clearer, the bands' walls towering) and the lightning. Its place and size are what the map's ring, the lightning and the targets use, and the brief keeps them. Whether the great
  storm's weather should become an anticyclone too (no eye, a dome, its lightning in its collar and wake) is the owner's call.

## Pictures

`node tools/giant-storms-shots.mjs [--realgpu] [--tag after] [--root DIR --tag before]`: Mavis 1102's great storm and its storm, the ice giant's dark storm, the generated giant's storm,
each from far orbit (three radii), close orbit (six of the storm's widths over the tops, set back toward the equator) and the system map's world view, the giant turned so the storm stands 30° past noon. SwiftShader
here (`shots/before-*.png` from the tree before, `shots/after-*.png`).

## Cost

The work is near the storms only. Each pixel's `corner` runs nine times (the color and the relief's eight taps): the deflection is a few multiplies a vortex in the color's
call only; the oval's edge noise (one value noise) is worked out within 2.1 of its radii; the wake's, the puffs' and the arcs' noise (up to 12 value noises over the two phases,
octaves faded by the footprint, a phase under 2% weight skipped) only in the color's call and only where the wake, the collar or the oval is. Against the face's own ~97 value noises a
pixel (the full corner's ~17 and the eight taps' ~10 each), the area the storms cover in the hemisphere facing them (`stormShapeJs`, `stormTurbJs`) makes it:

| view | shape (all 9 calls) | wake, collar, inside (color's call) | added noise, mean over the disc |
|---|---|---|---|
| Mavis 1102's great storm | 11.9% | 23.3% | ~4% |
| Mavis 1102's storm | 3.0% | 6.8% | ~1% |
| the ice giant's dark storm | 2.5% | 5.9% | ~1% |
| the generated giant's storm | 17.2% | 32.9% | ~6% |

So about 0.05 to 0.18 ms if the RTX's giant pass is 1 to 3 ms, an estimate. SwiftShader can't say here: the container's load average was 22 to 29 on 4 cores during the runs, and the same
tree's giant pass ("worlds", `tools/giant-perf.mjs --finish worlds`) measured 71 and 157 ms in two runs minutes apart. The RTX's: `node tools/giant-perf.mjs --realgpu --only
mavis:greatorbit,mavis:orbit,ice:orbit,gen:orbit,mavis:great200 --frames 60` here and in a worktree of f1810048 (the card's "worlds" part).

The air's views pay for the cloud map again (a strip of 384 x 48 texels a frame of the face's own shader, each square redrawn as you move or the clouds drift): the stage-4 cost,
which the air had shed by accident since 2026-12-30.
