# Weather on the Ground (Terrain Stage 4): Grok Bot spec, 2026-12-21

- **Reviewer:** Grok Bot
- **Date:** 2026-12-21
- **Timestamp:** 2026-12-22 03:36 PM CST (Central Time, America/Chicago)
- **Commit inspected:** `fad77948345a56cedb327a8e3318ea2c0d2de2d6` (the `main` commit the local inspection clone was checked out at; `main` has since moved on)
- **Branch:** pushed to `grok/specs-2026-12-21`, not `main`. This is the only file added. No code, test, data or doc outside `claude_review/` was touched.
- **Status:** Proposed spec for Claude to review. Claude implements all code.
- **Scope:** terrain stage 4, weather on the ground, the parts beyond the ocean (`docs/TODO.md:129-138`): rain and snow around the camera, rain streaks and drops on the Beetle's windshield and the cockpit glass, wet surfaces that dry after rain, puddle ripples, snow building up, splash flipbooks, rivers that flow as water, and the procedural looks through `tools/blender/mat2glsl`. Left out because other specs own them: storm sea states, foam and spray on the sea, and lightning shapes (the oceans spec, which is terrain stage 4's water part per Claude's Batch 2 answers), wind on foliage and grass (the sibling wind spec), and the terrain stage 3 generators.
- **How it was checked:** reading only, at the commit above. Read: `claude_review/Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_Batch2_2026-12-22.md`, `docs/TODO.md` ("Now", and stage 4 at `:129-138`), `docs/DECISIONS.md`, the oceans spec (sections 1, 3, 5, 6, 9, 10 and 12), the float frame spec (3.4 pass order, 3.6 dither), the terrain contract spec (2.7 drainage, 2.8 stage 3-4 hooks), `src/flight/weather.js`, `gpu-storm.js`, `gpu-city-wx.js`, `gpu-cloud-wx-glsl.js` (rain terms), `src/city/conditions.js` (city rain, snow, wet), `src/flight/terrain.js` (drainage, rivers, lakes), `world3d.js` (`wetAt`, `riverShare`, `floorAt`), `ground.js` (river bits), `gpu-ground.js`, `gpu-ground-glsl.js` (`WATER_LOOK`), `gpu-terrain-materials.js` (snow weights), `render.js` (`airSpecks`), `gpu-fx.js`, `gpu-fx-draw.js`, `glasshud.js`, `rover-cab.js`, `src/vehicles/trailglass-draw.js`, `cockpit.js`, `src/render/gpu/frame.js`, `graphics.js`, `tools/mat2glsl.mjs`, `tools/blender/mat2glsl/*`, `docs/terrain/unified/stage2/README.md`, `docs/gpu-sea/frame-times-storm.txt`, and `claude_review/Planet_Environments_Handoff.md`.
- **Project rules followed:** the retro pixel look (320 x 180, 1.5x and 2x render scale; the look comes from rendering, `DECISIONS.md:74`), one GPU frame with zero readbacks, the adopted float frame (`RGBA16F`), the processor path as the legacy fallback, US English, the custom TerraForge engine (JavaScript and WebGL2, `DECISIONS.md`, "Engine: stay with the current one"), published techniques and principles only, nothing copied from other games.

---

## Summary

TerraForge already has most of the raw material for weather on the ground, but none of it is joined up yet:

