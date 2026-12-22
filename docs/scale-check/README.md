# Scale check: the rover view and the clouds

A measurement, not a fix: no game file is changed. Real game on Earth (`real:sol`), SwiftShader with `?gpureal=1`, default lens (71.6 degrees wide, 44.2 high), no special lighting. Every picture carries its numbers in a bar under it; `-x1` and `-x2` are render scales 1 (320x180) and 2 (640x360). All numbers are in [numbers.json](numbers.json).

```
node tools/scale-check-shots.mjs [--only cab,chase,ruler,clouds] [--scales 1,2] [--realgpu]
```

`--realgpu` runs it in the installed Chrome on the real card. Delete `numbers.json` first: the sites and cloud cells are kept there between runs.

The tool patches four files **as it serves them** (nothing on disk changes): to place beasts, to list the trees (so it can find a gap), to turn the HUD off, and to read the weather out inside a frame.

## What differs from plain play

- The golden run's site is in woodland. The beast shots are at the least wooded flat spot within 6 km of it (22.9175 N 88.4854 E, ground 1311 m, 11:27, sun 44 degrees up).
- Real herds are hidden in the beast shots; the one beast is the game's own, broadside, standing still.
- The HUD is **off** except in `cab-20m-fov72-hud-*`.
- The cloud shots stop the world's clock, or the clouds move between pictures.
- "INSIDE" is the height where the march finds the view most opaque.

## Rover view

Beast: back 1.6 m, head top 1.75 m, 3.35 m nose to rump. Heights in pixels of 320x180 at scale 1; "seen" is less than "whole" where the cab's dash screens or the rover cover it.

| picture | from the cab eye | lens | whole (projected) | seen | angle |
|---|---|---|---|---|---|
| `cab-10m-fov72` | 10 m | 72 | 42 px | 24 px (dash screens) | 9.7 deg |
| `cab-20m-fov72` | 20 m | 72 | 20 px (11% of the height) | 17 px | 5.0 deg |
| `cab-50m-fov72` | 50 m | 72 | 8 px | 6 px | 2.0 deg |
| `cab-20m-fov60` | 20 m | 60 | 25 px | 22 px | 5.0 deg |
| `cab-20m-fov72-hud` | 20 m | 72 | 20 px | **hidden behind the HUD** | |
| `chase-20m-fov72` | 20 m | 72 | 10 px | 7 px, the rest behind the rover | |
| `chase-20m-fov72-aside` (6 m right) | 20 m | 72 | 10 px | 7 px | |

The ruler (`ruler-side-*`), a side view with projected outlines:

| thing | size |
|---|---|
| Beetle | 8.31 m long, 4.05 m wide, 4.05 m to the antenna, wheels 1.44 m |
| Door leaf (`door_port`, `door_stbd` in geometry.json) | **0.77 x 1.19 m**, sill 1.58 m over the ground |
| Cab | floor 1.56 m, 1.7 m inside, driver's eye 2.70 m |
| Person | 1.8 m |

**Is the Beetle right-sized against a person?** As a vehicle it is large: longer and much wider than a Unimog, with a heavy truck's eye height. A person's head is just over the wheel tops and the sill is at chest height. The door is the odd part: 1.19 m is a hatch a 1.8 m person has to fold through. (The Beetle model was not touched.)

**Why the animals look small.** Their size is real (a large bison). What shrinks them, as I read it:

1. The lens. On a 24 inch monitor at 60 cm (an assumption) the screen is about 48 degrees wide and shows 72, so things appear at about 0.6 of their true angle.
2. The eye is 2.7 m up, above the animal's back.
3. Real herds appear out to 520 m, where a beast is under a pixel; at 50 m it is 8 px.
4. Trees beside them reach 3 to 10 m.
5. The beast is two boxes on stick legs, with no head or detail to read a size from (see the natural herds in `clouds-dry-cab-horizon-*`).
6. With the HUD on, what is straight ahead is covered.

## Clouds

### The main finding: on Earth, clouds are measured from sea level

[weather.js](../../src/flight/weather.js) says low clouds sit over the local terrain and mid and high ones over sea level. On Earth that does not happen. Its map has no climate data (`tex.clim` is null), so `heightCodeM` is 0 and the card reads **terrain height 0 everywhere**: the weather read-out gives terrain 0, lift 0 and lee 0 in all 43,200 cells sampled.

