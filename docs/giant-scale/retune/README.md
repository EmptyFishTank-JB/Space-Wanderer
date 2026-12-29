# The giant air's realism re-tune

*2026-12-29, on SwiftShader; untested on a real card and in play.* Card path only (`src/flight/gpu-air-glsl.js`, `gpu-air.js`, `gpu-air-draw.js`; the physics and the numbers in `src/flight/giant-scale.js`; `tests/giant-retune.test.mjs`). It follows `docs/giant-scale/README.md`. The color palettes are not part of it: `AP.paletteK`, the haze's albedos and every authored giant color are as they were.

The owner asked for three fixes: the light between the decks and in the rings' shadow, the blocky edges of the coarse ray grid, and the hard glare band at the horizon. Then a fourth: lightning that lights the whole cloud bank (section 4).

## 1. Light between the decks and in the rings' shadow

**Before:** under the main deck the aerial perspective's light was a stand-in, a quarter of the star's (`mix(0.25, 1.0, ...)`), darkened deeper by an e-fold every 40 km. The photochemical haze was extended under the deck by the scale height like the gas, so its optical depth grew below the deck (about 0.04 per km at -20 km on Mavis). Between the decks it was a murk lit at a quarter, dimming the lower deck behind it to about a third (mean 41.5 of 255 in `mavis:between`). In the rings' shadow the decks' diffuse light kept a flat 30% floor, and the shadow's edge was as sharp as a texel of the table.

**Now:**

- **The light under the decks follows the clouds' optical depth.** The optical depth over a point is the main deck's full column (haze.js `colD` at cover 1, times 0.12, the march's own beam rule: about 9.5 on Mavis) for as much of the deck as lies over it, plus the column of the rest (the lower and water decks and the murk: the table's `col`). What gets through is the two-stream result for a thick, nearly conservative, forward-scattering cloud (`cloudTransmit`): the beam e^(-tau/mu), and in total about 1 / (1 + 0.75 (1 - g) tau), dimmed by what the particles absorb (e^(-k tau), k = sqrt(3 (1 - w)(1 - g w))). With g 0.85 and w 0.995 that is 0.31 of the star's light between the decks, against the stand-in's 0.25 times the forward lobe (0.1 to 0.25 in effect). Galileo's probe measured about 40% of the sunlight at 1 to 2 bar, in a clear hot spot. The beam keeps the haze's forward lobe; the diffuse light scatters evenly. Under the lower deck it falls to 0.22, and toward the dark floor it fades as the march's own ramp does (1 + h / 220 km). The night side is dark as before (the star's height, `sunLv`).
- **The photochemical haze lives over the tops** (`hazeShare`): it forms over the cloud tops and is taken out in the main deck, so it is all there over the deck's middle and none under its base. Between the decks the aerial perspective is the gas alone: Rayleigh, growing with the pressure, and the methane on an ice giant. The march's own thin haze between the decks (0.03 per km) is unchanged.
- **The rings' shadow is softened and filled** (`ringLightAt`). The shadow at a point depends only on the radius where its way to the star crosses the ring plane, and that radius moves about 7 km for every km the point moves sideways on Mavis (1 / sin 8.3 deg). So the shadow is taken over a spread of radii:
  - the star's disc (angular radius 0.00093 rad, the Sun's from Jupiter) for the beam;
  - the cloud's own sideways reach (25 km) for the light the cloud tops send up;
  - the sky's reach (120 km) for the light from the haze round about.

  The table is read at three radii, the middle and the wider spread either side (on Mavis the star's disc alone spreads about 900 km of radius, the sky's reach about 840): the beam weighted to the middle, the diffuse light half that and half the even mean. Where both are shadowed, the ring's own diffuse light fills it: its particles' albedo (0.5) times the share they scatter forward (0.35), times (1 - e^(-tau/mu)) / (1 + 0.75 tau). Deep under a dense ring it stays dark, as Saturn's B ring's shadow is a dark band; under thin rings, gaps and near the edges it is lit. The 30% floor is gone. The decks, the air, and hulls (their beam) all read it.

| view | before | after | (old murk, layout 1) |
|---|---|---|---|
| `mavis:between` mean | 41.5 | 46.7 | 57 |
| `mavis:water` mean | 16.5 | 20.3 | |
| `mavis:rshadowgap` mean | 47.5 | 55.6 | |
| `ice:between` mean | 44.3 | 26.7 | |