1. **The weather field is still GLSL-only.** The clouds know the system intensity, humidity and rain (`weather.js:77-78 rainOfMix`, `gpu-cloud-wx-glsl.js:5`), but no JS function returns rain, snow, wind or temperature at a point on the ground. The oceans spec's `weatherAt` (its 3.1; Claude's oceans answer 3 puts the sampling in a new `weather-field.js`) is the prerequisite, and this spec adds ground outputs to it (section 2).
2. **Rivers are painted, not flowing.** The card already draws "a river as water" per pixel (`gpu-ground-glsl.js:72-92 WATER_LOOK`: Fresnel sky, glint, a lighter shallow at the bank, a lace of foam at the edge), but the water is flat on the terrain triangles, and nothing moves. The drainage computes a downstream link per cell (`terrain.js:357 down`) and then throws it away, keeping only the valley/lake carve and a river share (`terrain.js:406`). Lakes are carved basins (`terrain.js:300-306`) with no water drawn in them.
3. **From inside the cab, the glass is not drawn.** The Beetle's glass is a screen-door pane only from outside (`trailglass-draw.js:111-112`); with the eye in the cab the pane is left out "because it would be in the way". The ship's canopy glass is left out the same way in the cockpit view (`docs/TODO.md:539`). So rain on the glass has to be a screen-space film laid over the view, masked to the glass area, not a material on a pane.
4. **The city already has a wet-street memory.** `src/city/conditions.js:96-97` keeps streets wet after rain by sampling the rain at four past times (now, -420 s, -1200 s, -2400 s), and the streets smear neon on wet roads (`gpu-city-wx.js:18-32`). The ground's wetness and snow can use the same idea, made deterministic and free of saved state (section 5).
5. **A wrapped particle volume already exists on the processor.** The giant's air specks wrap a 140 m box around the eye, seeded by hashes and streaked by relative speed (`render.js:2642-2684`). Rain and snow around the camera reuse that pattern, moved to the card (section 3).
6. **`mat2glsl` converts static tiles only.** It supports a fixed node list, takes Texture Coordinate's Object output as meters, and writes albedo, height, roughness and emission per material (`mat2glsl.py:1-11, 233-259, 267`). Weather looks need named inputs (wetness, snow, time, slope) and a few more outputs; section 10 specifies them without breaking the 13 existing materials.

The design keeps one principle throughout, the same as the terrain and sea contracts: **what you see is what you stand in.** The river's drawn water level is the level the Beetle and the ship feel, from one deterministic function with no GPU readbacks (section 9.6).

---
## 1. What exists today (verified)

