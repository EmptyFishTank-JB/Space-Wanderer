# Lamps behind hulls, and the starbursts

Two reports from the owner, 2026-12-31, on the RTX with the GPU renderer, near the ice giant Gauss 2724 f:

1. Seen from below and a little way off, "the green light that is on top of the ship is shining through" the survey ship: a bright green four-pointed flare with long spikes, and a blue one beside it, drawn with the hull between the eye and the lamp.
2. On ULTRA, "the light sources need to tone down the star effect": the thrusters bloomed into a white-blue blob over the whole rear of the ship, the green light had a long spike, and the floating salvage canisters each threw a big red starburst.

Card only, on the float frame. The processor's picture keeps what it drew, apart from one exact fix in its own halo loop (below). Zero readbacks, no new pass.

## What was wrong

- **The survey ship's halos came from a mesh that isn't drawn.** `render.js modelMeshOf` had no case for `mesh: 'ship'`. The player's survey ship fell through to `shipTypeMesh('ship')`, which knows no such type, and ended up as `markerMesh()`, the fallback marker: a mast with a green "beacon" cube 14 to 16 m up. Neither the card nor the processor draws that mesh for the ship (both draw `hull3d.js shipModel()`, and its 5,932 triangles have no lamps). Still, the halos pass (`render.js halos`) read its lamps. So the green glare floated 15 m over the ship's middle, on no polygon at all. It showed wherever that point was not behind something, often through the gaps round the hull and past its edge. Its four lamp faces made four halos stacked on one point.
- **The halo's own depth test was loose.** Each halo pixel is tested against the frame's depth with a slack of 3% of the distance plus 0.5 m (`HALO.iz`, `HALO.back`). At 180 m that slack is 5.9 m, more than a hull is thick. And the test is per pixel: the halo's rim landed on whatever stood beyond the hull's silhouette, even when the lamp itself was behind the hull.
- **Additive glows piled up past white on the float frame.** The card's particle discs (a thruster's stream: up to 30 overlapping discs a nozzle, 0.6 and 0.26 strong; a lamp's halo; dust) are added in the frame's gamma-encoded values. On the byte frame that sum clamps at white. On the float frame (`frame.js` colorMode `hdr`) it went on: a stream summed to several times white, and a halo (0.7) over a nav lamp's polygon (brightened 2.5x, `emissive.js`) made about 5.8 in linear light. The glare (`hdr-look.js`: a glow from the light over white, and a cross from the light over 1.6) then made the blob and the long spikes, from sources that are not bright at all: a small nav lamp, a canister's beacon (also a halo over a 2.5x beacon face), a column of five station slot lamps 1.3 km off.

## What changed

- **The survey ship has no lamp polygons for the halos** (`modelMeshOf`: `mesh: 'ship'` gives an empty list): the marker's beacon is gone. The survey ship has no nav lights of its own today, because `data/ship3d.json` has none. Adding them is a model change for the owner (TODO).
- **Each halo is laid only as much as its lamp's own point is seen** (`gpu-fx.js HALO_OCC`, `haloSeen`; the card's twin is `gpu-fx-glsl.js DISC_VS`). In the halo's vertex shader, the frame's depth at the lamp's projected point is read with a 3 x 3 tent of taps one game pixel apart, weighted by where the point falls between them. A tap sees the lamp where nothing stands nearer than it by more than a margin: `0.4 m + the lamp's half width + 1.5 game pixels' footprint at its distance`. That allows for the lamp's own polygon and for the hull round it seen at a slant. Something nearer by twice that margin hides it completely. The halo's strength is scaled by the share seen, so a lamp sliding behind an edge fades over about 3 game pixels (no popping), and a fully hidden one drops out before its quad is drawn. The cockpit's depth (`iz + 1000`) is nearer than anything, so no lamp shines through its frame. Nine texel reads per halo vertex, at most 56 halos: no new pass, nothing read back. This covers every halo: the player's craft, NPC ships, stations, bases, pads. The per-pixel test stays as it was.
- **The processor's own halo loop** (no card) uses the same `haloSeen` on its own depth buffer. It is cheap and exact, so its pictures get the fix too. Where the processor only records halos for the card's frame, nothing changes.
- **On the float frame the discs are laid as light that saturates**, `dst + src (1 - dst)` (a screen blend: `gpu-fx.js GLOW_HDR`, `gpu-fx-draw.js`; a disc's light is clamped to white in its shader, which changes nothing on a byte frame). A stack of them nears white and stops there, as on the byte frame. Only light that really is over white feeds the glare: the star, its disc and point; a near beacon's own lit face (a modest glow, short spikes at most); the hot spots on a lit station. The byte frame and the processor's picture are untouched. Over a pixel already brighter than white, a disc pulls it slightly toward white (for example, a halo over its own 2.5x lamp face lands at about 1.4x in linear light). That is what keeps small lamps from throwing long spikes. The glare's numbers (`hdr-look.js`) are unchanged.

`HALO_OCC.on = false` with `GLOW_HDR.screen = false` is the game as it was (the "before" pictures), the marker's halos included.

## Pictures

`node tools/lamp-occlusion-shots.mjs [--realgpu] [--preset HIGH|ULTRA] [--time] [--only under,behind,cockpit,chase]`. The real game at 1X, the card's one frame, the clock stopped and the scene's clock set to where the nav lights and beacons are fully on. Each view is drawn twice from the same state, before and after. The ship is held in the station's frame, 2 km out, near the system's gas giant. These were taken on SwiftShader.

- `under-*.png`: the ship from below at 25, 60 and 140 m. The green flare beside the hull at 60 m is one of the station's approach-lane lamps a kilometer away, in open sky: it is rightly seen, before and after.
- `behind-*.png`: from behind and below at 30, 80 and 180 m (at 180 m the marker's green cross sits over the hull; after, what is left there is the station's slot lamps, really visible beyond the ship, with no cross).
- `chase-*.png`: the owner's starburst view, behind and over the ship with its drive burning and four salvage canisters floating by, at 260, 150 and 90 m. Before: the blob over the rear, the green cross, the red starbursts. After: the streams sized to the nozzles, no starbursts.
- `cockpit-*.png`: the bridge view turned three ways (no lamp stands behind a strut in these; the cockpit case is covered by `tests/lamp-occlusion.test.mjs`).
- `ultra/`: behind and chase on ULTRA.
- `numbers.json`: the frame's readbacks (0) and passes (33, before and after), the pixels changed, and the SwiftShader frame times (too noisy to read: 90 to 230 ms either way; the real card's numbers are the coordinator's RTX run).

## Rough, or the owner's

- The survey ship has no nav lights. If it should have them, they belong in `data/ship3d.json` (and `hull3d.js` building them as lamps with a tag).
- The Blender-built (HD) models the card draws in place of some hand-coded ones still get their halos from the hand-coded mesh's lamps. Where those points fall inside the HD hull, the new test hides them. Where they float outside it, they still show. None was seen in these views.
- The screen blend also changes the look of the card's other discs on the float frame: dust and spray puffs and a burn's glow are a little softer where they stack. Worth a look in a race and on the ground.
