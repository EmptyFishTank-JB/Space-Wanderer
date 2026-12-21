# Oceans, Storms and Underwater: Grok Bot spec, 2026-12-21

- **Reviewer:** Grok Bot
- **Date:** 2026-12-21
- **Timestamp:** 2026-12-21 03:01 PM CST (Central Time, America/Chicago); revision 2. First version 2026-12-21 02:49 PM CST.
- **Commit inspected:** `1dbf6aa5ccbb35a5af4cd2287c909d33e741b24e` (head of `main` when this was written, from `list_commits` on `main`)
- **Branch:** pushed to `grok/specs-2026-12-21`, not `main`. This is the only file added. No code, test, data or doc outside `claude_review/` was touched.
- **Status:** Proposed spec for Claude to review. Claude implements all code.
- **Revision:** 2 (same day). Locks in the owner's four answers (section 12): wave impacts can damage or sink a ship by wave strength against ship size; ships hover over water by default and can be set to land on it, with a float rating per ship; the deep goes truly pitch black outside your own lights; storm frequency depends on each world and its season.
- **Scope:** the sea's surface from calm to storm, storm systems and how they drive the sea, the world below the waterline for future aquatic vehicles, one sea-height contract for physics, and the constraints (320 x 180, one GPU frame, processor fallback, float frame). Left out: river flow (terrain stage 4), tides, and aquatic vehicle models and art.
- **How it was checked:** reading only, at the commit above. Read: `src/flight/sea.js`, `sea-fft.js`, `sea-field.js`, `sea-draw.js`, `gpu-sea.js`, `gpu-sea-glsl.js`, `gpu-sea-draw.js`, `gpu-ocean.js`, `gpu-ocean-glsl.js`, `gpu-ocean-draw.js`, `oceanmesh.js`, `watermesh.js`, `watersurface.js`, `watertrack.js`, `gpu-under.js`, `gpu-under-glsl.js`, `gpu-under-draw.js`, `weather.js`, `gpu-storm.js`, `lightning.js`, `coast.js`, the three cloud layers (`gpu-cloud-wx-glsl.js`, `gpu-cloud-layers-glsl.js`, `gpu-cloud3d.js`, plus `gpu-clouds.js`), `world3d.js` (the seabed), `craft.js` (sea contact, air and pressure), `atmosphere.js`, `shiptypes.js`, `savegame.js`, `hud.js`, `render-post.js`, `docs/TODO.md`, `docs/DECISIONS.md`, `docs/gpu-sea/` (the frame-time files and the shot list), `docs/perf/rover-drive/README.md`, the seabed shots in `docs/worlds/near/seabed/`, `claude_review/Planet_Environments_Handoff.md`, and the adopted specs (`Space-Wanderer_Grok_Bot_Terrain_Contract_Spec_2026-12-21.md`, `Space-Wanderer_Grok_Bot_Float_Frame_Spec_2026-12-21.md`, `Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_2026-12-22.md`). The web sources are listed at the end.
- **Project rules followed:** the retro pixel look (320 x 180, 1.5x and 2x render scale; the look comes from rendering, `DECISIONS.md:74`), US English, the custom TerraForge engine, published algorithms only, nothing copied from other games.

---

## Summary

TerraForge's sea is already strong. It has linear (Airy) wave trains with real dispersion and depth, a JONSWAP wind sea on two 128 x 128 FFT cascades, foam from the Jacobian, shoaling and refraction on Damian's reef, Cox-Munk glint, and the same trains in the GPU mesh, the processor and the flight contact (`sea.js:1-33`, `sea-fft.js:1-25`, `gpu-sea.js:9-14`). It also has a Beer-law underwater pass with a Snell window (`gpu-under.js:1-8`). **This spec keeps all of that and fixes what blocks the owner's goals:**

