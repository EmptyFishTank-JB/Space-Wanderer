# Lightning on Mavis 1102: research

The owner's ask: Mavis 1102's lightning looks fake. Before this work a bolt was grown by the dielectric breakdown model (src/flight/lightning.js: good physics) but then laid
on the picture as a 2D pattern in screen pixels (render.js spawnBolt: a box of the view) and drawn over the frame. So it never sat in the storm: it slid with the camera, the
cloud in front of it did not hide it, and its light on the clouds came from a guessed place. This note covers the physics, what the gas giant missions found, how games and
papers draw lightning, and what fits our card path. It ends with the design that was built (docs/lightning/README.md has the numbers and shots).

Sources: web search worked in this session for a few hosts. The facts marked **[checked]** were confirmed against a source found this session (listed at the end). Everything
else is from the standard literature as I know it (chiefly Rakov and Uman, *Lightning: Physics and Effects*, 2003; Uman, *The Lightning Discharge*); those numbers are widely
quoted but **I could not open the books or papers here**, so treat them as textbook values, not checked quotes.

## 1. Real lightning (Earth)

### The flash, step by step (a negative cloud-to-ground flash, the best studied)

| Stage | What happens | Numbers (textbook) |
|---|---|---|
| Preliminary breakdown | Inside the cloud, between the main negative charge (~-10 to -20 °C) and the small lower positive charge. No channel to see from outside; the cloud glows faintly from inside. | a few ms to ~10s of ms before the leader leaves the cloud base |
| Stepped leader | A channel pushes down in jumps. Each step lights brightly at its tip for ~1 µs, the channel behind it stays faint. It forks: most branches stall, one wins. | step length 10–200 m (typ. ~50 m), 20–100 µs between steps **[checked: 10–200 m, 40–100 µs; near ground 3–50 m, 5–50 µs]**; mean speed 1–2×10⁵ m/s (range 10⁵–2×10⁶); ~20–35 ms to cross a few km; leader light 20–100 times weaker than the return stroke **[checked]** |
| Attachment | An upward leader meets it tens of meters above the ground. | — |
| First return stroke | A wave of current runs up the channel already made, lighting it from the bottom up. The whole visible channel goes blinding, branches too (they drain into it), the main channel brightest. | speed 1/3–1/2 c (~10⁸ m/s): the whole channel lights inside one video frame; peak current ~30 kA (median); channel core ~30 000 K, peak light within µs, falls by ~100 µs; channel stays luminous ms |
| Continuing current | In 30–50 % of flashes a stroke is followed by a steady current: the channel glows for tens to hundreds of ms. | 100 A–1 kA, 10–300 ms |
| Dart leader | Between strokes, a continuous (unstepped) leader runs down the old, still warm channel. It ignores the branches. | ~10⁷ m/s, 1–2 ms |
| Subsequent return strokes | Down the same main channel: the "flicker" of a flash. Sometimes a new branch takes a new path for the last stretch (a forked flash). | 3–5 strokes per flash on average (up to ~20+); gaps between strokes ~60 ms geometric mean (range a few to a few hundred ms; one source this session gave ~40 ms typical **[checked]**); subsequent peak currents ~10–15 kA (about 1/3 to 1/2 of the first); flash lasts ~0.2–0.5 s, up to ~1 s **[checked: ~200 ms typical]** |

So, from the camera's point of view at 60 fps (16.7 ms a frame):
- the cloud lights faintly from inside first (preliminary breakdown);
- the stepped leader creeps for only ~2 frames on Earth (a short bolt) but much longer for a long channel: time = length / ~2×10⁵ m/s, so 40 km takes 0.2 s;
- the return stroke lights the whole channel at once, branches included, in one frame, then decays over 2–3 frames (the luminous channel plus the camera's and eye's persistence);
- 2–4 more strokes follow at ~40–100 ms gaps, each down the main channel only, weaker; between them the channel falls back to dim or dark;
- some strokes hold a dimmer continuing glow.

That is exactly what the owner's reference frames show (the cloud glowing before the channel; a forked leader for 2–3 frames; a blazing stroke; re-strikes with branches in
and out; dim between). Its leader is slowed down for show; ours does not need to be, because Mavis's channels are tens of km long.

### Other kinds
- **Intra-cloud (IC)** flashes are ~3/4 of all lightning (IC:CG 3:1 to 10:1). They are bilevel: a vertical channel joins the upper positive and the main negative charge
  and then spreads horizontally in both. Most are never seen as a channel, only as the cloud lighting up from inside, with **K-changes** (recoil leaders, 10⁶–10⁷ m/s, ~1 ms)
  re-lighting old branches in flickers over 0.2–0.5 s.
