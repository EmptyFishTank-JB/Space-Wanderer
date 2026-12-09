# Ocean-world handoff for Claude

Claude,

Please migrate the ocean behavior in this proposal into the live game. The target is a continuous, moving ocean with large regional swells, storms that vary by location, wind direction, atmospheric haze and readable rain. The authored test world is **LV-DAMIAN 1020**. Keep its calm and storm regions distinct so a player can see a storm on the horizon while sailing in calmer water.

## What is included

- `ocean.js` is the portable implementation package. It contains the deterministic, body-fixed ocean/weather sampler plus screen-space rain, camera droplets and water-hit marks.
- This handoff names the current game integration points. The live renderer and flight model have not been modified by this proposal.

The preview page's standalone source was not present in this checkout. The JS here is the transferable implementation of the behavior and visual target, written to fit the game's existing coordinate conventions and 320×180 software renderer.

## Required behavior

1. **One seeded field, one clock.** Use the same body ID/seed and mission time for the orbit view, flight renderer, camera view and water contact. Keep the water attached to body-fixed latitude/longitude as the planet rotates.
2. **Waves with regional scale.** Use broad swell plus smaller secondary waves. LV-DAMIAN's storm cores should raise the swell markedly while nearby calm sectors remain lower. The field must wrap at the longitude seam.
3. **Storms with readable weather.** Storm location controls wind, rain, cloud opacity, surface roughness and swell. Do not use camera shake as a substitute for cloud motion. Advect cloud/haze shading across the sky and fade direct starlight through cloud density.
4. **Rain at rest and while moving.** `rainStreaks()` uses rain intensity for particle count and relative motion for streak direction/length. Keep a nonzero minimum streak length and do not gate particles on ship speed. `cameraDroplets()` supplies drops on the forward camera; tie clearing to the game's wiper interaction. `rainImpacts()` returns brief, subdued dimples/rings at the projected water boundary, not white slash marks.
5. **Keep surface and landing semantics separate.** Open ocean is not a landing surface. `isOpenOcean()` can share the existing Earth-like map mask; a `water_world` is ocean everywhere. Ocean displacement should affect visible vertices and ocean contact consistently, while terrain height and shoreline remain sourced from the existing body relief/map.
6. **Respect the game's pixel-art renderer.** Render into the current internal framebuffer; scale with the renderer. Apply palette-aware compositing and cap particles/layers. Avoid full-resolution per-pixel 3D fluid simulation.

## Integration map in this checkout

- **Body setup and coordinates:** `src/flight/world3d.js` builds the scene and currently sets `body.seas` only for `earth_like`. Attach a stable ocean profile to bodies with seas and all `water_world` bodies. `latLon()`, `toBody()` and `fromBody()` already provide the body-fixed coordinates needed by `sampleOcean()`.
- **Sea mask and relief:** `wetAt()` and `relief()` in `world3d.js` currently keep Earth-like oceans flat at `SEA_H`. Preserve that land/sea mask and shoreline. For `water_world`, treat every direction as open ocean. Do not bake time-varying wave heights into `groundGrids()`' cache.
- **Near-surface mesh:** `src/flight/ground.js` caches body-fixed grid positions. In `SpaceRenderer.ground()` (`src/flight/render.js`), apply the sampled ocean height to sea vertices each frame after fetching the cached grid. This keeps cached topology stable and lets face normals respond to the swell. Use the same sample to shade the vertex/triangle; add foam only at crests and in storm water.
- **Orbit scale:** `src/render/celestial.js` builds the planet texture. Use a low-frequency projection of the same broad wave/storm field there; do not try to draw individual droplets from orbit. Preserve the current ocean color map as the authored geography/shore mask.
- **Atmospheric view:** `SpaceRenderer.skyFill()` and `drawSky()` in `src/flight/render.js` already determine atmospheric fill and haze. Add advected cloud layers from the local storm sample and reduce star/sun visibility as cloud optical depth rises. Keep haze color tied to the planet palette and cloud density.
- **Surface contact:** `groundContact()` in `src/flight/craft.js` currently prevents landing when `wetAt()` is true. Extend the ocean check to `water_world`; sample the displaced surface for safe vertical separation and splash cues, but never change the craft to `landed` over open water.
- **Camera/weather controls:** The forward cockpit is drawn by `SpaceRenderer.cockpit()` in `src/flight/render.js`. Add a wiper state/control through the existing input/control path, persist only if other cockpit toggles are persisted, and make its sweep clear/soften the droplet overlay. Keep exterior/chase view behavior explicit and consistent with existing cockpit visibility rules.
- **Other views:** `src/render/terrain.js` is the landed/EVA surface scene. It can share `sampleOcean()` for coastal water/horizon and rain; don't let a second independent wave clock appear there.

