# The weather and the ten cloud genera in three layers: pictures and numbers

Made with `node tools/cloud-layers-shots.mjs --set weather,gallery,descent,front,oro,entry,handoff,perf` (the real game in headless Chromium on SwiftShader, 800 x 450 screenshots; the game's own raster is smaller and the screenshot is its pixel upscale, so a cloud's edge shows blocks of two to four pixels). Worlds: **earth1** is `mw1:-1.-7.3.2:p4`, **earth2** is `mw1:6.-4.6.4:p2`. Pictures are JPEG (q86) to keep the folder small. README section: "The weather and the ten genera in three layers". Model: `src/flight/weather.js`; GLSL: `src/flight/gpu-cloud-wx-glsl.js`, `gpu-cloud-layers-glsl.js`. The pictures were taken before the last speed pass (three light taps in VOLUME HIGH instead of four, a tighter low window, a cheap shade for faint wisps); `perf.json` is after it.

## The weather field (`<world>-weather-map.png`, `-weather-grid.json`, `weather-stats.json`)
`GpuSea.debugWeather` reads the model on the card over a lat/lon grid (a tool and test hook, never part of a frame). The map has four panels: top left system / humidity / instability as RGB, top right cirrus / cirrostratus / altostratus, bottom left nimbostratus / altocumulus / cirrocumulus, bottom right cumulonimbus / cumulus / the map's own cover (lat -85 to 85, lon 0 to 360). `weather-stats.json`: each field's mean, range and share over 0.3. On earth1 the mean cover is cirrus .33, cirrostratus .17, altostratus .21, nimbostratus .06, altocumulus .08, cumulus .17, cumulonimbus .05; earth2 is alike (the model is the same, the world's maps differ).

## The gallery: one picture per genus (`<world>-gallery.jpg` is the sheet; `<world>-gallery-<genus>.jpg` the singles)
Each at the place the weather field says that genus dominates, in daylight (search: cover of the genus minus 0.55 of the largest other genus, sun height over 0.4; the sun's height is the game's own at that place and time). Camera: stratus and stratocumulus from over them (1.7 and 2.6 km), cumulus among them (1.2 km, 4 km back), cumulonimbus 26 km away at 5.5 km, the mid and high genera from the ground looking up (altostratus and cirrostratus at the sun, cirrus north so the fibers cross the view).

| genus | earth1 (lat, lon, sun) | earth2 |
|---|---|---|
| stratus | -26.3, 211.3, .88 | 23.8, 36.3, .40 |
| stratocumulus | 41.3, 221.3, .65 | 13.8, 66.3, .79 |
| cumulus | 8.8, 178.8, .94 | -13.8, 108.8, .93 |
| cumulonimbus | 46.3, 246.3, .41 | 1.3, 166.3, .46 |
| altocumulus | -53.8, 233.8, .49 | 51.3, 158.8, .46 |
| altostratus | -58.8, 153.8, .42 | 61.3, 53.8, .42 |
| nimbostratus | -51.3, 241.2, .46 | -51.3, 113.8, .51 |
| cirrus | 8.8, 243.8, .65 | -51.3, 101.3, .52 |
| cirrocumulus | 36.3, 196.2, .78 | 3.8, 53.8, .64 |
| cirrostratus | -63.8, 228.8, .40 | -56.3, 86.3, .42 |

Weak in the pictures: altocumulus, altostratus and cirrostratus read as gray overcast more than as three kinds (the places overlap: a system's genera are stacked, the search takes the best place, not a clean one); the cumulonimbus is a noisy column, not a cauliflower; the 22 degree halo shows in the cirrus and cirrocumulus pictures.

## The descent (`<world>-descent.jpg`: a row a sun, eight places across; the singles `<world>-<sun>-<place>.jpg`)
Orbit 300 km (the ball's sheet), 50 km, 12 km above cirrus, 9 km among cirrus, 4 km among altocumulus, in a cumulus, under a nimbostratus (rain shafts, with the ground still lit: see "weak"), on the ground looking up; **day** (sun .75), **low** (.3) and **dusk** (.07) for earth1 and earth2, each place the weather field's for that genus at that sun.

## A front (`<world>-front-*.jpg`, `<world>-front.json`)
A line of the field where the system's intensity rises from under .3 to over .85 within 14 map cells, in the mid latitudes, in daylight. `-front-ground-sequence.jpg`: four stations along it, looking up (earth1: s .30 cirrus .33; s .46 cirrus 1.0 and cirrostratus .95; s .64 cirrostratus .92 and altostratus .73; s .85 altostratus 1.0 and nimbostratus .58). `-front-orbit.jpg` and `-front-60km.jpg`: the line from 290 and 60 km up.

## The mountain (`<world>-orographic-<n>-abeam.jpg`, `-oblique.jpg`, `<world>-orographic.json`)
A ridge where the lift (the wind's slope against the terrain) is over .55 and the ground over 1.5 km, the camera 70 km abeam at 2.6 km looking along the crest (the windward bank on one side, the lee on the other), and 150 km off at 28 km. The numbers for the cell, its western and eastern neighbors: earth1 at -48.8 / 213.8: the windward side humidity .79 and nimbostratus .45, the crest 5.3 km high with lift 1.0 and nimbostratus .70, the lee humidity .54 and nimbostratus 0; earth2 at 51.3 / 66.3: windward humidity .33, the crest (3.8 km) .65 with nimbostratus 1.0. The rain shadow is in the humidity (`lee` takes .4 of it); at the map's 104 km a texel a narrow range is not seen.

## Flying into cumulus (`<world>-entry-strip.jpg`, `-entry-old-strip.jpg`, `<world>-entry*.json`)
Fourteen frames along 5.6 km at the lifting level, the camera passing among and through the cloud tops of a field of cumulus. The mean absolute difference of the color channels between neighbors (the game's film grain is a floor: two pictures of one pose differ by 3.6, 4.3 for the old deck): the layers 5.5, 5.6, 5.2, 5.2, 5.3, 5.1, 5.2, 5.2, 5.2, 5.3, 5.5, 5.8, 6.1 (a smooth drift, no step: no neighbor pair moves the mean by more than 0.45); the old deck 7.8, 8.1, 7.5, 7.1, 7.3, 7.1, 7.0, 6.9, 6.8, 6.9, 6.8, 7.1, 7.6.

## The handoffs (`<world>-handoff-<look>-strip.jpg`, `handoff.json`)
The same ground target from 310 km down to 16 km, the pitch 35 degrees, `layers` and `old` (`?cloudlayers=low`). The mean difference between neighbors over the middle 60% (the view itself moves, so these are bounds, not zeros). The volume's share: 0.0000 at 305 and 300 km, 0.0005 at 295 km (so the picture at 305 and 295 is the ball's sheet), 0.57 at 150 km, 0.75 at 120 km, 0.97 at 60 km, 1 at 20 km (the old deck: 0 above 120 km, .65 at 60 km, 1 at 20 km).

| step | earth1 layers | earth1 old | earth2 layers | earth2 old |
|---|---|---|---|---|
| 310 -> 305 km | 5.6 | 5.2 | 7.2 | 20.7 |
| 305 -> 295 km (the near pass starts) | 9.7 | 7.2 | 9.4 | 10.1 |
| 295 -> 285 km | 5.9 | 5.5 | 9.1 | 10.3 |
| 125 -> 120 km | 4.9 | 5.4 | 6.7 | 10.8 |
| 120 -> 110 km | 7.1 | 5.7 | 9.6 | 14.4 |
| 30 -> 22 km | 5.8 | 10.8 | 11.8 | 18.2 |
| 22 -> 20 km | 2.3 | 8.6 | 2.5 | 9.9 |
| 20 -> 16 km | 1.5 | 10.3 | 2.5 | 12.5 |

## Speed (`perf.json`)
SwiftShader on four cores, each look switched in the same page (the gates read the address a frame) and measured in turn, two rounds, relative to the flat sheet (ms a frame in the file). Over the whole of a descent the layers at VOLUME LOW cost 1.3 to 2.3 times the sheet.

| | sheet | old deck high | old deck low | layers high | layers low |
|---|---|---|---|---|---|
| 50 km | 1 (47 ms) | 2.60 | 2.17 | 2.40 | 2.34 |
| 10 km | 1 (131 ms) | 1.63 | 1.50 | 3.27 | 1.62 |
| among the clouds | 1 (197 ms) | 1.70 | 1.47 | 1.84 | 1.73 |
| on the ground | 1 (392 ms) | 1.18 | 1.16 | 1.47 | 1.34 |

The layers at LOW are 8 to 18% over the old deck at LOW (the target was no worse): the half-size march pays for ten genera and a light march; VOLUME HIGH at 10 km (three taps, long slant rays through every level) is twice the old deck's.