| Piece | Where | Today | In this spec |
|---|---|---|---|
| Weather rules | `weather.js:77-78` (`rainOfMix`), `gpu-cloud-wx-glsl.js:5, 74-105` | Rain, humidity and system intensity computed for the clouds, in GLSL only | Rules stay in `weather.js`; the JS field in `weather-field.js` (oceans spec 3.1, Claude's oceans answer 3) gains ground outputs (section 2) |
| Storm look | `gpu-storm.js:1-13, 17, 50` | Towers, rain curtains, clock-driven lightning | Kept; the ground reads the same cells and the unified lightning schedule (oceans spec 3.2, 3.5) |
| Storm frames | `docs/gpu-sea/frame-times-storm.txt` | `readbacks 1` on every row | Fixed by ocean phase O0 before stage 4 starts; stage 4 adds none |
| City weather | `src/city/conditions.js:94-98`, `gpu-city-wx.js:18-32` | Rain, snow, fog, wind, gust; streets wet from rain at four past times; neon smears on wet roads | The past-time idea, generalized into stateless wetness and snow (section 5); city streets keep their look |
| Rivers | `terrain.js:300-306, 355-360, 404-406, 408`, `gpu-ground-glsl.js:72-92` | Drainage flows downhill (`down[q] = c`) and accumulates; `down` is discarded; valleys and lake basins are carved; the card paints flat river water per pixel | Keep `down`, add a river graph and flowing water (section 9) |
| Air specks | `render.js:2620, 2642-2684` | A processor box of specks wrapped around the eye in a giant's air | The pattern for the card's rain and snow volume (section 3) |
| Beetle glass | `src/vehicles/trailglass-draw.js:111-112` | No pane drawn with the eye in the cab | Screen-space glass film (section 4) |
| Canopy glass | `docs/TODO.md:539` | Left out in the cockpit view | Same film, masked to the canopy area (section 4) |
| Materials | `tools/blender/mat2glsl/mat2glsl.py:1-11`, `docs/terrain/unified/stage2/README.md` | Fixed node list; albedo, height, roughness, emission tiles | Named weather inputs and optional outputs (section 10) |

---

## 2. Shared weather field: ground outputs

### 2.1 One field, one clock

This spec adds outputs to the oceans spec's `weatherAt` in `weather-field.js`, and to the wind spec's `groundWindAt`. It adds no new rules to `weather.js` beyond a snow/rain split and drying terms. Every ground effect reads the same clock, `wt = weatherTime(o) = mt + wlead`, which is saved (`savegame.js:59`). Ground weather adds **no save field**.

```js
// weather-field.js (new module from the ocean spec; pure)
groundWeatherAt(body, nB, wt, altM) -> {
  rain,        // 0..1 liquid precipitation rate at the ground (0 when frozen)
  snow,        // 0..1 frozen precipitation rate at the ground
  sleet,       // 0..1 share of mixed precipitation in the band around the snowline
  tempK,       // air temperature at this altitude: surface temperature, lapse rate, day/night, season from orbitAngle
  snowlineM,   // altitude where tempK crosses the snow/rain band for this world
  cloud,       // 0..1 cloud cover (for drying and the night sky)
  sun,         // 0..1 sunlight reaching the ground: sun elevation, cloud cover, storm share
  dryRate,     // 1/s drying rate of wetness (5.2)
  wind,        // { u, v, speed, gust, storm } from groundWindAt (wind spec 2.1)
  storm        // 0..1 storm share, including storm cells
}
```

- **Rain and snow split.** `p = weatherAt().rain` is the total precipitation. The split uses `tempK`: all rain above +2 °C, all snow below -1 °C, a smooth mix (sleet) between. `tempK` falls about 6.5 K per km of altitude, so mountains get snow while valleys get rain, and the snowline moves with the season. Worlds with no water or no atmosphere return zero precipitation.
- **Airless worlds:** no rain, no snow, no wind, no wetness. The ground there changes only through stage 3 craters and dust.
- **Cold worlds:** where the surface is below freezing everywhere, precipitation is snow, and the climate's own snow stays as today; weather snow adds on top (section 7).
- **Storm climate and seasons:** the oceans spec's per-world storm climate and seasons (3.2.1; owner decision, `DECISIONS.md:328`) set how often storm cells pass. Ground storms follow them: a world in its storm season gets more rain, snow at altitude, wind and lightning.

### 2.2 The 10-minute tick

Claude chose a 10-minute weather tick with crossfade for the sea (Batch 2, oceans answer 1), and the wind spec uses the same tick (its 2.2). Ground weather uses it too, so a front turns the sea, the trees and the rain together:

- Slow terms (`rain`, `snow`, `cloud`, mean wind) are evaluated at the two ticks around `wt` and crossfaded with smoothstep.
- Fast terms (gusts, particle motion, drop slides, ripples) are continuous in `wt`.
- A shower starting or stopping is spread over the crossfade, so precipitation never pops on in one frame.

### 2.3 The ground weather clipmap

The CPU samples `groundWeatherAt` into a small camera-centered clipmap, built like the wind spec's wind clipmap (its 2.3): one tangent frame per level, texels snapped to their grid, texel directions in float64 on the CPU, positions relative to the tile center on the card. So there are no cube-face seams and no pole singularity.

| Texture | Contents | Size |
|---|---|---|
| Wind clipmap (wind spec 2.3) | `(uEast, vNorth, gust, storm)`, 3 levels of 32 x 32 | 24 KB, shared |
| Ground weather clipmap G0 | `(rain, snow, wetness, snowCover)`, 32 x 32 at 32 m texels (1 km) | 8 KB |
| Ground weather clipmap G1 | same, 32 x 32 at 256 m texels (8 km) | 8 KB |

- `wetness` and `snowCover` are the stateless past-window values of sections 5 and 7, computed on the CPU at each texel.
- Rebuilt when the camera crosses a texel or the tick crossfade moves the slow terms, not every frame. CPU to GPU only.
- Per-pixel detail (slope, hollows, puddles, shelter) comes from the ground's own normals and the material maps (sections 5-7), not from more texels.

---

## 3. Rain and snow around the camera

### 3.1 A camera-attached wrapped volume

Mirror the processor's air-speck box (`render.js:2642-2684`) on the card:

- **Slots:** a fixed grid of particle slots in a box around the camera: 48 x 48 x 24 m for rain, 64 x 64 x 40 m for snow (snow falls slowly and is seen farther). Each slot holds one particle with a hash-seeded offset, size and phase from the slot index and the world seed. No particle state is kept between frames: each frame the vertex shader places every slot from `wt`.
- **Wrapping:** a slot's position is `mod(slotPos - cameraPos - fallOffset, boxSize)` in the camera's local east/north/up frame, so particles stay around the camera as it moves and never stream out of the box. The wrap is relative to the camera, so float32 stays precise anywhere on a planet.
- **Counts by preset:** LOW 4k slots, MEDIUM 8k, HIGH 16k, tied to the graphics preset, not the render scale (as Claude decided for light caps, Batch 2, lighting answer 7). The drawn density scales with the precipitation rate by discarding slots whose hash is above the rate.
- **Draw:** one instanced draw of camera-facing quads, depth-tested against the scene depth already in the frame, blended into the float frame.

### 3.2 Motion

- **Rain** falls at about 6-9 m/s (drop size by rate) and is pushed sideways by the ground wind plus the wind spec's gust field (its section 5), so rain sheets lean and pulse with the same gusts that bend the grass.
- **Snow** falls at about 1-1.5 m/s with a slow sideways flutter (two small sine terms with wrapped phases).
- **Vehicle motion:** particle velocity is relative to the camera, so driving or flying fast stretches streaks along the relative velocity, as the processor specks already do.
- **Time:** every phase is computed in float64 on the CPU and wrapped before upload, as the wind spec's 2.5 requires. No shader reads raw time.

### 3.3 The look at 320 x 180

- **Rain:** streaks 1 pixel wide and 2-4 pixels long (longer when the camera moves fast), pale gray-blue, one or two steps lighter than the background, aligned with the on-screen motion.
- **Snow:** single white pixels, a few 2 x 2 near the camera, fading with distance into the haze.
- **Stability:** sizes snap to whole pixels of the active render scale; no sub-pixel jitter. Density is capped so a downpour never turns the picture into noise: at most about 6% of screen pixels covered by rain in the heaviest storm.
- **From the air and orbit:** particles around the camera fade out above about 300 m over the ground; higher up, the storm's own rain curtains (`gpu-storm.js`) carry the look.

### 3.4 Shelter without readbacks

Particles should not fall inside a cave, under a roof, or in the Beetle's cab or the cockpit. Reading depth back from the card is not allowed, so shelter uses the CPU collision registry (terrain contract 2.8, `collidersNear`):

- Each frame the CPU lists up to 8 nearby shelter volumes (cab and cockpit interiors, hangar and building roofs from settlement data, cave mouths, large overhangs from stage 3 outcrops) as boxes or capsules in the camera frame, uploaded as uniforms.
- The vertex shader moves any particle inside a shelter volume behind the camera, with a soft 0.5 m edge.
- Tree canopies are not shelters at first; thinning rain under dense canopy from a canopy share is optional (G9).
- With the eye inside the cab or cockpit, no outdoor particles are drawn; the glass layer (section 4) carries the weather.

### 3.5 Lightning

Lightning uses the oceans spec's unified schedule (3.5): `lightningAt(body, nB, mt)`, HDR bolt core `emissive.lightning = 16`, a scene-wide ambient flash up to 0.6 in linear light, capped at 3 flashes per second, dimmed by FLICKER: REDUCED (Claude's oceans answer 12). On the ground the flash lights rain streaks, wet ground, puddles, snow and glass drops for one to three frames. Thunder follows with `thunderFrom`'s delay. Ground weather adds no new flash source.

