# Kelvaris and Nyxar: looks, sky and weather (stages W2 and W3)

Pictures from the game at render scale 1 on the HIGH preset, from the fixed viewpoints in `views.json`:

    node tools/kelvaris-nyxar-shots.mjs              # SwiftShader
    node tools/kelvaris-nyxar-shots.mjs --realgpu    # the card

These were taken on SwiftShader. `liquids/` (stage W4) and `fauna/` (stage W5) have their own tools.

- `*-orbit-*`, `*-from-*`: the faces from orbit and from high up.
- `*-sky-*`: the giant in the sky, lit, as a night side and at night.
- `*-clear`, `*-fog*`, `*-overcast`: the weather.
- `*-low-ground`: ground under the datum, which the card drew black on worlds with no sea.

**Mavis, Tamsin and Earth look as they did.** `unchanged-views.json`, shot from the tree without these stages and
with them, with the film grain off (`--nograin`; its offset is random each frame), then compared
(`--compare dirA dirB`), 320 x 180:

| view | mean difference (0 to 255) | pixels off by more than 8 |
|---|---|---|
| Tamsin from orbit, Tamsin ground, Earth from orbit, Earth ground | 0 (identical) | 0 |
| Mavis from orbit | 0.007 | 0.01% |

`fog-canyons/` (`--views docs/worlds/kelvaris-nyxar/fog-canyons/views.json --out docs/worlds/kelvaris-nyxar/fog-canyons --query "&terrain=unified&terrainv=3"`):
the fog in Nyxar's canyons (`src/flight/canyon-fog.js`), at dawn and by day. `nyxar-fauna/`: Nyxar's own animals (`tools/nyxar-fauna-shots.mjs`).
