# The giant air's realism re-tune

*2026-12-29, on SwiftShader; untested on a real card and in play.* Card path only (`src/flight/gpu-air-glsl.js`, `gpu-air.js`, `gpu-air-draw.js`; the physics and the numbers in `src/flight/giant-scale.js`; `tests/giant-retune.test.mjs`). It follows `docs/giant-scale/README.md`. The color palettes are not part of it: `AP.paletteK`, the haze's albedos and every authored giant color are as they were.

The owner asked for three fixes: the light between the decks and in the rings' shadow, the blocky edges of the coarse ray grid, and the hard glare band at the horizon.

## 1. Light between the decks and in the rings' shadow

**Before:** under the main deck the aerial perspective's light was a stand-in, a quarter of the star's (`mix(0.25, 1.0, ...)`), darkened deeper by an e-fold every 40 km. The photochemical haze was extended under the deck by the scale height like the gas, so its optical depth grew below the deck (about 0.04 per km at -20 km on Mavis). Between the decks it was a murk lit at a quarter, dimming the lower deck behind it to about a third (mean 41.5 of 255 in `mavis:between`). In the rings' shadow the decks' diffuse light kept a flat 30% floor, and the shadow's edge was as sharp as a texel of the table.

**Now:**

- **The light under the decks follows the clouds' optical depth.** The optical depth over a point is the main deck's full column (haze.js `colD` at cover 1, times 0.12, the march's own beam rule: about 9.5 on Mavis) for as much of the deck as lies over it, plus the column of the rest (the lower and water decks and the murk: the table's `col`). What gets through is the two-stream result for a thick, nearly conservative, forward-scattering cloud (`cloudTransmit`): the beam e^(-tau/mu), and in total about 1 / (1 + 0.75 (1 - g) tau), dimmed by what the particles absorb (e^(-k tau), k = sqrt(3 (1 - w)(1 - g w))). With g 0.85 and w 0.995 that is 0.31 of the star's light between the decks, against the stand-in's 0.25 times the forward lobe (0.1 to 0.25 in effect). Galileo's probe measured about 40% of the sunlight at 1 to 2 bar, in a clear hot spot. The beam keeps the haze's forward lobe; the diffuse light scatters evenly. Under the lower deck it falls to 0.22, and toward the dark floor it fades as the march's own ramp does (1 + h / 220 km). The night side is dark as before (the star's height, `sunLv`).
- **The photochemical haze lives over the tops** (`hazeShare`): it forms over the cloud tops and is taken out in the main deck, so it is all there over the deck's middle and none under its base. Between the decks the aerial perspective is the gas alone: Rayleigh, growing with the pressure, and the methane on an ice giant. The march's own thin haze between the decks (0.03 per km) is unchanged.
- **The rings' shadow is softened and filled** (`ringLightAt`). The shadow at a point depends only on the radius where its way to the star crosses the ring plane, and that radius moves about 7 km for every km the point moves sideways on Mavis (1 / sin 8.3 deg). So the shadow is taken over a spread of radii:
  - the star's disc (angular radius 0.00093 rad, the Sun's from Jupiter) for the beam;
  - the cloud's own sideways reach (25 km) for the light the cloud tops send up;
  - the sky's reach (120 km) for the light from the haze round about.

  Half the diffuse light is the cloud's own, half the sky's. Where both are shadowed, the ring's own diffuse light fills it: its particles' albedo (0.5) times the share they scatter forward (0.35), times (1 - e^(-tau/mu)) / (1 + 0.75 tau). Deep under a dense ring it stays dark, as Saturn's B ring's shadow is a dark band; under thin rings, gaps and near the edges it is lit. The 30% floor is gone. The decks, the air, and hulls (their beam) all read it.

| view | before | after | (old murk, layout 1) |
|---|---|---|---|
| `mavis:between` mean | 41.5 | 46.7 | 57 |
| `mavis:water` mean | 16.5 | 20.4 | |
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

## Cost

SwiftShader, which only shows how the work is spread, not the game's frame times. `node tools/giant-air-cost.mjs <views> --base <539f5cb3 tree> --reps 3`, both trees taken turn about in one browser:

COSTTABLE

Zero readbacks and no syncs in every view.

- **The per-ray pass** (inside the march's time) takes 16 steps where a ray is half hidden (12 before), with a search of the march's records only in the 4 behind that point; well over the tops it skips the clouds' column. It does a few more table reads a step for the light under the decks and the shadow's spread.
- **The over pass** reads three more texels a ray, and the sixteen rays only at edges. The outer twelve are read by a three-texel guide, and read in full again only where their weight counts.
- **The march:** each point of the rings' shadow reads up to five radii of the shadow's table instead of one, and only where a spread of radii can reach the ring.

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
```

The last one times the edge-aware upsample on and off in this tree; the pictures it saves show the two side by side.

## Numbers to tune

- `src/flight/giant-scale.js`:
  - `UNDER`: the light under the decks. `tauK` (0.12, the march's beam rule), `g` (0.85), `albedo` (0.995; lower is darker deep down), `deckCov` (10: the cover the main deck's column is taken at).
  - `RING_FILL`: the rings' shadow. `starRad` (0.00093 rad), `diffKm` (25), `skyKm` (120), `ringFwd` (0.175: the particles' albedo times the share scattered forward; the fill deep in the shadow).
  - `EDGE`: the upsample. `along` (1.0 ray), `across` (0.45 ray; smaller is a harder edge), `e0` and `e1` (4 and 16 levels: where it starts to follow an edge), `trigger` (10 levels: where the sixteen are read).
  - `AP.knee` (200: where the haze's light rolls off), `AP.farSteps` (4).
- `post.giantEdge: false`: the upsample off.

## Rough edges

- **The ice giant's gap is darker than before** (26.7 against 44.3). That is the physics of a gap lit through a thick Rayleigh column with methane taking the red, and the march's own lighting under the decks (`deepK`, its methane coefficients) sets most of it. If the owner wants it lighter, the march's haze between the decks (`rt`, halved on the card) or `deepK` are the places, and both are part of the ice giant's look, which the owner is taking on. A two-stream sky transmission for the gas (scattered light going on down rather than lost) was tried: it changed the gap by 1 level and turned the haze over the tops bluer, so it was left out.
- The edge-aware upsample follows one edge per pixel. Where two edges cross, or a clump is a ray or two across, it falls back to bilinear, and those stay as blocky as before.
- The far integral behind a half-hidden point takes 4 steps. A thin deck far behind a near veil is resolved coarsely, but it is behind the veil.
- The ring shadow's spread uses one gradient for the whole spread, which is fine while the spread is small next to the ring's width.
- The march's own lighting of the decks (`difL`, `deepK`) is the ported model, unchanged. Only the aerial perspective's light follows the new transmission.