---

## 4. Rain streaks and drops on the Beetle glass and the cockpit glass

### 4.1 A screen-space film

Because the glass is not drawn from inside (`trailglass-draw.js:111-112`, `docs/TODO.md:539`), rain on glass is a **screen-space layer** drawn over the 3D view and **under** the glass HUD and the cab HUD, so instruments stay readable.

- **Glass mask:** each inside view has a small authored screen-space mask of its glass (the Beetle's windshield and side panes; each ship's canopy in cockpit view), stored as a 160 x 90 mask per view or as a few polygons rasterized once. Outside the mask the layer draws nothing. Per-ship presentation (TODO "Now" item 9) can carry the mask with the cockpit HUD style.
- **Only inside views.** Outside views of the Beetle and ships, and exterior cameras (chase, aft), get no glass layer.

### 4.2 Drops and streaks

- **Static beads:** a hashed grid of drops fixed to the pane (glass space, not world space). Each drop is 1-3 pixels: a darker rim, a lighter center, and a one-pixel highlight toward the brightest light. Drops appear at a rate set by the rain rate.
- **Running streaks:** a drop that grows past a size set by wind and speed starts to run: down by gravity when parked, backward with airflow when moving, sideways with crosswind. It leaves a short fading trail 1 pixel wide with a slight hashed wobble, so trails don't look ruled.
- **Snow on glass:** flakes stick as soft white specks and melt into drops over a few seconds in a warm cab, or slide off slowly otherwise.
- **Determinism:** drop positions are functions of `wt` and hashes, with wrapped phases; no simulation state, so a save and reload shows the same glass.

### 4.3 Refraction and float-frame glints

