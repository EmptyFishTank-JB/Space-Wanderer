# The drives' trails (2026-12-31)

The owner (RTX 3060 Ti, ULTRA, the chase view behind the survey ship by the ice giant): "on the thrusters, the boosting trail is choppy and not a full trail. The trail that is left behind when not boosting needs to be more like a smoke or chem trail before it fades away."

## What was wrong

- The old trail was puffs laid along the way the plume's end came since the last frame: at most 10 a nozzle a frame, spaced by the nozzle's size, and 1,600 in all. At a boost's 460 m/s a frame moves the ship 8 to 15 m (30 to 60 fps), more than ten small puffs cover, so the trail broke into beads (at 30 fps, 15 m a frame against ten puffs of about 1 m). And past 1,600 puffs new ones were dropped: the survey ship has 26 nozzles, which at 60 fps lay about 14,000 puffs a second, so the cap filled in about a tenth of a second and the rest of the 2.2 s trail was never laid. That was the "not a full trail".
- It was the same glowing blue puffs whether boosting or not, never a smoke.
- In a giant's air the card laid the puffs (and the plumes' discs) into the frame before the air's pass, which fogs every pixel by the frame's depth, the sky's behind them: the trail was painted over. In the "before" pictures in the air there is no trail at all.

## What it is now (card only)

`src/flight/engine-trail.js` (pure, `tests/engine-trail.test.mjs`), drawn by `gpu-fx-draw.js ribbons` with `gpu-fx-glsl.js RIBBON_VS / RIBBON_FS`, fed by `render.js plumes()` and `drawTrails()`.

- **One trail a cluster of nozzles:** nozzles that touch are one cluster (`clusterExhausts`): the survey ship's two banks of twelve leave one trail each, its two big nozzles one each; the Kestrel's, Courser's and Latchwing's stay separate.
- **Sampled by time, filled in between frames:** the plume's end, 20 times a game second, into a fixed ring buffer (16 trails of 320 samples, typed arrays made once; no allocation a frame). A slow frame or a fast ship leaves no gap: the samples the frame skipped are laid along the way it came. Each sample is kept in its craft's frame (a world's turning frame, a station's) and drifts with the exhaust's push (dying away over 0.8 s).
- **A ribbon, not beads:** each span between two samples is one instance of a strip of six quads along a Catmull-Rom spline through the two samples and their neighbors, turned about the spline to face the eye. Neighboring spans share their end points, tangents, widths and alphas, so the ribbon is one smooth piece; its head is this frame's nozzle. Never narrower than 0.75 retro pixel (thinner: drawn wider and fainter, its light kept). Real clip coordinates (w = z), so a ribbon that passes the camera (the chase view looks along it) is cut at the near plane by the card, not bent.
- **The boost (and the Redline Burn): a glow.** Added: white at its core near the nozzles, blue along it (red in a Redline Burn), widening and fading over 0.9 s.
- **Always: a smoke, lit, not glowing.** Laid over (premultiplied alpha), lit as a soft cylinder by the star (wrapped, translucent, brighter seen toward the star), the worlds' planetshine (the models' own lights, `planetshine.js`) and the sky inside a world's air; dark in a world's shadow. Its billows are noise fixed along the length it was laid, its edges ragged.
  - **In vacuum:** exhaust spreads at once and nothing condenses: faint (0.3 at full burn), spreading fast (3 nozzle radii a second), gone in 1.8 s.
  - **In cold air, a contrail:** a contrail forms where the exhaust's water freezes (on Earth from about 8 km up, the Schmidt-Appleman criterion). Everywhere in a giant's air; on a solid world only high in its air (from 15% of its air's depth, full by 45%), so a racer on the ground leaves only its haze. It shows 0.15 s behind the nozzles (the exhaust cooling), lingers up to 14 s, widens as (0.5 r + 1.5 m) x age^0.65, drifts slowly (0.6 m/s) and takes a little of its sky's color.
- **In a giant's air** the trails are laid after the air's pass, fogged by their own distance with one reach and color for the frame, taken from the air's own fog 300 m down the middle of the picture.
- **Boosting** is the model's own word (`boost` on the pilot's ship and the cloud race's rivals), or a burn past full (a racer's boost); the Redline Burn counts.

The processor path draws its old puffs exactly as before. The plumes' discs and the bloom are untouched (the thrusters' glow is claude/wip-lamp-occlusion's); on the float frame the glow ribbon saturates at white as that work's discs do (`gpu-fx.js GLOW_HDR`), so it throws no bloom starbursts. `SpaceRenderer.oldTrails = true` brings the old puffs back on the card, for the before pictures.

## Pictures

`node tools/trail-shots.mjs [--realgpu] [--out docs/trails/shots] [--only space-boost,space-cruise,air-boost,air-cruise] [--secs 4]`: the survey ship by the ice giant (Mavis 1102's system), 1,500 km over its cloud tops and 15 km over its 1-bar level, flying level east at 460 m/s (the boost held) or 260 m/s (full throttle), 4 s flown at 30 steps a second with a frame drawn after each step. Each strip (`<scenario>-strip.png`): before chase, after chase, before side, after side, and for the boosts after side at 10 frames a second (a step of 0.1 s a frame).

- `docs/trails/shots/space-boost-strip.png`, `space-cruise-strip.png`, `air-boost-strip.png`, `air-cruise-strip.png`, and each picture at 960 x 540.
- `docs/trails/shots/run.json`: the flights, the ribbons and particles a frame, readbacks (0), and the frame times held at the air boost, before and after.

## Numbers (SwiftShader here: frame times are not the game's)

- **Frame time held at the air boost** (the game drawing the held moment, `run.json`), three runs, before (old puffs) against after: 110.6 against 108.8 ms median; 118.8 against 123.6; 228.8 against 158.9 (the committed `run.json`, after main's lamp occlusion merged, the machine busier). No cost shows past SwiftShader's noise; the real card's numbers are `--realgpu`'s.
- **The card's work a frame (after):** the glow 68 to 72 spans and the smoke 128 (space, 1.8 s) to 320 (air, 4 s of contrail; up to about 1,120 once 14 s have built) spans, 96 bytes each, in two instanced draws (`bufferSubData` into one buffer made once), against the old trail's 1,500 or so discs: the particles uploaded a frame fell from 149 KB to 114 KB at the air boost. Zero readbacks.
- **The processor's work a frame** (`TrailBank.ribbons`, Node, a sample run): 0.5 ms median at the worst case tried (ten trails in thick air, 2,048 smoke spans, the card's cap), well under that for the survey ship alone.
- **Continuity** (`tests/engine-trail.test.mjs`): the same flight at 10, 30, 60 and 144 fps leaves one chain of spans that join end to end with shared tangents, reaches this frame's nozzle, never more than a sample's spacing (23 m at 460 m/s) between points, and the same length of trail within 30 m.

## Left open

`docs/TODO.md` "Flight and HUD": the owner's look on the real card; the plumes' discs still vanish in a giant's air (laid before the air's pass); the contrail in the giant's wind.
