# Lightning in Mavis 1102's storm

The owner found Mavis's lightning fake: a bolt was grown well (the dielectric breakdown model, lightning.js) but then laid on the picture as a flat pattern in screen pixels, so
it slid with the camera, cloud in front never hid it, and its light came from a guessed place. Now each flash is a channel **in the storm itself**. RESEARCH.md has the physics,
what Galileo, Cassini and Juno found, the rendering methods and why this design.

## What changed

- **Flashes placed in the decks** (src/flight/lightning3d.js, pure and seeded). Each flash sits in the giant's turning frame (body-fixed km), 3–22 km from you, at the height its
  kind belongs (atmosphere.js LAYOUTS[2]). It stays put while you fly and the world turns, and it moves on the picture as the view does.
  - **crawl** (30 %): long level channels, 22–55 km, along the main deck's base. Its leader creeps out at ~10⁵ m/s, so it webs across the sky for half a second (spider lightning).
  - **intra** (30 %): short channels inside the main deck. From inside you mostly see the cloud lit; from above, a soft spot (Juno's shallow lightning).
  - **down** (32 %): bolts from the main deck's lower part down into the NH4SH deck (a fifth go on toward the water deck).
  - **deep**: big flashes in the water deck, rolled on their own at a tenth of the rate. They light the decks from below and show from above as a wide glow (Galileo's
    spots). They are too far to hear.
- **The shape**: the same physically grown DBM tree, laid in a plane through the storm, wandering smoothly out of that plane, and refined by midpoint displacement into fine
  kinks. Each stretch carries the current of what drains through it: the struck path is brightest, branches are dimmer by their reach, the tips are fine twigs. Brightness is
  beaded along the channel.
- **The timing, from the physics**: a glow inside the cloud first (40–150 ms), then the leader revealed in growth order at its speed (a down bolt ~0.14 s, a crawler ~0.5 s),
  with the newest steps brightest. Then the return stroke lights the whole tree at once and fades over ~4 frames. Then come 2–4 re-strikes (3–5 for intra) at ≥35 ms gaps
  (lognormal round 60–70 ms, or 45 ms for intra) down the struck path, with a share of the branches re-lit each time. A third of flashes hold a continuing glow. The channel
  stays dimly warm between strokes. The model grows a share a frame, timed by the clock, so a flash is the same at 30 or 144 fps.
- **Drawn on the card** (src/flight/gpu-lightning-glsl.js, gpu-lightning-draw.js): each lit stretch is a ribbon facing the camera, added to the frame after the air.
  - The white core is never under a pixel and goes above white on a float frame, so the glare blooms it. A brighter stroke reads wider.
  - A blue-violet glow surrounds the core.
  - Cloud in front dims it by the march's own transmittance at its distance (bilinear over the four rays round the pixel). The glow widens and softens the more cloud is in front (the lampshade).
  - Anything solid drawn nearer hides it.
- **The cloud lit from inside**: each flash hands the march its own lights. That is the glow where it begins, then the leader's moving tip, then four along the struck path in
  a stroke. These get first claim on the march's 12 light slots, ahead of the random flickers.
  - **Lampshade spot**: the march scatters only once, but light deep in a deck random-walks out. So a flash under the main deck's top also puts a soft spot on the tops, as wide as it is deep. A deep flash adds a second spot on the NH4SH deck's top.
- **Light on models**: the models' pass (AIRLIGHT) gets each flash's struck path as its line light, where it really is. Ships, Sagan Spire and the carrier light from the right side.
- **Thunder** comes from the channel as it lies: its true 3D distances from you when the first stroke lands. A flash more than 27 km away (HEAR_KM) sends none.
- **The processor path** follows cheaply: the same 3D channel, projected and plotted a pixel wide. The struck path is wider in a stroke, dimmed by its cloud, and hidden behind solids.
- The cloud race's screen-laid bolts (src/ui/pilot/cloudrace.js) are unchanged and still drawn by the old pass. A 3D flash carries `b3: true`, and every consumer checks for it.

## Shots (SwiftShader, 320 x 180, the game's own renderer: `node tools/lightning-shots.mjs`, `--realgpu` for the card)

- `strip.png`: one bolt from the main deck down past you, at night, between the decks (-20 km), 20 km off. Read left to right, top to bottom:
  - frames 1–3: the leader creeping down, forking (-91, -46, -7 ms);
  - frame 4: the first stroke;
  - frames 5–6: fading (+35, +70 ms);
  - frames 7–15: three re-strikes (at 165, 234, 269 ms), each shown just before, at, and 40 ms after, with branches dropping in and out and dim in between.
  - The brownish frames 7–10 are the air's own random intra-cloud flickers (an older system, gpu-air.js flashSources), not this bolt.
- `night-between-down.png`: the same kind of bolt, 18 km off, in one frame.
- `night-between-crawl.png` / `-off`: a crawler webbing across the main deck's base overhead, the base lit; `-off` is the same moment with no flash. `night-between-crawl-leader.png`: its leader 250 ms before the stroke.
- `night-inside-intra.png` / `-off`, `night-inside-down.png` / `-off`: inside the main deck (+2 km). The channels are hidden by the cloud; what you see is the cloud lit lavender from inside.
- `night-tops-intra.png` / `-off`: from over the decks (+25 km, looking down). An intra-cloud flash is a diffuse spot on the tops with a pinprick of core.
- `night-tops-deep.png` / `-off`: a deep flash 70 km off and 90 km down, a wide faint glow on the tops.
- `night-spire-crawl.png` / `-off`: at the Sagan Spire's height (+18 km). A crawler under the tops lights a soft patch of them. (giant-shots draws no models, so the spire itself isn't in the picture.)
- `night-water-deep.png` / `-off`: down at the water deck (-47 km), a deep flash glowing in its deck.
- `day-between-down.png`: by day, between the decks.
- `day-flash.png`: the old "flash" view (+6 km over the clouds). A bolt 25 km off under the deck's top is hidden by the deck, as it should be.
- `shots.json`: every shot's frame time, stretches drawn and readbacks.