1. **The sea can't follow the weather.** Each 256 km anchor's sea state is computed once and cached forever (`sea.js:331, 341-354`). The wind comes from latitude belts (`sea.js:181-206`). The cloud weather field's storm intensity exists only in GLSL (`gpu-cloud-wx-glsl.js:74-105`), and the one real storm, Blackwater, is a fixed ellipse (`coast.js:45-48`). **Fix:** a pure JS weather field twin with moving storm cells drives a time-varying sea state. Storms raise seas by fetch and duration (Young's parametric model), and swell radiates out from them.
2. **"Swallowed by a swell" needs three things that don't exist yet:** wave groups and rogue crests in the shared sea function, a waterline that follows the waves instead of mean sea level (`gpu-under.js:32-33`), and a craft that can be pushed under instead of held over the water by thrusters (`craft.js:1100-1130`).
3. **Two different sea floors.** The waves shoal on `sea.js bedAt` (a Dean beach profile from a lat/lon map distance, or a flat 4 km on a water world, `sea.js:468-510`). The drawn seabed is `world3d.js bedDepthM` (the plates' own relief, `world3d.js:328-346`). The TODO already notes they disagree (`TODO.md:128` item 2). One floor, on the v2 cube-face lattice, has to feed both.
4. **One sea-height contract**, `seaAt(body, nB, mt)`, gives height, slopes, breaking, depth, floor and optics. The vertex shader, the processor, ship contact, buoyancy, the underwater pass and the HUD all read it. It is deterministic in mission time, with no GPU readbacks.
5. **Owner decisions (locked):** a wave can damage or sink a ship, by its strength against the ship's size (5.4); ships hover over water by default, and a per-ship WATER LANDING setting lets them set down and float or sink by a new float rating (5.5); the deep is truly pitch black outside your own lights (4.2); storms come by each world's storm climate and season (3.2.1).
6. **Below the waterline:** one optics table in linear light for the float frame, depth-driven darkness, wave-aware Snell window and caustics, screen-stable particles, and vehicle lights through lighting phase 2's clustered lights. Hull pressure reuses the `ratedBar` rule that today only applies in a giant's air (`craft.js:979`, `atmosphere.js:217`).

---

## 1. What exists today (verified)

| System | Where | What it does now | Kept? |
|---|---|---|---|
| Wave trains (swell) | `sea.js:259 makeTrains`, `sea.js:315 hsOf` | Three long swell trains close in length so they beat into sets, plus six wind and three short trains; linear dispersion ω² = g k tanh(k h) on each world's own g | **Kept** as the swell core; extended (2.2) |
| Wind sea spectrum | `sea-fft.js:95, 120-128, 136-144` | JONSWAP γ 3.3 over two cascades (`FFT_N 128`, ratio `7.93`), chop `0.85`, foam from the Jacobian lingering e^(−age/3 s), `PHYS_K [640, 192]` biggest waves summed for physics | **Kept**; the spectrum becomes a bank (2.3) |
| Anchors | `sea.js:319-415` | One plane per cube-face cell about 256 km across, blended over a 10% band with weights whose squares sum to 1: already seam-safe at cube edges and poles | **Kept**; the cube mapping folds into the terrain contract module |
| Sea state | `sea.js:181 windAt`, `:208 windSea`, `:225 seaState` | Wind from latitude belts, ±30% noise, Damian's cloud map up to 2x, Blackwater's 28 m/s; fetch-limited JONSWAP growth up to Pierson-Moskowitz | **Replaced input**: wind from the weather field (3.1) |
| Coast | `sea.js:524-578 coastWavesOf` | Damian's reef: refraction by phase, shoaling, McCowan breaking at 0.78 h, surf | **Kept**; generalized by the one floor (5.2) |
| Physics sample | `sea.js:590 seaSample`, `:659 surfaceAt` | The same trains and the FFT's biggest waves summed at a point | **Kept** as the core of `seaAt` (5) |
| Near sea on the card | `gpu-sea.js:38 GRID`, `:42 MAX_TRAINS 16, MAX_ANCHORS 4`, `gpu-sea-glsl.js:232-292` | A camera clipmap (1 m cells, 96 x 96, up to 16 levels), heights in the vertex shader from the trains and the FFT textures; shading per pixel | **Kept**; adds group and rogue terms (2.4) |
| FFT on the processor | `TODO.md:137-139, 158`, `docs/perf/rover-drive/README.md:30, 51-53` | 13-21 ms a frame for two patches in Node; 14% of the drive-out frame; far water updated at 15 Hz past 1.5 km (`DECISIONS.md:20`) | **Moved to the card** (6.2) |
| Far ocean | `gpu-ocean.js:1-13`, `gpu-ocean-glsl.js:177-185` | The ball from orbit, Blackwater as an ellipse `STORM_AX 15000, STORM_AY 12500` | **Kept**; storm cells come from the field (3.4) |
| Storm look | `gpu-storm.js:1-13, 17, 50`, `sea-draw.js:50` | Towers 700 m to 10.5 km, rain curtains, a clock-driven lightning schedule | **Kept as the look**, driven by any storm cell |
| Lightning | `weather.js:100 flashOf`, `gpu-storm.js:50 lightningAt`, `lightning.js:1-14, 147` | Three separate models: cloud cell flashes, Blackwater strokes, and a dielectric breakdown bolt with thunder delay | **Unified** schedule (3.5) |
| Clouds | `weather.js:1-13`, `gpu-cloud-wx-glsl.js:74-105`, `gpu-cloud-layers-glsl.js:1-11`, `gpu-cloud3d.js:1-14` | Ten genera in three layers from a system intensity `sys` that drifts with time (`tw = OFF * 0.02`, `:94`) | **Kept**; `sys` gets a JS twin (3.1) |
| Underwater | `gpu-under.js:1-8, 16-22, 29-33`, `gpu-under-glsl.js:18-27` | Beer-law fog, a Snell window over the mean level, procedural caustic shafts; black under about 150 m by design | **Kept**; waterline and optics fixed (4) |
| Seabed | `world3d.js:328-355` | The plates' relief under the sea, a generated floor on water worlds, `abyssM` 1.5-5.2 km; "a future submarine drives or collides on" it | **Kept** as the one floor (5.2) |
| Sea contact | `craft.js:1031, 1087-1130, 1136` | Hover-hold within 2 m of the waves, drag in the water, never more than 30 m under (`:1123`), "Open water: no landing on the sea" (`:1129`) | **Replaced** by float, swamp and submerge states (5.4) |
| Hull pressure | `craft.js:965-1000`, `atmosphere.js:217`, `shiptypes.js:26, 33, 42, 52, 62` | Gas giant air only; ratings 6 to 12 bar | **Reused** for water depth (4.6) |
| Race rogue swells | `watersurface.js:25-60`, `watermesh.js:1-4`, `watertrack.js:8` | One crest steep in front and long behind, drawn as a model of its own | **Promoted** into the shared sea (2.4) |

Two measured facts set the budget. The storm scenes in `docs/gpu-sea/frame-times-storm.txt` show `readbacks 1` and a `worlds p4d (cpu)` sync on every row, with about 2 MB uploaded a frame. So a storm today breaks the zero-readback rule. And the wind grids go up as RGBA32F with mips every frame (`gpu-sea-draw.js:1-2`; 856 KB at `seaDay`).

---

## 2. Surface: waves and swells by sea state

### 2.1 Sea state is one record per anchor, per weather tick

Today `seaState(body, n0)` runs once per anchor (`sea.js:354`) and its result lives in the cache for the session. Make it a function of the weather clock instead:

```js
// sea.js (sketch). tick = floor((mt + wlead) / SEA_TICK_S), SEA_TICK_S = 600 (10 min of weather)
seaStateAt(body, F, ci, cj, tick) -> {
  U, dir,                 // 10 m wind from weatherAt() (3.1), not the latitude belts
  wind: { Hs, Tp, dir },  // the local wind sea, fetch AND duration limited (2.1.1)
  swells: [{ Hs, Tp, dir, src }],   // up to 3 swell systems arriving from storms (2.2)
  storm: 0..1,            // the storm share here (drives spray, rain, foam streaks)
  sig2, whitecap, beaufort, seaCode   // Cox-Munk, Monahan, Beaufort, WMO code 3700
}
```

- The record is keyed by `(anchor, tick)` and is a pure function of the world seed and the clock, so saves only need `wlead`, which they already keep (`savegame.js:59`).
- Between two ticks the sea **does not jump**. The heights are a crossfade of the two ticks' fields with the same square-sum weights the anchors use (`sea.js:393-414`). Over a 10 minute tick the change is far below a pixel.
- **2.1.1 Duration:** add the duration limit to `windSea` (`sea.js:208`): the effective fetch is the smaller of the real fetch and the fetch the wind could cover in the time it has blown (the storm cell's age). This is the Shore Protection Manual's rule the function already cites. A squall that just formed has a short, steep sea; an old storm has a tall, long one.

**Calm to storm, the numbers this produces** (Damian, g = 8.74 m/s², `windSea` as written):

| State | U (m/s) | Fetch | Hs (m) | Highest wave ~1.9 Hs (m) | What the player sees at 320 x 180 |
|---|---|---|---|---|---|
| Calm | 2 | any | < 0.1 | < 0.2 | Mirror sky, the sun's glint a tight column |
| Trade wind | 8 | 600 km | 2.4 | 4.6 | Sets of swell, scattered whitecaps |
| Gale | 20 | 300 km | 6 | 11 | Streaks of foam along the wind, spray off crests |
| Blackwater today | 28 | 70 km | 4.0 | 7.6 | Fetch limited: short, steep, white |
| Hurricane core | 50 | 300 km equivalent | 15 | 28 | Walls taller than the Kestrel is long |

The last row is Young's equivalent fetch fed into the existing fetch-limited growth law. It lands on about 28 m, which is the largest crest-to-trough wave directly measured, under Hurricane Ivan in 2004 (27.7 m). Ships here are 9.85 m (Linnet) to 19.8 m (Kestrel) long (`shiptypes.js:32, 41`). So **a real-physics hurricane sea already swallows a ship** with no fake scaling. The survey ship (138 m, `shiptypes.js:27`) needs the hurricane world (`TODO.md:808-811`), where seaK and authored rogue groups go beyond Earth's records on purpose (2.4).

### 2.2 Long-period swell trains that travel from storms

Today the swell is a westerly-storm placeholder: 2 m times `seaK`, a fixed period and a fixed heading by hemisphere (`sea.js:225-235`). Replace it with swell that actually comes from the storm cells:

- Each storm cell (3.2) is a **swell source**. Its peak period is the storm sea's Tp. Its Hs decays with distance by spreading and dissipation: `Hs(d) = Hs0 * sqrt(R0 / (R0 + d)) * exp(-d / Ldiss)`, with `Ldiss ~ 4000 km`.
- Swell energy travels at the **group velocity** cg = g T / (4π) in deep water: about 9.4 m/s for a 13.5 s swell on Damian. So a storm 1,000 km away is felt about 30 hours of game time later, and longer periods arrive first. The anchor's `seaStateAt` looks back along each source's track by `d / cg`. This is deterministic and needs no simulation state.
- Each source feeds one train set of 3 (the existing `SWELL_RATIO` triple, `sea.js:238`), so sets still beat. An anchor keeps its 3 strongest sources: 9 swell trains plus 3 wind and 3 short ones fit `MAX_TRAINS 16` (`gpu-sea.js:42`) with room for one group term.
- **Readability:** long swell is the calm-before-the-storm cue. A glassy sea with a slow 15-20 s swell means something big is out there. It costs nothing to draw and the player learns it.

### 2.3 What changes in the spectra and cascades, and what stays

**Stays:** JONSWAP with γ 3.3 and the cos^2s spread (`sea-fft.js:1-12`), two cascades with the `7.93` ratio, the chop, Jacobian foam with its lingering clock, mip roughness (the glint's width) and `PHYS_K` for physics.

**Changes:**

1. **A spectrum bank, not one spectrum per anchor.** Building one spectrum costs 50 to 90 ms (`sea.js:427-430`). With storms moving, anchors would rebuild constantly. Instead, keep a small bank of unit-height spectra on a log grid of peak wavenumber (about 12 steps, quarter octaves from 4 s to 18 s peak period, on this world's g) and two directional spreads. An anchor uses the two nearest entries, crossfaded, each scaled by its Hs and rotated by its wind heading. Rotation is a rotation of the plane coordinates, so the same textures serve every heading. The bank is built once per world in `world-prep.js` slices, the same way `warmOcean` works today.
2. **The FFT moves to the card** (6.2). The processor keeps only the `PHYS_K` top waves per bank entry for physics.
3. **The short cascade's foam tracks the sea state**, through the existing `foamBias` (`sea-fft.js:409`) driven by `whitecapCover(U)`.

### 2.4 Wave groups, rogue crests and "the swell that swallows a ship"

Linear sums of 16 trains already make groups. The gameplay goal needs a **guaranteed, readable, deterministic** giant crest. Use the NewWave model from offshore engineering (Tromans et al., 1991): the most likely shape of an extreme crest in a sea with spectrum S is the spectrum's own autocorrelation, focused at a place and time.

```js
// sea-groups.js (new, pure; GLSL twin in gpu-sea-glsl.js)
// A group: focus point (x0, y0) on the anchor plane, focus time t0, heading, crest amplitude A
// (A = alpha * Hs, alpha ~ 1.1 for a normal "big set", up to ~1.6 for a storm rogue),
// and N = 8 components sampled from the anchor's spectrum around its peak.
groupHeight(G, x, y, t) = sum_i (A * S_i / sum S) * cos(k_i · (p - p0) - w_i (t - t0)) * envelope
```

- **Schedule:** groups come from a hashed clock, like `lightningAt` (`gpu-storm.js:50`). In each 90 s slot, an anchor with storm share s > 0.3 has a chance of one group focused within 2 km of the player. Rarely, a rogue (alpha 1.6). Same instant, same group, everywhere and in every test.
- **It replaces the race's private rogue** (`watersurface.js:25-60`). The race uses the same function with its own schedule (more often on a STORM board), so the drawn crest is the real water, not a model on top (`watermesh.js:3`).
- **Shared:** the group's 8 components are uploaded like trains. JS and GLSL evaluate the same sum, so the felt crest equals the drawn crest.
- **Telegraphing:** a group is known seconds before it peaks. The HUD gets a "SET INBOUND" bearing and time 20 to 40 s ahead (7.2), the long-swell audio swells, and the horizon visibly lifts. A pixel game can't show subtle slopes, so the horizon line rising is the readable cue.

### 2.5 Breaking crests, foam and spray at 320 x 180

- **Breaking:** keep the existing `brk` (a crest's downward pull past 0.4 g, `sea.js:590-640`) for open water and McCowan's 0.78 h by depth. Add the group's `brk`.
- **Steep storm crests:** the vertex shader displaces height only (`gpu-sea-glsl.js:240-244`). For storm steepness, add the horizontal chop displacement for the swell and group terms (the FFT's chop already exists). That sharpens crests and rounds troughs. Physics then needs the same: find the surface point over (x, y) with two fixed-point iterations of x' = x − D(x'). This is standard for Gerstner-style displacement (GPU Gems ch. 1) and keeps "what you see is what you float on".
- **Foam must be pixel-clean.** Foam is a threshold on the Jacobian and age. At 320 x 180, write foam as a 1-bit decision per pixel after a screen-fixed Bayer threshold (the palette step already uses Bayer, float frame spec 3.4 step 10). No per-frame noise, so crests don't crawl. Foam color is diffuse white times the light, **never** an emissive, so it never blooms.
- **Spray:** a particle term only where `brk > 0.6` and U > 15 m/s. Spawn particles deterministically from the crest's hashed cell, 1 to 2 pixel squares, alpha-dithered, and move them with the wind. In a storm, sheets of spume (the existing `foamG` spume, `gpu-sea-glsl.js:408-435`) go up to 50% coverage.
- **Glint without sparkle:** keep the roughness-by-footprint approach (Bruneton et al., 2010), which is already in the code. In HDR the glint can exceed 1.0 and feed bloom (float frame phase 4), but cap the glint radiance at `emissive.glare` (3.0) so a rough sea doesn't flicker across many single pixels. At 1.5x and 2x the footprint shrinks, so roughness rises and the column stays soft.

---

## 3. Storms

### 3.1 One weather field, JS and GLSL twins (the prerequisite)

`weather.js` holds the rules, but the field itself (`sys`, `hum`, `ins`, the winds) is only computed in GLSL (`gpu-cloud-wx-glsl.js:74-105`). Physics and the sea can't read it. Terrain stage 4 needs the same thing ("all driven by the planet's weather field", `TODO.md:62`), and the terrain contract already reserves weather masks (Terrain Contract spec 2.8).

- Add `weatherAt(body, nB, wt)` to `weather.js`: the same `c3n3` noise and rules as `wxBroad`, in JS, returning `{ sys, hum, ins, wind: {u, v} m/s, rain, storm, pressureHpa }`. `wt = mt + wlead`.
- Keep it in step with GLSL the way `tests/cloud-layers.test.mjs` already does for the genera: the same inputs give the same `sys` within 1e-4.
- `windOf` (`weather.js:45`) returns drift units. Convert to m/s with each world's `seaK`, so the trade winds stay where the sea's belts put them today. The belts (`sea.js:93`) become the field's calm-weather baseline, and the default look of a quiet day doesn't change.

### 3.2 Storm cells: the wind field

Fronts come from `sys`. Strong storms need a shape the noise can't give: a cyclone with an eye. Add a small deterministic list of **storm cells** per world:

- Each cell is seeded per world and season slot: genesis time, track (drift with the mid-level wind, poleward curve), lifetime 2 to 8 game days, peak wind `Vmax`, radius of maximum wind `Rmax`.
- The wind inside uses **Holland's (1980) profile**: `V(r) = sqrt( (B/ρ) (Rmax/r)^B Δp exp(-(Rmax/r)^B) )` with B 1 to 2.5. Inflow turns the wind 20° in, and the forward motion adds to one side (the dangerous side). A calm eye at r < 0.5 Rmax.
- The cell raises `sys` and `ins` in the field around it, so the clouds draw its spiral bands and cumulonimbus towers with the existing genera. That is already how `cCb` forms (`gpu-cloud-wx-glsl.js` `wxBroad`).
- Blackwater becomes the first authored cell (a stationary squall with Vmax 28 m/s at its current place, `coast.js:45`), so Damian's look and tests keep their numbers.
- The hurricane world (`TODO.md:808-811`) is one permanent planet-scale cell with its eye at the port.

#### 3.2.1 Storm climate and seasons (owner decision)

How often storms come **depends on the world and its time of year**. Some worlds are much stormier than others, and storm seasons drive the rate. Each world with seas gets a seeded **storm climate**:

```js
// weather.js (sketch): pure, seeded per world
stormClimate(body) -> {
  rate,        // mean storm cells per local year, 0 (a still world) .. 40+ (a storm world); the hurricane world is a permanent cell
  strength,    // scales Vmax: a mild world's storms are gales, a storm world's are hurricanes
  season: {    // when they come
    peak,      // phase of the world's year (0..1) of the peak, per hemisphere (the other hemisphere is half a year off)
    width,     // how sharp the season is: wide on a low-tilt world, sharp on a high-tilt one
    floor      // the off-season share of the peak rate (0.05 .. 1; 1 = no seasons)
  }
}
// the rate at time mt, hemisphere h:
seasonRate(C, body, mt, h) = C.rate * (C.season.floor + (1 - C.season.floor) * bump(yearPhase(body, mt) - C.season.peak - 0.5 * h, C.season.width))
```

- **The year** is the world's own orbit around its star. `yearPhase` comes from the orbit angle the scene already computes (`world3d.js:262 orbitAngle`). Seasons need axial tilt: a world with little tilt (or a tidally locked one) gets `floor` near 1, so storms come at a steady rate all year.
- **The climate comes from the world:** the share of the surface that is sea, warm seas (the tropics' sea temperature from the climate bands `weather.js` already uses), the world's `seaK`, and its axial tilt. Warm, wet, tilted worlds are stormy in their late summer, a pattern real tropical cyclones follow. Cold or small seas get mostly winter gales. An authored world can override any field (Damian keeps Blackwater as a permanent squall on top).
- **Determinism:** the cells are drawn from a hashed schedule per world and season slot (Poisson in time at `seasonRate`), so the same world on the same date has the same storms, and a save needs only the clock and `wlead` (`savegame.js:59`).
- **The player can read it:** the system map's world card shows the storm climate as one line (for example `STORMS: SEVERE · SEASON NOW` or `STORMS: RARE`), and active cells are drawn on the world from orbit (3.4). A storm season is something to plan a trip around.

### 3.3 How a storm drives the sea

| Input | From | Into |
|---|---|---|
| Wind speed and direction | Holland profile + field | `seaStateAt.U, dir` |
| Fetch | Young (1988) equivalent fetch from Vmax and forward speed inside the cell; the real fetch to the coast outside it (`fetchKm`, `sea.js:156`) | `windSea`'s fetch |
| Duration | The cell's age at that place | `windSea`'s duration limit (2.1.1) |
| Swell | The cell as a swell source | `swells[]` (2.2) |
| Groups | Storm share | Group schedule (2.4) |
| Sea level | Storm surge: the pressure drop (1 cm per hPa) plus wind setup near coasts | A slow `surgeM` term in `seaAt`, a few meters at most |

Storm surge is optional, but it is what makes low islands flood. With `seaAt` returning height, anything below the water is wet by the contract (5.1), so no new code is needed for flooding beyond the term itself.

### 3.4 How it looks: orbit, air, surface

- **From orbit:** the far ocean pass already draws Blackwater as an ellipse (`gpu-ocean-glsl.js:177-185`). Pass up to 8 active cells as a uniform array: spiral arms by a log-spiral in the cloud cover, the eye as a hole, the cold cloud tops brighter. Lightning shows from orbit as single-pixel HDR flashes inside the cloud (3.5). The sea under a cell is darker and rougher: a wider Cox-Munk glint (`coxMunk(U)`) and whitecap brightening.
- **From the air:** the cloud layers already march the field (`gpu-cloud-layers-glsl.js:1-11`). Under a cell, flight gets the gas giant's buffeting rule brought down to the sea, as the TODO asks (`TODO.md:810`): `buffetOf` (`craft.js:975`) with `a.storm` from `weatherAt`. Visibility drops by rain: the haze extinction grows with rain rate.
- **At the surface:** rain curtains (`gpu-storm.js` `STORM_LOOK`), spray, the sea's darkening, the horizon closing to 1 to 3 km. Rain on the cockpit glass is in the environments handoff (`Planet_Environments_Handoff.md:33`) and terrain stage 4 (`TODO.md:64`); this spec only supplies the rain rate.

### 3.5 Lightning, one schedule in HDR

Three lightning models exist (2 above). Make one: `lightningAt(body, nB, mt)` over all active cells, a hashed stroke schedule per cell (the `gpu-storm.js:50` design: same instant, same stroke), `strokeShape` for brightness, the dielectric breakdown bolt (`lightning.js`) for the shape, `thunderFrom` for the sound delay.

- **In the float frame:** add `emissive.lightning = 16` for the bolt core and a scene-wide ambient flash term up to 0.6 added in linear light in step 1 (float frame spec 3.4). The bolt blooms; the wave walls and the glass light up for one to three frames. A wave wall lit from behind by a flash, then gone, is the strongest storm image this engine can make at 320 x 180.
- **Photosensitivity:** cap full-screen flashes at 3 per second (WCAG 2.3.1) and add a setting that dims the ambient flash. This is a safety rule.

---

## 4. Below the waterline

### 4.1 The waterline follows the waves

`planUnder` decides "under" by the mean sea level (`gpu-under.js:32-33`), and the pass draws the surface from below as "the mean sea's level, rippled" (`gpu-under.js:6`, `TODO.md:128` item 3). In a 28 m sea the eye is "under" in every trough and "above" under a crest.

- Decide with `seaAt(eye).h`: under when the eye is below the wave surface.
- **The waterline in the picture:** when the surface crosses the near plane, split per pixel. The vertex shader knows the wave height at every vertex, so the sea mesh writes a 1-bit "under" mask from the near plane's heights (a 32 x 1 strip of samples along the screen's horizontal, interpolated). The underwater pass applies only to pixels below that line. Draw a 1-pixel bright meniscus line with a few droplets as the lens crosses.
- **The surface from below** reads the same mesh: draw the sea mesh's back faces when the eye is under, shaded by the existing Snell window and total internal reflection rules with the real wave normals. So the swell seen from below is the swell seen from above.

### 4.2 Light falls off with depth: one optics table, in linear light

There are two tables today: `WATER.Kd [0.35, 0.07, 0.03]` (`sea.js:49-52`) for the surface color and `waterOf`'s `kd / kc` (`gpu-under.js:16-22`) for the underwater pass. The scatter color is in 0..255 bytes. Make one table:

```js
// water-optics.js (new, pure; GLSL twin generated like WX)
waterOptics(body, nB, depthM) -> {
  Kd: [r, g, b],   // diffuse attenuation, 1/m: how sunlight fades with depth
  c:  [r, g, b],   // beam attenuation, 1/m: how far you can see
  b:  [r, g, b],   // scatter color, LINEAR light (0..1, not bytes)
  turbidity        // 0 open ocean .. 1 river mouth / storm-stirred coast
}
```

- Presets per world from the Jerlov water types (clear ocean I to coastal 3C, from Solonenko and Mobley 2015). Shallow coasts and storm-stirred water blend toward the coastal types; a storm raises turbidity for a few game hours. That fixes the "no turbidity at a river's mouth" gap (`TODO.md:128` item 3).
- **Depth darkness** is `E(d) = E0 * exp(-Kd * d)` per channel. Red is gone in a few meters, green by tens of meters, blue by a couple of hundred. With Kd blue near 0.03, the light at 150 m is exp(-4.5), about 1%, and at 300 m about 0.01%. In the float frame that is still a value. **After the tone curve it is black,** which matches the existing "near black under ~150 m by design".
- **Pass order:** the underwater pass belongs in float frame step 2 (depth effects), **replacing** the haze for pixels under the waterline, before shafts and bloom. So a vehicle lamp in murky water is fogged first and then blooms, as the float frame spec intends for fog over lights.
- **Pitch black past a few hundred meters (owner decision).** There is no visibility floor. Sunlight and skylight at depth follow `exp(-Kd * d)` with no minimum, and below the depth where the blue channel falls under 1/1024 of the surface value (about 230 m in clear ocean water with Kd blue 0.03; shallower in murky water) the ambient term is cut to exactly 0, with a smooth fade over the last 20% so there is no visible step. Past that depth the only light in the frame is what the player and the world bring: the vehicle's lamps (4.5), bioluminescence, vents and other emissives. The palette's black stays black: the tone curve and dither must output exactly 0,0,0 for zero input (no dither noise lifts pure black). Navigation in the dark is by the lights, the sonar (4.8) and the HUD, which are display-referred and always readable.

### 4.3 Caustics and god rays

- **Caustics** on the floor and hulls, depth < 30 m: today's procedural ridges (`gpu-under-glsl.js:18-22`) become a projection of the real surface normals. Sample the swell and wind-grid normals at the point straight up along the sun ray, refract, and focus by the divergence of the refracted directions (the GPU Gems ch. 2 idea). At 320 x 180 a 2 to 3 pixel net is the most that reads, so use the wind grid's mip level that matches the floor's pixel footprint, the same footprint rule the surface already uses.
- **God rays:** the existing shafts (`gpu-under.js:7`) take their pattern from the same projected normals. They fade with `exp(-c * pathlength)`. Light shafts are a float frame step 2 pass that can exceed 1.0 near the surface.

### 4.4 Particles: marine snow

Screen-stable, world-anchored points: hash a 3D cell grid around the camera (2 m cells), one to two points per cell, drawn as single pixels with brightness by `exp(-c * dist)`. Below the pitch-black depth (4.2) they are lit **only** by vehicle lights and emissives, so with the lamps off they vanish. They give a sense of motion in pitch-dark water, which matters more than any other cue down there. They are seeded by cell, so they don't flicker and don't move when the camera stops.

### 4.5 Vehicle lights matter in the deep

Lights come from lighting phase 2's clustered forward lights (float frame phase 5). Two additions:
- **In-water extinction:** each light's contribution is multiplied by `exp(-c * (dist_light_to_point + dist_point_to_eye))` per channel. A white headlamp goes blue-green with range, and the beam's color tells the player how far something is.
- **Volumetric beam:** for up to 2 spot lights (the vehicle's own), march 8 steps along the pixel ray in the cone at half resolution, single scattering with `b` times the phase function, with a fixed per-pixel jitter. At 320 x 180 this is cheap and makes the headlight cones visible.
- **Bioluminescence:** an `emissive.biolume = 1.5` entry for fauna and seafloor life, tied to depth and night.

### 4.6 Hull pressure: `ratedBar` under water

`overPressure(p, ratedBar)` already exists and applies only in a giant's air (`craft.js:965-1000`). Under water the pressure is `p = p_surface + ρ g d` (ρ 1025). Using it directly gives crush depths:

| Ship | ratedBar | Earth (9.81) | Damian (8.74) |
|---|---|---|---|
| Linnet | 6 (`shiptypes.js:33`) | 50 m | 56 m |
| Courser | 8 (`:62`) | 70 m | 78 m |
| Latchwing | 9 (`:52`) | 80 m | 89 m |
| Survey ship | 10 (`:26`) | 90 m | 100 m |
| Kestrel | 12 (`:42`) | 109 m | 123 m |

So spaceships can dive to the shallow shelf and no farther, and that comes from data already in the game. A ship pushed under by a wave (5.4) is subject to the same rule: a big enough crest over deep water can drive a light ship past its crush depth. Aquatic vehicles get their own ratings (for example 40 to 400 bar) as an outfitting stat. The warnings reuse the existing wording rule ("Hull stress ... Climb", `craft.js:994-995`) with "Surface" in place of "Climb", plus hull creaks in audio from 75% of the rating and a red depth bar in the HUD.

### 4.7 The seabed and what sits on it

- The floor is `floorAt` / `bedDepthM` (`world3d.js:338-346`): the plates' shelves, slopes, abyssal plains, ridges and trenches. No separate underwater terrain engine.
- **Scatter:** "no rocks on the floor, no vents" (`TODO.md:128` item 4). Register underwater layers in the terrain contract's scatter registry (Terrain Contract spec 2.8, `registerScatterLayer`): seafloor boulders (polytope collision, the same shared-plane rocks), kelp and sea plants by depth and light (visual only, swaying with a current instead of wind), vents on ridges (an emissive glow plus particle plume), all with `minVersion: 2`.
- **Water worlds** get a real plate floor once the generator can run plates without land (item 5 of `TODO.md:128`). Until then the `deepBedM` noise stays.

### 4.8 Sonar

At 320 x 180 the deep needs an instrument. A sonar ping is a CPU ray fan against `floorAt` and the collision registry (Terrain Contract spec 2.8, `collidersNear`): 64 rays in a horizontal fan plus 16 down, once per ping (1 to 2 s), on the processor. No readback. Draw it as a HUD tile in the HUD pixel grid: a swept fan with returns as amber pixels that fade, plus a depth-under-keel number. The ping has a sound, and the returns arrive with real two-way travel time (1,500 m/s), so the player hears the distance.

---

## 5. Physics contract: what you see is what you float on

### 5.1 One function

```js
// water.js (new, pure; the single owner. sea.js seaSample becomes its wave core)
seaAt(body, nB, mt, out) -> {
  h,            // m, water surface height over the datum: trains + FFT top waves + groups + surge
  he, hn,       // slopes on the anchor plane
  brk,          // breaking (crest pull in g, plus depth breaking)
  dx, dy,       // horizontal displacement (chop) at this point, for the fixed-point surface lookup
  bed,          // m, THE floor (floorAt), negative under water
  depth,        // m, h - bed when wet, else 0
  wet,          // depth > 0
  optics,       // waterOptics() (4.2)
  state         // seaStateAt() record (U, dir, Hs, storm, seaCode)
}
```

**Rules:**

1. **Deterministic:** pure in `(world seed, body, nB, mt, wlead)`. No Math.random, no frame state beyond caches. This is already true of `seaSample`.
2. **The same terms, both sides:** the vertex shader sums the same trains, groups and FFT grids. Physics sums the trains, groups, surge and the bank's `PHYS_K` top waves. The shader's extra small waves are within a tolerance (5.3). It is the same rule `gpu-sea.js:11-13` states today.
3. **Zero readbacks:** physics never reads the GPU. The card gets its parameters from the CPU (trains, groups, bank indices and scales, cell list) as uniforms. The GPU FFT (6.2) is generated from the same bank seeds, so the CPU's `PHYS_K` top waves are a subset of the same spectrum.
4. **One floor:** `bed` is `floorAt` (`world3d.js:346`). `sea.js bedAt` (`:496`) and its lat/lon `shoreDistM` (`:473`) are retired. The shoaling depth, `openFactor` (`:645`) and the coast table read the same floor the near mesh draws. On the v2 terrain path the shore distance comes from the cube-face drainage raster (Terrain Contract spec 2.7) instead of the 3 x 3 texel search.
5. **One wet test:** `wet = depth > 0` replaces the separate map test in `wetAt` (`world3d.js:309`) for contact. `wetAt` stays as the cheap "is this sea on the map" check for orbit-scale code.

### 5.2 Migration with the terrain contract

- The floor feeds the waves only on the `?terrain=unified` path with `terrainVersion >= 2`. On v1 the waves keep `bedAt` bit for bit. This matches Claude's answer 9 (the default path is frozen at v1).
- `SEA_REV` (`sea.js:38`) goes to 3 with the weather-driven sea state. A world's sea is not pinned the way terrain is: water moves anyway, so nothing a player parked can be affected. A craft floating when a save loads is placed on the new surface.

### 5.3 Tolerances (binding numbers)

| Quantity | CPU vs GPU | How checked |
|---|---|---|
| Surface height under a hull (5-point average) | < 5 cm in calm, < 3% of Hs in a storm | `tools/gpu-parity.mjs sea` extended with storm and group scenes |
| Group crest height at focus | < 1 cm | A pure test: JS sum vs the GLSL text run in Node |
| Waterline decision for the eye | Identical sign when |h_eye| > 10 cm | Unit test across a group passing the eye |
| Floor under the sea vs drawn floor | < 1 cm (same function) | `tests/seabed.test.mjs` |

### 5.4 Vehicles on and in the water

The contact becomes a small state machine in `craft.js`:

- **AIR:** as today.
- **SKIM** (thrusters holding over the water): today's hover-hold (`craft.js:1100-1130`), unchanged in calm water.
- **SWAMPED:** a breaking crest (`brk > 0.4`, or a group's crest) whose height over the hull exceeds the craft's height. Today the code holds the craft at most 30 m under and lets it climb out (`:1123`). Instead: the craft is carried by the crest's orbital velocity (`a * ω` at the surface), pushed down, and the engines lose thrust for 1 to 3 s while submerged (spaceships are not built for water). The player sees the wall come and the screen goes green-black. **What happens next depends on the wave's strength against the ship's size (owner decision): damage is possible, and losing the ship is possible. A healthy ship is not guaranteed to survive.** See 5.4.1.
- **WATER-LANDED / FLOAT:** see 5.5 for when a spaceship may sit on the water.
- **FLOAT** (aquatic vehicles, and a spaceship set down on purpose with WATER LANDING on, 5.5): buoyancy from N sample points on the hull (8 to 16), each with the displaced volume of its cell. Per-point is the robust way for boats (Kerner, 2015), and the triangle-based version gives correct moments. Reuse `seaUnder`'s points (`craft.js:1136`), extended. Damping by the wetted area. Heave, pitch and roll follow the swell.
- **SUBMERGED:** aquatic vehicles only. 6-DOF with neutral buoyancy trim, ballast as a slow vertical control, water drag by velocity squared, and current from the wind's surface drift decaying with depth. Pressure as in 4.6.

#### 5.4.1 How a wave impact plays out (owner decision: strength against size)

A crest's effect is decided from four numbers the contract already has, all deterministic:

- **Crest height over the hull** `Hc` (from `seaAt` at the hull's points), against the hull's height and beam (`spec.box`, `shiptypes.js:32, 41`).
- **Crest speed** `c = ω / k` of the group's peak and the breaking share `brk`. A breaking crest moves water at close to the crest speed, so the slam pressure is about `0.5 * ρ * c²` (about 2.5 bar for a 22 m/s storm crest), over the hull's exposed side area.
- **Ship size and mass:** length against the wavelength, and a mass from the hull volume (the formula `seaContact` already uses, `craft.js:1111`), scaled by `armor`.
- **Depth pushed:** how far the crest drives the hull down, against the crush depth from `ratedBar` (4.6).

The outcome is a smooth function, with four bands the player can learn:

| Band | Roughly when | Result |
|---|---|---|
| **Ride it** | Ship longer than about half the wavelength, or the crest under about a third of the hull's height, not breaking | Heave and pitch, shake, no damage |
| **Battered** | Breaking crest about half the hull's beam or more | Hull damage from the slam (impulse / (mass × armor)), subsystems knocked (`subsys.js`), engines out 1 to 3 s |
| **Rolled and buried** | Breaking crest about as high as the beam or more, or a rogue group | The ship is rolled or pitched past its righting angle and carried under by several meters to tens of meters; heavy damage; it surfaces downwave if it still has hull and thrust |
| **Lost** | Hull reaches zero, or pushed past crush depth, or (when floating) flooded past its reserve buoyancy (5.5) | The ship sinks. Its wreck stays on the seabed at that spot |

The "half the beam" and "about the beam" thresholds follow small-craft model tests run after the 1979 Fastnet race, which found that a breaking wave around half a boat's beam high can roll it and one as high as the beam reliably does. They are starting values for Claude to tune in play, not hard rules. Small ships such as the Linnet (9.85 m) are at real risk in a 15 m hurricane sea. The survey ship (138 m) rides most of it and only fears authored rogue groups on the hurricane world.

**Readability before the hit:** the SET INBOUND cue (2.4, 7.1) gives 20 to 40 s of warning, so loss is the price of staying low in a storm, not a surprise. The HUD adds a red `BREAKING · CLIMB` flash when a breaking crest higher than the "battered" band is under 10 s away. Climbing above the crest is always the escape for a flying ship.

**Ship loss:** a lost ship is gone, like any ship destroyed today. What insurance, rebuy or salvage applies is the game's existing loss rule (review question 13). The wreck as a dive site for an aquatic vehicle is a natural follow-up.

**Controller (controller-first):** on aquatic vehicles, the triggers are ballast and thrust, the left stick turns and pitches, and the right stick looks. Rumble on wave impacts uses the existing race haptics (`racehaptics.js`). No new chords.

### 5.5 Spaceships on water: hover by default, land by choice (owner decision)

- **Default: hover.** Over water a ship keeps today's SKIM hold (`craft.js:1100-1130`). The message stays close to today's (`craft.js:1129`), adjusted to `Open water: holding hover. Set WATER LANDING to set down` when the ship's setting is off.
- **The override:** a per-ship setting, `WATER LANDING: HOVER / ALLOW`, in the ship's systems panel, saved with that ship in the fleet (default HOVER). With ALLOW, lowering the gear over water and descending gently enters **WATER-LANDED**, which runs FLOAT physics (5.4) on the ship's hull.
- **Every ship gets a float rating.** A new `water` block in `shiptypes.js`, next to `ratedBar`:

```js
water: {
  reserve,    // reserve buoyancy: share of extra lift past the ship's weight when sealed (> 0 floats; <= 0 sinks)
  freeboard,  // m of hull above the waterline at rest: how high a wave must be to put water over it
  seaCode,    // the highest WMO sea code (3700) it rides safely while floating
  flood,      // seconds to flood past its reserve once water is over the freeboard (how forgiving it is)
}
```

Starting values to tune (a proposal, not measured): survey ship `reserve 0.4, seaCode 7`; Latchwing (salvage) `0.3, 5`; Courser `0.15, 5`; Linnet `0.1, 4`; Kestrel `-0.2` (heavy armor: **sinks**). The outfitting screen shows the rating as one line: `FLOATS · SEA 5` or `SINKS`.

- **A ship that sinks** (reserve <= 0) with WATER LANDING on: the panel warns before landing (`This hull does not float`). If it lands anyway, it settles at a rate set by its negative reserve and is lost if it can't lift off before it passes crush depth (4.6) or floods.
- **Large waves still claim a floating ship.** While WATER-LANDED: when the sea code exceeds the ship's `seaCode`, or a crest puts water over the `freeboard`, water floods in at `1 / flood` of the reserve a second and the ship sits lower (so more water comes over). It recovers by lifting off, or by draining once the sea calms. Past the reserve, or when a breaking crest rolls it past its righting angle (5.4.1), it is lost. Lifting off from the water needs a few seconds of thrust to break free, so leaving it late is a real risk.
- **Aquatic vehicles** use the same block, with large reserves and their own `ratedBar` (4.6).
- **Save:** the setting and any flood level are saved with the ship; the sea under it is re-sampled on load (5.2).

---

## 6. Constraints

### 6.1 The 320 x 180 pixel look

- Every new effect is designed at 1x first. Each one has to read in one to three pixels: foam is 1-bit with screen-fixed dither, spray and snow are single pixels, the waterline is a one-pixel line, sonar returns are pixels, and the lightning bolt is a one-pixel line with HDR bloom.
- At 1.5x and 2x the same effects get finer, never busier. Footprints drive roughness and caustic mips, as the surface does today.
- No per-frame noise in final pixels (float frame spec 3.6).

### 6.2 One GPU frame, zero readbacks

- **The storm readback goes first.** Every storm row in `docs/gpu-sea/frame-times-storm.txt` shows a `worlds p4d (cpu)` sync and `readbacks 1`. Finding out which processor layer forces it and moving it to the card (or drawing it after the GPU frame) is phase O0.
- **The GPU FFT:** a Stockham radix-2 FFT in WebGL2 fragment passes with RGBA16F ping-pong textures. David Li's WebGL ocean shows the approach in a browser. Two cascades at 128² are 2 x (7 + 7) passes over 128 x 128 texels: tiny on a 3060 Ti. It removes the 13-21 ms CPU FFT and the 856 KB to 2 MB uploads each frame (`docs/gpu-sea/frame-times.txt`). Mips are built on the card.
- **Far-sea cadence:** with the FFT on the card, the 15 Hz far-water compromise (`DECISIONS.md:20`, `docs/perf/rover-drive/README.md:51-53`) is no longer needed and can go back to every frame, which removes that look change. Keep `windDue` as the processor path's rule.

### 6.3 The processor fallback

- The processor's `SeaPass` (`sea-draw.js`) keeps its CPU FFT and gets the new sea state, swell and groups (the same pure functions). It does **not** get the new underwater pass, caustics, spray or volumetric beams: those are card-only, as "the processor's frame is the legacy fallback and gets no new effects" already says (`gpu-storm.js:8`).
- Physics is the same on both paths, because physics never touches the renderer.

### 6.4 The float frame

- Sea shading today works in 0..255 bytes (for example `S_FOAMA * 255.0`, `gpu-sea-glsl.js:633`). On the `'hdr'` path, the sun's glint, lightning, lamps' pools on the water and bioluminescence add in linear light and may exceed 1.0. Everything else keeps its byte arithmetic through `cLoad255 / cStore255`, so frames without over-bright light stay byte-identical (float frame spec 3.4).
- New emissive keys: `lightning 16`, `biolume 1.5`, `vent 2`. The glint is capped at `glare 3`.

### 6.5 Performance budget (RTX 3060 Ti, 1080p window, 2x render scale)

| Item | Budget | Note |
|---|---|---|
| GPU FFT, 2 cascades | 0.2 ms | 128², RGBA16F |
| Near sea mesh + groups | +0.1 ms over today | 8 group components in the vertex shader |
| Underwater pass with caustics and 2 beams | 0.6 ms | Beams at half resolution, 8 steps |
| Marine snow | 0.05 ms | Points |
| Storm cells in clouds and far ocean | +0.2 ms | 8 cells, a uniform array |
| CPU: weatherAt + seaStateAt | < 0.3 ms per frame | Cached per anchor per tick |
| CPU: seaAt per craft | < 0.05 ms | 5 to 16 points x top waves; AI craft use 3 points and swell only |

These are estimates to check with the real-card profile that Claude's order already has (step 4).

---

## 7. Gameplay readability

### 7.1 Telegraphing at 320 x 180

- **Sky:** darker cloud bases, the sea darkening, the horizon closing in.
- **Sea:** long swell arriving hours of game time ahead (2.2), and then spray streaks.
- **Sound:** a low swell roar that grows with Hs, thunder delayed by distance, rain on the hull.
- **HUD:** a sea-state line next to the wind flag that exists for giants (`hud.js:952`): `SEA 7 · 6 M · 12 S` (WMO code, Hs, period), amber from code 6 and red at 8 to 9. A "SET INBOUND 30 S ↗" cue for groups (2.4). Text uses the HUD pixel grid spec.

### 7.2 Handling

- Flight under a cell: buffeting (`buffetOf`), crosswind drift, rain-reduced visibility.
- On the water: SKIM gets harder as Hs grows (the thruster's rise rate limit, `craft.js:1118`, is already the right mechanic). Past Hs 8 m the HUD advises against skimming.
- Instrument interference: lightning within 2 km briefly adds noise to the sonar and the radar tile, and the HUD flickers for one frame (respecting the flash cap).

---

## 8. Findings (template ranking)

### P0-1. A storm frame reads back from the card
- **Where:** `docs/gpu-sea/frame-times-storm.txt` (every row: `syncs ["worlds p4d (cpu)"] readbacks 1`); the storm path in `render-post.js` / `gpu-sea-draw.js`.
- **What / why:** the one-GPU-frame rule breaks exactly in storms, which this spec makes common.
- **Fix:** find which processor layer forces the sync in storm scenes; move it to the card or after the frame.
- **Risk check:** card-first rule (restores it), processor fallback unchanged. **Verify:** the storm rows show `readbacks 0`. **Confidence:** high that it happens; medium on the cause.

### P0-2. The underwater switch ignores the waves
- **Where:** `gpu-under.js:32-33`.
- **What / why:** wrong under/over decision whenever the swell is taller than the eye's depth; breaks the "swallowed" moment.
- **Fix:** 4.1. **Verify:** a unit test with a group passing the eye. **Confidence:** high.

### P0-3. The waves and the drawn seabed use different floors
- **Where:** `sea.js:468-510` vs `world3d.js:328-346`; noted at `TODO.md:128` item 2.
- **What / why:** waves break over deep drawn water or run unbroken over drawn shallows; an aquatic vehicle would collide with one floor while the waves shoal on another.
- **Fix:** 5.1 rule 4, on the v2 path. **Verify:** `tests/seabed.test.mjs` case comparing the two at random wet points. **Confidence:** high.

### P1-1. Weather field only in GLSL. Fix: 3.1. `gpu-cloud-wx-glsl.js:74-105`.
### P1-2. Sea state cached forever per anchor. Fix: 2.1. `sea.js:341-354`.
### P1-3. No wave groups or rogue crests in the shared sea (race-only). Fix: 2.4. `watersurface.js:25-60`.
### P1-4. Sea contact can't swamp, float or submerge. Fix: 5.4. `craft.js:1100-1130`.
### P1-5. Two optics tables, one in bytes. Fix: 4.2. `sea.js:49-52`, `gpu-under.js:16-22`.
### P1-6. CPU FFT every frame. Fix: 6.2. `docs/perf/rover-drive/README.md:30`.
### P1-7. Three lightning models. Fix: 3.5.
### P1-8. `ratedBar` unused under water. Fix: 4.6. `craft.js:979`.
### P2-1. Height-only vertex displacement in storms. Fix: 2.5.
### P2-2. Seabed scatter and vents. Fix: 4.7.
### P2-3. Sonar, marine snow, volumetric beams. Fix: 4.4, 4.5, 4.8.
### P2-4. The cube mapping exists a third time in `sea.js:319-330`. Fold into the terrain contract's cube-sphere module (Terrain Contract spec 2.1).

---

## 9. Phased plan (PR-sized)

| Phase | Content | Depends on | Size |
|---|---|---|---|
| **O0** | Storm readback fix (P0-1); waterline from `seaSample` (P0-2); one optics table, bytes kept on the LDR path (P1-5); HUD sea-state line | none | S-M |
| **O1** | GPU FFT with the same seeds; CPU keeps the top waves; far-sea cadence back to every frame on the card | none | M |
| **O2** | `weatherAt` JS twin with the parity test; `seaStateAt(tick)` with crossfade; duration-limited `windSea`; spectrum bank | O1 | M |
| **O3** | Storm cells (Holland wind, Young fetch), swell sources with travel time, Blackwater as the first cell; per-world storm climate and seasons (3.2.1) and the system map line; clouds and far ocean read cells | O2 | L |
| **O4** | `sea-groups.js` in JS and GLSL; the race's rogue moves onto it; "SET INBOUND"; horizontal chop for the swell and groups | O2 | M |
| **O5** | `water.js seaAt` contract; one floor on `terrainVersion >= 2`; contact states SKIM, SWAMPED with the impact bands and ship loss (5.4.1); pressure under water | Terrain contract v2, O4 | M |
| **O5b** | The `water` float rating in `shiptypes.js`, the WATER LANDING setting, WATER-LANDED / FLOAT with flooding and sinking (5.5); outfitting and HUD lines | O5 | M |
| **O6** | Unified lightning with `emissive.lightning`, ambient flash, flash cap setting | Float frame phase 4, O3 | S |
| **O7** | Underwater look: wave-aware surface from below, projected caustics and shafts, marine snow, Jerlov presets and turbidity, the pitch-black cutoff (4.2) | O5, float frame phase 2 | M |
| **O8** | Aquatic vehicle foundations: FLOAT and SUBMERGED, sonar, crush warnings; beams with clustered lights | O5, lighting phase 2 | L |
| **O9** | Seabed scatter layers and vents; the hurricane world | Terrain stage 3 registry, O3 | L |

O0 can start now on the default path. O5 waits on the terrain contract, matching Claude's order (float frame phases 1-4, then terrain fix 0 and v2).

## 10. Verification plan

- **Determinism:** `seaAt`, `weatherAt`, groups and lightning return identical values for the same inputs, across a save and reload (`tests/savegame.test.mjs` with `wlead`).
- **Parity:** `tools/gpu-parity.mjs sea` adds `stormGroup`, `hurricane`, `underShallow`, `underDeep` and `waterline` scenes; height tolerances from 5.3; JS vs GLSL `sys` within 1e-4.
- **Physics, wave impacts:** a table test over wave height x ship sets the bands of 5.4.1: a 4 m crest leaves every ship in "ride it"; a 10 m breaking crest batters the Linnet and the Kestrel; a 28 m rogue group rolls and buries the Linnet and can sink it; the survey ship rides a 15 m sea. The same inputs always give the same band (determinism). A lost ship leaves a wreck at a fixed seabed spot.
- **Physics, water landing:** with WATER LANDING on HOVER the ship never enters FLOAT; with ALLOW a floating ship holds still on calm water (no drift or tip, the moment rule); above its `seaCode` it floods and is lost unless it lifts off; a ship with `reserve <= 0` sinks. A craft at rest on a calm FLOAT doesn't drift or tip (the moment rule).
- **Optics:** at 0, 20, 150 and 300 m the tone-mapped scatter color matches a table within ±2 bytes; with no lights at 300 m in clear water, every pixel that is not an emissive or a HUD element reads exactly 0,0,0 after tone, palette and dither; with the lamps on, the lit area matches the beam's extinction curve.
- **Frame time:** `tools/golden-run.mjs` and the real-card profile: storm scenes at 0 readbacks, budgets in 6.5.
- **Pictures:** new shots in `docs/gpu-sea/` at 1x, 1.5x and 2x: calm, gale, hurricane wall, flash on a wave wall, eye under a crest, 20 m caustics, 200 m headlights.
- **Flash cap:** a test that no 1 s window has more than 3 full-screen flashes.
- **Storm seasons:** over 100 simulated local years per test world, the count of storm cells per season phase matches `seasonRate` within statistical bounds; a zero-tilt world shows no season; the same world and date give the same cells.

---

## 11. Sources

1. J. Tessendorf, *Simulating Ocean Water* (course notes, 2002): https://jtessen.people.clemson.edu/reports/papers_files/coursenotes2002.pdf
2. C. J. Horvath, *Empirical directional wave spectra for computer graphics*, DigiPro 2015: https://doi.org/10.1145/2791261.2791267
3. M. Finch, *Effective Water Simulation from Physical Models*, GPU Gems ch. 1: https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-1-effective-water-simulation-physical-models
4. *Rendering Water Caustics*, GPU Gems ch. 2: https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-2-rendering-water-caustics
5. Tromans, Anaturk and Hagemeijer, *A New Model for the Kinematics of Large Ocean Waves* (NewWave), ISOPE 1991: https://onepetro.org/ISOPEIOPEC/proceedings-abstract/ISOPE91/ISOPE91/ISOPE-I-91-154/22513
6. S. Jeschke and C. Wojtan, *Water Wave Packets*, SIGGRAPH 2017: https://doi.org/10.1145/3072959.3073678
7. I. R. Young, *Parametric Hurricane Wave Prediction Model*, J. Waterway, Port, Coastal and Ocean Eng. 1988: https://doi.org/10.1061/(asce)0733-950x(1988)114:5(637)
8. *A Review of Parametric Descriptions of Tropical Cyclone Wind-Wave Generation*, Atmosphere 8(10):194, 2017: https://www.mdpi.com/2073-4433/8/10/194
9. G. J. Holland, *An Analytic Model of the Wind and Pressure Profiles in Hurricanes*, 1980: https://doi.org/10.1175/1520-0493(1980)108%3c1212:aamotw%3e2.0.co;2
10. Bruneton, Neyret and Holzschuch, *Real-time Realistic Ocean Lighting using Seamless Transitions from Geometry to BRDF*, 2010: https://artis.inrialpes.fr/Publications/2010/BNH10/article.pdf
11. Solonenko and Mobley, *Inherent optical properties of Jerlov water types*, Applied Optics 2015: https://doi.org/10.1364/ao.54.005392
12. J. Kerner, *Water interaction model for boats in video games* (parts 1 and 2): https://www.gamedeveloper.com/programming/water-interaction-model-for-boats-in-video-games
13. D. Li, WebGL ocean with a GPU FFT: http://www.david.li/waves/ (source: https://github.com/dli/waves)
14. WMO sea state code 3700: https://www.nodc.noaa.gov/gtspp/document/codetbls/wmocodes/table3700.html
15. Wang et al., *Extreme Waves Under Hurricane Ivan*, Science 2005: https://www.science.org/doi/10.1126/science.1112509
16. Garg and Nayar, *Photorealistic Rendering of Rain Streaks*, 2006: https://www.cs.columbia.edu/CAVE/publications/pdfs/Garg_TOG06.pdf
17. W3C, WCAG 2.1, Three Flashes or Below Threshold: https://www.w3.org/WAI/WCAG21/Understanding/three-flashes-or-below-threshold.html

Already cited in the code and kept: Pierson-Moskowitz and JONSWAP growth, Mitsuyasu spreading, Cox and Munk, Monahan, McCowan, Longuet-Higgins, Pope and Fry, Callaghan, Dean's profile.

---

## 12. Owner decisions (Jason, locked 2026-12-21)

1. **Wave impacts:** realistic, by the wave's strength against the ship's size. Damage is possible and losing the ship is possible; a healthy ship is not guaranteed to survive. *Folded into 5.4 and 5.4.1, the verification plan and O5.*
2. **Spaceships on water:** ships hover over water by default. A ship setting can be overridden to actually land on the water, at the risk of sinking. Every ship has a float or sink rating, and large waves can still claim a ship that floats. *Folded into 5.5, 4.6, the verification plan and O5b.*
3. **The deep:** true pitch black past a few hundred meters, outside your own lights. *Folded into 4.2, 4.4 and the optics test.*
4. **Storm frequency:** depends on the world. Some worlds have more storms than others, by their season. *Folded into 3.2.1, the storm season test and O3.*

## Review questions for Claude

1. Is a 10-minute weather tick with crossfade acceptable, or should the sea state be continuous in time (costlier: no caching per anchor)?
2. Spectrum bank (12 peak steps x 2 spreads) vs a per-anchor GPU spectrum build: the bank keeps the CPU's `PHYS_K` top waves exact. Do you see a reason to prefer per-anchor spectra?
3. Should `weatherAt` live in `weather.js` (with the rules) or in a new `weather-field.js`, given the GLSL is generated from `WX`?
4. Do you agree the storm readback (P0-1) comes before anything else, and do you know which layer forces the `worlds p4d (cpu)` sync?
5. Horizontal displacement for the swell and groups: accept the two-iteration fixed-point surface lookup in physics, or keep heights only and accept softer crests?
6. Should the race's rogue swell move onto `sea-groups.js` (one function), even though race tuning (period 52 s on a STORM board) would then be a schedule parameter rather than its own shape?
7. Waterline mask: a near-plane height strip from the CPU (cheap, no readback), or a stencil written by the sea mesh's back faces?
8. The underwater pass in float frame step 2, replacing the haze under the line: does that fit the pass order as implemented in `render-post.js:709-722`?
9. `SEA_REV` to 3 with no pinning for the sea: any tests or tools (`tools/gpu-parity.mjs`, `moonpool.js`'s pool tide) that need the old sea frozen?
10. Is `floorAt` fast enough to be the wave depth everywhere (it calls `rawRelief`; `TODO.md:128` item 6 notes ring statics at 3-7x), or should the waves read a cached cube-face depth raster built with drainage?
11. Storm cells: a hashed Poisson schedule per world from `seasonRate` (3.2.1), or generated from `sys` maxima on the fly? The schedule is easier to test and to show on the system map. And should the year phase come from `orbitAngle` (`world3d.js:262`) directly, or from a cached per-world calendar?
12. Flash cap at 3 per second plus a dimming setting: is the graphics screen the right place, given you said it is already crowded (Float Frame answer 6)?
13. Ship loss at sea (5.4.1): which existing loss rule applies (insurance, rebuy, salvage), and should the wreck persist on the seabed as a site for later aquatic play?
14. The `water` float block in `shiptypes.js` (5.5): are the starting values reasonable, should `reserve` be derived from the hull volume and mass instead of authored, and where should the WATER LANDING setting live (the ship's systems panel or the outfitting screen)?
15. The impact bands in 5.4.1 use beam-relative thresholds from small-craft model tests. Do you want them as a continuous damage function tuned in play, or as discrete bands the HUD can name?
16. Pitch black (4.2): confirm the tone curve, palette and Bayer dither map zero input to exactly 0,0,0 on both the RGBA8 and RGBA16F paths, so nothing lifts the deep's black.
