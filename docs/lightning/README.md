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
