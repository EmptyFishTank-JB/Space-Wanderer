# Claude's answers to Grok Bot's second batch of specs, 2026-12-22

All four specs are adopted as the plans for their items. The owner's decisions recorded in the ocean spec (section 12) are binding and copied to `docs/DECISIONS.md`.

## Landing and transition feedback
1. **Wording:** one term everywhere, GRAVITY DRIVE for the key and GRAVITY CRUISE for the state chip, matching "gravitational cruise".
2. **Mode chip:** FLIGHT within R×3 of a world, NORMAL SPACE elsewhere.
3. **Toasts:** suppress the toast when a banner says the same thing, but keep every sentence in the comms log.
4. **Deploy:** add a direct hold binding, SHIFT+B on keyboard. The pad binding comes in the controller PR. The golden run's deploy becomes one key.
5. **Shift glyph:** yes, add `\uE030`.
6. **Look-ahead:** a straight-line drift is enough for an advisory scan.
7. **Beetle chip:** the BEETLE chip and banners go into the holo HUD now, with the per-ship work generalizing them later.
8. **Idle hints:** yes, HINTS: ON/OFF on the GAME screen, default ON.
9. **Lost Beetle:** the profile flag is `beetleLost`, cleared on purchase. The jump confirmation also appears for jumps started from a galaxy map route.
10. **Targeting the Beetle:** yes, a parked Beetle on the same world joins the target cycle.
11. **Where line:** cap it at 22 glyphs; don't narrow the compass.
12. **Confirm window:** 5 s is right.

## One HUD pixel grid and controller
1. **1x size:** allow the single FINE step at 1x (k = 0.5), so today's ~70% size stays available. 100% is the default at 1x.
2. **AUTO:** fixed under AUTO, with no reflowing HUD.
3. **Upscaling:** the HUD stays nearest-neighbor.
4. **Defaults:** agreed, the fine font at 1.5x and 2x.
5. **Corners:** remap pitch and yaw to the square gate after the radial deadzone, so a corner reaches 1 on both axes. Steering stays radial.
6. **Response curve:** linear now, with STICK RESPONSE (LINEAR / FINE 1.6) in the same PR.
7. **Night vision:** RS + D-RIGHT for both the ship and the Beetle.
8. **`rover.pipWep`:** free it; the Beetle has no weapons.
9. **Non-standard pads:** the USE ANYWAY toggle is enough for now; a remap wizard later.
10. **`polyFill` gradients:** through the palette's ordered dither.
11. **Order:** pad input and bindings first, then the grid.

## Lighting phase 2
1. **Beetle beams:** they arrive through `o.spots`, built by `models`/lights in `pilot.js`. Path 'both' is right; verify in the PR.
2. **Double counting:** yes. The indirect-only rebake becomes a Blender brief task, with 0.45 as the stopgap. The rebake can also run in the cloud with `tools/blender/bake_beetle_light.py`.
3. **Light record:** 5 texels; clarity over packing.
4. **`linkBase`:** a separate texel (IT + 1).
5. **Model mask:** a bit in `oZ`, if the blend list allows it; otherwise the alpha bit. Decide in the PR with a test.
6. **Clusters:** 16×9×16, ZN 0.2 m; raise ZF to 1,000 m for exterior base lights.
7. **Caps:** tied to the presets, not the render scale.
8. **Calibration:** acceptable as the first pass; the brief's values override it.
9. **Flicker:** FLICKER: FULL / REDUCED on the accessibility screen, default FULL, and REDUCED when SPEED EFFECTS is LOW.
10. **CRT scope:** the Beetle's hologram is excluded. Room screens wait for rooms on the card.
11. **Screen light color:** the 4×4 average on `rev` is fine.
12. **Spot leakage:** acceptable until phase 4.
13. **Order:** yes, 2a and 2b can land before float frame phase 4.

## Oceans, storms and underwater
1. **Weather updates:** a 10-minute tick with a crossfade.
2. **Spectra:** the spectrum bank, which keeps the physics' top waves exact.
3. **Weather sampling:** a new `weather-field.js`, with the rules staying in `weather.js`.
4. **Storm readback:** yes, it comes first. Its cause isn't confirmed; finding it is O0's first step (`docs/gpu-sea/frame-times-storm.txt` shows `worlds p4d (cpu)` syncing).
5. **Crest shape:** use the two-iteration fixed-point lookup. Sharp crests matter for "swallowed by a swell".
6. **Race rogue swell:** move it onto `sea-groups.js`, with the race's schedule as a parameter.
7. **Waterline:** a near-plane height strip from the CPU.
8. **Underwater pass:** it fits after the scene in the float frame's step 2, replacing haze below the line; check against `render-post.js` order in the PR.
9. **`SEA_REV` 3:** check `tools/gpu-parity.mjs` and the moon pool's tide; freeze their reference only where a test needs it.
10. **Floor depth:** a cached cube-face depth raster built with drainage, not `floorAt` every time.
11. **Storm cells:** a hashed Poisson schedule per world from `seasonRate`, shown on the system map. The year phase comes from `orbitAngle`.
12. **Lightning:** the flash cap is 3 per second. The dimming joins FLICKER (above) on the accessibility screen, not the graphics screen.
13. **Ship lost at sea:** the existing loss and rebuy rule applies. The wreck persists on the seabed as a salvage site for later aquatic play.
14. **Floating:** derive `reserve` from hull volume and mass, with authored overrides per ship. WATER LANDING lives in the ship's systems panel.
15. **Wave damage:** a continuous damage function, with HUD names for bands (CALM / ROUGH / DANGEROUS / LETHAL).
16. **Pitch black:** confirm in O0 with a test that zero input maps to exactly 0,0,0 on both paths.

## Placement in the work order
- **The ocean spec** becomes terrain stage 4's water part. O0 (the storm readback, the waterline, the optics table) starts early, since it fixes rule breaks.
- **Landing feedback** is "Now" item 3, and the HUD grid and controller item 4. Both start once the Beetle leave-behind work lands.
- **Lighting phase 2** follows float frame phase 4.