- **Cloud-to-cloud / cloud-to-air**: channels between cells or out into clear air.
- **Spider lightning / anvil crawlers**: long horizontal channels that creep along the underside of stratiform cloud and anvils at roughly leader speed (~10⁵ m/s), visibly
  branching across the sky for a second or more. They can run tens to hundreds of km (the WMO records are a 768 km flash, 2020, and a 17.1 s flash).
- **Positive CG**: rarer, often from anvils, one big stroke with long continuing current.

### The channel's look
- **Radius**: the hot, conducting core is ~1–5 cm; the leader's corona sheath is meters wide. Seen from km away even the sheath is far under a pixel: what makes a bolt
  look "thick" is the eye's and camera's spread of an extremely bright line (glare, blooming) and scattering in the rain and haze round it.
- **Brightness along it**: uneven. The main channel carries the current, branches a fraction, twigs far less; tortuosity (kinks every few to tens of meters, ~16° mean
  bend) makes the brightness and width read as beaded.
- **Shape**: tortuous at every scale (fractal dimension of a channel ~1.1–1.3 in projection, of a branched flash ~1.5–1.7), with branches leaving at acute angles and
  pointing the way the leader went (down for CG, outward for crawlers).
- **Color**: the spectrum is lines of ionized nitrogen and oxygen (N II near 500 nm, O I 777 nm) and Hα (656 nm) on a hot continuum; the core is white, a near bolt reads
  blue-white or violet, a far one yellow to orange (the blue scattered out on the way). In a **hydrogen–helium** air, lab sparks and models put most of the visible light in the
  hydrogen Balmer lines (Hα red 656 nm, Hβ blue-green 486 nm) on a continuum: the core still saturates white; the glow round it is likely pinker or more violet than Earth's.
  (Textbook / lab analog; not checked here.)

### How cloud diffuses a flash (the lampshade)
A thundercloud has optical depth in the tens to hundreds. Light from a channel inside it random-walks: it comes out of the cloud top as a diffuse spot whose width is about
the depth the light came from (a channel 5 km down lights a spot ~10 km across), and the pulse is stretched from µs to ~100s of µs (Thomason and Krider 1982; Koshak et
al. 1994; Light et al. 2001: textbook, not checked). Practically: a channel a few hundred meters inside cloud is not seen at all; what is seen is the cloud glowing,
brightest round the channel's nearest stretch, its edges soft. From below, the cloud base glows with the channel's shape blurred.

## 2. Lightning on gas giants

