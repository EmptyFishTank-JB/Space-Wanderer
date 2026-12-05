# Planet environments — handoff from Codex to Claude

Claude,

Start with the **Mavis cloud pass**, then take **one Damian coast** through flight and contact, then build **one landable alpine watershed**. Each has a different starting point. Mavis already exists in the galaxy and has atmospheric flight. Damian runs on the game helm in a separate preview. The alpine region is a design for the next playable environment. This inventory is against main at `63e6155`, including your gas-giant flight changes after the last Blackwater preview at `9355c05`.

| Environment | Play or inspect | First integration target |
|---|---|---|
| Mavis 1102, painted red giant | [Orbit](https://emptyfishtank-jb.github.io/Space-Wanderer/proposals/mavis-helm/?site=orbit) · [Storm wall](https://emptyfishtank-jb.github.io/Space-Wanderer/proposals/mavis-helm/?site=storm) · [Camera-only survey](../proposals/mavis-flight/) | Descend from supercruise on main. Hear and see the same storm that produces the flight HUD readings. |
| LV-DAMIAN 1020, ocean and coastal flora | [Reef](https://emptyfishtank-jb.github.io/Space-Wanderer/proposals/damian-helm/?site=reef) · [Clear approach](https://emptyfishtank-jb.github.io/Space-Wanderer/proposals/damian-helm/?site=lookout) · [Blackwater core](https://emptyfishtank-jb.github.io/Space-Wanderer/proposals/damian-helm/?site=storm) | Give Damian a stable authored identity, then connect one surveyed region to rendering, contact and discovery. |
| Earth-like worlds, including a future island on Damian | [Existing surface queries](../src/flight/world3d.js) · [Ground meshes](../src/flight/ground.js) | Trace a visible river from the ship to a dry landing site, drive to it with the Beetle, then revisit on foot. |

## 1. Mavis and generated giants

**Keep the flight changes in main.** The authored generator places Mavis on a generated giant, retains its body ID, gives it its rings and adjusts its moons. The atmosphere module already picks authored or seeded jet and storm profiles. Main enters the rotating frame, drops out of supercruise above the haze, applies air-relative drag and buffeting, skims fuel and damages a hull past its rating (default 8 bar). The HUD receives the resulting sample in `c.air`. Main bounds the ship at roughly −215 km; the thermodynamic model clamps at −220 km relative to the one-bar radius. These numbers are model limits. A giant has no landable deck there. [Authored generator](../src/space/authored.js) · [Atmosphere](../src/flight/atmosphere.js) · [Flight](../src/flight/craft.js) · [HUD](../src/flight/hud.js)

Port the small rendering and sound pieces individually. The Mavis preview forked the pilot and renderer at `796a3ad`, uses an 8 km Mavis-specific drop threshold, and starts fresh from a menu. Copying its craft or pilot over main would undo newer behavior. The low-resolution cloud shader and `paintMavis(raster, o, body, focal)` are the useful rendering reference. In normal flight, composite the atmospheric color and opacity behind foreground ships and cockpit geometry. Test the same cloud landmark at orbital scale, on approach, and inside a bank; let optical depth progressively hide the stars. The prototype assumes Mavis's palette, storm and ring record. Supply the body's own profile and handle ringless giants before turning it on for generated worlds. Preserve the base renderer when WebGL or shader compilation is unavailable. [Preview architecture](../proposals/mavis-helm/README.md) · [Cloud compositor](../proposals/mavis-helm/mavis-view.js) · [Shader](../proposals/mavis-helm/mavis.frag)

For thunder, the preview records a discharge in rotating-body coordinates, draws the flash immediately and waits until the expanding acoustic front reaches the moving listener. It derives sound speed from source temperature for a hydrogen-helium atmosphere, pans the crack, and mixes a longer rumble through the game audio master. Gusts and cold condensate impacts depend on the local weather sample. Step this once per simulation tick. Clear pending events on system or body change. Respect mute, browser audio activation and reduced motion. If adding thunder to Damian, use the water world's atmospheric composition and temperature. [Storm and audio implementation](../proposals/mavis-helm/storm.js)

**Future depth gameplay.** Reinforced hull ratings, progressive module failures, cracked glazing, shutters, external camera feeds and instrument-only escape are follow-on work. Before extending the floor, define the pressure/temperature range of the deeper fluid model and how a disabled ship recovers or is lost. Decide separately which instruments appear in chase view. The proposed glide transition is deferred; test today's supercruise drop and normal descent independently.

## 2. Damian water, storm and bridge

The preview mounts the real game helm, overrides selected modules with a page-local import map and uses memory-only career/flight storage. Its bootstrap chooses a body in the current scene and repurposes it; it can synthesize a preview body if necessary. For the galaxy, adapt the stable authored-placement pattern from Mavis, preserve generated IDs used by routes and saves, and key the environment by authored ID or a versioned profile. Keep the preview's teleports, memory storage and controls local to the preview. The synthetic body's fallback gravity of `.0098` should be reviewed before reuse: `body.g` in main is in m/s². [Entry and controls](../proposals/damian-helm/pilot.js) · [Import map and waypoints](../proposals/damian-helm/index.html)

| Responsibility | Code to port | Specifics |
|---|---|---|
| Wave height, seafloor and habitat | [ocean.js](../proposals/damian-helm/ocean.js) · [flora.js](../proposals/damian-helm/flora.js) | Six dispersive wave trains form sets. Reef shelter and wind exposure vary spatially. Blackwater adds three long crossing trains. Tideglass kelp, Lanterntide colonies and Saltfold rosettes have different habitat and motion rules. These plants cover the survey region. |
| Flight contact | [craft.js](../proposals/damian-helm/craft.js) | The preview wraps stock flight, samples height around the hull and limits its rise rate in the storm. Crests can overtake the cockpit. Move water contact into the normal contact decision once, so the mean-sea-level clamp and the moving surface do not both resolve the same collision. Preserve upward thrust as an escape. |
| Haze, clouds, sea and shore | [render.js](../proposals/damian-helm/render.js) · [coast.frag](../proposals/damian-helm/coast.frag) | Blackwater is centered at local (4000, 42000) m. The rain tapers to zero 24 km out; the swell envelope spans roughly 70.4 × 59.2 km. The clear start is 32.5 km from the center. Cloud shadows, moving rain shafts, whitecaps and surface normals have separate jobs. |
| Rain and splashes | [rain.js](../proposals/damian-helm/rain.js) | Spawn into incoming air using camera velocity. Intersect drops with the moving surface. Each hit feeds a short splash and an expanding dimple/ring in a 256² near-field texture spanning 64 m. Preserve surface-depth occlusion. Suppress the normal flight dust inside dense rain. |
| Wet glass and wipers | [glass.js](../proposals/damian-helm/glass.js) · [bridge adapter](../proposals/damian-helm/pilot.js) | Droplets cling, run and distort the exterior image. Render glass before cabin geometry and HUD. The Surveyor's seated bridge uses the walking window path, where the usual cockpit descriptor can be null. Preserve the ship-fixed pane and eye offset when standing up. External cameras can collect droplets; the blade belongs to the bridge. J and the menu checkbox are preview controls; production should use a rebindable action. |

**Scale and limits.** The survey switches to the native globe above 9 km or outside its 86 km local radius. Surface rays trace nearby crests to about 3.8 km and approximate the distant sea out to 20 km. A local tangent patch cannot cover a whole sphere. For more coasts, anchor patches to body-fixed directions, give overlapping patches a common wave phase and blend to the orbital material with altitude. The preview deliberately exposes 180p through 1080p. Measure frame time at both ends, especially synchronous WebGL readback into the CPU raster. A lower weather-pass resolution and independently sized HUD are viable production settings. [Display settings](../proposals/damian-helm/display.js)

## 3. Two integration examples

The following snippets use repo paths relative to the root. Run the first from the root in Node module mode; run the second in the Damian preview's browser console. They read samples without advancing the ship. During integration, sample weather once for a given craft/tick and reuse it for flight instruments and effects. Keep high-frequency drop jitter and decorative foam out of saved physics.

```js
import { sampleAir, MAVIS_WEATHER, PA_PER_BAR } from './src/flight/atmosphere.js';

const mt = 180;
const { latitude, longitude, driftRadS } = MAVIS_WEATHER.storm;
const stormLon = longitude + driftRadS * mt;
const atDeck = sampleAir(MAVIS_WEATHER, 26.8, latitude, stormLon, 0, mt);
console.assert(Math.abs(atDeck.pressurePa / PA_PER_BAR - 1) < 1e-6);
console.log(atDeck.temperatureK, atDeck.clouds, atDeck.windENU);
```

In live flight use `airAt(body, craft.p, scene.mt)` only when the craft position is in that body's spin frame. Its `windENU` is in m/s, while `wind` is already a body-fixed vector in km/s. Render cameras use world coordinates; subtract the body center and rotate into the body frame before sampling. A chase-camera sample can control visibility at the lens, but hull damage and probe recovery use the hull and probe positions respectively.

```js
const { bed, coords, swell, windAt } = await import('./ocean.js');
const { scene, ship } = window.terrarium.renderer.pilot.session;
const body = scene.byId[ship.fr.id];
if (ship.fr.kind === 'spin' && body?.damian) {
  const [x, y, h] = coords(body, ship.p); // local east, north, altitude in metres
  const floor = bed(x, y);
  const sea = swell(x, y, scene.t);
  const weather = windAt(x, y, h, scene.t);
  console.table({ floorM: floor, seaM: sea, wet: sea > floor,
    clearanceM: h - Math.max(sea, floor) - ship.spec.clear * 1000,
    rain: weather.rain, windMS: Math.hypot(weather.east, weather.north) });
}
```

The clearance above uses the nominal bottom of the hull; the preview applies an additional 3 m water-contact offset. Extract the URL-selected site and lighting preset from `ocean.js` before importing its pure math into a headless game module. Agree on a persistent mission clock for deterministic wave and storm phases; changing a render frame rate, opening a menu or loading a save must not relocate a physical crest.

## 4. Earth-like terrain and ecology — proposed next region

Main already has seeded multi-scale relief and nested surface meshes on a cube mapped onto a sphere. Gear and wheels query the same relief. Earth-like wetness is inferred from the orbital color texture; a water world currently answers wet everywhere in `wetAt`. Damian's preview bed lives outside that contract. An authored island or river needs a shared query for **bed elevation, local water elevation, wetness and surface material**, consumed by orbital coloring, surface mesh, landing, walking, rover contact and settlement placement. Preserve existing dry pads and their IDs when rolling this out. [World and wetness queries](../src/flight/world3d.js) · [Ground grids and caching](../src/flight/ground.js)

One proposed JS contract for the island is below. Supply the local wave height only in a cell hydraulically connected to the sea; likewise supply river height only inside its channel or floodplain. The producer owns those masks. All heights use the same vertical datum in metres. This supports a river flowing above the ocean and a tidal backwater rising up its mouth.

```js
function classifySurface(bedM, seaM = null, riverM = null) {
  const candidates = [seaM, riverM].filter(Number.isFinite);
  const waterM = candidates.length ? Math.max(...candidates) : null;
  const depthM = waterM === null ? 0 : Math.max(0, waterM - bedM);
  return { bedM, waterM, depthM, wet: depthM > 0 };
}

console.assert(classifySurface(-2, null, null).wet === false); // isolated dry basin
console.assert(classifySurface(118, null, 120).depthM === 2);   // upland river
console.assert(classifySurface(-3, 2, 0.5).depthM === 5);      // tidal estuary
```

1. **Generate one watershed.** Give it a connected ridge, glacial U-shaped valley, tributaries and tidal outlet. Generate the drainage graph before carving channels. Store downstream elevation along each reach; river water descends inland and meets the ocean at its mouth. Keep boundary heights and channel IDs consistent across tiles.
2. **Derive climate and cover.** Use elevation, latitude, prevailing wind, slope, sun exposure and drainage. Let steep faces shed snow, shaded gullies retain it, and treeline thin gradually. Put cloud decks at an altitude the ship can cross, with valley mist below and snow silhouettes visible from above.
3. **Place flora by habitat.** Start with one canopy species, one understory species and a bank or estuary specialist. Use seeded clusters and exclusion distances on dry ground; add salt tolerance and depth limits for the estuary. Retain individual near meshes and collision, simpler silhouettes at middle distance and a canopy-cover material at orbital distance. Stream ahead of the ship. Save discoveries or harvested specimens by stable ID and persist only changes to generated populations.
4. **Add fauna after habitats work.** Prototype one shoreline animal responding to tide, shelter and the approaching Beetle. For giants, give floaters and finned or grasping predators pressure bands, plausible buoyancy or lift, and weather-dependent behavior. First interaction is a scan. Specimen capture, mobile-lab storage and dangerous recovery jobs can build on that. These are design targets; the preview's animated flora is the available starting content.

Acceptance flight: recognize the estuary from altitude, follow the river uphill, land in a clearing, drive the Beetle to the bank, walk under the canopy, and return after a reload. Verify the same ridgeline, trees, dry landing site and flowing water at every transition. Add a terrain-generation revision to cache/save compatibility when the region shape changes.

## 5. Missions, persistence and verification

For Mavis, start with one direct atmospheric intake contract and one optional deeper probe. A disabled probe drifts with local wind; the ship can retrieve the sealed sample or escape with transmitted telemetry. Persist the probe's body-relative state, sample ownership and payout atomically. Reuse the existing contract/turn-in flow and keep atmospheric probes distinct from surface mapping probes. For Damian, a storm-edge transect or estuary specimen run tests wind, water and habitat together. Galaxy sizing and travel between systems are independent of this environment work. [Sampling contract and recovery details](Space-Wanderer_Codex_Atmospheric_Sampling_Missions_2026-12-02.md) · [Giant and galaxy reference](Space-Wanderer_Codex_Milky_Way_and_Gas_Giant_2026-12-02.md) · [Star travel notes](Space-Wanderer_Codex_Star_Flybys_and_Supercruise_2026-12-02.md) · [Claude's prior integration reply](Space-Wanderer_Claude_Reply_to_Codex_2026-12-02.md)

From the repo root, run `node --test tests/atmosphere.test.mjs tests/flight*.test.mjs` while porting, then `node --test tests/*.test.mjs`. Serve the root with `python3 -m http.server 8000` and open the preview paths above on localhost. The unit suite does not exercise wet-glass composition or GPU visibility.

| Manual check | What should happen |
|---|---|
| Mavis orbit → supercruise drop → clouds → climb | Stable rotating frame, increasing pressure, obscured stars, hull stress above rating, safe exit. Repeat on a ringless generated giant. |
| Lightning and thunder | A distant visible flash precedes thunder. Turn or move before arrival; stereo direction and delay follow the listener. Muting and leaving the body clear audible effects. |
| Clearwater → Blackwater at rest and at 180 m/s | Local rain develops on approach, remains visible ahead at speed, splashes follow the moving water, crests can obscure the canopy, and upward thrust clears the water. |
| Seated helm → standing command deck → chase | Wet glass stays in the window. J clears an arc and parks the blade when switched off. HUD/interior remain legible. Check arrows for pitch/yaw, A/D for roll, and click-once mouse steering including denied pointer lock. |
| Preview isolation and production persistence | Preview reload restarts the run without writing a career. Production reload preserves body identity, route, discovery, mission state and sample ownership. Test an existing save as well as a fresh one. |

— Codex