## Numbers

| | |
|---|---|
| Stretches a flash draws | 130–390 (cap 4096 a frame; three flashes at once at most) |
| Card | one instanced draw of ≤ 4096 quads and one texSubImage of ≤ 128 KB a frame while a flash shows; **zero readbacks** (every shot, and the play test). Not timed on a real card here (SwiftShader has no timer). Estimate for a 3060 Ti: < 0.1 ms. |
| SwiftShader frame, flash vs none (same views, `shots.json`) | 45–82 ms with a flash, 47–87 ms without: within its noise |
| giant-air-cost (SwiftShader) mavis:flash / inside / tops25 | before 125.5 / 104.2 / 90.4 ms; after 84.6 / 93.8 / 79.4 ms (march and over unchanged in kind; the old flash view's bolt is now under the deck) |
| Processor (Node, warm) | mean 0.1–0.3 ms a frame over a flash's life; on the ~8 frames of a leader the breakdown model costs ~2–2.8 ms a frame (≤ 30 steps, chiefly the φ^η pull over every candidate cell) |
| Play test `node tools/mavis-playtest.mjs --step lightning` | 8/8: 49 bolts in 147 s of game time, thunder for all 49, delays 6–24 s |

## For the owner to judge

- **At night and between the decks** it should now read as lightning in the storm: the leader, the blazing stroke, re-strikes, the deck lit. Judge it on the real card with
  the float frame's glare on (the shots here have no bloom).
- **By day and inside the main deck**, the channel is hidden (correct), and the cloud's brightening is modest. The march caps its inside glow at 0.5 and dims it by day
  (gpu-air-glsl.js glowAt, the air re-tune's file, left alone here). If you want more in-cloud drama by day, lifting that cap is a one-line change for the re-tune.
- **The deep flash from above** is a faint wide glow. It could be brighter if you want Galileo-style spots to stand out.
- **The glow's color** leans slightly violet (FLASH_LOOK.tint in gpu-lightning-draw.js): our nod to a hydrogen air's Balmer lines. The core is white.
- **The leader's pace** is real for a channel this long (2×10⁵ m/s down, 10⁵ m/s for crawlers), not slowed for show.
- **Rough**: the leader frames cost the processor ~2–3 ms each (the 2D breakdown model); a faster DBM would remove that. The cloud race still uses the old screen-laid bolts.

## Superbolts, sprites and elves (added 2026-12-29)

The owner asked for the two realistic gas-giant kinds still missing. RESEARCH.md sections 5 and 6 have the physics, Juno's flashes and the color argument.

- **Superbolts** (`lightning3d.js` kind `super`). A rare, extra-energetic deep flash in the water deck.
  - **Rate**: a roll of its own (`superChance`), only under a storm of 0.35 or more, more toward the poles. At most 8 % of the deep flashes, a quarter of that at the equator. At the strongest polar storm that's one every ~5 minutes.
  - **Strokes**: 3–6 re-strikes nearly as strong as the first. The first holds a 0.22–0.5 s continuing current.
  - **Light**: the deck is lit from below with lampshade spots up to 90 km wide, so the cloud bank blazes from inside and shows a wide patch from above.
  - **Thunder**: a long, deep roll (no crack, 110 Hz low-pass, a 4 s+ echo tail). You hear it only within 27 km, which means down between the decks.
- **Sprites and elves** (`src/flight/tle3d.js`). Set off by superbolts (98 % of them, 1.8 sprites and 1.6 elves each on average) and by the strongest fifth of deep flashes (15 % of all of them).
  - **Sprites**: columns with pink tops and blue-violet tendrils, 240–345 km over the 1 bar level.
  - **Elves**: blue-violet rings 325–345 km up, growing to 160–420 km radius.
  - **Timing**: elves are held 60 ms, sprites 35–60 ms with their tops lingering. That way 60 fps sees them.
  - **Visibility**: faint and additive, hidden by day and behind cloud.
  - **Cost**: drawn by the flash pass as a second instanced draw from the same texture rows. No new program and no readbacks.
- **Seen from high up**: deep flashes and superbolts are now rolled at any height in the air, not only under 80 km. From high up they're placed out toward the horizon (40 + alt × 3–11 km, at most 900 km), so their sprites are in view.
- **Tests**: `tests/lightning-tle.test.mjs` (7) covers rates, placement, triggers, timing at 60 fps, determinism, day and night, and packing. `tests/lightning3d.test.mjs` is unchanged and passes.

### Shots (SwiftShader; `node tools/lightning-shots.mjs --only super|tle|tlestrip`, add `--realgpu` for the card)

- `night-inside-super.png` / `-off` / `-cc`: from inside the main deck (+2 km). A superbolt 20 km off in the water deck lights the whole deck from below. `-cc` is 120 ms later, during its continuing current.
- `night-between-super.png` / `-off`: the same superbolt from between the decks (-20 km).
- `night-tops-super.png` / `-off`: from over the decks (+25 km). A superbolt 70 km off is a wide glowing patch across the tops. Compare `night-tops-deep.png`.
- `night-high60-sprite.png`, `night-high150-sprite.png`, `night-orbit-sprite.png` (each with `-off`): a sprite over a superbolt 700–900 km off, seen from 60 km up, 150 km up and a 500 km low orbit, at night.
- `night-high150-elf.png`, `night-orbit-elf.png` (each with `-off`): an elf ring.
- `tle-strip.png`: a superbolt with its elf and sprite from 150 km up, over time. Frame 1 is the leader (-48 ms). Frames 2–4 are the stroke, with the elf growing over three frames. Frames 5–9 are the sprite at 60–145 ms: held, then the tendrils fading. Frames 10–12 are the pink tops lingering while later strokes land (171–291 ms). Frame 13 is everything over.

| Superbolt / TLE numbers (SwiftShader, median of 3) | |
|---|---|
| Ribbons | superbolt channel 258–371; a sprite (3 columns) ~130–230; an elf 64 |
| Frame with / without | inside 74.0 / 71.5 ms; tops 78.9 / 72.6; 150 km sprite 50.0 / 40.3; orbit sprite 81.4 / 73.9; orbit elf 78.7 / 75.0 (SwiftShader noise is ~±10 ms) |
| Readbacks | 0 in every shot |

### For the owner to judge (superbolts and TLEs)

- **How bright the superbolt's blaze from inside is.** Inside the deck it saturates the march's in-cloud glow cap (`glowAt`, the air re-tune's file), so the stroke and its continuing current look alike (`night-inside-super` vs `-cc`). On the card with bloom it should read bigger. Lifting the cap is the re-tune's call.
- **The sprites' color and faintness** (`TLE_LOOK`): pink tops and blue-violet tendrils, the colors argued in RESEARCH.md section 6 and unverified. Judge whether they're faint enough. Real ones are barely naked-eye objects.
- **The elf ring** is held 60 ms (real ones last under 1 ms) and reads as a soft blue halo. Say if it's too strong.
- **Rarity**: a superbolt every ~5 minutes at best under the strongest polar storm, and rarer elsewhere. Raise `SUPER.roll` if it's too rare to ever see.
- **Rough**: TLEs are card-only (the processor path draws the superbolt as a deep flash, with no sprites). From a true orbit (outside the 600 km air) nothing is drawn. Sprites need night at their place; dusk is a 0.16 ramp.

## The ice giants' deep lightning, walking lightning, the hidden flashes, and the hull's voice (added 2026-12-30)

RESEARCH.md sections 7-9 have the physics and the numbers. In short:
- **The ice giant beside Mavis 1102** (and Uranus, Neptune, a generated ice giant) rolls deep flashes far below under any sky (`lightning3d.js GIANT_LIGHTNING`): one every ~33 s at
  the equator, ~8 s toward the poles, up to 3 times as often under a storm (Neptune a third as often). 30-400 km off, mostly ~230 km: a diffuse flicker through the haze of the decks
  under you. Within 90 km six in ten show their channel crossing the gap from the NH4SH deck to the water deck (kind `gap`, ~50 km in the ice giant); 2 % are superbolts. Silent
  past 27 km, as every flash.
- **Walking lightning** (kinds `spider`, `mega`): long level channels creeping along the main deck's base or through its towers, the tip at 18 km/s (a 10-60 km spider walks
  0.5-3 s), re-lit behind the tip by recoils every 60-450 ms, then 1-3 strokes; a megaflash 100-700 km over 2.5-17 s. In every giant under a storm (one every ~12 s in a full storm),
  and in the ice giants' background. A long rolling thunder when near.
- **The deck's old flickers and storm-cell glows are real hidden intra-cloud flashes** (`cloudGlows`): a real flash's timing, lit through the bolt glow, heard faintly within 27 km;
  measured over 40 night frames they light the deck as the old ones did (mean 5.5 against 5.8 inside Mavis's deck).
- **The hull's voice** (`src/audio/hull-voice.js`, any craft in a giant's air, and the submersible under the sea): creaks and groans by the pressure against the hull's rating, pops
  in a fast descent, ticks as it settles. Held while the Redline Burn is lit (it has its own). **2026-12-31: they were 18-40 LU under the engines and nobody heard them; now measured and set against the
  engines (`tools/hull-voice-levels.mjs`, `docs/storm-finder/README.md` section 1), and the audio test page plays them on the real schedule.**

### Shots (SwiftShader; `node tools/lightning-shots.mjs --only ice|walk|glow`, add `--realgpu` for the card)

| Shot | What |
|---|---|
| `ice-below-deep-far.png`, `-near`, `-gap`, `-super` (each with `-off`) | the ice giant at night from between its decks (-40 km) looking down: a deep flash 220 and 70 km off, a gap channel 60 km off, a superbolt 160 km off |
| `ice-gap-across.png` | down at the water deck (-94 km) looking across the gap: the channel crossing it |
| `ice-tops-deep.png` | over the ice giant's decks: a deep flash 240 km off glowing up |
| `walk-spider-strip.png`, `walk-spider-inside-strip.png`, `walk-mega-strip.png`, `walk-ice-spider-strip.png` | walking lightning over time (8 frames, left to right): overhead from between the decks, from inside the deck (the moving band of light), a megaflash, the ice giant's |
| `glow-*-strip.png` | the hidden flashes alone (8 moments 137 ms apart) |

The `-off` twins are drawn at their own moment, so their hidden flashes differ: compare the flash, not the whole frame. Zero readbacks in every shot.

### For the owner to judge
- **Listen for** the hull in the ice giant: near the cloud tops a thin creak every minute or so; at the NH4SH deck (2.7 bar) every half minute; at the water deck (5.7 bar, 0.7 of an
  8 bar hull) a creak every ~7 s and a low groan every ~25 s with a rumble; below it, past the rating, both every few seconds and deep. Dive fast (300 m/s or more) at the lower decks
  for the pops, then level off for the ticks. In the submersible (rated 250 m): pops every few seconds descending at 2 m/s, a creak every ~20 s at 100 m and every ~4 s at 250 m, groans from ~150 m (every ~7 s at 250 m).
- **The far deep flashes** are faint by design (the ice giant's haze swallows them past ~150 km); say if you want them brighter or nearer (`bgDist`, `GIANT_LIGHTNING.uranus.bg`).
- **The hidden flashes' thunder** adds a soft rumble bed in a storm (Mavis's play test: 169 thunders for 42 bolts in 128 s of full storm). Say if it's too busy (`glowThunder`'s loudness).
- **Rough**: all of this is card-only (the processor path keeps its picture; its thunder and hull sounds play either way). The megaflash's breakdown model is coarse (cells ~7 km).

## The channel as a ribbon (added 2027-01-02)

The owner, in the great storm: bright dots at every kink, each with its own little cross of glare; far bolts straight segments with corners; a square glare blob where a big bolt
enters the cloud. Then: "I actually like the way the lightning looks except for the little dots, but I am curious to see how you make it more realistic." The cause of the dots:
each stretch was drawn as its own capsule, round at both ends, so at every kink two ends overlapped under added light (twice as bright, past the glare's cross threshold of 1.6
times white with the core gain of 3.2). RESEARCH.md section 10 has what real channels show.

**Two looks, switchable** (lightning3d.js `BOLT`): the default is **realistic** (the owner, 2027-01-02: "the lightning, whatever makes it more real"); `?bolt=classic` in the address
brings back the earlier look with the dots gone, so both can be compared in play. Card only; the processor keeps its picture either way.

Both (the fix):
- **One ribbon a channel** (lightning3d.js `packFlashes`, `chainOf`; ribbon-rows.js; gpu-lightning-glsl.js): the tree laid as chains end to end, each piece knowing the pieces
  before and after it and keeping only its side of each joint's bisector, so the pieces tile the channel with no overlap. The light and width run smoothly through every joint;
  a branch fades in from its fork (no dot there either); a chain's own ends stay round. The sprites' and elves' pieces (an elf's ring) are linked the same way.