Between the decks of Mavis the lower deck's clouds now show through. The ice giant's gap is darker, for real reasons: its brightness before was the photochemical haze glowing below the deck, which doesn't belong there. What is left is the gas (its Rayleigh is five times Jupiter's on a 5 m/s² giant), the methane taking the red, and the march's own thin haze. See the rough edges below.

## 2. The ray grid's blocky edges

**Before:** the over pass read the march's 107 x 60 rays bilinearly between the four round each pixel. An edge sharp at the rays' scale came out as stairs one ray (3 px) wide: the deck's silhouette across the ring arch (`mavis:archhigh`), the pink clouds in front of the glare (`mavis:tops25`), the bright and dark cloud edges.

**Now:** an edge-aware upsample (`edgeWeights`, GLSL `edgeW`).

- Where the four rays round a pixel differ by more than 10 levels (`EDGE.trigger`), the sixteen round it are read by a guide: each ray's look against a middling sky (its light, its T, the clear air's light).
- The edge's direction comes from their structure tensor: the gradients' outer product, by central differences at the four inner rays, weighted as the bilinear weights.
- The weights then follow the edge: a Gaussian along it (sigma 1.0 ray) and narrow across it (0.45 ray). They are mixed in by how sure the edge is: the tensor's coherence times its strength, from 4 to 16 levels.
- Flat, textured or cornered air keeps the bilinear weights, so near clouds stay as crisp as the rays drew them.

On straight edges at sixteen angles, read 3 px a ray against each pixel's true covered share, the error falls from 83 levels rms to 47. Smooth ramps come through within 0.2 of a level, and a line one ray wide keeps its weight (the tests).

It is a joint upsample on the rays' own results, with no new samples and no history. The rays are not jittered and nothing is kept from frame to frame, because the guided weights were enough at 320 x 180. Small clumps a ray or two across (no single direction) stay as they were.

`post.giantEdge: false` turns it off (the bilinear four), for A/B.

## 3. The glare band at the horizon

**What it was:** in `mavis:tops25` (toward a low star), the haze's own light alone made the band. Sky rays just over the horizon cross thousands of km of air; their haze saturates at its own brightness, the star's light times the forward lobe. That lobe is up to three times the side-lit haze within 15 deg of the star, which is real: Jupiter's haze has g of about 0.6 to 0.7. It went over 255 and was clipped flat (247 to 248 for 10 rows).

The rays one ray lower ended half hidden by the high veil 50 km off, and the integral stopped there. So the haze behind the broken veil got no light at all, and the picture dropped from 247 to 113 in the haze's light (226 to 192 in the picture) within two pixels.

So the band was physical in its place and hue, but an artifact in its edge and its flatness.

**Now:**

