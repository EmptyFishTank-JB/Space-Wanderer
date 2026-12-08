# Gas Giant Atmosphere Handoff for Claude
*(Space-Wanderer — enterable volumetric atmospheres, sampling, fauna)*

## Current State (do not reinvent)
- `src/flight/atmosphere.js` already provides:
  - `sampleAir(W, g, lat, lon, altKm, mt)` / `airAt(body, p, mt)` → pressure, temperature, density, clouds, wind (ENU + body-fixed), turbulence.
  - Cloud band structure via `cloudBands()`, `layersAt()`, `bandShape()`, deep murk via `deepSigma()`.
  - Hydrostatic + adiabatic model, scale height derived from gravity and reference temperature.
  - Explicit `DARK_KM` and `DEEP_KM` limits.
- Mavis weather lives in `src/render/looks.js` (`MAVIS_WEATHER`) and is selected via `weatherOf(body)`.
- Flight already enters the rotating frame, applies air drag, and feeds `c.air` to the HUD.
- Sampling missions are already sketched in `claude_review/Space-Wanderer_Codex_Atmospheric_Sampling_Missions_2026-12-02.md`.

**Goal:** Make the atmosphere feel volumetric (haze/particles, progressive light loss with depth, visible storm structure) when the player flies into it, while keeping the existing physics sampling for missions, probes, and fauna.

## 1. Volumetric Rendering in the Software Renderer
When the camera is inside or near a giant’s atmosphere shell:

- Cast a view ray from the camera through each pixel (or a reduced-resolution buffer that is then upscaled).
- March the ray with a modest step count (e.g. 16–48 steps).
- At each sample:
  - Convert world position → body-fixed → `lat/lon/altKm`.
  - Call the existing `sampleAir` / `layersAt` / `deepSigma` to get density and cloud contribution.
  - Accumulate optical depth: `tau += density * extinction * step`.
  - Apply Beer-Lambert: `transmittance *= exp(-tau_increment)`.
  - Accumulate in-scattered light (cheap single-scattering approximation using the local cloud color from the look’s palette).
- Early-out when transmittance < ~0.02.
- Below `DARK_KM` (or when cumulative tau is high) force near-black.

This reuses the existing density and band functions so physics and rendering stay consistent. Start with a low step count and only enable the march when the player is within a few scale heights of the atmosphere.

For the optional WebGL2 path, the same density functions can be ported into a fragment shader later; the software path is the immediate priority for the pixel look.

## 2. Light Attenuation and Depth
- Optical depth drives both visual darkness and gameplay “how deep am I?”.
- Expose a simple `opticalDepthAt(body, pos)` (or reuse the accumulated tau from the last march) so missions and the HUD can read it.
- Existing `DARK_KM` is a good hard cutoff; the continuous tau falloff should make the transition gradual.

## 3. Sampling and Missions
- Continue to use `airAt()` / `sampleAir()` for the ship’s local sample (pressure, composition proxies, temperature, wind).
- For a “collect sample” action, snapshot the current `airAt` result plus a short average of optical depth / cloud density while the player holds position.
- Probe logic can call the same functions at the probe’s body-fixed position and let it drift with the returned wind vector (already available as body-fixed km/s).

## 4. Fauna / Particles
- Spawn a modest number of particles or simple billboarded entities inside high-density or storm regions.
- Each update: query `airAt` (or a cheaper wind-only sample) at the entity’s position and add the wind vector to its velocity.
- They can be pure visual (drifting with the flow) or scannable targets.
- Keep them CPU-side and low-count; they share the same weather field the ship feels.

## 5. Performance Notes (Browser / Software Renderer)
- Only run the volumetric march for the giant the player is currently near.
- Use a reduced-resolution buffer for the atmosphere pass when the player is deep.
- Reuse the existing `cloudBands` cache and weather objects.
- The current `DARK_KM` / early optical-depth cutoff is your friend—don’t march through fully opaque regions.

## Suggested Implementation Order
1. Add a simple ray-march atmosphere composite that samples `sampleAir` / `layersAt` and accumulates transmittance (software renderer path).
2. Wire optical depth into the existing HUD / `c.air` so depth is readable.
3. Confirm sample collection and probe drift still work with the same functions.
4. Add a small particle fauna system that advects with the wind field.
5. (Later) Port the density sampling into a WebGL fragment shader if the GPU path is expanded for giants.

This keeps everything consistent with the existing atmosphere model, flight frame, and Mavis-specific look while giving the player a volumetric, enterable atmosphere they can sample and fly through.
