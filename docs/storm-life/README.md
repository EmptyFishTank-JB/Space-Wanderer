# The giants' storms as lives (2027-01-02)

The owner: "let's give the storms lifecycles like real gas giants. Mavis though, I want it to generally look like the painting from what we created it from. Can we have the planet
basically return to its custom look with storms coming and going over time? Is there a way to have the gas giants naturally form the storms or would it be a sort of rng that one appears?"

**Both.** Where and how often a storm forms follows the giant's own atmosphere (its jets, its convection, its internal heat); chance only picks among what the physics allows,
the way weather is chaotic but not arbitrary. Each storm is born as a convective outbreak, grows, drifts with its band, may merge with a neighbor, decays back into the band and
dies. Mavis 1102 keeps its painting: its painted white spot and its great storm are permanent, and a few small storms come and go over it. Most days it looks as painted
(2.8 storms on average, none on about one day in thirty-six), and where a storm dies the face is the painting again, texel for texel (`tests/storm-life.test.mjs`).

`src/flight/storm-life.js`, pure and deterministic.

## How a giant forms its storms

For each latitude (36 cells of 4 degrees from 72 S to 72 N, each cut into 8 parts) the weather's jets give:

- **the band shear**: the east wind's gradient with latitude, signed by the hemisphere (`a`, -1..1 against the strongest). Where it turns the **anticyclonic** way (du/dy > 0 in the north,
  < 0 in the south), anticyclones form and live: Jupiter's white ovals sit in its zones' flanks. Where it turns the **cyclonic** way, cyclones: the brown barges and folded regions of the belts.
  Near the equator there is no Coriolis turn and no vortex forms (weight `fK`, 0 under about 3.5 degrees, full past 15).
- **the moist convection** of the water deck (`conv`), the convection that also makes the lightning (`atmosphere.js`, `lightning3d.js`): strongest in the cyclonic belts (where the
  upper deck clears and the water clouds tower) and toward the poles (Juno: most lightning north of 40 degrees, `polarK`). Its outbreaks are where storms begin, and many never become more.
- **the internal heat**, which drives the convection and so scales every birth rate: Jupiter 1, Saturn 0.9, Neptune 0.8, Uranus 0.15 (it radiates barely more than it gets),
  Mavis 1102 1, the ice giant 0.45, a generated gas giant 0.6 to 1.1 from its seed, a generated ice giant 0.5.

The weights: anticyclones `fK · max(0, a) · (0.6 + 0.4 conv)`, cyclones `fK · max(0, -a) · (0.4 + 0.6 conv)`, outbreaks `conv · (0.35 + 0.65 fK)`, each normalized over the giant.
A look can thin its storms (`weather.life.rate`: Mavis 1102 and Saturn 0.35).