- **Refraction:** drops bend the view behind them slightly, a screen-space offset of the scene color by the drop's normal, at most 1 pixel at 1x, scaled with the render scale.
- **Highlights:** drop highlights add in linear light in the float frame and may go slightly over 1.0 (capped at 1.5); lightning glints on drops follow the flash. Everything else stays in the byte range.

### 4.4 Clearing the glass

Two options, left to the owner (section 15): wipers that sweep the Beetle windshield and cockpit canopy every few seconds while it rains, or speed-clearing, where drops run off faster as the vehicle moves faster and the glass clears in flight. Default until decided: speed-clearing, plus a slow drip-off when parked after the rain stops.

---

## 5. Wet surfaces drying after rain

### 5.1 Stateless past-window wetness

Generalize the city's past-time memory (`src/city/conditions.js:96-97`) into a decayed maximum over the recent past:

```
wetness(t) = max over a in {0, 2, 5, 10, 20, 40, 60 min} of  rainHeld(t - a) * exp(-dryRate * a)
             (the largest decayed rain in the last hour; 7 samples of groundWeatherAt)
```

- It depends only on the weather history, a pure function of `wt` and the world seed, so it is deterministic and needs no saved state. Loading a save an hour after rain gives the same wetness as playing through.
- Seven samples per clipmap texel, rebuilt only on texel crossings or tick changes (2.3). Tick evaluations are shared across texels.
- City streets keep their four-sample rule for now; a later cleanup can move them to this one.

### 5.2 Drying rate

`dryRate` rises with sunlight (`sun`), wind speed, warmth (`tempK` above freezing) and dryness (low humidity), and falls in shade, fog and cold. Typical: wet for 10-20 minutes after a shower in sun and wind, up to an hour on a cloudy, still day. Below freezing, wet ground turns to an ice sheen instead of drying (visual only; no handling change unless Claude wants one).

### 5.3 Look

- **Diffuse darkening:** wet ground darkens by up to 35% on porous ground (soil, sand), less on rock, following the shore's wet-sand rule in `WATER_LOOK` (`gpu-ground-glsl.js:75-77`, `c * vec3(0.66, 0.68, 0.72)`).
- **Roughness drop:** wet surfaces get smoother, so highlights sharpen.
- **Fresnel sheen:** a sky-colored sheen at grazing angles and the star's glint, as the river water look does (`gpu-ground-glsl.js:82-87`). Glints add in linear light in the float frame, capped.
- **Stays wet longer:** hollows, shaded sides, under trees, from ground normals and stage 3 canopy cover.
- **Tracks:** the Beetle leaves darker tracks on wet ground (optional, G9), fading with the wetness.

---

## 6. Puddle ripples

- **Puddle mask:** puddles form where the ground is flat (slope under about 4°), in slight hollows (curvature of the terrain or the material height), and on low-porosity ground (rock, clay, paved settlement ground). Sand and loose soil soak water and get no puddles. `puddleMask = flat * hollow * (1 - porosity) * smoothstep(wetness)`, so puddles grow during rain and shrink as it dries.
- **Look:** puddles mirror the sky with the same Fresnel sky term as river water, roughness near 0.05. No planar reflection of nearby objects (cost); sky and star glint are enough at 320 x 180.
- **Ripples:** each raindrop makes a ring. Rings come from a hashed drop schedule per puddle cell (about 0.5 m cells), a few at a time, expanding and fading over about 1 s. Wind adds small traveling ripples on large puddles.
- **No shimmer:** rings are at least 1 pixel wide at the active render scale, fade with distance by pixel footprint, and stop beyond about 40 m where they would be smaller than a pixel. No per-frame noise.
- **Splashes:** puddles also get splash flipbooks (section 8).

---

## 7. Snow building up

### 7.1 Stateless snow cover

Like wetness, snow cover is integrated over the past, with a longer window and melting:

```
snowDepth(t) = sum over the last 3 days of snowfall(t - a) * dt  -  melt over the same time
meltRate rises with tempK above freezing, sun, and rain (rain on snow melts it fast)
snowCover = smoothstep(0, 0.05 m, snowDepth)     // visual cover, 0..1
```

- Sampled at about 12 points over 3 days, each a tick average, per clipmap texel. Deterministic, no save field.
- Permanent snow from the climate (cold worlds, polar caps, high mountains) stays as the terrain's own snow; weather snow adds on top.

### 7.2 Where it lies