So on Earth a cloud base follows neither the ground nor the hills:

- Of the sampled land with cumulus, **36% has the model's cumulus base under the ground**, and another 13% has it under 500 m above ground (sun height 0.65).
- The golden site is 1311 m up. A base that is 1000 to 2000 m "high" in the model is at or just over the ground there.
- Stratus, based at a few hundred meters, is underground over much of the land.
- No windward cloud, rain shadow, lenticular or cap cloud can form on Earth.
- The game's Earth is also high: 60% of the sampled land is over 1000 m (the real figure is roughly a quarter to a third), and the golden site, in real life a delta near sea level, is at 1311 m.

Worlds with a climate map would follow their terrain, at the map's coarse resolution. I did not photograph one.

### Heights, against real ones

Real fair-weather cumulus base is about 125 m per degree C of temperature and dew point spread, usually 0.5 to 1.5 km above ground, 2 to 3 km in deserts. A marine stratus layer is flat over sea level. Over high ground a real convective base rises with the land, though less than one for one; hills reach into a stable layer.

| column | ground | humidity | cumulus base (model, over sea = over ground 0) | over the true ground there | spread it stands for |
|---|---|---|---|---|---|
| humid site 53.8 N 25.5 E, 13:15 | 4 m | 0.54 | 1359 m | 1355 m | 11 C |
| dry inland 6.6 S 33.5 E, 07:47 | 4 m (314 m at the cell) | 0.28 | 2392 m | 2388 m | 19 C |
| golden site 22.9 N 88.5 E, 11:27 | 1311 m | 0.02 | 3476 m (no cumulus there) | 2165 m | 28 C |

The model's own range (250 m wet to about 3.5 km dry) is realistic. The reference height is what is wrong. The "humid coast" is not a coast: the model offered none in daylight, and this site is about 400 km from sea.

### Size and fullness

| cell | width | base | top | depth |
|---|---|---|---|---|
| dry | 1.67 x 1.13 km | 1949 m | 2422 m | 470 m |
| humid | 1.54 x 1.75 km | 1259 m | 1935 m | 680 m |

(Measured from the march's opacity, seen from above and from 3 km to the side, so to within some tens of meters.)

- **A ship can be fully engulfed.** Opacity ahead is 0.94 to 0.95 inside, and the 138 m ship vanishes from its own chase view (`*-ship-inside-*`). From about 600 m short of the middle the picture is one flat tone (luma spread under 7, against 26 to 47 from 2 km out).
- Inside there is nothing but that tone: no wisps, no light and dark, so it reads more like a blank screen than like flying through cloud.
- The lowest tenth of a cell is thin (opacity 0.25 to 0.31), so the base is soft from inside.
- The cells are wide and shallow (2.5 to 3.5 times as wide as deep). That is real for small fair-weather cumulus, but not "big and full": there are no towers short of cumulonimbus.
- From outside: soft, smooth-edged blobs with flat bottoms and little shape on the lit side (`*-beside-*`, `*-fly-2000m-*`). Farther off they break into pixel confetti, worst at scale 1. The march runs at half the picture's size (160x90 at scale 1).
- No hard cut or vanishing was seen flying in.

### Also seen

- **Clouds drift about 160 m/s over the ground** at the equator (0.35 of the world's rotation: `cloudOff` from `body.spin * 0.35`), times 1.5 and 2.2 for the mid and high layers. Real low cloud moves about 5 to 15 m/s. A cell measured in one picture was hundreds of meters away a few dozen frames later.
- `GpuSea.debugWeather`, called between frames as `tools/cloud-layers-shots.mjs` does, returned wrong values here (map cover 0 everywhere): its textures are no longer bound. Called inside a frame it reads properly. Spots chosen with it may be off.
- From the cab, 30 degrees up is mostly roof (`*-cab-up30-*`); `*-sky-up30-*` shows the sky without the cab.

## What looks off, in order

1. Cloud heights ignore Earth's terrain (the likeliest cause of "the lowest clouds are too close to the ground").
2. The game's Earth terrain is far higher than the real one in places like the golden site.
3. Clouds race over the ground.
4. The wide lens, high eye and plain box beasts make the animals read small, although their meters are right.
5. The HUD hides what is straight ahead of the rover.
6. Clouds are shallow, and featureless inside.
7. The Beetle's door is hatch-sized.