**The kinds** (the card's `giant-storm.js` KIND), by latitude, sign and size:

| | gas giant | ice giant |
|---|---|---|
| small anticyclone | WHITE OVAL | BRIGHT OVAL |
| medium anticyclone | WHITE OVAL (one in four a RED OVAL, as Oval BA turned) | DARK SPOT |
| large anticyclone | | DARK SPOT (the long tier) |
| small cyclone | CYCLONE (a folded, filamentary region) | (none) |
| medium cyclone | BROWN BARGE | (none) |
| outbreak | OUTBREAK (a convective plume) | BRIGHT CLOUDS |
| eruption | GREAT WHITE STORM and its WHITE STORM TAIL (Saturn; a generated gas giant one in four) | |

Polar cyclone clusters are not drawn (optional in the brief; left for later, `docs/TODO.md`).

## A storm's life

Closed form of its birth (`lifeCurve`, `stormState`):

- **Birth**: a convective outbreak. For its first 12% of life (at most 2 game days) its outbreak `ob` is high: bright white puffs boiling over a small oval (a third of its size),
  its lightning a hotspot (`act` about 1).
- **Growth** to its size over the first fifth of its life; **drift** at its latitude's band speed plus its own difference (up to 10 m/s), so neighbors close in or part.
- **Grown**: an anticyclone's tops are calm (lightning `act` 0.1), a cyclone's stormier (0.45).
- **Decay** over its last quarter: it shrinks to 55% and its look fades into the band (`k` to 0: the oval, its collar, its wake and its puffs all scaled by it), its wake dissolving.
- **Merger**: two vortices of one sign whose latitudes are within reach of each other (three quarters of their widths summed) drift together until they touch; over 0.6 game
  days the smaller is drawn onto the bigger and fades while the bigger grows to both their areas (`w = hypot(w1, w2)`) and lives on a fifth of the smaller's life longer
  (Jupiter's white ovals BE and FA in 1998, then BC: Oval BA, 2000).

**Time, real to game** (`LIFE_K` = 1/12: a player visiting over weeks sees storms come and go):

| storm | real | game |
|---|---|---|
| outbreak | days to weeks | 1.5 to 4 days |
| small oval, cyclone | weeks to months | 3 to 10 days |
| medium oval, barge | months to years | 20 to 80 days |
| an ice giant's dark spot | 2 to 6 years | 60 to 200 days |
| the weather's own storm where it cycles (Neptune's Great Dark Spot, a generated giant's) | years | alive 45 to 75 days (ice 90 to 150), gone for the rest of a 108 (216) day cycle |
| a great white storm | every ~30 years (a Saturn year), lives ~6 to 8 months | every 365 days, the head 24 days, the tail 14 to 20 |
| a great storm (the Great Red Spot, Mavis 1102's and a generated giant's great storm) | centuries | permanent |

The drift is the band speed twice life (`DRIFT_K`), worked out as the angle a planet of 60,000 km would turn (so the model is a function of the weather alone).

## Deterministic at any moment

The game clock jumps (time away, saves). Nothing is stepped from a start:

- **Epochs and cells.** Time is cut into epochs per tier (small storms 1 game day, medium 6, the ice giants' dark spots 20). Each (tier, cell, sort, epoch) has its own seed: a Poisson
  draw at that cell's rate decides its births, and each birth's part of the cell, place, size, life and drift follow from its seed.
- **Mergers settled locally.** A pair merges when each is the other's earliest meeting (a closed-form time: the gap in longitude closing at their drift difference). Whether a storm
  merged then depends only on storms born within a few lifetimes of it: the births of three of the tier's longest lives before the moment are enough, so the answer is the same
  from any chunk of time (`chunkStorms`, half a game day each) and after any jump (`tests/storm-life.test.mjs`: jumped, stepped hour by hour, back from a year ahead, fresh or warm cache).
- **A budget**: at most `LIFE_MAX` = 12 lifecycle storms at once (the most visible), so with the weather's storm and the great storm the card's block (16 vortices) always holds them.

Mean storms alive over a game year from the tests' clock (sampled daily): Jupiter 5.9, Mavis 1102 2.8, Saturn 2.8 (and its eruption), Neptune 4 (its Great Dark
Spot alive 227 days of 365), the ice giant 2, Uranus 0.6, the generated giant (p9 of mw1:0.0.0.14) 2 (its storm alive half the year). Mergers: about eight a year on Jupiter,
one or two on Mavis 1102 and Saturn, rare on the ice giants (their dark spots few and far apart).

## Which storms are permanent

- **Mavis 1102**: its painted white spot (the weather's storm at 15.6 N) and its great storm: permanent, its landmarks. Lifecycle storms keep out of their lanes (they would be swallowed).
- **Jupiter**: the Great Red Spot permanent; white ovals, barges, cyclones and outbreaks come and go.
- **Saturn**: its polar storm permanent; few storms, and a great white storm each game year (near the equator or in the northern middle latitudes, as 1876, 1903, 1933, 1960, 1990, 2010).
- **Neptune**: its Great Dark Spot comes and goes (`storm.life: 'cycle'`: Voyager's was gone by 1994), reforming at a fresh longitude each cycle; dark spots and bright clouds besides.
- **The ice giant beside Mavis 1102** and **Uranus**: their painted spots permanent; dark spots and bright ovals besides.
- **A generated giant**: all lifecycle: its weather's storm cycles, its great storm is permanent (centuries), its population is its jets' and heat's.

## Where it shows

All of them read `lifeStorms(W, mt)` and `mainNow(W, mt)` at the same mission time, so a storm is in the same place with the same strength everywhere:

- **The card** (`giantflow.js cardFrame`): the frame's card-only vortex list, `FR.card`: the great storm, the weather's storm as its life has it, the lifecycle storms (in place of the
  seeded ovals). Each carries `k` and `ob` into the block (the vortex's two slots the processor's eye and wall used, which the card never read). In `giant-storm.js` the flow's bend,
  the oval, its collar, its wake, the inner arcs and the puffs are scaled by `k`; the outbreak adds white puffs over the oval and a white plume (toward white from the weather's
  edge color). The block packs only the vortices the eye sees anything of (`gpu-giant.js seenVortices`: past the limb by more than 12 widths, left out).
- **The system map** (`giant-mapface.js`, rebuilt every 10 minutes of mission time) paints with the card's frame, whichever renderer flies.
- **The air from inside** reads the cloud map, which packs the same block (with no eye: all vortices).
- **The weather** (`atmosphere.js`): the weather's storm where `mainNow` has it (strength, place, size), and the lifecycle storms' storm value and wall (`lifeAt`: an outbreak towering in full,
  a grown oval calmer) in the air's storm, clouds and turbulence.
- **The lightning**: the face's lightning cells (`render.js stormFlashes`) give the weather's storm cells by its life, and the jets' cells go to the lifecycle storms by their `act`
  (a newborn outbreak a hotspot); the air's own bolts follow `sampleAir`'s storm.
- **The storm finder** (`storm-finder.js`): the weather's storm while alive; each lifecycle storm visible enough (k or ob over 0.2) as `storm:<body>:L<id>` named by kind and latitude
  ("WHITE OVAL 41S", "OUTBREAK 58N", "GREAT WHITE STORM 8N"), its age and phase in its lines and target label ("white oval (growing) · 3 days old"). A storm that dies is a lost target.

**What stays**: the processor's picture of a giant (its `FR.vs`, the field's seeded ovals and the weather's storm as ever). The weather (air, lightning, finder) is shared by both
renderers, so the processor's air and lightning follow the lives too.

## Pictures

`node tools/storm-life-strip.mjs [--realgpu] [--only mavis,saturn] [--every 30] [--card-every 60] [--no-card]`: for Mavis 1102, the ice giant, Jupiter, Saturn, Neptune and the
generated giant, the system map's face every 30 game days across a game year (Node: the game's own float64 map code), the flight's view from 2.6 radii (30 degrees north) every 60 game days (the real
game in Chromium: SwiftShader here, the card with `--realgpu`), and the storms alive at each date as text. `docs/storm-life/shots/`.

## Cost

- **Processor (JS) a frame**: `flowFrame` 4 to 8 us warm (2 to 4 us before: the card's frame and `lifeStorms`' closed forms, 3 us a new mission time); `sampleAir` about 2 us more
  (the lifecycle storms near the point). Once every half game day (half a real day of play) a chunk's births and mergers are worked out: about 0.7 ms warm, up to 15 ms the first time
  a giant is seen (the JIT). All Node on this container at a load average of 17 to 20 on 4 cores: rough.
- **The card**: the vortex loop runs in each of the pixel's nine corner calls, so its length matters. The card's list is as long as the storms the eye sees: on average about as long as
  the processor's old list (Jupiter ~7 against 6, Mavis 1102 ~5 against 7, Saturn ~4 against 3, Neptune ~5 against 3), at most 14, halved by the limb's cut. The storms' own noise is
  near them only, as before. An estimate, not measured: the RTX's numbers are the coordinator's (`node tools/giant-perf.mjs --realgpu --only mavis:orbit,ice:orbit,gen:orbit --frames 60`).
  Zero readbacks; nothing added to the processor's path.