- **Slope:** full cover under 35°, fading to none above 55°.
- **Pockets:** hollows and lee sides of rocks and ridges hold more (concavity and a wind-shelter term).
- **Warm surfaces:** settlement paving and lava areas hold less (optional).
- **Trees and rocks:** stage 3 rocks and trees take snow on up-facing surfaces from the same `snowCover` and the surface normal, as a tint in their shader, with no new geometry.

### 7.3 Look

- White with a slight blue in shade, blended over the ground material with a dithered edge at 320 x 180 so the snow line is not a hard band.
- **Sparkle:** a few snow pixels glint in sunlight from a hashed facet per texel, fixed in world space (no flicker), adding a small HDR highlight in the float frame.
- **Tracks:** the Beetle leaves tracks in snow (optional, G9), filling in as new snow falls.
- **Melting:** melting snow becomes wetness (section 5), so ground stays wet and dark after a thaw.

---

## 8. Splash flipbooks

- **Atlas:** one small pixel-art atlas, 8 frames of 8 x 8 pixels (16 x 16 art at 2x), in the game's palette: a crown splash on hard ground, a ring splash on puddles and water, a puff on snow. Drawn for this game; principles only.
- **Where:** exposed ground, puddles, river and lake surfaces within about 25 m of the camera, only while it rains. Each splash is placed by a hash of its ground cell and a time slot, so it is deterministic.
- **Draw:** instanced quads lying on the ground or water, 1-3 pixels across at 1x, frame chosen from the slot's age; depth-tested and blended.
- **Count:** up to 256 splashes at HIGH, fewer at lower presets.
- **Zero readbacks:** placement uses the CPU terrain height (terrain contract sampler), not GPU depth.

---

## 9. Rivers that flow as water

### 9.1 Keep the drainage's flow direction

The drainage already knows where water goes: `down[q] = c` (`terrain.js:357`) links each cell to its downstream cell, and accumulation (`terrain.js:359-360`) gives upstream area. Today `down` is thrown away (`terrain.js:406`). Keep it:

- Store `down` (one cell index per drainage cell) with the drainage result. It is built in slices with the drainage, so no extra hitch.
- Build a **river graph**: cells whose accumulation passes the river threshold, linked downstream, with width from accumulation (wider downstream), depth from width, and slope from the filled levels (`lev`).
- On `terrainVersion` 2 the drainage moves to the cube-face lattice (TODO "Now" item 7, "cube-face drainage"); the river graph is built there, so it has no date-line seam or pole pinch.

### 9.2 River and lake surfaces

- Near the camera (within about 2 km), rivers are a **water ribbon** along the graph: a strip a few vertices wide on the valley floor carved by `carve` (`terrain.js:300-306`), at a water level per graph node.
- The ribbon sits a few centimeters above the bed and uses polygon offset or a small depth bias, so it never Z-fights the terrain.
- Farther away the existing per-pixel river paint (`WATER_LOOK`) stays, crossfaded with the ribbon by distance with dither.
- **Lakes:** basins (`terrain.js:300-306`) get a flat water surface at the basin's spill level from the river graph.

### 9.3 Flow

- **Flow maps:** the ribbon carries a downstream direction per vertex (from `down`, in the local tangent frame). The fragment shader scrolls two copies of a small flow noise along it, offset by half a cycle and crossfaded, so the pattern moves downstream without stretching. Speed from slope and width: 0.3-0.8 m/s in flat reaches, 2-4 m/s in steep ones.
- **Rapids and foam:** steep or rough reaches get whitewater as 1-bit foam with screen-fixed dither; banks keep the existing lace of foam (`gpu-ground-glsl.js:88-89`), stretched downstream.
- **Flow phases** are computed in float64 on the CPU and wrapped, as for wind.

### 9.4 Optics

Rivers and lakes use the oceans spec's one optics table (`water-optics.js`, 4.2), so rivers, lakes and sea read as the same water: color by depth, the same Fresnel sky and glint. Muddy rivers after rain add turbidity from recent rain.

### 9.5 Frozen rivers

Below freezing, slow rivers and lakes freeze into a flat ice look with snow on top from `snowCover`; fast rapids stay open. Visual only for now.

### 9.6 Physics contract: what you see is what you stand in

```js
// water.js (the oceans spec's sea contract module), river part
riverAt(body, nB, wt, out) -> {
  inRiver,     // inside a river or lake water surface
  level,       // m, water surface height on seaAt's datum, from the graph nodes plus small flow waves
  bed,         // m, the carved bed (terrain contract height)
  depth,       // m, level - bed
  flow,        // { u, v } m/s downstream
  frozen       // ice cover
}
```

