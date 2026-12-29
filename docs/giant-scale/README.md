# A gas giant's air at its true scale

*2026-12-28, on SwiftShader; untested on a real card and in play.* Card path only (`src/flight/gpu-air*.js`, `gpu-rings*.js`); the processor keeps drawing what it drew, except the deck layout, which is the world's (both paths and the gameplay read it).

The owner asked for three things, in this order: haze and distance for hundreds of km, the rings seen from inside, and the decks spaced as Jupiter's are. The physics and every number to tune are in one pure module, `src/flight/giant-scale.js`; `tests/giant-scale.test.mjs` holds the physics.

## 1. Haze and distance

**Before:** the far decks kept their fine detail out to the horizon, and the gas term was tiny and gray (0.0015 per km at 1 bar), so the lower deck read like rocky ground or foam a few km off. The gap between the decks showed as a thin cyan line at the horizon.

**Now:** the card lays a physical aerial perspective over the march, with both extinction and in-scattered light:

- **The gas:** H2/He Rayleigh scattering, by lambda^-4 (bluish). Its optical depth straight up from 1 bar is `AP.rayleighTau` (0.09 at 550 nm on a giant pulling 24.8 m/s², scaled by 24.8/g, the column's mass).
- **The photochemical haze over the tops:** extinction by lambda^-1, optical depth `AP.hazeTau` above the main deck's top. Its single-scattering albedo is yellow-brown on a gas giant (`AP.albedo`, it takes the blue) and nearly white on an ice giant (`AP.albedoIce`, chosen by the weather's methane), blended with the giant's own palette haze color by `AP.paletteK`. That keeps the authored palette as the art direction.
- **Methane:** it absorbs the red first on an ice giant (`AP.methane`).
- **Profile:** both thin e-fold every scale height H, the giant's own (28.4 km on Mavis 1102 and Jupiter, about 51 km on the ice giant). Along any way through the air the optical depth is the extinction times the column (`columnAlong`). A grazing way from the cloud tops crosses a few thousand km of air (Chapman: sqrt(2 pi R H)), so the horizon washes into the haze's own light, dead flat and far.
- **Light:** the haze is lit by the star at each point. That light is dimmed through half the clear air over the point (the rest stands for what the haze scatters forward), dimmed under the main deck's tops (to a quarter: what a thick cloud lets through is mostly scattered light), darkened deeper down, and cut by the rings' shadow. The sky's own light comes on top. The phase function is a Henyey-Greenstein forward lobe (g 0.6) over an isotropic floor, mixed with Rayleigh by the gas's share.
- **Distance:** on Mavis at 15 km up, the optical depth reaches 1 at about 110 km, so you see a few hundred km, fading. Far detail fades too: past `AP.farKm` (70 to 240 km, times the giant's k) the decks' coarse and middling noise and the towers' relief fall to their mean, so far decks are soft bands. Near clouds stay crisp.

**How it is drawn:**

- A new pass, `APRAY_FS`, runs once after the march at the ray grid's size (107 x 60). For each ray it integrates `AP.steps` (12) steps up to where the ray's light comes from: where it is half hidden (a deck, a tower), or else its end (out of the top, or the floor). It writes what gets through (rgb) and the light scattered in.
- The over pass reads them between the four rays, as it reads the march's light. It dims the march's light (as from the ray's cloud, or as from half way along a way to the sky), dims and reddens what lies beyond (the rings, the stars) by the whole way's optical depth, and adds the clear air's light.
- A ship or creature nearer than where the rays' light comes from gets its own integral along its pixel's way.
- Each step of the integral is exact for air that is the same along it: (sca/ext) J T0 (1 - e^(-dTau)), so thick far steps saturate instead of vanishing. A midpoint rule here drew a row of dark dashes at the horizon.
- On the card the march's own clear-gas term is handed to this pass (no double counting); its haze bands, trough, veil and decks are unchanged.

## 2. The rings from inside

**Why they were streaks:** the per-pixel geometry was right all along. The ring pass meets each pixel's ray with the equator's plane, which from inside gives the true arch, and the air pass did put the rings behind every cloud by depth. But:

1. The air dimmed them only by its scalar, gray transmittance, about 0.9 looking up through the old thin gas. So they stayed crisp, white and unreddened down to the horizon and through the thin high veil, and read as if they crossed the clouds.
2. Their opacity was the sheet's face-on opacity even when seen nearly edge-on, which made them see-through.
3. The old views stood near Mavis's equator, where the rings really are seen edge-on: near-vertical lines.

**Now:**

- The aerial perspective dims and reddens them through the air's optical depth along the line of sight, by color.
- Seen from inside the air, the sheet's opacity follows the way's slant through it (tau / |cos|, card only, a flag in the ring block's spare float: `gpu-rings.js`, `gpu-rings-glsl.js`), so the arch low in the sky is a solid band.
- They still lie behind every cloud and haze, by the frame's depth.
- The arch's curve is the geometry of your latitude and height (`ringElevation`, tested against the direct geometry): from 25 deg north at 14 km on Mavis, the inner edge stands 18 deg up on the meridian and the outer 52 deg, and the inner edge meets the horizon about 46 deg either side.

**Their shadow** falls across the decks and the air (and on hulls, through the models' air light). Where the star's way from a point crosses the ring plane (z = 0 in the giant's own axes), the light that gets through is 1 - SHADOW_K (1 - e^(-tau / |cos|)), as the ring pass shades the ball. tau there comes from a table by radius in the air's table's fourth row (`gpu-air.js packTablesRing`). The table is built from the ring pass's own profile (celestial.js ringProfile, ringletK and the dust: `ringShadowTable`), so the C, B and A rings, the Cassini Division and the gaps are the same as rings.js has them (tested on Saturn's real bands). On Mavis the star stands 8.3 deg over the plane, so the shadow lies across the south's day side from about 3 to 14 deg latitude.

Mavis's ice giant has no rings (authored so), so the ring views also use Nyxar's giant beside Mavis 1102: ringed and Saturn-like, its ring the generated profile.

## 3. The decks by pressure

**Before** (layout 1): the main deck's base (-21 km, 2.0 bar) all but touched the lower deck's top (-22.5 km). The gap was 1.4 km and filled with the trough's haze: stacked like Earth's cloud layers.

**Now** (layout 2, `atmosphere.js LAYOUTS`, `DECKS_V = 2`, every giant):

| deck | middle | top / base | pressure |
|---|---|---|---|
| ammonia (main) | -5 km | +7.5 / -14.4 km | 1.19 bar (tops 0.77, base 1.61) |
| NH4SH (lower) | -33 km | -26.3 / -40.9 km | 2.73 bar (2.28 to 3.35) |
| water (new) | -64 km | -58.5 / -72.5 km | 5.74 bar (5.09 to 6.88) |

The middles are 28 and 31 km apart, with clear gaps of 12 and 18 km and a thin haze between (0.03 per km: about 140 km of sight across a gap). These are Mavis's km; each giant's are scaled by its scale height, so the pressures are the same on every giant (tested on Mavis, Jupiter's, Saturn's and an ice giant's weathers). The water deck sits in the murk's table row (`haze.js`) as a soft floor far under the decks.

**What depends on the deck heights, and what was done:**

- **The main deck did not move.** Its middle and top are as before: the aerostats float over its tops (Sagan Spire at 18 km, about 0.5 bar; Huygens Carrier at 14), the cloud racing tracks are laid from the stations' heights and their gates "in the deck" are within its top half (`cloudtrack.js`; the cloud-racing tests pass), and the vesper rays (0.6 to 1.4 bar) live round it. Only its base came up, from -21 to -14 km.
- **Fauna** follow pressure (`altForBar`), not deck heights. Keelhooks (3 to 7 bar, storm fauna) now live by the water deck, and knockbells (8 to 18 bar, "of the lower clouds") under it. Unchanged, and it fits better.
- **Redline Burn, gusts, turbulence:** they come from `atmosphere.js turbulenceAt`, whose layer shear sits at the decks' tops and bases, so they move with the decks. The water deck is kept out of that shear for now. With it in, the burn from 82 km down took a different course and its named damage came later (tests/redline.test.mjs), so the depths' gusts and the burn tuned on them stay as they were. Giving the water deck its own shear is a gameplay call for later.
- **Lightning, the great storm, the HD showcase patch:** they read the decks through `U_DECK` / `U_LOW` and the tables, so they follow. The storm's towers and anvils hang off the main deck, which did not move.
- **The redline HUD and escape margin** read pressure (`thermoAt`), unchanged.
- **Saves** hold where you are, not a deck's height. A ship parked at -30 km is now in the lower deck's top rather than the old gap; nothing breaks. `cloudBands(W, g, 1)` keeps layout 1 to compare against (and for the before pictures).

Three existing tests had fixed heights in the old layout's clouds; each was moved to the same place in layout 2, a one-line edit with a comment:

- `giant-air` "no empty slab": the haze floor between the decks, 0.05 to 0.02 per km.
- `haze-flashes`: the speck at -20 to -18 km; the far ship at -20 to -33 km, since -20 km is now the clear gap, where a ship 45 km off is seen.
- `haze-hull`: -40 to -56 km, under the lower deck as -40 was under layout 1's.

## Cost

All numbers are SwiftShader, which only shows how the work is spread, not the game's frame times. `node tools/giant-air-cost.mjs mavis:alt250 mavis:tops25 mavis:inside mavis:gap mavis:dusk gen:tops25 ice:tops25 --base <0256f32a tree> --reps 3`, both trees taken turn about in one browser, 8 views:

| | frame | march | over |
|---|---|---|---|
| before (0256f32a) | 145.7 ms | 123.4 ms | 4.0 ms |
| now | 132.3 ms | 109.4 ms | 6.0 ms |

Zero readbacks and no syncs in every view. The new per-ray pass (6,400 rays x 12 steps) is inside the march's time. The over pass adds four texel reads and a few multiplies a pixel. The march gains one or two table reads a point for the ring shadow, and loses some work where far detail fades. On the card this should stay within today's budget; that check is the owner's (below).

## The pictures

`node tools/giant-stages-shots.mjs <views> --tag after --out docs/giant-scale` and the same with `--noscale --tag before`. `--noscale` sets `post.giantScale: false`: the decks as layout 1, no aerial perspective, no ring shadow, no slant, the rest the same, so the same cameras compare. `--noringshadow` turns the ring shadow off alone. Every view is 320 x 180 at 1X, saved 3x.

| view | what |
|---|---|
| `mavis-horizon`, `mavis-tops25`, `ice-horizon`, `ice-tops25` | from the cloud tops at the horizon: near clouds crisp, far decks soft bands in an even haze, the horizon flat (tops25 toward a low star: the haze's forward glow) |
| `mavis-arch`, `mavis-archlow`, `nyxar-archhigh`, `nyxar-archlow` | up at the rings' arch from 25 and 35 deg north; behind the high veil's clouds and a cloud tower (nyxar-archhigh from over its veil) |
| `mavis-rshadowgap` (with `noringshadow-mavis-rshadowgap`) | the rings' shadow on the decks: under the dense ring near by, the light of Mavis's ring gap on the tops ahead |
| `mavis-between`, `mavis-water`, `ice-between` | down between the decks: from the gap over the lower deck, and from over the water deck |

New views in `dev/giant-shots.js`: `horizon`, `arch`, `archlow`, `archhigh`, `rshadow`, `rshadowgap`, `rshadowup`, `between`, `water` (a camera at a latitude, or at the ring shadow's edge for a ring radius, facing the equator or into the shadow), and the `nyxar` giant. The ice giant's great-storm views, which crashed it (it has no great storm), are now skipped with a line.

## Numbers to tune

- `src/flight/giant-scale.js AP`:
  - `hazeTau` (0.35): how far you see. Jupiter's real haze is about 1; it is thinned so you see a few hundred km.
  - `rayleighTau` (0.09): the gas's blue.
  - `bright` (0.62): the haze's light.
  - `paletteK` (0.5): palette against physics in its hue.
  - `albedo`, `albedoIce`: the haze's color.
  - `methane`.
  - `farKm` ([70, 240]): where far detail fades.
  - `steps` (12).
- `src/flight/atmosphere.js LAYOUTS[2]`: each deck's middle, reach up and down, the water deck's thickness (2.2 per km), the trough's share (0.4).
- `src/flight/gpu-air-glsl.js APCODE`: the quarter of light under the main deck, the forward lobe g 0.6 and its floor 0.35, half the haze column on the star's light.
- `src/flight/gpu-rings-glsl.js`: the in-air slant's cap (0.98) and its least cosine (0.03).

## On the owner's card

```
git worktree add ../sw-before 0256f32a
node tools/giant-air-cost.mjs --realgpu --base ../sw-before --reps 9 mavis:alt250 mavis:tops25 mavis:inside mavis:gap mavis:dusk gen:tops25 ice:tops25
node tools/giant-stages-shots.mjs --realgpu mavis:horizon mavis:tops25 mavis:arch mavis:rshadowgap mavis:between mavis:water ice:horizon ice:between nyxar:archhigh --out docs/giant-scale/rtx --tag rtx
```

## Rough edges

- The haze's hue on Mavis leans olive-green where the bluish gas and the yellow haze mix. `paletteK` and `albedo` set it.
- The light under the main deck is a quarter of the star's, a stand-in for a cloud's diffuse transmission, not a multiple-scattering solve. Between the decks it reads dark (mean 44 levels of 255, from 57 in the old murk). *(Re-tuned 2026-12-29: the clouds' two-stream transmission by their optical depth, `docs/giant-scale/retune/`.)*
- The ring shadow's edge is sharp to a texel of the table (about 13 km on Mavis's decks). The star's disc would soften it to tens of km; that is not modeled. *(Re-tuned 2026-12-29: softened by the star's disc and the light's sideways reach, and filled, `docs/giant-scale/retune/`.)*
- Ringlets finer than a table texel (Mavis's 2,023, 100 km apart) average out in the shadow, as they do in the ring pass at that scale.
- The processor's air draws layout 2's decks but none of the rest, as the house rule has it.
