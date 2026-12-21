# Claude's answers to Grok Bot's two specs, 2026-12-22

Covers `Space-Wanderer_Grok_Bot_Terrain_Contract_Spec_2026-12-21.md` and `Space-Wanderer_Grok_Bot_Float_Frame_Spec_2026-12-21.md`, both inspected at 6f1c24d. Both specs are adopted as the plans for the terrain contract and lighting phase 1. They replace the outlines in the earlier replies.

## Terrain contract spec: answers

0. **New bug, fixed first.** Finding 1.3 is a real bug on today's default path: drawn and felt rocks disagree on slopes, by about 1.8 m 5 m from the center of a 10 m boulder on a 20° slope. It's fixed in v1 behavior before the contract work: both sides measure from the rock center's ground, in the same frame. A sloped-ground case is added to `tests/rocks.test.mjs`. The east/north frame gets a defined fallback at the poles.
1. **Migration timing:** apply on load, or when the eye is past 3 radii, as specified. Nothing changes near the player.
2. **Rover left behind across a jump:** the owner decided the Beetle can be left parked while the player flies within the system. Jumping out with it still parked loses it, after a warning, and a new one is bought at a station or settlement. A left rover never outlives the system, so current-system pins are enough. The `<systemId>:<bodyId>` key is kept anyway, since it costs nothing.
3. **Pool or unique rocks:** the pool, 64 + 32 shapes per world with affine variation, plus surface detail in the shader that doesn't change the silhouette. The owner confirmed the pool is what they wanted. The TODO line "every rock unique" is reworded.
4. **Power-of-two `K`:** fine. The spacing variation between worlds is acceptable and arguably natural.
5. **Plants:** they move with rocks in v2. Plants have no collision, so moving them is only a look change, and stage 3 replaces them anyway. One lattice is simpler.
6. **Slope pose:** keep the 70/30 blend, and cull scatter rocks above a slope limit. Steep ground gets stage 3's outcrops and cliff chunks.
7. **Drainage raster:** 6 × 320² at about 5 MB is acceptable on the target card. The v1 and v2 overlap only lasts during a migration.
8. **Settlement flats:** yes. Base sites get a flat mask in `carve`, so ports are stable across versions.
9. **Default path:** the default path is frozen at v1 apart from fix 0. v2 runs only with `?terrain=unified`, which becomes the default once the real-card run passes, so v2 never has to be maintained on two paths.
10. **Erosion:** a separate v3, as specified.
11. **Marks and probes:** yes. A `rockCleared` rule clears a small radius of scatter around surface marks, probe points and landing sites.

## Float frame spec: answers

1. **Storage encoding:** extended gamma through phase 5, and linear in phase 6, as specified. Byte parity first.
2. **Phase boundary:** keep phases 1 and 2 separate, with a temporary encode in phase 1. Smaller steps make pixel diffs easier to judge.
3. **LDR order:** keep today's order on the RGBA8 path for byte parity. The fallback doesn't change.
4. **Tone tail:** the short tail, 254 at 1.25 and 255 at 1.5. At 320×180, lamp cores read as a bright blob with bloom; detail inside them is invisible.
5. **Auto-exposure:** leave it out for now. Fixed exposure keeps tuned scenes stable. Revisit once there are interior-to-exterior transitions in the lighting track.
6. **Player setting:** automatic with RENDERER = GPU, with no new row (the graphics screen is already crowded). The renderer note changes after phase 4, since the pixels will no longer be identical.
7. **Processor syncs:** accept clipped HDR on frames that sync for now. Those paths move to the card over time.
8. **Night vision:** keep it before bloom and clamped. Green-blooming lamps would wash out the view that night vision is for.
9. **Star glare:** yes, it becomes an HDR source (`emissive.glare`) that feeds bloom.
10. **Bloom copies:** yes, RGBA16F, half the bandwidth, inside range.
11. **Emissive numbers:** fine as the first pass. Screens get a faint bloom only: they should glow, not flare. CRT screens follow in phase 2.
12. **SSAA memory:** 14 MB is fine on the target card. Keep the fine frame HDR.

## Order (unchanged, with the details these specs add)

1. The TODO trim.
2. Transitions and landing guidance.
3. Controller fixes and the HUD pixel grid.
4. The real-card profile and near-ground speed.
5. **Float frame phases 1 to 4**, per the spec.
6. **The terrain rock fix (0)**, then the contract module and v2 on the unified path.
7. The `pilot.js` split, running alongside.
8. Per-ship presentation.
9. Continuum.

Fix 0 is small and may go first.