- The ribbon's vertices and `riverAt` use the same node levels, so the drawn surface is the surface physics feels.
- Deterministic, CPU only, no readbacks.
- Where a river meets the sea, `riverAt` blends into `seaAt` over the last reach.
- **Vehicles:** in a river the Beetle feels depth and flow (drag, buoyancy, downstream push). Whether deep rivers float and sweep the Beetle or let it drive on the bed is an owner question (section 15). Ships follow the oceans spec's hover-by-default rule (5.5) over rivers and lakes.

---

## 10. Blender `tools/blender/mat2glsl` extensions

`mat2glsl.py` converts a fixed node list into albedo, height, roughness and emission (`mat2glsl.py:1-11`). Weather looks need inputs that change at run time.

- **Named weather inputs:** a material may use Value nodes named `wetness`, `snowCover`, `puddleMask`, `rain`, `slope` and `time` (as wrapped phases), and a coordinate input `flowUV` for rivers. In Blender they are Value nodes with a fixed preview value, so artists can preview wet or snowy looks; in GLSL they become uniforms or varyings.
- **Optional outputs:** beside albedo, height, roughness and emission, optional `wetAlbedo`, `wetRoughness`, `snowMask`, `porosity` and `puddle`, marked by named nodes. When absent, the engine uses the defaults in sections 5-7.
- **Compatibility:** the 13 existing stage 2 materials use none of these, so they convert byte-identically. A test regenerates them and compares.
- **Unsupported nodes** still stop the run with an error naming the node and material.
- Generated code goes through the same `cLoad255 / cStore255` path, so weather looks work in the float frame.

---

## 11. Constraints and budget

### 11.1 The 320 x 180 pixel look

Designed at 1x first. Rain streaks are 1 pixel wide, snow and splashes are 1-3 pixels, glass drops are 1-3 pixels, foam is 1-bit with screen-fixed dither. At 1.5x and 2x the same effects get finer, never busier. No per-frame noise in final pixels.

### 11.2 One GPU frame, zero readbacks

All weather data goes CPU to GPU: clipmaps, shelter volumes, wrapped phases. Shelter uses the CPU collision registry, splashes use the CPU terrain sampler, and physics reads `riverAt` on the CPU. Ocean phase O0 removes the existing storm readback first.

### 11.3 The processor fallback

The processor path draws no new weather effects (card-only, as `gpu-storm.js:8` says for the legacy fallback), except optionally simple rain and snow specks reusing `airSpecks`. Physics (`riverAt`, wetness, snow cover) is the same on both paths.

### 11.4 The float frame

Lightning, glints on wet ground and puddles, drop highlights and snow sparkle add in linear light and may exceed 1.0, capped. Everything else keeps byte arithmetic through `cLoad255 / cStore255`.

### 11.5 Budget (RTX 3060 Ti, 1080p window, 2x render scale, estimates)

| Item | GPU | CPU |
|---|---|---|
| Rain/snow volume, 16k slots | 0.25 ms | 0.05 ms |
| Glass film | 0.08 ms | - |
| Wetness, puddles, snow in the ground shader | 0.15 ms | - |
| Splashes | 0.04 ms | 0.05 ms |
| River ribbons and lakes near the camera | 0.20 ms | 0.05 ms |
| Clipmaps and past-window samples | - | 0.20 ms (only on rebuild) |
| **Total** | **about 0.7 ms** | **about 0.35 ms** |

---

## 12. Findings (template ranking)

### P1-1. No JS ground weather field

- **Where:** `weather.js:77-78`, `gpu-cloud-wx-glsl.js:5`.
- **What:** rain exists only in the cloud shaders.
- **Proposed fix:** section 2, on `weather-field.js`.

### P1-2. Drainage discards the flow direction

- **Where:** `terrain.js:357`, `terrain.js:406`.
- **What:** `down` is computed and dropped, so rivers cannot know which way to flow.
- **Proposed fix:** section 9.1.

### P1-3. Glass is not drawn from inside

- **Where:** `src/vehicles/trailglass-draw.js:111-112`, `docs/TODO.md:539`.
- **Proposed fix:** screen-space film, section 4.

### P2-1. Lakes have no water