### What the missions found
- **Voyager (1979)** saw lightning on Jupiter's night side and whistlers in the radio, showing it exists.
- **Galileo (1997)** imaged lightning on the night side in 26 storms. Each flash is a bell-shaped spot, half-width at half maximum **45–80 km** **[checked]**: scattered
  through the clouds above. Treating it as a point under a scattering layer puts the source **~75 km under the cloud tops, in or below the water cloud (~5 bar)** **[checked]**.
  Dyudina et al. (2002) modeled the scattering with a 3D Monte Carlo and found optical depth > 5 over the flashes **[checked]**. Galileo's flashes had optical energies of
  ~10⁹–10¹⁰ J and more (comparable to Earth's superbolts; textbook value).
- **Cassini** saw lightning on Saturn's night side and, in the blue filter, on the day side (Dyudina et al. 2010), and heard its radio static (SEDs) from storms in "Storm
  Alley"; the 2010–11 Great White Spot flashed at rates of several to ~10 a second. Flashes at Saturn also come from the water cloud (~8–10 bar there). (Not checked here.)
- **Juno, radio**: the Microwave Radiometer heard lightning at **600 MHz** (377 detections in the first 8 orbits), **mostly at high latitudes, none near the equator, most
  of all north of 40° N** **[checked]**: lightning follows moist convection, which is strongest near the poles. The Waves instrument found rapid whistlers at rates
  comparable to Earth's storms (Kolmašová et al. 2018; not checked).
- **Juno, light** (the Stellar Reference Unit, Becker et al. 2020): **small flashes, 10⁵–10⁸ J** optical **[checked]**, some lasting **~5.4 ms**, with gaps of **tens of ms**
  between flashes **[checked]**, at **6.1×10⁻² flashes per km² per year**, more than ten times any rate seen before **[checked]**. Some spots are so small they must come
  from **above the 2 bar level, where liquid water can't exist** **[checked]**: "shallow lightning".
- **Mushballs** (Guillot et al. 2020): in strong updrafts, ammonia dissolves into water ice high up, making a **liquid ammonia–water mix (about 1/3 ammonia)** at ~1–2 bar that
  freezes into slushy hail ("mushballs") which falls deep and evaporates **[checked]**. Charge separation between those and ice crystals is what drives the shallow lightning.

### What that means for our decks
Mavis 1102 uses deck layout 2 (atmosphere.js LAYOUTS[2]; heights over the 1 bar level):

| Deck | Height | Pressure | Lightning there |
|---|---|---|---|
| haze / veil | +38 km | ~0.2 bar | none |
| Sagan Spire | +18 km | ~0.5 bar | above the weather: sees the decks' tops lit from below |
| main (ammonia) deck | -5 km (base ~-10) | ~1.2 bar (base ~1.5) | **shallow lightning** (mushball storms): small flashes, often seen only as the deck glowing; channels near the base that run along it (crawlers) |
| NH4SH deck | -33 km | ~2.7 bar | bolts down from the main deck end here or pass through |
| water deck | -64 km | ~5.7 bar | **deep lightning**: the big flashes Galileo and Cassini saw; rare, very bright, seen from above as wide diffuse glows through everything over them |

Flash rates: Juno's 6×10⁻² per km² per year over storms is 2×10⁻⁹ per km² per second. Over a storm 50 km round you (~8 000 km²) that is a flash every ~17 hours: far too few
for a game. Like every storm in fiction we play the stormy cell's local rate, which on Earth reaches ~1 flash a second over a big cell; our rate stays the existing one
(render.js storm: rolled 8 times a second, up to 5 % a roll with the storm's strength), and the giant's own storm list (stormFlashes) carries the polar weighting.

## 3. Rendering methods

| Method | What it is | Fit for us |
|---|---|---|
| Midpoint displacement (Reed and Wyvill 1994 style; most games) | Split a segment, push the middle sideways by a random fraction of its length, repeat; fork with a chance at each split. | Very cheap, any detail level, but the shape is "a jagged line with forks": no field, branches look random. Good for **refining** a coarse channel into fine kinks. |
| L-systems | Grammar rules for segment, fork, angle. | Cheap, controllable, looks designed. |
| DLA / dielectric breakdown model (Niemeyer, Pietronero and Wiesmann 1984; Kim and Lin 2004 "Physically based animation and rendering of lightning") | Solve Laplace's equation for the potential, grow the channel cell by cell with chance ∝ φ^η. | The physically grown shape: branches that compete and stall, the winner striking the target. Costly in 3D (a Laplace solve per step). **We already have it in 2D** (lightning.js), ~13 ms for a 32×48 bolt in cold Node, so grown over several frames. |
| "Fast lightning" (Kim and Lin 2007, adaptive meshes; Matsuyama et al. 2004) | DBM on adaptive grids or rational-function approximations: interactive rates. | We don't need it: the 2D DBM grown over a few frames is fast enough, and 3D is done by **embedding** the 2D tree and displacing it out of plane. |
| Animation | Reveal the tree in growth order for the leader (Kim and Lin), then a stroke along the struck path, then re-strikes. | Matches the physics table above. |
| Drawing the channel | Camera-facing ribbons (a quad per segment, widened to at least a pixel), an HDR core and a soft glow, a bloom pass for the halo. | We have instanced segment passes already (wisps, bolts). A float frame (frame.js 'hdr') has the glare pass: a core above white blooms by itself. |
| Hiding by cloud | Depth-test against the cloud. Volumetric renderers march to the bolt's depth. | Our march keeps every ray's records (the light and transmittance T along the ray): **T at the bolt's own distance** is the exact cloud-in-front test, soft and correct; it costs a short binary search per lookup (gpu-air-glsl.js alongRay). |
| Lighting the cloud | A point or line light inside the ray march (in-scattering by its distance), often with multiple scattering faked by a wide falloff. | The march already reads up to 12 lights (uFl, glowAt: a Gaussian round each) on the card. A channel becomes a few lights along it; the leader's tip is a moving light. |

Our budget: the deep Mavis frame is ~12.7 ms on the owner's RTX 3060 Ti; target 60 fps (16.7 ms). Zero readbacks.

What each part would cost on the card (estimates for a 3060 Ti; SwiftShader numbers are in the README):
- the ribbons: ≤4 096 instanced quads at 320×180, a few thousand fragments with overdraw; the cloud lookup in the vertex shader (four rays' binary searches per vertex): **~0.05–0.1 ms**;
- the lights in the march: the 12 slots are already looped; more slots used costs nothing new (they were filled by flickers anyway): **~0 ms**;
- processor side: the DBM grown ≤ 25 steps a frame (~1 ms cold, less warm), the channel embedded once (~0.2 ms), the segments packed each frame (≤4 096 × 8 floats, one
  texSubImage): **~0.3 ms a frame while a bolt is alive**.

## 4. Recommended design (built)

1. **Channels in 3D, in the giant's turning frame** (src/flight/lightning3d.js, pure and seeded). A strike picks a kind and a place 2–25 km from the eye, then grows the
   existing 2D DBM tree (its physics kept) and embeds it in 3D: laid in a plane through the storm (vertical for bolts, horizontal for crawlers), each cell pushed out of the
   plane by a smooth seeded wander, then every segment refined by midpoint displacement into fine kinks; branches thinner and dimmer by their order, twigs at the tips.
   Points are kept in body-fixed km (the giant's T0/T1/T2 axes), so a bolt stays where it struck while you fly and the world turns.
2. **Kinds for Mavis**: crawlers along the main deck's base (long, horizontal, slow leaders at ~10⁵ m/s); intra-cloud flashes inside the main deck (short channels, mostly
   hidden, the deck lit from inside, K-flickers); bolts down from the main deck into the NH4SH deck (and on to the water deck now and then); rare deep flashes in the water
   deck (a big light, no visible channel unless you're down there, glowing up through the decks).
3. **Timing from the physics** (lightning3d.js flashPlan): preliminary glow (40–150 ms), the leader revealed in growth order at its speed (the tip brightest, a few faint
   forks), the return stroke (all at once, branches included, decaying over ~3 frames), then 2–4 re-strikes at ~35–120 ms gaps down the main channel (a few branches
   dropping in and out), sometimes a continuing glow, dim between strokes.
4. **Drawn on the card** (gpu-lightning-glsl.js, gpu-lightning-draw.js): each segment a camera-facing ribbon in camera meters, never under a pixel (fainter instead), an
   HDR core plus a soft glow; dimmed by the cloud in front of it (the march's own T at its distance, from the four nearest rays), its glow widening as more cloud lies in front
   (the lampshade), hidden behind solid things drawn nearer. Additive.
5. **The cloud lit from inside**: each bolt hands the march up to 4 lights along its channel (the leader's tip while it grows), sized by the channel and the kind (a deep
   flash a wide one); the models' pass gets each bolt's main channel as its line light (AIRLIGHT), so ships, Sagan Spire and the carrier light up by the bolt's real place.
6. **Thunder** from the real 3D channel at the return stroke (thunderFrom over its segments' true distances from the eye); flashes beyond hearing (> 27 km) send none.
7. **The processor path** follows cheaply: the same channels projected and plotted as lines (its look unchanged otherwise).

Expected cost: < 0.1 ms on the card a frame with two bolts alive, ~0.3 ms of processor time while a bolt grows, zero readbacks.

## 5. Superbolts (added: built)

- **What**: optical flashes far brighter than a typical Earth bolt. Voyager's and Galileo's night-side images gave Jupiter flashes up to ~10^12–10^13 J (total energy; the
  optical share is a small fraction), against ~10^9 J for an Earth bolt (textbook and the owner's brief; **not checked** this session). On Earth "superbolts" (the top
  ~0.1 % of optical energy) are often positive strokes with a long continuing current.
- **Where**: the deep water cloud (~5–6 bar), under the strongest moist convection, which Juno's radio found mostly at high latitudes (section 2, **[checked]**).
- **Built** (`lightning3d.js` kind `super`, never rolled by `kindOf`): its own roll, `superChance`, 0 under a storm weaker than 0.35, at most 0.0004 × storm a roll
  (8 rolls a second), weighted 0.25 at the equator to 1 past 60° latitude, so at most 8 % of the deep flashes' rate (0.005 × storm) and a quarter of that near the equator:
  at the strongest polar storm one every ~5 minutes. In the water deck (the deep flash's placement), 14–22 km long. Timing: 3–6 re-strikes almost as strong as the first
  (0.55–0.95), the first stroke holding a 0.22–0.5 s continuing current, another a shorter one. It lights the cloud with `bright` 3.2 (deep 1.6), lights reaching
  1.4 × 30 km, and lampshade spots on the main deck's and the NH4SH deck's tops up to 90 km wide (a deep flash: 60). The picture's range compresses the real ×1000.
- **Thunder**: from its channel as it lies, then made a long, deep roll (no crack, low-passed at 110 Hz, louder, a 4 s+ echo tail). Heard only within `HEAR_KM` (27 km),
  as every flash: the sound drops thunder past 30 s of delay and the Mavis play test checks that. So you hear one only down between the decks or near the water deck.
- **High up**: deep flashes and superbolts are now rolled at any height in the air (before: under 80 km), and seen from high up they are put out toward the horizon
  (`deepDist`: 40 + alt × (3–11) km, at most 900 km), so their sprites show in the same view.

## 6. Sprites and elves (transient luminous events; added: built)

On Earth a big stroke (often a positive one with a large charge moment) is followed, high over the cloud, by: an **elf** (the stroke's radio pulse heating the lower
ionosphere: a ring expanding to ~300 km across at ~90 km up, under 1 ms) and a **sprite** (the quasi-static field after the stroke breaking down the thin air: columns
with glowing tops and tendrils hanging down, ~50–90 km up, a few to tens of ms, starting a few to tens of ms after the stroke). Textbook; not checked here.

**Jupiter**: Juno's UVS saw 11 bright, brief UV flashes, average duration **1.4 ms**, at about **260 km above the 1 bar level**, dominated by **H2 emission**, tentatively
sprites, elves or sprite halos (Giles et al. 2020, *JGR Planets* **[checked]**; NASA said they sit ~300 km over the water cloud **[checked]**). Yair et al. (2009) worked out
that sprites are possible in H2–He airs, higher than on Earth (the density sets the height) **[checked]**.

**Color, our choice** (no one has seen it in visible light: **unverified**):
- Yair et al. (2009) predicted the strongest visible emission from **atomic hydrogen's H-alpha at 656 nm (red)** and helium lines near 447, 587 and 706 nm **[checked]**.
- Lab streamers in Jupiter-like H2–He mixtures (Dubrovin et al. 2010) gave a spectrum **dominated by continuum in the UV** (H2's dissociation continuum, whose tail reaches
  the violet and blue) **[checked, from a search summary]**; Juno saw H2's Lyman and Werner bands, which are far UV and invisible.
- So we draw the bright, fast parts (a sprite's tendrils and an elf) **blue-violet** (the continuum's visible tail), and a sprite's body and lingering tops **pink**
  (H-alpha with some blue: what a hydrogen discharge looks like to the eye). On Earth the tops are red and the tendrils blue for N2's reasons; the layout is the same.
- Faint: no white core, an additive glow (`TLE_LOOK` in `gpu-lightning-draw.js`), hidden by day (dimmed by the sky's sunlight at the flash's place) and by the cloud
  in front (the march's own transmittance, as the bolts).

**Built** (`src/flight/tle3d.js`, planned from the parent flash's seed):
- **Triggers**: a superbolt's first stroke (sprite 85 %, elf 75 %), its later strokes (sprite 30 % with a continuing current or peak > 0.8, else 10 %; elf 25 % × peak);
  the strongest fifth of deep flashes, first stroke only (sprite 60 %, elf 45 %). Never the near kinds. Over 300 seeds: 98 % of superbolts (1.8 sprites and 1.6 elves each on average) and 15 % of deep flashes.
- **Heights** (× the giant's deck scale, 1 for Mavis 1102): sprite heads 290–305 km, tendrils down to 238–258 km, tops to 325–345 km; elves 325–345 km. Juno's 260 km
  sits in the tendrils' range; the elves' height is a guess from Earth's ordering (elves over sprites).
- **Size**: sprites 1–3 columns (3–7 for a superbolt), spread 16–52 km, 8–45 km off the parent; elves a ring growing to 160–260 km (280–420 for a superbolt) radius,
  9–17 km thick, following the sphere's curve.
- **Timing**: elves 0.3 ms after the stroke, shown 60 ms (3–4 frames, growing and fading: real ones last under 1 ms, so this is held for 60 fps); sprites 3–30 ms after
  their stroke (up to 40 ms more under a continuing current), held 35–60 ms, then the body fading over 30 ms, the tendrils faster, the tops over 80–160 ms (a guess for
  "lingering longer in H2"). The flash is kept alive until the last has faded.
- **Cost**: 64 ribbons an elf, ~40 a sprite column, drawn by the flash pass as a second instanced draw of the same texture (no new program, no readback).

## 7. Ice giants (added 2026-12-30: built)

**What Voyager 2 found** (the only spacecraft to visit either; Aplin et al. 2020 review, from search summaries of it: **[checked, from a search summary]** unless marked):
- **Uranus (January 1986)**: the planetary radio instrument recorded **~140 impulsive bursts** at 0.9-40 MHz, the "Uranus electrostatic discharges" (UED, named after
  Saturn's SEDs; Zarka and Pedersen 1986), **mean duration 120 ms**, all within about 600 000 km of the planet. **No whistlers and no optical flashes** were seen on its night side.
  Uranus's sferics were **more common and more energetic than Neptune's**.
- **Neptune (August 1989)**: **16 whistler-like events** at 6-12 kHz near closest approach (Gurnett et al. 1990), whose dispersion fits lightning; their path suggests day-side
  lightning bouncing between the hemispheres. **Four weak sferics** at 18-31 MHz (Kaiser et al. 1991). Neptune's detection is called tentative. A flash rate estimated from the
  whistlers: **~2×10⁻⁴ flashes per km² per year, about 19 times lower than Jupiter's** as known then (search summary of Gurnett et al. 1990, its context truncated).
- **Where**: the ice giants' water clouds are expected **far deeper** than Jupiter's, hundreds of km under the visible cloud, and lightning is expected to peak above the water
  cloud's base; optical lightning would be hard to see, coming from the water or NH4SH clouds deep down **[checked, from a search summary]**. That their lightning is linked to storms
  (convection) is the usual reading; that Neptune, with its internal heat, shows less than Uranus is a known puzzle.

**What we built** (lightning3d.js `GIANT_LIGHTNING`, render.js `storm`): our decks sit at the same pressures on every giant (atmosphere.js `cloudBands`: the ice giant beside
Mavis 1102's ~51 km scale height spreads them about twice as tall as Mavis's), so the "deep" lightning is put in the water and NH4SH-equivalent decks, as for Mavis 1102. The ice
giants' air is calm (few storms over you), so a storm's own rolls give almost nothing there; they now also roll a **background** of deep flashes under any sky:
- **Rates**: Uranus and the ice giant beside Mavis 1102 (its weather is Uranus-like) `bg` 0.12 a second, Neptune 0.04 (a third: Uranus's sferics more common), a generated ice giant
  0.08; times the same latitude weighting as Mavis 1102's superbolts (0.25 at the equator to 1 past 60°), up to 3 times under a storm. So in the ice giant: **one every ~33 s at
  the equator, one every ~8 s toward the poles**. Mavis 1102 and the gas giants: 0 (their storms' rolls as before). Real rates are tiny (Neptune's would be one flash every few
  hundred years over a 50 km cell); like every rate here, these are the game's, keeping the ratio between the giants.
- **Where**: 30-400 km off (level), mostly far (`bgDist`, the middle ~230 km): distant, diffuse glows flickering through the decks under you, each a real deep flash (its strokes,
  its lampshade spot on the NH4SH deck's top). Within 90 km (`GAP_KM`) six in ten are the new kind **`gap`**, a channel from the NH4SH deck's underside down to the water deck's top
  (~50 km in the ice giant, ~25 km on Mavis 1102), seen crossing the clear gap; 2 % of them are a superbolt (1 % at Neptune).
- **Thunder**: only within the existing 27 km (`HEAR_KM`): almost all of these are silent; a near gap flash or superbolt can be heard from down between the lower decks.

## 8. Walking lightning: spider lightning, anvil crawlers and megaflashes (added 2026-12-30: built)

**Is it real?** Yes. Long, mostly horizontal flashes that creep along the underside of a storm's anvil or a stratiform cloud deck, branching as they go ("spider lightning",
"anvil crawlers"), and flashes that run from one storm cell to the next, are well known (textbook; not checked here). They grow as **bidirectional leaders**: the positive end
advancing at about **10⁴-10⁵ m/s** (textbook, not checked), the channel behind re-lit again and again by **recoil leaders and K-changes** (tens of ms apart), so the lit path
flickers and re-brightens while the front walks on. The longest are **megaflashes**: the WMO certified **768 ± 8 km** across the southern United States on 29 April 2020 and
**17.102 ± 0.002 s** over Uruguay and northern Argentina on 18 June 2020 **[checked]**; in July 2025 it certified a longer one, **829 km** over the United States from a 2017
storm **[checked, from a search summary]**.

**Built** (lightning3d.js kinds `spider` and `mega`, `recoilPlan`): the breakdown model's crawler grid made longer, the leader revealed at **18 km/s** for a spider (10-60 km: a
**0.5-3 s walk**) and **40 km/s** for a megaflash (100-700 km, most under 250: **2.5-17 s**), branches lit in growth order; recoils every 60-450 ms re-light 8-38 % of the path behind
the tip (each a 25-65 ms flash), the cloud lit in a band that moves with it (lights at the tip and behind it); then 1-3 (spider) or 2-5 (mega) strokes along the whole channel. Along
the main deck's base, or (two spiders in five) through its towers' upper bodies from one to the next. **Rolled** in Mavis 1102 and every gas giant under a storm (0.01 × storm a
roll: one every ~12 s under a full storm), and in the ice giants' background too (Uranus-like 0.004 a second); a megaflash is 4-5 % of them. **Thunder**: from the channel's true
distances, so a long one is a long rolling rumble, its crack softened.

## 9. The deck's hidden flashes (added 2026-12-30: built)

The air's old random cloud flickers and storm-cell glows (lights with no channel and no thunder, older than the 3D lightning) are now **real hidden intra-cloud flashes**
(lightning3d.js `cloudGlows`, gpu-air.js `flashSources`): each with an intra-cloud flash's timing (`flashPlan`: the glow before the leader, the leader's crossing, the stroke and
its re-strikes, the dim between), buried 2-8 km in the main deck (times the layers' scale), its light spread through the deck by the bolt glow (`BOLT_GLOW`, the lampshade).
Stateless (cells 45 km across round you, each a chance a second of a flash at a seeded moment in it, 0.16 + 0.4 × storm, more where the weather has a storm), so the same at any
frame rate. A real flash is dim most of its life and puts its light in ~20 ms strokes, where an old flicker held its full strength a tenth of a second, so to keep the look the
rate is higher than the old flickers' (about 14 lit a frame in calm air and ~49 in a full storm, against 5 and 25; intra-cloud flashes are several times more common than bolts on
Earth anyway), each has the in-cloud body glow an intra-cloud flash has between its pulses (hundreds of ms, 0.4 fading out), and the lampshade's core is 15-29 km wide (times the
square root of the layers' scale). Measured over 40 night frames on SwiftShader against the old flickers: inside Mavis 1102's main deck mean level 5.5 (old 5.8), 11 frames of 40
lit (old 10); between its decks 8.7 (old 9.3), 17 lit (old 12); inside the ice giant's main deck 18.1 (old 15.9). The storm cells the face flickers with from orbit become such
flashes too.
Those within 27 km are **heard**, faintly (a short level channel at their place through `thunderFrom`, softer). The 12 slots: the 3D flashes' own lights first, then these by
nearness and brightness. Cost: ~0.01 ms of processor time a frame; nothing new on the card.

## 10. What a channel looks like up close, and the card's ribbon (added 2027-01-02: built; the realism behind ?bolt=real, the default the classic look with its dots fixed)

The owner, in Mavis 1102's great storm: "I would like the points where the lightning changes direction to not be as apparent little bright dots. Is there any way we can make
the lightning even more realistic?" The dots were our drawing's, not the physics': each stretch was its own capsule (round ends), so at every kink two ends overlapped under added
light, twice as bright, past the glare's threshold (hdr-look.js `crossOver`, 1.6 times white), which then drew a cross on each. What high-speed video and photographs show:

- **Tortuosity at every scale.** A channel is a random walk of short straight pieces: the mean turn between neighboring pieces about **16-17 degrees** (Hill's measurements as
  quoted by Glassner, IEEE CG&A 2000, and by the channel-tortuosity papers that use 17 degrees **[checked: search summaries]**), the pieces a few meters to ~100 m (models
  take 5-100 m, or a 20 m mean), and the km-scale path from the leader's steps and branches on top. So no straight stretch at any distance: a far bolt is as crooked as a near
  one, only finer. Built: each of the breakdown model's stretches (100-500 m) halved by midpoint displacement until its pieces are ~4 px on the picture or 8 m long
  (`RIBBON.px`, `RIBBON.m`), each middle pushed sideways by up to 0.2 of the piece's length (a mean turn near 16 degrees), seeded by the stretch and the piece, so the kinks are
  fixed on the channel and finer ones only add as you near.
- **No beads.** The channel is one continuous luminous column; its brightness varies slowly along it (the current and the channel's width vary) and from stroke to stroke, never
  at the kinks. Built: each channel drawn as chains of pieces end to end, every piece cut at its joints' bisectors so the pieces tile it (the same light through a kink as
  along a piece), the light and width at each joint the mean of its two stretches', times a slow unevenness along the channel (0.45 km and 0.08 km noise) redrawn at each
  stroke; a branch fades in from nothing at its fork (no dot where it leaves).
- **Strokes, restrikes and branches.** 3-5 strokes a flash, 40-100 ms apart (textbook: Rakov and Uman), down the same channel, the first the brightest and the only one that
  lights most branches; branches dimmer and thinner by how much current drains through them. Already so (`flashPlan`, `eachLit`: 2-4 restrikes at a lognormal 60-70 ms, 35 ms
  to three times the mean; branches relit by a share of later strokes), kept as it was.
- **Core and glow.** What a camera sees is a white core (the channel, centimeters across but far over white, so a pixel wide at any distance) and a soft glow round it
  (light scattered by the air and cloud near it, wider for a stronger current). A cross of glare belongs only to a truly blinding source. Built: the core's gain lowered from
  3.2 to 1.7, so a stroke's channel sits at white or a little over and only a near first stroke or a superbolt reaches the glare's cross; the glow drawn on coarser pieces
  (~14 px: the scattered light does not follow the 10 m kinks), as wide as the cloud before it spreads it.
- **In cloud.** Inside cloud the channel is not seen as a line at all but as the cloud lit round it; crisp only in clear air. Built: the core dimmed by the cloud before it as
  T^1.5 (T the march's transmittance), the glow widened toward 8 px and softened; the march's own lights (`lightsOf`) light the cloud round it, as before.
- **Afterglow.** A return stroke's channel is over 30,000 K for microseconds and cools through the low 20,000s over milliseconds; the visible light fades before the next
  stroke while an infrared afterglow (a channel near ~3,400 K) lasts the whole gap **[checked: search summaries of 2021-2024 spectroscopy and infrared papers]**. Cooling gas
  glows redder: built as the channel's light between strokes (the residual and half of a continuing current) turning from white-blue to a faint orange-red over ~30 ms
  (`RIBBON.cool`, `FLASH_LOOK.warmCore`). The color itself is our reading of the cooling, not a measured chromaticity.

Cost: the packing ~0.1-0.3 ms of processor time a frame for one bolt on screen (Node, median; 0.44 ms with a whole near bolt on screen at the budget of 1,800 core pieces);
on the card the cloud's transmittance is now looked up once per piece end in the vertex shader instead of at every pixel of every glow (about 9 times fewer record searches:
a 12 km bolt ~37k against ~332k), and the glow's quads are only as wide as its glow. No readbacks.

## Sources found this session
- Becker, H. N. et al. (2020), "Small lightning flashes from shallow electrical storms on Jupiter", *Nature* 584, 55–58: https://www.nature.com/articles/s41586-020-2532-1 and https://authors.library.caltech.edu/102143
- JPL, PIA24302 "Jovian flashes close up": https://www.jpl.nasa.gov/images/pia24302-jovian-flashes-close-up/
- NASA/JPL, "Shallow lightning and mushballs reveal ammonia to NASA's Juno scientists": https://www.jpl.nasa.gov/news/shallow-lightning-and-mushballs-reveal-ammonia-to-nasas-juno-scientists/
- CNRS, "Ammonia-rich hail sheds new light on Jupiter's weather": https://www.cnrs.fr/en/ammonia-rich-hail-sheds-new-light-jupiters-weather
- Brown, S. et al. (2018), "Prevalent lightning sferics at 600 megahertz near Jupiter's poles", *Nature* 558, 87–90: https://ui.adsabs.harvard.edu/abs/2018Natur.558...87B and https://authors.library.caltech.edu/86958
- "Galileo Images of Lightning on Jupiter" (Icarus, 1999): https://resolver.caltech.edu/CaltechAUTHORS:20121212-083551567 ; JPL PIA01638: https://www.jpl.nasa.gov/images/pia01638-jovian-lightning-and-the-daytime-storm/
- Dyudina, U. (2002), "Light Scattering in the Clouds on Jupiter" (thesis): https://thesis.caltech.edu/6967/
- Giles, R. S. et al. (2020), "Possible Transient Luminous Events Observed in Jupiter's Upper Atmosphere", *JGR Planets* 125: https://ui.adsabs.harvard.edu/abs/2020JGRE..12506659G and https://arxiv.org/abs/2010.13740 ; NASA/JPL: https://www.jpl.nasa.gov/news/juno-data-indicates-sprites-or-elves-frolic-in-jupiters-atmosphere/
- Yair, Y. et al. (2009), "A study of the possibility of sprites in the atmospheres of other planets", *JGR* 114, E09002: https://arxiv.org/abs/0812.0258
- Dubrovin, D. et al. (2010), "Sprite discharges on Venus and Jupiter-like planets: a laboratory investigation", *JGR* 115, A00E34: https://ar5iv.arxiv.org/html/1003.0207 (search summary)
- Stepped-leader and stroke numbers as summarized in https://arxiv.org/pdf/1107.4211 , https://arxiv.org/pdf/2006.16272 and https://arxiv.org/pdf/2112.03569 (search summaries; the papers were not opened)

- Aplin, K. L. et al. (2020), "Atmospheric Electricity at the Ice Giants", *Space Science Reviews* 216: https://link.springer.com/article/10.1007/s11214-020-00647-0 and https://arxiv.org/abs/1907.07151 (search summaries; the paper was not opened)
- Gurnett, D. A. et al. (1990), "Whistlers in Neptune's magnetosphere: evidence of atmospheric lightning": https://ntrs.nasa.gov/citations/19910002329 (search summary)
- WMO, "WMO certifies two megaflash lightning records" (2022): https://wmo.int/media/news/wmo-certifies-two-megaflash-lightning-records ; UN News: https://news.un.org/en/story/2022/01/1110942 ; "WMO certifies megaflash lightning record in USA" (2025): https://wmo.int/media/press-release/wmo-certifies-megaflash-lightning-record-usa

Not verified here (textbook knowledge): the superbolt energies (10^12–10^13 J) and Earth's TLE numbers (elf and sprite heights, sizes, lags); return stroke speed and decay, continuing current, dart leader speed, IC:CG ratio, K-changes, the 60 ms geometric-mean gap, the
channel radius, the hydrogen spectrum of lightning, the lampshade timing papers, Cassini's Saturn results, Kim and Lin's methods, the WMO megaflash records.
- Glassner, A. (2000), "The Digital Ceraunoscope: synthetic thunder and lightning", IEEE CG&A: https://www.glassner.com/wp-content/uploads/2014/04/CG-CGA-PDF-00-03-The-Digital-Ceraunoscope-1-Mar00.pdf (search summary: Hill's ~16 degree mean turn)
- Channel tortuosity and return-stroke fields: https://arxiv.org/pdf/1004.3203 ; https://www.iris.unina.it/retrieve/e268a72e-ae50-4c8f-e053-1705fe0a812c/04.17012701.pdf (Petrarca et al. 2017: 17 degrees, 5-100 m pieces) ; https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5471227/ (channel branching and zigzagging) (search summaries)
- Return-stroke temperature and cooling from optical spectra: https://par.nsf.gov/biblio/10362524 (2021) ; https://zenodo.org/records/6419956 (2022) ; the 2024 GRL infrared afterglow study: https://doaj.org/article/967b980b98544db3a418afd4e9090e67 (search summaries)