- **The integral goes on behind where a ray is half hidden** (`AP.farSteps`, 4 steps to the ray's end), with the light there hidden by the march's own cloud (its T along the ray), and the march's light dimmed by where along the ray it comes from (a third target of the per-ray pass). In front of the half-hidden point it is as before. Taking the march's thin air as hiding the haze in front too was tried and dropped: the haze's strong forward lobe toward the star was then replaced by the march clouds' flatter light, and near towers and the pink clouds sank into gray.
- **The haze's light rolls off toward white** (`AP.knee`, from 200 levels, its hue kept: `softKnee`) instead of clipping. The band now peaks at 233 to 235 (the brightest channel; it was 247 flat) and its lower edge steps 226, 221, 205 (before 244, 226, 192), with the haze behind the veil now in it.

## 4. Lightning that lights the cloud bank (added 2026-12-29)

**Before** (the 3D lightning as merged, 51bc6814): the march read every light in the cloud through one `glowAt`, its sum clamped at 0.5, dimmed by 65% by day, as a Gaussian its reach wide (3 to 16 km a bolt light), in a purple tint. On the RTX a crawler at the spire's height was a faint smudge and an intra-cloud flash a dim purple patch.

**Now** (`gpu-air.js BOLT_GLOW`, `flashSources`, `gpu-air-glsl.js glowAt`):

- **A bolt's own lights are marked** (the 3D flash's `lightsOf`, the old 2D bolts' too); the giant's storm cells and the random flickers round you keep the old modest glow (0.5 at most, dimmed by day).
- **The lampshade:** light from a channel deep in a deck random-walks out through it (nearly no absorption). So round a bolt's light the cloud's own light falls as 1 / r out of a core the light's reach wide, not a Gaussian, and fades over a deck's depth (14 km times the layers' scale; a lampshade spot wider than that fades over its own width). The whole bank round a flash lights, brightest over the channel. With `lightsOf`'s spots on the deck's tops, a flash under the tops comes out as a bright diffuse spot about as wide as it is deep.
- **No clamp:** its strength (1.5 at the core) rolls off toward 3, then the march's own optical depth saturates the cloud's light as for any lit cloud.
- **By day as by night:** added to the lit cloud, so it shows with less contrast, as real lightning does.
- **The cloud's white, a little blue** (235, 238, 255), not purple.

`node tools/lightning-shots.mjs --only views` (SwiftShader, `--reps 3`). The flash's own light is its picture's mean minus its `-off` twin's:

| view | before | after | share of the frame lit over 16 levels, before / after |
|---|---|---|---|
| night-inside-intra | +22.9 | +67.6 | 40% / 56% |
| night-spire-crawl | +8.4 | +40.2 | 17% / 68% |
| night-tops-intra | +5.0 | +38.5 | 10% / 81% |
| night-tops-deep | +13.9 | +25.6 | 29% / 99% |
| night-inside-down | +27.5 | +60.6 | 48% / 57% |
| night-between-crawl | +29.5 | +124.6 | 54% / 100% |
| night-water-deep | +16.6 | +144.9 | 48% / 83% |
| day-between-down (the picture's mean) | 51.2 | 125.7 | |

Pictures: `lightning/before-*.png` and `lightning/after-*.png` (five views and the night ones' `-off` twins). Zero readbacks in all 19 shots. The flash's own cost while it lasts grows by about 1 to 10 ms on SwiftShader: each cloudy point now weighs every bolt light, cut at four fade lengths. It costs nothing without a flash. Tune `BOLT_GLOW` (`k`, `cap`, `lengthKm`, `color`). The water-deck view is one large warm glow; if it is too much, `cap` or the deep kind's `bright` (lightning3d.js `KINDS`) are the places.

## Cost

SwiftShader, which only shows how the work is spread, not the game's frame times. `node tools/giant-air-cost.mjs <views> --base <539f5cb3 tree> --reps 3`, both trees taken turn about in one browser:

| view | frame before | frame after | march before | march after | over before | over after |
|---|---|---|---|---|---|---|
| mavis:alt250 | 68.4 | 73.4 | 51.4 | 54.4 | 3.8 | 4.1 |
| mavis:tops25 | 79.3 | 77.9 | 64.9 | 62.5 | 3.3 | 7.4 |
| mavis:inside | 82.3 | 84.6 | 68.2 | 70.9 | 3.0 | 5.2 |
| mavis:gap | 83.7 | 82.5 | 72.5 | 69.1 | 3.1 | 3.3 |
| mavis:dusk | 75.8 | 79.5 | 52.6 | 59.5 | 3.1 | 3.8 |
| mavis:rshadowgap * | 96.2 | 95.7 | 83.0 | 82.5 | 2.9 | 4.4 |
| mavis:archhigh | 38.6 | 40.1 | 27.6 | 26.4 | 3.4 | 4.2 |
| mavis:between | 75.4 | 84.3 | 59.7 | 63.8 | 3.5 | 3.5 |
| gen:tops25 | 66.1 | 74.1 | 53.6 | 59.1 | 3.0 | 5.0 |
| ice:tops25 | 85.5 | 89.7 | 66.1 | 73.7 | 6.6 | 7.2 |
| icegen:tops25 | 85.2 | 90.7 | 73.7 | 73.2 | 3.0 | 4.6 |
| **mean of 11** | **75.4** | **80.1** | **60.5** | **64.0** | **3.5** | **4.8** |

ms, the median of 5 frames a view (`--reps 5`), at 7e7171d1. \* The rings' shadow was then cut from five looks at its table to three (the wider spread); `mavis:rshadowgap` is that tree's, `--reps 7`, where the five looks had cost its march 16 ms (75.5 to 91.2). The other views' shadow work is the same or less. Run to run, SwiftShader's march moves by 5 to 10% a view: on 4 views at `--reps 7` the march was 56.0 against 58.1 ms and the over pass 2.9 against 5.0. The over pass is about +1.3 ms here, the march about +4%.

Zero readbacks and no syncs in every view.

- **The per-ray pass** (inside the march's time) takes 16 steps where a ray is half hidden (12 before), with a search of the march's records only in the 4 behind that point; well over the tops it skips the clouds' column. It does a few more table reads a step for the light under the decks and the shadow's spread.
- **The over pass** reads three more texels a ray, and the sixteen rays only at edges. The outer twelve are read by a three-texel guide, and read in full again only where their weight counts.
- **The march:** each point of the rings' shadow reads three radii of the shadow's table instead of one, and only where the spread can reach the ring.

On the card the over pass is a small part of the frame (the RTX measured 4 to 6 ms whole frames with the giant air), so this should stay within today's budget; that check is the owner's (below).

## The pictures

`before-*.png` from main at 539f5cb3, `after-*.png` from this tree, the same cameras: `node tools/giant-stages-shots.mjs <views> --tag after --out docs/giant-scale/retune`. Every view is 320 x 180 at 1X, saved 3x.

| view | what to look at |
|---|---|
| `mavis-archhigh`, `nyxar-archhigh` | the tower's and the veil's edge across the ring arch: one-pixel steps along the edge, not stairs a ray wide |
| `mavis-tops25`, `ice-tops25` | the glare band softer and unclipped, its lower edge spread; the pink clouds' edges smooth |
| `mavis-between`, `mavis-water`, `ice-between` | the gap under the main deck: the lower deck's clouds through clear gas (Mavis); the ice giant's gap darker (above) |
| `mavis-rshadowgap` | the rings' shadow lighter, its edges softened, the gap's light spread on the tops |
| `mavis-horizon`, `mavis-arch`, `ice-horizon` | little change: the haze over the tops as it was |

## On the owner's card

```
git worktree add ../sw-before 539f5cb3
node tools/giant-air-cost.mjs --realgpu --base ../sw-before --reps 9 mavis:alt250 mavis:tops25 mavis:inside mavis:gap mavis:dusk gen:tops25 ice:tops25 mavis:archhigh mavis:between mavis:rshadowgap
node tools/giant-stages-shots.mjs --realgpu mavis:horizon mavis:tops25 mavis:arch mavis:archhigh mavis:rshadowgap mavis:between mavis:water ice:horizon ice:tops25 ice:between nyxar:archhigh --out docs/giant-scale/retune/rtx --tag rtx
node tools/giant-air-cost.mjs --realgpu --reps 9 --ab '|' --post '{"giantEdge":false}' mavis:archhigh mavis:tops25 nyxar:archhigh
node tools/lightning-shots.mjs --realgpu --only views --out docs/giant-scale/retune/lightning/rtx
```

The last one times the edge-aware upsample on and off in this tree; the pictures it saves show the two side by side.

## Numbers to tune

- `src/flight/giant-scale.js`:
  - `UNDER`: the light under the decks. `tauK` (0.12, the march's beam rule), `g` (0.85), `albedo` (0.995; lower is darker deep down), `deckCov` (10: the cover the main deck's column is taken at).
  - `RING_FILL`: the rings' shadow. `starRad` (0.00093 rad), `diffKm` (25), `skyKm` (120), `ringFwd` (0.175: the particles' albedo times the share scattered forward; the fill deep in the shadow).
  - `EDGE`: the upsample. `along` (1.0 ray), `across` (0.45 ray; smaller is a harder edge), `e0` and `e1` (4 and 16 levels: where it starts to follow an edge), `trigger` (10 levels: where the sixteen are read).
  - `AP.knee` (200: where the haze's light rolls off), `AP.farSteps` (4).
- `src/flight/gpu-air.js BOLT_GLOW`: the lightning's light in the cloud. `k` (1.5 at the channel), `cap` (3: its roll-off), `lengthKm` (14: how far through a deck it spreads), `color`.
- `post.giantEdge: false`: the upsample off.

## Rough edges

- **The ice giant's gap is darker than before** (26.7 against 44.3). That is the physics of a gap lit through a thick Rayleigh column with methane taking the red, and the march's own lighting under the decks (`deepK`, its methane coefficients) sets most of it. If the owner wants it lighter, the march's haze between the decks (`rt`, halved on the card) or `deepK` are the places, and both are part of the ice giant's look, which the owner is taking on. A two-stream sky transmission for the gas (scattered light going on down rather than lost) was tried: it changed the gap by 1 level and turned the haze over the tops bluer, so it was left out.
- The edge-aware upsample follows one edge per pixel. Where two edges cross, or a clump is a ray or two across, it falls back to bilinear, and those stay as blocky as before.
- The far integral behind a half-hidden point takes 4 steps. A thin deck far behind a near veil is resolved coarsely, but it is behind the veil.
- The ring shadow's spread uses one gradient for the whole spread, which is fine while the spread is small next to the ring's width.
- The march's own lighting of the decks (`difL`, `deepK`) is the ported model, unchanged. Only the aerial perspective's light follows the new transmission.