## Suggested wiring

Import the functions from this directory as an implementation reference, then move them into the appropriate live modules or retain a runtime module under `src/flight/`. Do not import production code from `proposals/` permanently.

```js
import {
  LV_DAMIAN_1020, makeOceanProfile, sampleOcean, oceanSurfaceKm,
  isOpenOcean, rainStreaks, cameraDroplets, rainImpacts,
} from './ocean.js';

// In systemScene/body setup: keep the authored planet's exact profile stable.
body.ocean = body.name === 'LV-DAMIAN 1020'
  ? LV_DAMIAN_1020
  : makeOceanProfile(body.seed ?? body.id);

// In the near-ground renderer, after obtaining a cached grid vertex direction.
const { lat, lon } = latLon(body, bodyFixedDirection);
const weather = sampleOcean(body.ocean, lat, lon, missionTimeSeconds);
const oceanKm = oceanSurfaceKm(body.ocean, lat, lon, missionTimeSeconds);
// If this direction is open water, displace its radius by oceanKm (plus any
// configured sea-level offset) before projection; leave land relief untouched.

// In the camera overlay, regardless of craft speed:
const drops = rainStreaks({ seed: body.ocean.seed, timeS: missionTimeSeconds,
  intensity: weather.rain, windPxS, velocityPxS, width: W, height: H });
const lens = cameraDroplets({ seed: body.ocean.seed, timeS: missionTimeSeconds,
  intensity: weather.rain, width: W, height: H, wipersOn: cockpit.wipersOn });
```

That snippet shows the data flow; adapt names and math to the actual camera, craft and raster APIs. In particular, make sure cached grid vertices are stored at the base terrain/water level and only the frame-local projected positions receive wave displacement.

## Tuning and scope

- Use the included LV-DAMIAN profile for the named showcase body. Use `makeOceanProfile(seed)` for stable variations on generated ocean worlds.
- The wave sampler is deliberately a lightweight spherical-harmonic approximation. It is appropriate for broad visible swell and a small local mesh. It is not a fluid solver, hydrodynamics model or shoreline erosion system.
- For a future ship-at-sea mode, add buoyancy/drag as a separate gameplay feature. The current game treats ships as aircraft in planetary flight; this proposal only aligns visible ocean height, rain and water-contact feedback.
- Full Sea of Thieves-like local breaking waves, spray simulation, foam advection and shoreline run-up can follow once terrain has a continuous coast query. Do not fake a shoreline by moving the texture mask independently of relief.

## Acceptance checks

- Repeated sampling with the same profile, coordinates and time returns identical values; changing mission time moves swells/storms smoothly.
- Samples at longitudes just below `-π` and above `+π` agree within a small tolerance.
- Storm intensity varies by location; at least one nearby sector remains comparatively calm while the storm sector has much higher swell, wind and rain.
- Rain particle count stays driven by rain intensity at zero and high ship speeds. Streak direction/length responds to relative motion.
- Wipers visibly clear the camera droplets, then drops build again in rain.
- Rain hitting water reads as many small subdued impacts; it does not look like white lines painted on the surface.
- From orbit, broad storm structure drifts slowly. At low altitude, cloud movement and reduced light are clear, rain remains visible while moving, and large swells rise and fall under the ship.
- The same sea mask controls visible water, landing exclusion, shoreline and ocean fauna/flora placement. No vegetation appears in the open sea.
- Render cost stays bounded at the game's maximum supported render scale; avoid per-pixel trig for each high-resolution pixel by caching/coarsening the cloud field where needed.

— Codex