- **Where:** `terrain.js:300-306`.
- **Proposed fix:** lake surfaces from the river graph, 9.2.

### P2-2. Storm frames read back from the card

- **Where:** `docs/gpu-sea/frame-times-storm.txt`.
- **Proposed fix:** ocean phase O0, before stage 4.

---

## 13. Phased plan (PR-sized)

| Phase | Content | Depends on | Size |
|---|---|---|---|
| **G0** | `groundWeatherAt` (rain/snow split, snowline, drying) in `weather-field.js`; ground weather clipmap; wrapped phases; debug view | Ocean O2/O3, wind W0 | M |
| **G1** | Rain and snow volume around the camera; wind slant; shelter volumes; presets | G0, float frame phase 1 | M |
| **G2** | Stateless wetness and drying; wet ground look | G0 | M |
| **G3** | Puddle mask and ripples | G2 | S-M |
| **G4** | Snow cover, slope and pocket rules, sparkle, melting into wetness | G0, G2 | M |
| **G5** | Glass film for the Beetle and cockpit views; drops, streaks, glints, clearing | G1; per-ship presentation for masks | M |
| **G6** | Splash flipbooks | G1, G3 | S |
| **G7** | Rivers: keep `down`, river graph on the cube-face lattice, ribbon and lake surfaces, flow maps, foam, optics; `riverAt` | Terrain v2 cube-face drainage, ocean O0/O5 | L |
| **G8** | `mat2glsl` weather inputs and outputs; weather looks authored in Blender | G2-G4 | M |
| **G9** | Optional: canopy thinning, vehicle tracks in wet ground and snow, frozen rivers, processor specks | G4, G7 | S-M |

G0 can start once `weatherAt` lands. Stage 4 follows stage 3 (TODO stage 4: "after stage 3").

---

## 14. Verification plan

- **Determinism:** `groundWeatherAt`, wetness, snow cover and `riverAt` give identical values after save and reload (`tests/savegame.test.mjs`, `wlead`).
- **Field parity:** JS and GLSL weather agree within 1e-4; rain on the ground matches the rain the clouds draw above it.
- **Snow/rain split:** snow below -1 °C, rain above +2 °C; the snowline drops with altitude and in winter.
- **Past windows:** wetness rises during rain and decays after it, faster in sun and wind; snow cover grows over days of snow and melts in warmth.
- **No readbacks:** frame counters (`src/render/gpu/frame.js:25-26, 108`) show 0 readbacks in rain, snow and river scenes.
- **Shelter:** no particles inside the cab, under a hangar roof or in a cave.
- **Glass:** the film draws only inside the glass mask and under the HUD; HUD text stays readable in a downpour.
- **Pixel stability:** frame-difference measure at 1x, 1.5x and 2x for rain, snow, ripples and river flow with a still camera.
- **Rivers:** flow follows `down` everywhere; no Z-fighting; no seam at cube-face edges; the drawn ribbon level and `riverAt` agree within 5 cm.
- **`mat2glsl`:** the 13 stage 2 materials regenerate byte-identically.
- **Frame time:** real-card profile on an RTX 3060 Ti against 11.5.
- **Pictures:** shots in a new `docs/terrain/weather-ground/`: drizzle, downpour, snow, after rain, puddles, snow cover, glass from the cab and cockpit, a flowing river, rapids, a lake, at 1x, 1.5x and 2x.

---

## 15. Owner design questions for Jason

1. **Glass clearing:** should the Beetle and ships have wipers that sweep the glass while it rains, or should the glass clear by speed, with drops running off faster as you move? (Default proposed: speed-clearing, with a slow drip-off when parked.)
2. **Deep rivers and the Beetle:** should a deep, fast river float the Beetle and sweep it downstream, or should the Beetle drive along the riverbed under the water?

---

## Review questions for Claude

1. Should the ground outputs live in `weather-field.js` beside `weatherAt` and `groundWindAt`, as proposed?
2. Is the stateless past-window sampling (7 samples for wetness, about 12 for snow over 3 days) acceptable on the CPU, or should snow use a coarser grid?
3. Shelter from the CPU collision registry (up to 8 volumes as uniforms): does the registry have the cab, roof and cave volumes needed, or should shelter be authored per settlement?
4. River graph on the cube-face drainage: store `down` for all drainage cells, or only for river cells to save memory?
5. Glass masks per view: should they come with the per-ship presentation metadata (TODO "Now" item 9)?