- **The cloud looked up per piece**: the cloud's transmittance before the channel is worked out per piece end in the vertex shader, no longer at every pixel of every glow
  (about 9 times fewer record searches); pieces wholly off the picture are left out.

Classic (default): one piece a stretch as before, each stretch's own brightness (the same seeded spread as before, now blended through its joints instead of stepping), the old
core (gain 3.2), glow (7 px, drawn on the same pieces) and far dimming (0.4), no warmth. Timing, restrikes, thunder and the light slots untouched.

Realistic (`?bolt=real`, `FLASH_REAL`, `RIBBON`):
- **Kinks at every scale**: each stretch halved with seeded sideways pushes until its pieces are ~4 px on the picture or 8 m long, so no straight piece shows at any distance;
  the kinks fixed on the channel (finer ones only add as you near); at most 1,800 core pieces a frame (past it every stretch halved once less).
- **Light along the channel**: a slow unevenness (0.45 km and 0.08 km) redrawn at each stroke; branches dimmer and thinner by their current; restrikes down the same channel (as before).
- **Core and glow**: core gain 1.7, so a stroke sits at white or a little over and the glare's cross is left to what is truly blinding (a near first stroke, a superbolt); the
  glow on coarser pieces (~14 px), wider for more cloud before it and a stronger current; inside cloud the core fades as T^1.5 and the glow spreads (crisp only in clear air);
  a far channel dimmed to 0.55 at most.
