# The clouds, polished: pictures and numbers

Made with `node tools/cloud-layers-shots.mjs --set gallery,shadow,oro,descent,entry,perf` (the real game in headless Chromium on SwiftShader, 960 x 540 screenshots, JPEG q86; all relative numbers). World **earth1** (`mw1:-1.-7.3.2:p4`). README sections: "The weather and the ten genera in three layers", "The clouds, polished". Tests: `tests/cloud-polish.test.mjs`. The weather moves with the game's clock, so a place found by the weather grid is the same sky only for a while; the gallery's places are kept in `tools/cloud-sets/gallery-spots.json` (the new places) and `gallery-spots-old.json` (the first gallery's).

## The gallery (`earth1-gallery.jpg` is the sheet of the new code at the new places; singles `earth1-gallery-<genus>.jpg`, `earth1-gallery-old-<genus>.jpg`)
`earth1-gallery-compare.jpg`: three rows, the old code at the old places (the first pass's gallery, with its cameras), the new code at the old places, the new code at the new places (cameras changed for stratocumulus, cumulus and cumulonimbus: the old ones were inside the overcast). New places are chosen so that no genus that would hide this one from its camera is over 0.25 to 0.4 (`BLOCK` in `gallery.mjs`).
What reads now: stratocumulus as cells with blue gaps between them (from 3.4 km); cumulus as domes with flat gray bases and lit tops; cumulonimbus as towers with billow lobes, a mushroom top (the anvil is small from this distance); altocumulus as rows of small rounded puffs; altostratus as a patchy gray sheet with the sun a bright blur; cirrus with the 22 degree halo and fibers; cirrostratus as a milky veil with the halo and the sun's glow. Weak: cirrocumulus is never alone (the system that makes it makes cirrus), so its picture is mostly fibers with grains among them; cumulonimbus is blocky (the half-size march at 960 x 540 gives 2 px blocks); the cirrus's hooks are faint.

## The ground's shade (`earth1-shadow-strip.jpg`, `earth1-shadow-fields.jpg`, `shadow.json`)
For each place a row: the ground with the old coarse field (`?cloudshadow=0`), with the card's field from the full volume, and the sky overhead (`?gpufx=1`: the card's effects are on by default on a real card, this software one needs the flag). `earth1-shadow-fields.jpg`: the two fields themselves (49 x 28 nodes, white lit), `shadow.json` the means: where the old deck's field had nothing but its own low deck, the new one darkens under altostratus, cirrus and cirrostratus, cumulonimbus and nimbostratus, and carries the shadow of a cloud toward the sun onto clear ground. A nimbostratus seen from under its base is mostly fog (its rain shafts), so the ground there is a picture of gray.

## The mountain (`earth1-orographic-<n>-50km.jpg`, `-10km.jpg`, `-abeam.jpg`, `-field.jpg`, `earth1-orographic.json`)
Ranges in a calm part of the system (system intensity under 0.45), the camera looking north along the range 120 km and 75 km back at 50 km and 10 km up, and 60 km back at 2.6 km. `-field.jpg`: terrain, nimbostratus + altostratus cover, and humidity as three maps (30 x 18 degrees round the range). The numbers (windward, crest, lee): the second range, 1.2 N 218.7 E: crest 2986 m, lift 1.00, humidity .74, nimbostratus .60; the west and east of it 0, the lee 0 (the field's neighbor 5.5 km high at lift -0.24 is the wrong side). The first range, 56.3 N 233.8 E: crest 5085 m, lift .88, nimbostratus .58 on the crest and none on the windward or the lee cells. The weather map is the 384 map's, 104 km a texel, so the bank is a cell wide.

## The descent (`earth1-descent.jpg`, singles `earth1-<day|low|dusk>-<place>.jpg`)
Orbit 300 km to the ground looking up at day (sun .75), low sun (.3) and dusk (.07): the places the weather field names for each genus at that sun. 

## Cloud entry (`earth1-entry-strip.jpg`, `earth1-entry-old-strip.jpg`, `earth1-entry*.json`)
Fourteen frames along 5.6 km at the lifting level through a field of cumulus. Mean channel difference between neighbors: layers 10.4, 10.4, 10.1, 10.2, 10.0, 9.2, 9.1, 8.8, 8.8, 9.0, 9.0, 9.1, 9.6; the old deck 8.1, 8.5, 7.9, 7.4, 7.6, 7.4, 7.3, 7.2, 7.1, 7.2, 7.1, 7.3, 7.8; the film grain's floor 4.3 for both. The new clouds differ more frame to frame because they have more detail; no pair steps.

## Speed (`perf.json`)
Frame ms on this software card, alternating the looks in one page, twice round, relative to the flat sheet (`perf.json`: the last run; the card's runs differ by 10 to 30% from one to the next):

| | sheet | old deck HIGH | old deck LOW | layers HIGH | layers LOW |
|---|---|---|---|---|---|
| 50 km | 1 | 1.74 | 1.55 | 1.25 | 1.41 |
| 10 km | 1 | 1.44 | 1.36 | 1.80 | 1.02 |
| among clouds | 1 | 1.75 | 1.64 | 2.00 | 1.80 |
| on the ground | 1 | 1.31 | 1.26 | 1.54 | 1.32 |

Before this pass (the previous `perf.json`): layers LOW 2.34 / 1.62 / 1.73 / 1.34 against the old deck's 2.17 / 1.50 / 1.47 / 1.16; layers HIGH 2.40 / 3.27 / 1.84 / 1.47 against 2.60 / 1.63 / 1.70 / 1.18. LOW is now no worse than the old deck at 50 and 10 km, 5 to 10% over among the clouds and on the ground; HIGH is 1.2 to 1.35 times the old deck at 10 km, among the clouds and on the ground (the target was 1.5), better at 50 km. An intermediate run (the same code but for the last two speed knobs): 1.57 / 1.36 / 1.5 / 1.5 for LOW and 1.64 / 2.0 / 1.92 / 1.62 for HIGH.
