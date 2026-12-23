# The clouds, fuller (2026-12-23)

The layered ten-genera model, improved (not replaced). Render scale 1 (320x180) on HIGH, SwiftShader. `*-before.jpg` is the tree before this work (main 573174b), `*-after.jpg` with it; each tree finds its own
cumulus cells (they stand elsewhere now), so a pair shows the same kind of view, not the same cloud. The `before` tower pictures of Earth are at a site found again for that tree, and its view from the ground came out broken (trees in the sky: a capture glitch), so it is left out.

```
node tools/clouds-shots.mjs [--tag after|before] [--root <other checkout>] [--worlds earth,tamsin] [--only cab,ship,tower,fog] [--realgpu]
```

## What changed

- **A real ground under the weather** (`src/flight/wx-ground.js`): the heights of the ground itself (`relief()`), on every world, map or not: a coarse map of the world (128x64) and a tile of 4 km points round
  the eye (96x96, smoothed to about 8 km, with a local floor height). Earth's clouds were measured from sea level before. Texels sit under the light's tables (`uTab`); no readbacks.
- **Bases**: cumulus 0.6 to 1.5 km over the ground in fair weather (floor 600 m; 350 m only on a truly humid coast), higher in deserts and over plateaus (`cuBaseOf`). Stratus has a **flat top over the sea
  level** (900 to 500 m by humidity, 250 m for a fog; over high ground that much over the region's own coarse level), and inland, unless it is a fog, its base keeps 250 m off the ground.
- **Drift**: 18 m/s at the surface level, 27 and 40 aloft (`cloudTurns`), from the mission clock in float64: no jump at the spin wrap. The systems' clock, the cirrus fibers and the cumulus cells no longer
  jump at any wrap either.
- **Inside a cloud**: within 900 m of the eye the extinction is a real cumulus's (130 m visibility; cumulonimbus 80 m) with wisps of 25 to 160 m and a diffuse gray light. Far looks, light taps and shadows
  are unchanged. No sample goes past the surface that hides it any more.
- **Things fade into cloud** (`SEA_FS_VEIL`, after the city's pass): ships, herds, cities and props, by where the cloud starts and where it is half opaque. A cloud nearer than 2 km writes no depth, so
  nothing pops out. Your own craft keeps at least 30% of itself. No shader of theirs was touched.
- **Valley and canyon fog** (`wxPool`): an analytic flat-topped layer 160 m over the ground's local floor, on clear nights and at dawn, cut by the ground's depth. Per world:
  `body.weather.fogPool = { depth, fall, density, cover, color }`, or `false` (`fogPoolOf`). Default: worlds with seas and a thick air (Earth, Tamsin, Mavis' living worlds); others none until W3 sets it.
- **Rain and thin cloud** take longer steps beyond 900 m, so the step budget reaches the ray's end.
- **Congestus**: a 7.5 km grid of big cumulus, 1.5 to 4 km deep over the lifting level, in 34 km clusters (the fair-weather cells cluster too), where the air is unstable and humid.

## Frame times (SwiftShader, load about 7; relative only)

`ms` a frame, median of five, one Earth site at render scale 1:

| view | before | after |
|---|---|---|
| under the clouds, looking up 8 deg | 773 | 775 |
| inside a cumulus | 574 | 626 |
| above, looking down 12 deg | 595 | 751 |
| 30 km up, looking down 40 deg | 129 | 185 |

The dearer views come from real ground under the weather (more texel reads a column, and orography that now makes cloud on Earth) and from the congestus. **Not measured on a real card**: check the golden
run and these views with `--realgpu` against the 60 fps budget. The fog runs only near a low sun or at night.

## Rough

- Looking toward the sun near a cell's top, the inside of a cloud is still a bright white glow.
- Sunlit stratus seen from above often clips to flat white.
- The dawn shots are dark (the game's own light at a 6 to 11 degree sun), and the fog is only as pale as that sky. Tamsin's view from above the fog was inside a deck and is left out.
- Congestus read as big billowy masses on Tamsin; a single clean tower beside the ship was hard to frame on Earth.
- The lower half of `earth-cab-*-after.jpg` is blue: that spot draws as water under trees in the tree before this work too (same camera, checked). Not the clouds'; the card's coast and `wetAt` disagree there.
- The coarse ground is hundreds of km a cell: orography (rain shadow, lenticulars) is broad. The near tile's first build is made at once (about 0.1 s on a cold start).
- The orbit sheet still does not show the new genera (as before).