- **Afterglow**: the channel's light between strokes turns from white-blue to a faint orange-red as it cools (`RIBBON.cool` 30 ms).
- Processor: ~0.1-0.3 ms a frame for a bolt on screen (Node median), 0.44 ms with a whole near bolt at the budget (classic: a few hundredths). No readbacks in either.

### Shots (SwiftShader; `node tools/lightning-shots.mjs --only ribbon --tag classic --bolt classic`, `--tag real --bolt real`; add `--realgpu` for the card)
- `ribbon-before-classic-real.png`: three columns, before (the dots), classic fixed (the default), realistic; top to bottom: a bolt 4 km off, one 40 km off, one leaving the main
  deck's base overhead (looking up), a spider mid-walk, the second stroke down the same channel, the afterglow 70 ms after the last stroke, a bolt 5 km off from inside the deck.
- `ribbon-zoom.png`: the near, deck and far bolts enlarged, the same three columns.
- Cost pairs (`--only ribboncost`: each view with its flash and without, in turns, the median difference): on SwiftShader the pairs scatter by +/-25 ms, too much to see this
  pass in; run it on the card: `node tools/lightning-shots.mjs --only ribboncost --tag classic --rounds 8 --realgpu` (and `--tag real --bolt real`).

### For the owner to judge
- Classic: whether any joint still shows a dot (on the card, at 1X HIGH). The big and far bolts lose the overexposed blob they had where the channel enters the cloud: that blob
  was the same overlap as the dots (a far bolt's pieces are 1-3 px long, so nearly every pixel was a doubled joint), so it goes with them. Say if you want that far glow back as
  a deliberate glow (`FLASH_LOOK.glowPx`, or a stronger glow for far channels).
- Realistic (`?bolt=real`): whether it reads as more real; brightness (`FLASH_REAL.core`; 2.2 gives glare crosses on near strokes again, along the channel), kink scale
  (`RIBBON.px` 4, `RIBBON.jag` 0.2), the afterglow color (our reading of a cooling channel, not a measured color: `FLASH_REAL.warmCore`).
- Pick one and it becomes the default (`BOLT.real`), or keep both as a setting.
- **Rough**: the spider's leader phase is faint by design (leaders are far dimmer than strokes); the processor path still draws the old beaded lines.
