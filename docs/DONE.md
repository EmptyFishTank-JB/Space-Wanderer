# Done

Finished work moved out of `docs/TODO.md` on 2026-12-22 (review finding Grok Bot P2-4), grouped under the same section headings, with the text and history as it was written there. Nothing here is open: what was left of a partly finished item stays in `docs/TODO.md` with a line pointing to the entry here. Items tagged *(done, untested)* are built and waiting for the owner to try; once tried they lose the tag, or come back to TODO.md open with what's wrong. Retired items (the ship editor and the like) are kept as a record. New finished items are added at the end of their section; decisions are in `docs/DECISIONS.md`, the write-ups in the README and `docs/ideas.md`.

## Next up

- [x] **Water reflections at about a millisecond (the smoothness push)** *(2027-01-02 on SwiftShader, untested on the owner's RTX: `docs/engine/water-reflect-perf.md`, `docs/DECISIONS.md` 2027-01-02, `tests/water-reflect-cost.test.mjs`, `tools/water-reflect-shots.mjs --times --parts`)*: the owner's RTX run found the reflections costing 5 to 6 ms in the coast and lake views and LOW costing more than HIGH. The reflected view and the main view were making each other's ground records again every frame (the main view's ground doubled in the lake view); the view planned a seabed it clipped away, worked out the planetshine and the sky light again and made the ring rocks' pool again. Now its records are its own, open sea has no ground in it, it is drawn at half rate where nothing in it moves (reprojected in the resolve), not at all with no water on the picture or nothing to show, it borrows the main view's sky light, planetshine and far trees, and keeps its own memory of its models' levels of detail. The pictures are the same. The reflected view's processor time (SwiftShader, mean): 2.0 to 3.7 ms to 0.44 to 1.43 ms in the seven views; the ocean pack's views 1.4 to 4.7 ms to 0.26 to 1.17 ms. LOW over HIGH was the tool's order (seven cold frames a level): `--times` now warms each level.
- [x] **The exposure strip's WebGL error 1282 (the near ground and the frame's readback failing after the cut from the hangar)** *(2027-01-02, reproduced and fixed on SwiftShader, untested on the owner's RTX: `docs/engine/gl-probe.md`, `docs/DECISIONS.md` 2027-01-02, `tests/gl-probe.test.mjs`, `tools/grade-shots.mjs --probe`)*: the effects' and overlays' float samplers for the air's fog map were left on the near ground's integer grains when there was no air, so every one of their draws was refused and the ground, asking next, took the blame. Fixed with `bindAir`. A found error now drains the flags left with it, and the near ground is tried again after a wait instead of only after a reload. New: the GL probe (`?glprobe=1`).
- [x] **Water reflections of ships, stations and the shore** *(2027-01-02 on SwiftShader, untested on a real card and in play: `docs/water-reflect/README.md`, `docs/DECISIONS.md` 2027-01-02, `tests/water-reflect.test.mjs`, `tools/water-reflect-shots.mjs`)*: the owner's effects queue. The sea, a living world's lakes, Nyxar's lakes and Kelvaris's leads mirror the ships, the stations, the floating craft, the shore and its rocks and trees: a planar reflected view from the eye mirrored under the water (half the picture's size on HIGH, a quarter on LOW, the ground and the models only, clipped under the water), a screen-space march for far water and a high eye, one mipmapped texture the water reads once (the waves move it, their roughness blurs it, Fresnel stays the water's), lamps streaked at night. Setting WATER REFLECTIONS (OFF, LOW, HIGH; tied to the presets). Zero readbacks. Before and after: the Pill afloat on Damian 1020, a ship hovering, the ocean station by day and night, Tamsin's shore, sunset, Nyxar's lake.
- [x] **Color grading by place and mood, and auto exposure** *(2026-12-31 on SwiftShader, untested on a real card and in play: `docs/color-grade/README.md`, `docs/DECISIONS.md` 2026-12-31, `tests/color-grade.test.mjs`, `tools/grade-shots.mjs`)*: the owner's effects round. One grade pass on the card before the palette and the film look, its grades as data per context (deep space, inside the ice giant and Mavis 1102 by depth, a sunset, the night side, under water by depth, the interiors on foot by type, the jump, a combat alert) blended in layers and eased; COLOR GRADING OFF / SUBTLE / FULL. The float frame's eye now meters every pixel down a chain to 1 x 1 and adapts to the light with a key per place, so stepping from a dim hangar into sunlight dazzles and settles and the way back goes dark and opens slowly, while every settled view keeps the game's look; it also works under the walk's interiors and on byte frames; AUTO EXPOSURE OFF / ON. Zero readbacks.
- [x] **The card frame's architecture: fewer calls, smaller copies, no per-frame garbage, the same pixels** *(2026-12-31 on SwiftShader, untested on a real card: `docs/engine/gpu-frame-map.md`, `docs/DECISIONS.md` 2026-12-31, `tests/gpu-state-cache.test.mjs`, `tests/gpu-frame-boxes.test.mjs`, `tools/gpu-frame-audit.mjs`)*: the smoothness push (owner: "making the engine stronger and ultra efficient"). Every WebGL call of a card frame counted per pass in six scenes (deep space, station approach, low over a rocky world, the galaxy map, an ocean coast, inside Mavis 1102), the render targets and the card's memory mapped. A state cache on both contexts (calls that change nothing dropped; the active unit sent only when something depends on it; texture units let go held until a draw could see them), the frame's slot copy limited to where the slots differ, the sky's and the effects' streams without a new array a frame. Calls a frame 40 to 48% fewer in flight (25% on the galaxy map), texture binds 50 to 71% and `activeTexture` 68 to 77% fewer, the slot copies half in deep space; every picture byte-identical (off against on in one page, the noise floor beside).
- [x] **Sky lighting on ships, stations and models (image-based light from the game's own sky)** *(2026-12-31 on SwiftShader, untested on a real card and in play: `docs/skylight/README.md`, `docs/DECISIONS.md` 2026-12-31, `tests/skylight.test.mjs`, `tools/skylight-shots.mjs`)*
- [x] **Temporal anti-aliasing and temporal upscaling** *(2026-12-31 on SwiftShader, untested on a real card and in play: `docs/taa/README.md`, `docs/DECISIONS.md` 2026-12-31, `tests/taa.test.mjs`, `tools/taa-shots.mjs`)*: from "More effects" (owner, 2026-12-30). ANTI-ALIASING gains TAA (at 1X a still mode: the shimmer calmed, the pixels kept hard), RENDER SCALE gains 1.5X and 2X FROM 1X (4X and 6X FROM 2X and 3X with those scales). The jitter is a turn of the camera, so every pass takes part unchanged; motion from depth plus rigid spheres for ships, the cockpit, stations and the near worlds; YCoCg clip box, a hidden-last-frame test against the kept depth, Catmull-Rom history, sharpening after; zero readbacks. At 2X on SwiftShader TAA roughly halved the shimmer (plants 1.18 to 0.42, station 0.53 to 0.22) and came closest to a 4X reference in every shot measured.
- [x] **The job workers: the worlds and the catch-up off the main thread (the smoothness push, workers round)** *(2026-12-31 on SwiftShader, untested on a real card and in the desktop shell: `docs/engine/workers.md`, `docs/DECISIONS.md` 2026-12-31, `tests/jobs.test.mjs`)*.
  A pool of module workers (`src/jobs/`); a generated world's plates, faces, drainage, maps and fine map, the plain worlds' maps, a jump's destination's plates, and a returning player's
  catch-up made there, the same bytes as the main thread's; the game's page cross-origin isolated (Electron and the service worker). `tools/jobs-check.mjs`; `tools/startup-perf.mjs --away DAYS`.
- [x] **Lasers, trails and far ships in a giant's air** *(2027-01-02 on SwiftShader, untested on a real card and in play: `docs/air-occlusion/README.md`, `docs/DECISIONS.md` 2027-01-02, `tests/air-occlusion.test.mjs`, `tools/air-occlusion-shots.mjs`)*: the owner saw lasers and trails cut off in a straight line at the giant's limb, and far ships crisp over the cloud decks, in Mavis 1102's great storm. The card's effects were laid in before the air's pass, which fogged them by the depth behind them. They now go in after it, each dimmed by the air before it from a fog map drawn once a frame from the march (one small draw, no readback). The plumes' discs are no longer painted over by the air (the trails agent's note), and ships in gravitational cruise are seen through the air.
- [x] **Far ships in gravitational cruise drawn over a giant's cloud decks** *(2027-01-02 on SwiftShader, untested on a real card and in play: `docs/air-occlusion/README.md` "The far ships in gravitational cruise", `docs/DECISIONS.md` 2027-01-02, `tests/air-occlusion-gc.test.mjs`, `tools/air-occlusion-shots.mjs --high --only mavis-storm-15,mavis-storm-72,mavis-gap-15,mavis-gap-72`)*: deep in Mavis 1102's air, ships crossing the system far off in space showed through the clouds as a crisp head with a starburst. This is reproduced in four new scenes. On the card, the streaks, flashes and the star's glare were dimmed by one ray the processor marched (its own air, 4 to 6 times too clear in the storm). They now read the card's fog map at each pixel, and the map reaches 40,000 km, past a grazing ray's way through the air.
- [x] **Lamps shining through hulls, and the starbursts** *(2026-12-31 on SwiftShader, untested on a real card and in play: `docs/lamp-occlusion/README.md`, `docs/DECISIONS.md` 2026-12-31, `tests/lamp-occlusion.test.mjs`, `tools/lamp-occlusion-shots.mjs`)*: the owner saw the survey ship's green light glare through its hull from below, and on ULTRA the thrusters, the green light and the salvage canisters throwing starbursts. The green light was the fallback marker's beacon (the survey ship's halos were read from the marker's mesh, `modelMeshOf`): gone. Every halo is now tested against the frame's depth at its lamp's own point (a 3 x 3 tent, a smooth fade, the cockpit's frame included), and on the float frame the card's particle discs saturate at white instead of piling up past it, so the glare's blob and cross come only from really bright light. Zero readbacks, no new pass.
- [x] **The hull's creaks heard, the GC label, finding the storms in a giant** *(2026-12-31 on SwiftShader, untested on a real card and in play: `docs/storm-finder/README.md`, `docs/DECISIONS.md` 2026-12-31, `tests/hull-voice-pilot.test.mjs`, `tests/storm-finder.test.mjs`, `tests/gc-label.test.mjs`, `tools/hull-voice-levels.mjs`, `tools/storm-finder-shots.mjs`)*: from the owner's notes on the review list. The hull's sounds were 18 to 40 LU under the engines (the hook fired; every ship has a rating); now a creak sits about 4 LU under them at the cloud tops and level past the rating, a stick-slip creak and a swelling groan, heard aboard too, and the audio test page plays the real schedule at four depths and a dive. The altitude tape, the VISOR readout and the touch button say GC. The map's giants are drawn from the flight's own clouds at the game's clock (Mavis 1102's storm had drifted 115° from its paint and its great storm wasn't painted; the ice giant's paint has spots the weather has no storm for); each giant's storm and great storm is marked on the world view with its lightning rate, picked and targeted like a port, and read in flight like any target (a great storm's target is its eyewall).
- [x] **The giants' storms as lives** *(2027-01-02 on SwiftShader, untested on a real card and in play: `docs/storm-life/README.md`, `docs/DECISIONS.md` 2027-01-02, `tests/storm-life.test.mjs`, `tools/storm-life-strip.mjs`)*: storms form where the band shear, the convection and the internal heat let them, are born as convective outbreaks (lightning hotspots), grow, drift, merge, fade back into the band and die, a twelfth of real lifetimes; Saturn's great white storm each game year; Neptune's Great Dark Spot comes and goes; Mavis 1102 keeps its painting with storms coming and going; the same storms at any moment on the card, the map, the air, the lightning and the storm finder (targets named by kind, with their age).
- [x] **The giants' storms as real storms** *(2026-12-31 on SwiftShader, untested on a real card and in play: `docs/giant-storms/README.md`, `docs/DECISIONS.md` 2026-12-31, `tests/giant-storm.test.mjs`, `tools/giant-storms-shots.mjs`)*: from the owner's note on Mavis 1102's map (the great storm "shows as a spiral... like a swirl that was just overlaid"). On the card and on the system map a giant's storm is now an oval the bands flow round (read at the far-field streamline), colored by its kind from its own band (Mavis's and a generated giant's great storm a red oval with a darker rim and a pale collar, a gas giant's storm a white oval or a folded cyclone, an ice giant's a dark spot with white companions), with a turbulent wake on its strongest-sheared flank, convective puffs and faint turning flow inside, lit as the bands and faded by the pixel's footprint. The processor's picture keeps its own. The giant cloud map, which the air reads from inside, compiles again (it hadn't since the ripple fix: the air had been marched without it).
- [x] **The system map's selector locked at the middle; target ahead from the reticle** *(2026-12-31 on SwiftShader, untested on a real card and in play: `docs/hud/map-select/README.md`, `docs/DECISIONS.md` 2026-12-31, `tests/mapsight.test.mjs`, `tests/aimpick.test.mjs`, `tools/map-select-shots.mjs`)*: the owner's "lock the round morphing selector to the center of the screen like how it behaves on the galaxy map" (the chart, the orrery, the 3D orrery and a world's view) and "the targeting doesn't follow the dot" (target ahead picked round the chase camera's middle, 30 px under the reticle on the survey ship).
- [x] **Smoother at and near the worlds' surfaces (the smoothness push, surface round)** *(2026-12-30 on SwiftShader, untested on a real card: `docs/engine/surface-perf.md`, `docs/DECISIONS.md` 2026-12-30, `tests/surface-perf.test.mjs`, `tools/surface-perf.mjs`)*: a measuring tool for ten surface views (orbit, a forest, Mars, the Moon, the Beetle, the descent from 100 km to 100 m, Damian 1020's coast and Blackwater, Port Merrow from the air and on foot) with frame statistics, world preparation time, parts, GL calls and profiles; the processor's frame cut where every view's profile pointed (the texture's key, the close detail's cells, the near plants' records, the far trees from orbit, the flora's and the city's per-draw attribute calls, the ground's tables), the same picture. Damian's blocky clouds traced to Blackwater's towers (left to the sea's rework).
- [x] **The ripples on the giants in gravity cruise** *(2026-12-30 on SwiftShader, untested on a real card and in play: `docs/ripples/README.md`, `docs/DECISIONS.md` 2026-12-30, `tests/giant-lod.test.mjs`, `tools/ripple-sweep.mjs`)*: the owner saw ripples on the ice giant Gauss 2724 f's cloud tops as the distance changed in gravity cruise. They were rings round the point under the eye from the giants' card shader: the fine amplitude noise under the streaks was sampled at a size tied to each pixel's km (`la1 = max(250 kh, 30 px)`), so its lattice stretched in rings that slid with the distance. Now a continuous level of detail with octaves fixed on the world, and the streaks filtered over each pixel's footprint. The change the motion does not explain fell by about a third from 300 to 10,000 km over the ice giant (0.95 to 0.61 levels at 1,000-3,000 km), 10-20% over Mavis 1102, about half over a generated giant (1.73 to 0.85 at 1,000-3,000 km); the rocky world, the water world and Tamsin unchanged (other shaders, no rings in their pictures). Card only; the processor keeps its picture. The RTX run and the owner's look in play are in TODO, Waiting.
- [x] **The flight's models on the card wherever the processor still drew them** *(2026-12-31 on SwiftShader, untested on a real card: `docs/engine/models-card.md`, `docs/DECISIONS.md` 2026-12-31, `tests/models-card.test.mjs`, `tools/models-card.mjs`)*: the smoothness push (owner). Traffic, ships in cruise, a fight's ships, wrecks and canisters, the stations, the hangar's ships and the rocks were the card's already (the far ships' points of light too); what the processor still rasterized was every model next to a black hole whose lens bent one of them (2,691 triangles a frame to 0, the frame's JS median -30% there) and every model again where the card had none on the picture (orbit with the ship behind the eye: `model()` 0.53 to 0.08 ms a frame). The same pictures elsewhere (old against new in one page, clock pinned: 0 to 44 pixels at most 1 level), 0 readbacks.
- [x] **Frame pacing in and around the giants** *(2026-12-30 on SwiftShader, measured on the owner's RTX by the coordinator: `docs/engine/giant-perf.md`, `tests/giant-perf.test.mjs`, `tools/giant-perf.mjs`)*: 32 views, zero frames over 16.7 ms before and after on the RTX, medians 3.1 to 6.0 ms. The flashes' growth in a worker, replayed exactly (`flashStep` about 0.1 ms a frame, was 2 to 4); `boltGrow` 1.4x faster to the bit; the 3D lightning's and the wisps' programs on the loading screen (the first strike's 6.5 ms on the RTX); the tool's parts for the frame's end and its wait (the old "post" and "other" were the wait for the card); the manifest fetched from the app's root (no 404 on dev pages).

- [x] **A faster launch** *(2026-12-30 on SwiftShader, untested on a real card and in play: `docs/engine/startup-perf.md`, `docs/DECISIONS.md` 2026-12-30, `tests/startup-perf.test.mjs`, `tools/startup-perf.mjs`)*: the owner asked for the game to run smoother. The launch's main-thread CPU to the menu is about half what it was in Chrome (1,030 to 560 ms) and in the desktop shell from its third start (1,840 to 865 ms; 1,840 to 1,340 on the first two): the galaxy's map baked in a worker, the flight's sky made in idle time, the loading station's sky not made at all, the race tracks and the world prep under the menu in idle moments, the accretion pattern on first use; the shell serves files about twice as fast and keeps V8's code cache; the web's service worker waits until the game is up. `node tools/startup-perf.mjs [--realgpu] [--electron] --trace` measures each phase.
- [x] **Frame time on foot, round 2** *(2026-12-31 on SwiftShader, untested on a real card and in play: `docs/engine/walk-perf.md` "Round 2", `docs/DECISIONS.md` 2026-12-31, `tests/walk-card2.test.mjs`, `tools/walk-perf.mjs` duct and arrive)*: a fight on the card (its flashes as primitives the card draws after the interior's triangles against their depth, exactly what the processor plotted; the gun's rectangles over the end), the ductwork on the card, faces in one plane tie as tri()'s, the people's figures kept by what they draw, the concourse made ahead while docked. SwiftShader, JS a frame against round 1: a fight 9.5 → 3.7 ms (p99 14.3 → 6.4), the ductwork 8.8 → 3.1 to 3.9 ms; the step down the gangway 20 to 32 → 12.5 ms; zero readbacks; the fight's still within 7,321 pixels (5,227 bytes over 4 levels; the rest where the processor's own picture z-fights), the duct's 132.
- [x] **Frame time on foot** *(2026-12-30 on SwiftShader, untested on a real card and in play: `docs/engine/walk-perf.md`, `docs/DECISIONS.md` 2026-12-30, `tests/walk-card.test.mjs`, `tools/walk-perf.mjs`)*: the smoothness push on foot. With no glass in view the card draws the interior and ends the picture itself (bloom, FXAA, sharpening, the trail, the palette), and ends a picture the processor drew (a fight, the ductwork); the card's interior pass now picks tri()'s texels down a long hall (planes in doubles, depth as 1/z) and keeps a live back wall's atlas slot. SwiftShader, JS a frame: a survey-ship room 9.3 → 1.8 ms, the concourse 11.8 → 3.7 ms (frames over 16.7 ms 35 → 4 of ~280), a fight 9.1 → 5.3 ms; zero readbacks; the concourse's still within 416 pixels of the old (336 by one level).
- [x] **The main thread's garbage, round 2** *(2026-12-30 on SwiftShader, untested on a real card: `docs/engine/cpu-frame2.md`, `docs/DECISIONS.md` 2026-12-30, `tests/cpu-frame2.test.mjs`, `tools/cpu-frame.mjs`)*: round 1's leftovers. The galaxy map's "260 to 720 MB/s" was mostly the bubbles' worker in the trace (the tool now reads the page's main thread alone: 162 MB/s, 32 minor collections in 6 s before); its sites found with an exact heap counter and cut (`Math.hypot`'s array and box, `for...of` over 12,000 stars in unoptimized once-a-frame functions, the drawn list, the emblems' throwaway arrays): its garbage a frame down 45%. The worlds' maps' garbage down 65 to 80% and their builds 1.3 to 2.4 times faster (the noise's boxed hashes, `sampleFace`'s closures, the colors' arrays), the same bytes by md5; the foam's quantile by selection instead of a sort (the same number); `pl` fast (a `pl.x` read 10 ns to 1.3 ns in Node). Main-thread garbage a frame down 25 to 80% in every scene measured. Rejected: the shield hologram as ImageData (not the same pixels).
- [x] **The main thread's JavaScript per frame in ordinary play** *(2026-12-30 on SwiftShader, untested on a real card: `docs/engine/cpu-frame.md`, `docs/DECISIONS.md` 2026-12-30, `tests/cpu-frame.test.mjs`, `tools/cpu-frame.mjs`)*: the smoothness push (owner). The median JS a frame down 31 to 49% in flight and on the maps (the galaxy map's star records and the flats with fast properties; the card's canvas no longer resized four times a frame; `noise3` without a closure a call; the posed polygons' stream, the ship's hologram list, the hull's triangles, the lamps' points and the HUD grid's transform without garbage a frame); the collector's long pauses were the measuring tool's own.
- [x] **Fence posts inside a giant's air** *(2026-12-30 on SwiftShader, untested on a real card and in play: `docs/air-ticks/README.md`, `docs/DECISIONS.md` 2026-12-30, `tests/air-ticks.test.mjs`, `tools/air-ticks-shots.mjs`)*: the owner asked for the gravity cruise fence posts inside the gas giants, reading meters and kilometers. They stream past either side, every 100 m, 1 km, 10 km or 100 km depending on speed, crossfading. Every fifth is labeled with the distance flown through the air (in the giant's turning frame, less the wind). A height ladder on the right marks the altitude over the 1-bar level every 500 m, 2.5 km or 10 km depending on vertical speed, with the ammonia, NH4SH and water decks' tops and bases as named lines. They can be switched to posts only or off in the ship's FUNCTIONS panel.
- [x] **The oceans, reworked toward Codex's** *(2026-12-30 on SwiftShader, untested on a real card and in play: `docs/oceans/rework/README.md`, `docs/DECISIONS.md` 2026-12-30, `tests/sea-look.test.mjs`, `tests/underwater-rework.test.mjs`, `tools/ocean-pack-shots.mjs rework`; was on hold)*. Today's sea reads as a blur of moving blue
      haze: the water can hardly be seen. Codex's ocean (`proposals/damian-helm/` and `proposals/ocean-world/`; the fly-over page `dev/ocean-preview/` is retired)
      is the look to start from: the sea plainly visible, its wave textures there across a wide
      stretch of it, and looking like it belongs to the game. Bring its textures and wave trains into the sea we have,
      with far less haze, and keep from ours the waves glowing where the star or a moon shines through their crests (as
      in Sea of Thieves). Your notes on the preview first, then the work. Still open from Damian's sea as built: the
      frame time near the surface (on a real card: SwiftShader only so far) and the cumulus (a 3D one); the Blackwater storm is the card's (stage 3b, job 3).
- [x] **A .glb loader for big Blender exports (the engine side of Sagan Spire's handover)** *(2026-12-29 on SwiftShader, untested on a real card, in play and with a real Blender export: `docs/engine/glb-loader.md`, `docs/DECISIONS.md` 2026-12-29, `tests/glb-*.test.mjs`, `tools/glb-shots.mjs`)*: our own glTF 2.0 binary reader (quantized and meshopt-compressed files, instancing, materials, markers, `col_*`), parsed and baked in a worker, drawn by the card's models pass with the same lighting as every ship (84 bytes a triangle), the exterior's levels crossfaded by size with no pop, the interior's zones streamed round the eye through doorway portals under a memory budget, walking on the zones' floors; uploads budgeted per frame, nothing read back. Test content from `tools/glb-export.mjs` (the drum station, a ship, a synthetic spire of about 3 million triangles drawn and 5,000 instances); the spire's hook (`AERO_KINDS.spire.glb`) is null until the export arrives.
- [x] **Your own system picked on the galaxy map** *(2026-12-29 on SwiftShader, untested in play and on a real card: `docs/DECISIONS.md` 2026-12-29, `tests/galmap-pick-here.test.mjs`)*: the owner couldn't select the system they were in. It was never among the map's stars (`galaxy-map.js` skipped it), so the sight, the mouse, the keys and the search had nothing to pick. Now it is picked like any other: the pad's A on the sight over your stem, a click on its dot or its stem foot, the down arrow from where you are, the search by its name; the side panel shows its facts ("You are here"), 2 opens its system map, B bookmarks it, a second tap lets it go, and a hold plots nothing ("You are here: no route to plot"). It is drawn as before (your own stem, foot, cross and name), not again as a star. Checked in the real game page (Playwright, SwiftShader): every way failed on main and works now.
- [x] **The galaxy map's bubble view removed; the haze kept** *(2026-12-29 on SwiftShader: `docs/DECISIONS.md` 2026-12-29)*: the owner's call. The BUBBLES territory (the glass spheres), its picker, the BUBBLE JOIN and BUBBLE SMOOTHING rows, `?territory=bubbles`, the loading screen's bubbles step and the glass modules, tools and pages are gone; the haze, the filled pockets and POCKET FILL are untouched. FACTION BUBBLES is FACTION TERRITORY (same saved key); a record kept with the bubbles draws the haze. The benchmark's map-*-haze copies are folded into map-sol, map-thal and map-route (all haze now). Tests of the glass alone retired; tests that also cover what stays edited line by line.
- [x] **The giant air's realism re-tune** *(2026-12-29 on SwiftShader, untested on a real card and in play: `docs/giant-scale/retune/README.md`, `tests/giant-retune.test.mjs`)*: the owner saw it very dark between the decks and in the rings' shadow, blocky edges from the coarse ray grid even on the RTX, and a hard glare band at the horizon. Now the light under the decks is the clouds' two-stream transmission by their optical depth (0.31 of the star's between Mavis's decks, against a stand-in quarter), the photochemical haze stays over the tops, the rings' shadow is softened by the star's disc and the light's sideways reach and filled by the ring's own diffuse light, the over pass's upsample follows edges (stairs a ray wide become one-pixel steps), and the glare rolls off instead of clipping, with the haze behind a half-hidden veil now lit. Lightning in the cloud now lights the whole bank (the lampshade: unclamped, diffused through the deck, by day too). The palettes are untouched. The real-card check is in TODO, Waiting.
- [x] **Lightning on Mavis 1102: superbolts, sprites and elves** *(2026-12-29 on SwiftShader, untested on a real card and in play: `docs/lightning/README.md` "Superbolts, sprites and elves", RESEARCH.md sections 5-6, `src/flight/tle3d.js`, `tests/lightning-tle.test.mjs`, `node tools/lightning-shots.mjs --only super|tle|tlestrip`)*: the two realistic gas-giant phenomena the 3D lightning lacked. A superbolt is a rare roll of its own (strong storms, polar weighting, at most 8 % of the deep flashes) in the water deck, with several strokes, a long continuing current, the deck lit from below over tens of km and a long, deep thunder roll when you are near. Sprites (pink tops, blue-violet tendrils, 240-345 km up) and elves (rings 325-345 km up) are set off by superbolts and the strongest deep flashes, held a few frames for 60 fps, faint, at night, drawn by the flash pass with zero readbacks. Deep flashes and superbolts are now rolled at any height in the air, out toward the horizon when you're high.
- [x] **A gas giant's air at its true scale** *(2026-12-28 on SwiftShader, untested on a real card and in play: `docs/giant-scale/README.md`, `tests/giant-scale.test.mjs`, `tools/giant-stages-shots.mjs` (new views, `--noscale`, `--noringshadow`))*: the owner saw the lower deck read like rocky ground a few km off, the rings as straight see-through streaks crossing the clouds, and the decks stacked like Earth's. Now there is a physical aerial perspective on the card (H2/He Rayleigh under a photochemical haze, by the giant's scale height: a few hundred km of sight, a flat washed horizon, far detail fading into bands); the rings are dimmed and reddened through the air, opaque by their slant, an arch set by latitude and height, and cast their shadow on the decks, the air and hulls; and the decks are spaced by pressure (layout 2: ammonia at 0.8 bar tops, NH4SH at 2.7, water at 5.7, 28 and 31 km apart). The main deck and everything hung off it (aerostats, cloud tracks, fauna by pressure) stay put. The real-card check is in TODO, Waiting.
- [x] **The rover's HUD as a flat screen display** *(2026-12-28 on SwiftShader, untested on a real card: `docs/rover-hud/README.md`, `tests/rover-hud.test.mjs`, `tools/rover-hud-shots.mjs`)*: the owner found the Beetle's hologram HUD in the way of the whole view. The cockpit view's HUD is now drawn flat at the screen's edges and corners in the ship HUD's look (`CAB HUD: SCREEN`, the default), with everything the hologram showed: speed, power, hull, the wave scanner, the wheels, the map with the ship's distance and bearing, the compass tape and the waypoint, attitude and the tip warning, fuel and the flags, comms and prompts. The middle is clear but for a small reticle and the world's own marks. The aft camera is a small monitor at the right edge of the cab. The hologram is parked behind `?cabhud=hologram` (TODO, "Rover hologram HUD: parked").
- [x] **The Milky Way on the galaxy map looked like a shell** *(2026-12-28 on SwiftShader, untested on a real card: `docs/galmap-mw/README.md`, `tests/mw2-galaxy.test.mjs`, `tools/galmap-mw-shots.mjs`)*: the arms were all on one side of the core, a nautilus round a big round bulge, and the middle zooms were empty past the camera set. Now: map version 2, a barred spiral with four arms wound all round (new careers, and old ones whose stars are all within ~7,000 ly of Sol, where the two versions share every star), and field stars made on the card between the drawn systems and the glow. 0 readbacks, 0 uploads a frame.
- [x] **The page crashes across worlds** *(2026-12-28 on SwiftShader, untested on a real card: `docs/crash-memory/README.md`, `tests/resource-life.test.mjs`, `tests/world-leave.test.mjs`, `tests/fauna-kept.test.mjs`, `tests/flora-pool-cap.test.mjs`, `tests/page-crash.test.mjs`, `tools/world-soak.mjs`; the real-card check is in TODO.md, Waiting)*: `flora-v4-shots.mjs --realgpu` lost its page at the ninth scene on the owner's RTX, and the owner saw crashes flying between worlds. The soak (one page, five systems, three rounds) showed the GL side level (about 527 MB, the same objects reused) and the JS heap climbing (272 to over 600 MB, the page lost at the fourteenth visit). Found and fixed: the tools' own handle on the first scene; the worlds of a system left keeping their rivers, craters and heights on bodies still held by "last world" holders (the ground weather, the weather's near tile, the ground's grids, the plants, the shore) and in the terrain drawer's river lists; every living world's animal models kept for the session; the world preparation's unfinished jobs and fine maps of systems left; the plant pools of every alien world. A switch hook lets holders go (`resource-life.js`), caches report their size, and the desktop build loads the game again when its page's process dies. After: the heap levels off by the second round (the forest 268, 381, 382 MB), all sixteen visits and 100 held frames taken, the GL side unchanged.
- [x] **The near-coast sea's blur** *(2026-12-28 on SwiftShader, untested on a real card: `docs/coast-blur/README.md`, `tests/coast-blur.test.mjs`, `tools/coast-blur-shots.mjs`)*: the owner saw shallow coastal water as a blurry mess at most angles and heights, snapping clear at a few. The cause: the near sea's floor was one flat sheet from about 1 km up, while the far sea showed map texture, so the floor switched as the camera moved the boundary between them. The depth of field and the low-res depth maps were tested and ruled out. Fixed with the floor's own patches at the pixel's size, shared by the near and far seas and faded smoothly to their mean, and with shallow water shaded per pixel. Breakers on beach shelves were added but not yet seen in a shot (part 2 is in TODO.md).
- [x] **The deep-giant frame, second round** *(2026-12-29 on SwiftShader, untested on a real card: `docs/deep-giant-perf/README.md` (the second round), `tests/deep-perf2.test.mjs`, `tools/hud-text-runs-check.mjs`)*: bisected against 588abe5a, e254fbda and 51bc6814: the processor did not regress; the card's growth SwiftShader can see is small (the re-tune's over pass +20%, its march a few per cent). The profile's "waiting on the card" missed the page's OffscreenCanvas `drawImage`, where the frame waits (on the RTX the 4 to 8 ms of `post` processor time is most likely that wait); now counted, and the air's and the picture's passes are parts of their own (their card ms on a real card), with 2D ops and lightning per leg and a SwiftShader card split (`--finish`). The HUD's text and rings are drawn from pictures where that is the same pixels (fills a frame 2,532 → 713; HUD 2.4 → 1.9 ms; byte for byte in Chromium); the air's stretches go up only as far as used (no 128 KB a frame); the over pass's edge guides are worked out once a ray. Pictures within 1 level of 255.
- [x] **The deep-giant frame time, and a quiet sky grid inside a giant** *(2026-12-28 on SwiftShader, untested on a real card: `docs/deep-giant-perf/README.md`, `tests/hud-runs.test.mjs`, `tests/deep-giant-perf.test.mjs`, `tools/redline-profile.mjs`)*: `tools/redline-run.mjs --profile` cuts the deep-air frame into the renderer's parts (processor ms, and card ms by timer queries on a real card) and the game's own functions (self ms and calls a frame), with the grid off and on, held and live. On SwiftShader the game's own work was 8 to 12.7 ms a frame, mostly the HUD (one fill for every lit pixel) and, with the grid on, the sky grid. Now: the HUD's lines, glyphs and ellipse rows go as runs where rectangles snap (same pixels; HUD 7.0 → 4.8 ms, before the ellipses), the card air's setup takes its wind with its shear (219 → 2 `sampleAir` a frame), and the escape margin climbs the air's column with a light copy of the craft (the same margins). The game's own sum is 4.7 to 8.2 ms; no readbacks. With the grid on, inside a giant's air the dome is quiet (fewer, shorter, fainter lines, clear of the HUD's panels); off by default stays.
- [x] **The Redline Burn reworked: lit at will in a giant's air, controls named apart, a labeled panel** *(2026-12-29 on SwiftShader, untested in play and on a real card: `docs/redline/README.md` "Lit at will", `tests/redline-atwill.test.mjs`, `tools/redline-run.mjs --only atwill,climb`, shots in `docs/redline/shots/` with the old HUD in `shots/before/`)*: the owner's three points. (1) It lights anywhere in a gas giant's air (refused out of it with one line), a fast climb for its fuel and heat; in the danger zone it stays the rescue the autopilot cuts once clear, higher up the pilot cuts it. Over 20 s it climbs 1.3 to 2.2 times as fast as the boost from 66 km under the 1-bar level to 40 km over it (1.07 at the water deck, the zone's edge, where it is the rescue); from 30 km under to 55 km over: the throttle 330 s, the boost 202 s, the burn 152 s (game seconds, the survey ship). The boost is held off while it burns; calm air allows more off the vector before a tumble. (2) The B-held wheel had cut both labels to REDLINE BURN (one with an O read as a 0): REDLINE BURN and REDLINE VENT now, on the wheel, the Controls screen, the help and every prompt with its full binding; same ids and combos, so saved bindings stay; a one-time explainer the first time it's lit. (3) The bare vertical meter is a labeled panel: HEAT with the damage line, DAMAGE IN, CLIMB, ESCAPE (CLEAR, COSTLY, WON'T MAKE IT), the burn or COOLDOWN; OPTIONAL in calm colors out of danger.
- [x] **The Redline Burn, in a gas giant's depths** *(2026-12-28 on SwiftShader, untested in play and on a real card: `docs/redline/README.md`, `tests/redline.test.mjs`, `tests/redline-hud.test.mjs`, `tests/redline-ice.test.mjs`, `tools/redline-run.mjs`; what's left is in TODO.md under the owner's entry)*: the owner's spec of 2026-12-22 and its six refinements. Deep in a giant the main drive's thrust falls with the air's pressure; where it can't hold the ship's weight flight assist loses its grip and the ship sinks (nothing changes where the drive holds: over 99% of its grip at the cloud tops). In that danger zone, and only there, R (pad B+Y) lights the burn: k times the drive's thrust down the nose (2.4 for the heavy survey ship to 3.0 for the Linnet), fuel 8 to 15 times the main drive's rated draw, heat to the damage line in the ship's duration (22 to 34 s), then named parts damaged (THRUSTER 2 OVERHEATING, ...), faster the longer it's held, and a cooldown. The escape margin (green, amber, red, with the seconds or why not) is a clean burn simulated from the same physics, no dice; the escape vector is a cue on the HUD. The autopilot holds the vector up to its authority; the air's turbulence (one adapter, `src/flight/redline-air.js`, reading the giant's gusts, `giant-gusts.js gustAt`), Mavis 1102's storm, a damaged thruster's pull or a guidance failure overwhelm it, and the pilot steers against it; neglected, the ship tumbles (recoverable: cut, counter-steer, the autopilot catches it), and only a tumble under the burn with high heat tears it apart. SHIFT+R (B+X) vents: the burn cut, heat dumped, the thrusters out for 3 s, a cost to the coils and hull. Also the pressure's slow work below the hull's rating: fatigue and the seals' wear and leak. The strain's sound and one-shots (on the AUDIO TEST page), directional rumble, a red edge glow and (the card's) a red plume. Saves stay valid (plain data on the ship; an old ship gets it when wanted). It works in the ice giant too, where the zone begins at the hull's rating (its pull is a quarter of Mavis 1102's). Scripted run in Mavis 1102: the margin said green, 13 s, and the burn flown took 14 s (gusts from `giant-gusts.js` since the merge of main 4e79df4b).
- [x] **The gas giant air's cost** *(2026-12-27 on SwiftShader, untested on a real card: `docs/gpu-giantair-cost/README.md`, `tests/gpu-giantair-cost.test.mjs`, `tools/giant-air-cost.mjs`; the real-card check is in TODO.md, Waiting)*: from the 2026-12-24 RTX run (the air 11 to 16 ms inside it, the same with fewer rays and the new features off: overhead). The records drawn straight into two sets of arrays (even and odd layers) instead of 147 copies a frame; every texture of the rays on its own unit and the march two programs of one source, four calls a layer instead of 21; 41 layers when no grid point has a storm tower (the last eight were drawn for no ray); ended rays copy their state once, then discard, the passes after searching a ray's records only up to its end layer; each ray's settings worked out once a frame (`RAYSET_FS`) instead of blended at every step; the noise one filtered fetch of a 3D table instead of eight reads (`AIR_NT8` keeps the old way for an A/B on a card). SwiftShader, twelve views turn about with main: the march 141 to 112 ms, the frame 180 to 150 ms; every picture within 4 levels (mean under 0.1), no pixel over 8; 0 syncs, 0 readbacks.
- [x] **The planet generator (terrain version 4): the deserts' stripes and the rivers from orbit** *(fixed 2026-12-26 on SwiftShader after the owner's card run, untested on the card: `docs/terrain/planet/README.md` "Fixed", `tests/planet-rivers-dunes.test.mjs`)*: the sand's (and snow's) ruled material tile no longer blown up into stripes on version 4's ground; version 4's transverse dune fields wander in spacing and break per crest; a map made while the drainage was building now waits for it (the rivers were lost to that race, not dried out); the climate's slices cut finer (same numbers).
- [x] **Unified terrain, stage 4: weather on the ground, the first four of its list** *(built 2026-12-26 on SwiftShader, untested on a real card: README "The weather on the ground", `docs/terrain/weather/`, `tests/ground-weather.test.mjs`, `tools/wx-ground-shots.mjs`)*: from the clouds' own weather field (a JS twin of the card's column, checked against the card's own read) and the temperature: rain and snow round the camera with wind-driven sheets; drops and runners on the Beetle's windshield and a cockpit's glass; the wet ground while it rains, drying after, puddles with the rain's ripples; fresh snow building on the ground, on terrain versions 1 to 4. Worlds without a water cycle get none, Titan and Nyxar methane. Clear dry pictures unchanged to the byte; zero readbacks. The rest of the item (rivers as water, storm seas, splashes, lightning) stays in `docs/TODO.md`.
- **From Grok's and Codex's reviews (2026-12-22), in order** (details in `claude_review/Space-Wanderer_Claude_Reply_to_Grok_and_Codex_2026-12-22.md`):
  1. transition banners, an always-on mode indicator and a glide "steer to mark" cue;
  2. the CAB HUD row, 1x scanlines, a flight HUD readability audit and controller glyphs;
  3. a real-card drive-out profile, then the sky as a card pass, record reuse and cloud-shade caching;
  4. an RGBA16F frame, then clustered lights, then shadows;
  5. `docs/terrain/contract.md` before stages 3 and 4;
  6. per-ship presentation metadata;
  7. Continuum's state contract.
- **Lighting track (owner, 2026-12-22): in-game lighting like the Blender renders of the Beetle (cab by day and night, the cabin, the cargo ramp at night), then better.** Steps in order; each is card-only (the processor's path stays as it is):
  - [x] **1. Filmic tone mapping before the palette and dither** *(done, untested by the owner: `tests/tone-mapping.test.mjs`, `docs/lighting/README.md`)*: a TONE MAPPING setting (off / filmic, filmic by default, in every preset), one pass of the GPU frame (`FS.tone` in `src/render/gpu/compose-gl.js`, the numbers in `src/render/tone.js`). The frame is RGBA8 today, so the curve can only roll off what is already near white and take bright colors toward white; the shadows and middle are left as drawn. **Open:** a float (RGBA16F) frame, so lights brighter than 1 reach the curve (needed by step 3).
  - [x] **2. Baked lighting for the Trailglass Beetle** *(done, untested by the owner: `tests/beetle-bake.test.mjs`)*: `tools/blender/bake_beetle_light.py` bakes ambient occlusion, the lamps' "lights on" bounce and a daylight sky bounce with Cycles, per corner, for the model's four levels; `tools/beetle-bake.mjs` packs it into `src/vehicles/data/trailglass-beetle-bake.js`; the card multiplies the occlusion in and adds the bounce by the lamp switches and daylight. A BAKED LIGHTING setting turns it off. **Open:** the posed doors and steps and the rolling wheels carry no bake while they are away from rest (or, for a wheel, a static one); big flat panels only have a ramp between their corners (a lightmap would give a pool of light: the second UV set asked of the Blender session in `docs/briefs/lighting-blender.md`).
- **Rover driving runs at about 30 fps on the owner's RTX** (the open part is in docs/TODO.md):
  - **Done 2026-12-27 (`docs/perf/drive-profile/README.md`, `tests/drive-profile.test.mjs`; the TODO's "Now" item 5's first steps):** the drive-out profile tool, `tools/drive-profile.mjs` (the Beetle put out by the game's lift on Earth and driven by the keys over varied ground, chase and cab legs, default ground and terrain version 3, each frame's processor time and card time by part: `src/bench/section-timer.js`, timer queries end to end, nothing read back; `--profile` ranks a V8 profile by the same parts; `--realgpu`). The cuts it led to, the picture the same: the volume's cloud shade from a lattice of the cloud field kept between frames (`gpu-clouds.js CloudShadeCache`, within a level of the direct sums), a near ring's frame records kept for the triangles whose tile and facing are unchanged, the near rings' grids and tables made ahead of the eye by its speed a slice a frame (`render-post.js groundAhead`), the grids asked twice a frame made once and their pinned rims kept, the near grass's keys as numbers, a rock's shape key kept. *(done on SwiftShader, untested on the owner's card: `node tools/drive-profile.mjs --realgpu --profile drive-prof --json drive.json`.)*
  - **Done 2026-12-21 (perf job, `docs/perf/rover-drive/README.md`, `tests/rover-drive-perf.test.mjs`):** drive-out profiled with `tools/golden-run.mjs --step drive-out --profile`; the Beetle's moving parts posed by the card, far water's waves worked out less often, the aft camera adaptive, the close-detail cells kept, the sky cheaper and cached, the ground's records held for a still eye, the Beetle made ready ahead of its deploy (`src/flight/beetle-warm.js`), the music's room made quickly. *(done, untested on the owner's card: rerun `node tools/golden-run.mjs --realgpu --renderer gpu --step drive-out --profile out.cpuprofile`, then `node tools/profile-summary.mjs out.cpuprofile --frame-only --game`.)*
- [x] **Rename the drives (owner, 2026-12-21), to set the game further apart from Elite.** *(done, tested: `tests/rename-drives.test.mjs`)*
  - Supercruise becomes the **gravity drive**, and the travel itself is **gravitational cruise**. The frame shift drive (FSD) becomes the **warp drive**, with the warp core as its module. Hyperjump, jump and jump range stay. HUD lines: "Gravity Drive Engaged" and "Disengage Gravity Drives". See `docs/DECISIONS.md`.
  - This touches code identifiers, the HUD, binds, the docs and the README. About 280 "supercruise" and 90 "FSD" mentions.
  - The flight mode string `'supercruise'` is in saves, so it needs a save migration: keep reading the old value and write the new one, with a test.
  - Elite bind-file import keeps mapping Elite's own action names to our new ones.
- **Unified terrain, stage 2: Blender materials (owner, 2026-12-21).** Seamless material swatches baked in Blender: albedo, normal, height and roughness, about 512–1024 px. Regolith, rock, basalt, cooled and glowing lava, grass, dry grass, soot, dirt, sand, mud, snow, ice. All go in one texture array. The terrain shader blends them by slope, altitude, latitude, biome and moisture, with height-based blending, triplanar mapping on cliffs, and anti-tiling (two or three scales, random offset and rotation, under the planet's large-scale color).
  - *Generated, not stored (owner, 2026-12-21):* the materials are built procedurally in Blender (noise, Voronoi, wave, color ramps, mixes, bump), and `tools/blender/mat2glsl` converts each material's node tree to GLSL. The game bakes them into the texture array on the graphics card at load, a few milliseconds, then caches them. To update a material, edit it in Blender and rerun the converter. Converted nodes are checked against Blender's own bake (pixel difference within tolerance). Materials that need painted or photo input stay as compressed images (KTX2, 512²). Defaults: 512², compressed format, materials shared and tinted per world.
(Entry kept as written. The same entry was listed twice in TODO.md, once open and once done; the open copy follows it here, and both are merged into one "what is left" item in TODO.md.)
- [x] **Unified planet terrain, stage 2** *(done 2026-12-21 on SwiftShader, real-card run pending: `docs/terrain/unified/stage2/README.md`; kept below for what is left)*: Blender-baked material swatches in a texture array blended by slope, altitude and biome, triplanar cliffs and anti-tiling, into the `surface()` function of `gpu-terrain-glsl.js`; then (stage 3) instanced scatter (trees, rocks, outcrops with random yaw, scale and lean, impostors) and crater decals. Stage 2 is in: Blender materials, converter, card bake, blend (left from it: tune on the real card with `node tools/terrain-descent.mjs --realgpu --prebake`, a lava and an ice look on the worlds that use them, KTX2 not needed so far). Left from stage 1: the ball's cloud sheet over the surface below 400 km, collision/cities/rivers on it, rocks and plants, a settlement's flat, lakes under a map texel, the first frames' hitches (tables and patches made ahead), a frame-difference measure of the geomorph, a real card.
- [ ] **Unified planet terrain, stage 2** *(stage 1 done 2026-12-21, untested on a real card: `?terrain=unified`, `docs/terrain/unified/README.md`)*: Blender-baked material swatches in a texture array blended by slope, altitude and biome, triplanar cliffs and anti-tiling, into the `surface()` function of `gpu-terrain-glsl.js`; then (stage 3) instanced scatter (trees, rocks, outcrops with random yaw, scale and lean, impostors) and crater decals. Left from stage 1: the ball's cloud sheet over the surface below 400 km, collision/cities/rivers on it, rocks and plants, a settlement's flat, lakes under a map texel, the first frames' hitches (tables and patches made ahead), a frame-difference measure of the geomorph, a real card.
- [ ] **The Trailglass Beetle as the rover** *(done, untested on a real card: 2026-12-21)*: the user's Blender model (`assets/vehicles/trailglass-beetle/`, handover `TRAILGLASS_BEETLE_HANDOVER.md`) is the rover on the card, at its real size (8.31 x 4.05 x 3.62 m, BEETLE_SCALE 1), the default; `?beetle=classic` and the processor draw the old hand-coded mesh (README "The Trailglass Beetle"; `docs/vehicles/beetle/`). Built: the importer (`tools/beetle-import.mjs`), three levels with the LOD rule's crossfade, the cabin and glass as their own passes, the rig (doors, steps, steering wheel, six stations on the suspension, kneeling), lamps by switch mask, the cockpit view from the real cab with six live windshield readouts, leaving the seat, walking the cabin over a floor grid made of its inside, the airlock (kneel, pump down red, door, steps; and back, fill green), out onto the ground and in again, saved in the rover's frame. Still to do:
  - [ ] the passenger module (`assets/vehicles/trailglass-beetle-passenger/`, 11 seats, a rear stair, `pax_exit`, `pax_front_door`) on the flatbed as a kit: its own importer pass and a `BEETLE_KITS` entry (the old pod, pallet and lab stand there, drawn a fifth bigger);
  - [ ] the roof kits are plain boxes at the utility mount (the model has the mount, not the antenna or the lamp); the exports' `module_port` leaves and bolts do not move yet;
  - [ ] the full 802,000-triangle model is drawn pruned (faces under 1.5 to 10 cm2 dropped, `KEEP_AREA` in the importer: 59,000 outside + 40,000 cabin faces): a texture-less retro look hides it from the cab at 320 x 180, a higher render scale will want the threshold lower (a card with the headroom could take 2x the faces);
  - [ ] the cabin's lamps (`layout.json` `lights`) do not light the walls: the cab is lit by one ambient (0.62) while you are in it; the area lamps (ceiling strips, amber floor guides) as the card's own lights are next;
  - [ ] the walk's collision is a floor grid with a hunched walk's radius (13 cm): the aisle past the seats and the bench gaps are right as the plan shows them, but there is no stooping, no sitting in the passenger seats, no stairs in the model (the step wells are a ramp);
  - [ ] the aft camera tile is the old rear picture at 80 x 45; the map tile is a heading-up radar of the signals, not the terrain map.
- **GPU roadmap (decided 2026-12-13, from the user's RTX 3060 Ti benchmark):** one stage at a time, each with a CPU fallback, a
  parity check and a benchmark case: (1) gas giant faces (done); (2) rings and ringed worlds (done: `gpu-rings*.js`, ball and rings one read-back; untested on a real card); (3) seas, clouds and air, split in two: **3a, from orbit and a medium range, is done** (`gpu-ocean*.js`: the water, glint, clouds, storms, haze, limb and air at every pixel, from 300 km of altitude up; untested on a real card), **3b, the near surface, is split**: the near sea is done (races stage 2, below); the ground's mesh is done (stage 3) and, with **stage 3b, job 1 done (2026-12-18)**, so are coasts and rivers on the card, and (job 2) a cube's corner's patches; **stage 3b, job 3 done (2026-12-18): Blackwater's storm** (its sea as a patch of the coast's anchor, the wind's gale at the pixel, the towers, rain curtains and lightning as the card's own pass: `gpu-storm.js`, `node tools/gpu-parity.mjs stormair stormsea stormnight`, `docs/gpu-sea/`); flying in the air (a giant's) is still the processor's;
  (4) ships, stations, rocks and the rover (**4a is done**: `gpu-models*.js`; 4b is later); (5) post effects and a GPU-resident final frame, no readbacks (**5a is done, 2026-12-13**: `src/render/gpu/frame.js` + `compose-gl.js`, every pass on the one frame, the processor's layers laid in by depth, palette, dither and presenting on the card, 0 readbacks a frame with the effects off, 1 to 2 with the haze, shafts and depth of field on; untested on a real card; **5b is done, 2026-12-13**: `src/render/gpu/post-gl.js`, the haze, light shafts, ambient occlusion, depth of field, bloom, FXAA, sharpening, SSAA's average, the motion blur, night vision, the ships' shadows near ground, gravity drive streaks and the film look as passes of the one frame, 0 readbacks a frame at HIGH and ULTRA in all six parity cases; untested on a real card; **not done of 5b**: drawing straight to the visible canvas (the page's canvas keeps its 2D context for the HUD, the held picture, the menu's look and the screenshots, so it stays one `drawImage` of the card's canvas: see the README's GPU section for why), and what is listed under 5b below); (6) close
  range (a giant's air, the ground, the sea); (7) interiors. The galaxy map's GPU path is being rebuilt (it was 3-5x slower
  than the CPU: one readback per pass).
  **Races on the GPU (2026-12-16), stage 1 done:** the track's geometry (tube chunks with their levels and outsides, a built raceway's deck chunks, gates, buoys, pylons, chevrons, crystals; a Blender track's chunks too) is static GPU data, baked
  and uploaded once per race (`src/flight/gpu-track.js`, `gpu-track-src.js`; README: *Races on the card*), culled per chunk, leveled by distance, the `_out` parts skipped in a closed tube, the card's own budgets (450,000 triangles, levels to 350 m and
  1.3 km), the CPU path and its budgets untouched as the fallback (`node tools/gpu-parity.mjs races`; `tests/gpu-track.test.mjs`; untested on a real card).
  **Stage 2, the near sea, done (2026-12-16):** the water's surface as a mesh in the one GPU frame, its waves in the vertex shader on a camera-centered clipmap (the swell's trains and the wind's FFT grids, the processor's own function), shaded per pixel
  with the far ocean's light, the clouds' underside over the sky, the lamps' pools on the water, a far-sea pass past the mesh (`src/flight/gpu-sea*.js`; README: *Races on the card, stage 2*; `node tools/gpu-parity.mjs sea`; `tests/gpu-sea.test.mjs`; `?gpusea=1` on a
  software card; pictures `docs/gpu-sea/`; untested on a real card). Left of the sea, still the processor's (the surveyed coast's reef, surf and the shallows are the card's since stage 3b, job 1; Blackwater's storm and its towers since job 3; a cube's corner's patches since job 2): the wind sea's FFT (13 to 21 ms a frame
  in Node for two patches: a GPU FFT would take it), the ships' shadow share over water (a constant), the ground's contact with the sea.
  **Stage 3, the near ground, done (2026-12-16):** the processor's own rings (`groundGrids`: the same height function the rover, the landing gear and the race deck stand on) as triangles in the one GPU frame, drawn by depth after the world's ball (no trip back: 0 readbacks
  in a rover frame), the light per triangle in the vertex shader (`sunSoft`, the lamps, the haze toward the star) and the two grains per pixel, the boulders, stones and plants as instanced draws from the same seeded cells `detail()` finds (`src/flight/gpu-ground*.js`; README: *Races on the card, stage 3*;
  `node tools/gpu-parity.mjs ground`; `tests/gpu-ground.test.mjs`; `?gpuground=1` on a software card; pictures and frame times `docs/gpu-ground/`; untested on a real card). Same triangles as the processor in every parity scene, 98.7 to 99.9% of the pixels within 8 levels, mean error 0.04 to 0.41 levels.
  Left of the ground, still the processor's (a ring with water in it is the card's since stage 3b, job 1): the world's ball past the horizon (drawn first, by the processor), the herds grazing (drawn into the opaque layer), the sea pass over a world with seas, a card that fails; the cloud shadows on the ground are the card's only (stage 4); the per-frame records (370 KB: the grain's phase of every triangle, worked out in float64) are a candidate for a GPU-side phase with a double-single origin. **Stage 4, the effects, done (2026-12-16), the card's only** (the user's direction: the game is GPU-first, the processor's frame is the legacy fallback and gets no new effects): the lamps' pools per pixel on the ground, the clouds' shadows on the ground (the sky's and the sea's cloud field, softened, from a coarse node grid), dust, sprays, streaks and burns as
  particles in world space projected on the card from the camera's axes (no picture size in them: ready for two eyes), the racers' shadows without the six limit and over the water, the belt haze as a frame pass, the water race's ball first (`src/flight/gpu-fx*.js`, `gpu-clouds.js`, `post-gl.js`; README: *Races on the card, stage 4*; `node tools/gpu-parity.mjs fx`; `tests/gpu-fx.test.mjs`;
  `?gpufx=1` on a software card; pictures and times `docs/gpu-fx/`; SwiftShader only: no real card was available). Race frames: `syncs: []` and 0 readbacks in the built raceway, the circuit, the water race and the tube (before: `[belt haze]` 1 readback, and `[world, shadows]` 2).
  **What a race frame still does on the processor, and what each would take to move** (the user's list; `stats.gpuFrame.syncs` is empty, so none of it brings the frame back, but it is processor work every frame or an upload):
  1. **The sky** (`drawSky`: the stars, the nebula, the galaxy band, rasterized into the 320 x 180 raster and uploaded once a frame as the frame's first layer): a full-screen sky pass reading the same star list as a texture or points (the stars as instanced points with the card's depth 0), the band and nebula as a cube or equirect texture sampled by view direction. Resolution-independent by construction; about a day's work.
  2. **(done 2026-12-16, stage 4b: `gpu-worlds.js canDraw` takes the meshed ball, README *Races on the card, stage 4b*; left: terrain relief at the limb, water worlds' balls, off-axis eyes)** **The ground's own world, the ball past the horizon** (`sphere(b, o, meshed)`: drawn first by the processor, every pixel of it shaded in JS): `gpu-worlds.js canDraw` refuses a meshed ball (`S.meshed`, and the detail test `DETAIL_MAX` that a ball close to its ground fails: ground-level eyes would want more octaves than the shader's table). It would take letting the card draw the meshed ball with the detail's octaves capped (the pixels that need them are under the mesh and overwritten) and putting the ball into the first run (`planRun`) ahead of the card's ground. The biggest single piece of processor drawing left in a race frame.
  3. **Lamp halos** (`halos()`: a soft glow round each lit lamp, racers' headlamps and the track's posts: a loop of pixels per halo recording `BL.add` points, laid by the card from a blend list): a disc kind in `FxList` with the halo's falloff `a 0.7 (1 - q)^2 / (1 + 3 q)` and its radius floor and ceiling in render scale (pass the scale as a uniform).
  4. **The rocks' specks and the shapes the models' pass doesn't take** (`rocks()` under 1.2 pixels, creatures `fauna`, far stations' specks, the herds grazing: drawn into the opaque layer, a Raster of its own, uploaded and laid in by depth): the specks as instanced points (an `FxList` point kind); creatures and herds need their meshes as model instances (`gpu-models.js` has no animated skins).
  5. **The cockpit** (`cockpit()`, the opaque layer) and its screens: another agent's orb cockpit (`src/vehicles/cockpit.js`, `occupants.js`, `screens.js`) is arriving; moving it is the cockpit's meshes as a `gpu-models` instance set with the screens' canvases as textures, per eye in the headset.
  6. **The 2D overlays and the HUD** (`overlays()`: the star's glare, explosions, flashes, tints, gravity drive streaks, each a 2D canvas uploaded and laid by the card; the HUD and the film's canvas operations): the canvases are uploads, not readbacks; a shader for each (glare, tint, flash) removes the canvas; a headset needs the HUD as a world-space quad.
  7. **Particle state** (`plumes()`' aging trail of up to 1,600 puffs, `racesession.cues()` building 100 to 1,000 lines and 160 puffs a frame, the card now projecting and drawing them): the state is data, the cost small; a transform-feedback pass over a puff buffer would age and spawn them on the card, and the streaks' lattice (hash of a cell) is closed-form in a shader.
  8. **The clouds' shadow nodes** (`gpu-clouds.js`: about 1,400 evaluations of `cloudAt` a frame, JS): the sea's own `nodes` program over the same grid (the OCEAN library and the ground's units are the plumbing: 2 to 7 are the ocean maps', 0 to 9 the ground's).
  9. **The racers' shadow casts** (`shadowCasts()`: each racer's triangles projected on the ground plane, a few dozen a racer, JS): the cast triangles in world space with the plane and the star as uniforms, projected in the vertex shader; the shadow's strength over water is a constant (28/255) where the processor had the sea's own sunlit share by pixel: the sea's fragment shader could write its sun share into a second target.
  10. **The ground's per-frame records** (370 KB: the grain's phase of every triangle, float64): a double-single origin and the phase in the vertex shader.
  11. **The water**: the wind sea's FFT (13 to 21 ms in Node a frame for two patches: a GPU FFT). *(Done, stage 3b job 1, 2026-12-18: the ground's water side, rivers as water, the shore's wet sand, the shallows' colors and cut, the wash, Damian's reef and surf on the card: `node tools/gpu-parity.mjs coast`, `docs/gpu-coast/`, `tests/gpu-coast.test.mjs`; Earth lowland low flight and the beach `syncs: []`, 0 readbacks; Damian's coast the same at 1x, one named `worlds p4d (cpu)` readback at 2x: Damian's own ball.)* *(Done, stage 3b job 2, 2026-12-18: up to four patches on the card (a cube's corner's three, four cells' corners' four: the texture array holds 8 layers), the floor across a patch seam, `coastCorner` and `coastSeam` in the coast group, `tests/gpu-sea-patches.test.mjs`; the corner went from `syncs [sea]`, 1 readback to `syncs []`, 0.)* *(Done, stage 3b job 3, 2026-12-18: Blackwater's storm on the card: its sea (trains and spectrum, by its reach, a patch of the coast's anchor), the gale's whitecaps, streaks and spume at the pixel, the towers as a march in a full-screen pass over the sea and the sky, rain curtains, lightning (the schedule, the bolt, the flash on the cloud and the water): `tests/gpu-storm.test.mjs`, `docs/gpu-sea/storm*.png`, frame times in `docs/gpu-sea/frame-times-storm.txt`; SwiftShader only.)* **Left of stage 3b:** the wind-sea FFT on the card, the grain's phase on the card (item 10), a water world's ball as the ground's own world (Damian's own ball still brings the frame back once in every storm and reef frame: `worlds p4d (cpu)`), a real card's frame times; **left of the storm:** a 3D cumulus (the cumulus is the sheet's cover only), rain splashes and drops near the eye, forked bolts, thunder (the audio's), the towers' flat base (the processor's shape, kept), the storm seen from above the sheet (the card's pass draws the towers there too, the processor does not: not looked at in a picture).
  12. **Not racing, still bringing a frame back**: a giant's air and lightning, the lights' spotlights, a neutron star's jets, creatures and specks that blend with the pixel under them, more than four ships in gravitational cruise; the interiors.
  Rocks and plants take no cloud shadow yet (the rings only) and no per-pixel lamps; Earth's cloud shadows wait on the ground's rivers.
  Frame times on a real card are still to be taken (`node tools/gpu-fx-frame-times.mjs`, `gpu-ground-frame-times.mjs`, `gpu-sea-frame-times.mjs`, `gpu-races-frame-times.mjs`).
  **Stage 5b, what is left (2026-12-13):** still the processor's, each bringing the frame back once (`stats.gpuFrame.syncs` names which): the ground's own world and a
  giant you are down in (`drawSteps` of a world the card did not take); a giant's air and its lightning (`giantAir`, `airOver`, `drawBolts`: the tail is then the
  processor's, effects and all); the lights' spotlights (`spotlight`) and a belt's haze (`beltHaze`); a neutron star's jets (`exotic`); creatures and specks
  (`model` of a `fauna` or `speck`, which blend with the pixel under them); the ships' shadows over water (the sea's own sun share is the processor's) and past six at
  once; more than four ships in gravitational cruise; on foot, the interior's ambient occlusion and fog (the pass exists: `GpuPost.ao`, parity-checked on the flight frame's depth;
  the interior's raster is the processor's until stage 7) and the picture's effects over a walking view (read back from the canvas). With a cockpit's struts, the visor or the
  rover's cab drawn on the canvas after the flight frame, bloom, FXAA, sharpening and the palette do not see them (as the 5a palette did not). A picture that is not the
  flight frame's own (the camera feeds, the interior) still takes `app.js picturePasses` through a canvas read back. Next for the visible canvas: if the HUD ever moves to a
  canvas of its own above the page's, the film pass could draw to it from WebGL with no `drawImage`.
  **Stage 5c, the flight frame's leftovers (2026-12-16):** a belt's haze, the lights' spotlights, a neutron star's jets, creatures and specks (and a creature partly out of the haze),
  and 5 to 12 ships in gravitational cruise are no longer a trip back to the processor: each is a pass or a layer of the one GPU frame (`src/render/gpu/leftovers-glsl.js`, `post-gl.js`
  `beltHaze`/`spotlight`/`jets`, `compose-gl.js` `fade`; the gate in `render-post.js`: the frame has the post passes, `o.post.leftovers` is not false, and the leftovers' own
  programs built; else the processor's loop as before, the frame brought back once). `tests/gpu-leftovers.test.mjs`, `node tools/gpu-parity.mjs leftovers`, pictures `docs/gpu-leftovers/`.
  Syncs and readbacks per scene (SwiftShader, 1x and 2x alike): beltBelt, beltRocks, lightsStation, creatures and creaturesFaded 1 sync, 1 readback, 2 readPixels -> 0, 0, 0;
  lightsStorm 2 -> 1 (the moon's ground is still `worlds ... (cpu)`); gravity drive with six ships: the tail came back once -> none; jetsPulsar was already on the card's side of the frame
  (nothing drawn there before it), so 0 -> 0 (the pass is what is checked). Against stage 5b's frame of the same scene: at most 1 level apart, 100% within 2. **Left of the brief:** a giant's
  air and its lightning (`giantAir`, `airOver`, `drawBolts`: the haze march is a volume of its own, too big for this step; the tail is still the processor's there: done in stage 5d, above), and the
  ground's own world (`drawSteps` of a world the card did not take). **Still processor work, though no longer a readback:** a creature's *shape* is
  rasterized by the processor into the opaque layer (and its dots and glow are recorded as blends); moving the creatures' meshes into the models pass is the next step for them (a
  blend mode with an alpha in that pass would also do the faded ones there). Ships past six at once and their shadows over water stay as stage 5b left them.
  **Stage 5g, the last processor-drawn parts of the flight frame (2026-12-16):** explosions (`boom`), a streak bent by a black hole's lens, specks and far points and a creature's dots and glow, the herds, a shipyard ship's cockpit, the
  skiff's struts, the visor and the rover's cab are the card's, inside the one GPU frame (`src/flight/gpu-last*.js`, `cab-art.js`, `gpu-overlays*.js`, `gpu-models*.js`, hooks in `render.js`, `render-post.js`, `pilot.js`; the README has the design;
  `tests/gpu-last.test.mjs` (21), `node tools/gpu-parity.mjs last`, pictures `docs/gpu-last/`). Gate `o.post.last` (parts by name in `o.post.lastOff`), each with the processor's drawer as the fallback. The racer's, orb's and saucer's cockpit views were
  already models of the models' pass with live screens: the group checks them (no sync, no readback, before or after). SwiftShader, 1x / 2x, stage 5f -> now: syncs and readbacks none in every scene (the herd's has Earth's own `sea` sync, 1 -> 1, and its 1 readback);
  KB uploaded a frame: explosion 1,003 -> 754 / 3,139 -> 2,119; lens 1,356 -> 457 / 5,406 -> 1,807; specks 640 -> 506 / 2,414 -> 1,864; herd 1,360 -> 1,392 / 4,060 -> 4,092 (a beast is a 48-byte instance); Kestrel's cockpit 1,193 -> 744 / 3,904 -> 2,104;
  struts 778 -> 744, visor 778 -> 799, rover cab 778 -> 797 (the cab's triangles and the aft picture against nothing: the page's canvas was not counted); the racer, orb and saucer unchanged (already on the card). The processor's ms in the layers, overlays and the cab's recorder:
  explosion 4.8 -> 1.6 / 11.5 -> 1.8, lens 2.9 -> 1.0 / 5.3 -> 1.2, Kestrel 2.5 -> 1.6 / 5.1 -> 0.9, herd 1.4 -> 0.2 / 1.1 -> 0.2, specks level (0.6). Within 8 levels of the processor's: 94.4 to 99.9% (the racer, orb and saucer 94.4 to 97.5%: the processor draws their light model of the cockpit),
  the explosion 99.5% at 1x; at 2x the processor's own radii double (render.js `glowS` of a radius already in render pixels: left as it is), so the card's 2x frame is judged averaged down against its 1x (93%). Frame times are SwiftShader's only.
  **Left:** a `lensFor`-bent *model* (ships near a black hole), points and smudges in a giant's air (still blends fogged by one ray each), the far worlds' own specks (the worlds' pass), the cab and cockpit when the frame's end or its models are the processor's.
  **Decisions for the user:** (1) the processor's 2x explosions are twice too wide; the card's look is the 1x look at any scale: keep it? (2) a far station's speck is now depth tested (the processor showed it through nearer worlds); (3) the cab is fixed in the view's angles, so a wider lens widens it: pin it to the reference lens instead?
  **Stage 5f, the air's light on ships and creatures, per pixel (2026-12-16):** in a giant's air the models' fragment shader (`gpu-models-glsl.js`) takes each plainly lit pixel's light from the air at the surface point
  the pixel is: the star's light through the cloud over it (`AIRLIGHT.sunSteps` = 4 points up the star's way over 6 km of the air's scale, each a `sampleAt` of the march's own GLSL, then the tables' column from there),
  the glow of the cloud round it (the point's own scatter and the steps') and the lightning by each bolt's own place (`boltLights`: a segment in the camera's axes, `exp(-d / 5 km)`), so a hull is lit unevenly:
  the top brighter, shadowed under a thick lump, the side toward a flash brighter. `gpu-air-glsl.js` splits the march's text into `SAMPLE` (shared by both shaders), `PROPS` (the march's) and `AIR_LIGHT`; the tables, noise
  and frame block are the march's, bound again in the models' pass (units 16 to 18, nothing sent per model; the eye's place in the air and the bolts are 15 vec4s of uniforms); the instance record carries sun0, amb0
  and the flag in texels that were spare (IT stays 12). Gate: `airCard` and `o.post.airLight` not false (the parity page's `pre` frame is stage 5e's one sample); the processor's path is as it was. Resolution
  independent (the center and focal length are the block's, the depth the frame's) and stereo-ready (a second eye is another block and another set of bolt lights). `tests/gpu-airlight.test.mjs` (6), `node tools/gpu-parity.mjs
  giantair airHull` (three new scenes: `airHull`, `airHullFlash`, `airHullDeep`; the hull scenes also in `airDeep` and `airFlash`), pictures and table `docs/gpu-airlight/`. Results (SwiftShader): zero
  readbacks, `syncs` empty, the frame ends on the card in all twelve scenes at 1x and 2x; the hull's top third 12% brighter than the one sample and the bottom 0.5% (`airHull`); a bolt's light on a hull falls with
  its distance (29.6 levels at 0.25 to 4 km, 27.0 at 8, 23.0 at 12, the one sample's 30.9 at all of them); a hull deep in thick cloud level with the one sample (the processor's ambient saturates at 0.6: a thick, bright cloud
  lights a hull evenly, so there the per-pixel light adds only the top light and the flash); the aerostat in a storm 20 levels brighter than the one sample has it. Frame times SwiftShader only (a processor for a card, noisy): up to
  +35 ms at 1x and +63 ms at 2x with a hull of 2,000 to 40,000 pixels; a real card's number is still to be taken. **Decisions for the user:** (1) the 0.6 cap on the cloud's ambient (a processor number kept) makes
  hulls deep in bright cloud flat; a softer cap would show their unevenness and darken them against the processor; (2) the cost on a Quest 2 (six points of the air a hull pixel, each a few dozen texture reads)
  wants `sunSteps` 2 or the light worked out once a polygon or at half resolution when it is timed there. **Left:** glass, lamps and windows keep the one sample; the cockpit's own mesh.
  **Stage 5e, the flight frame's remaining processor-drawn layers (2026-12-16):** gravity drive streaks (one record a ship, an instanced quad, depth-tested per pixel), creatures' shapes (instances of
  the models' pass; the faded ones mixed in on the card by their share, the depth left alone; the giant's air's per-model light as before), lamp halos (a disc kind of `FxList`), orbit lines and wells
  (rings: centre and two vectors), beams and tracers and dust (world segments, mixed or added), the star's glare, flashes and a charging glow (glows in the world, the glare tested by the frame's depth)
  and the tints (one pass from their numbers) are the card's, projected from the camera's axes in uniforms (nothing 320 x 180; a second eye is another set), zero readbacks. Gate: the one GPU frame,
  `o.post.overlays` / `o.post.creatures` not false (the parity page's before), the drawers built; else the same drawers record blends and canvases. `src/flight/gpu-overlays*.js`, `gpu-fx*.js` (rings,
  mixed lines, halos), `gpu-models*.js` (fauna, fade), `tests/gpu-overlays.test.mjs` (12), `node tools/gpu-parity.mjs overlays`, pictures and the table `docs/gpu-overlays/`. SwiftShader 1x / 2x: KB
  uploaded a frame 3,053 / 11,384 -> 779 / 2,239 (nine streaks), 4,554 -> 2,760 (glare, 2x), 2,974 -> 1,891 (orbits, 2x), 3,416 -> 2,240 (beams, 2x), 693 -> 634 (creatures), halos 1,116 -> 1,163 (even);
  processor ms in the layers and overlays 12.9 / 27.3 -> 0.8 / 0.7 (streaks), 7.7 -> 0.6 (orbits, 2x), 11.8 -> 5.6 (glare, 2x), 2.1 -> 0.5 (creatures); syncs and readbacks none either way; within 8 levels
  of the processor's over 97 to 99.9% (glare 89 to 93%: the processor's tint canvas loses the bands' color to 8-bit alpha). Frame times SwiftShader only. **Left:** the explosions' canvas (`boom`), a streak
  bent by a lens (a canvas), the specks and far points, the cockpit, the herds; the halos' records (48 bytes a disc) could be 16 for a halo; a real card's times untaken.
  **Stage 5d, a giant's air and its lightning on the card (2026-12-16):** any frame in a gas giant's air (Mavis 1102 from 600 km down through the deck, aerostat, ships, creatures and storm) stays
  on the card: `stats.gpuFrame.syncs` is empty and nothing is read back. The volume march is haze.js's own volume in GLSL (`src/flight/gpu-air-glsl.js`; `gpu-air.js` packs what it reads,
  `gpu-air-draw.js` draws: a draw a step layer over the grid of rays, 49 layers, each layer's steps copied on the card into array textures, then one pass over the frame reading its depth;
  `GiantAir.prepare` in `haze.js` is `march`'s first half, the processor's work of the tables, the slow settings and the eye's light, no ray marched there); the lightning is the bolts'
  segments as instanced quads dimmed by the same steps (`boltSegments`, `GpuAir.bolts`); a ringed giant's rings seen alone through its air are the card's ring pass over the frame; the glare's
  `through`, a creature's glow and the specks are answered by one ray marched on its own (`airProbe`) and recorded as blends laid in after the air. The gate is the one GPU frame's
  (`o.post.gpu` and `frame`) with the drawer built (6 draw buffers, 49 array layers, float targets), `o.post.air: false` the stage-5c frame, and a trouble in the march or the pass has the
  processor march and lay the air the same frame. `tests/gpu-giantair.test.mjs` (17), `node tools/gpu-parity.mjs giantair`, pictures `docs/gpu-giantair/`.
  Syncs / readbacks / readPixels per scene, stage 5c's frame -> now (SwiftShader, 1x and 2x alike): airDeep (the aerostat with a hauler and creatures) and airFlash (a bolt struck) 1 `creature`, 1, 2 -> 0, 0, 0;
  airShip (two hulls in the deck's top) 2 (`worlds p4 (cpu)`, `air`), 2, 4 -> 0, 0, 0; airDusk 1 (`worlds p4 (cpu)`), 1, 2 -> 0, 0, 0; airDescent, airHigh (the sphere crossfading), airCrawl, airInside
  and airUp: the 5c frame never reached the card (the giant's step is the processor's, so the whole picture was the processor's and `tail` false: no sync counted) -> 0, 0, 0 and the frame ends on the card
  (`tail` true) in all nine. Against the processor's own frame: within 2 levels over 94.6 to 100% of the picture, within 8 over 97.5 to 100%, within 24 over 98.1 to 100%; mean color within 1.4 levels
  (the differences are the lightning's softer line, the models' light at a hull's edge and float rounding; the card's rays are the same volume with the first step's own jitter). Frame times, SwiftShader only
  (a processor standing in for a card, so these say where the work is and not what a card takes; one run, medians of two): at 1x the card's frame is slower than the processor's (38 to 90 ms against 19 to 66,
  the 49 layers' draws emulated), at 2x about level in the busy scenes (airDeep 91 against 113, airFlash 103 against 98) and up to 3 times slower in a plain one (airHigh 254 against 78); a real card's numbers are still to be taken
  (`stats.gpuAir` has the processor's share, the prepare and the calls). **Left of the brief:** the light the air gives a ship or creature was `lightAt` at the model's middle (a processor sample handed to the
  models' pass as uniforms, no readback); per pixel since stage 5f, above; the stereo layout of a bolt (it is laid out on one view,
  `spawnBolt`: a second eye wants it as a place in the giant's air); a giant whose ring the ring pass cannot hold (over 32 bands) keeps a sync for its rings; the ray grid is the processor's (a block of 4 px
  at 1x, 80 x 45 rays at any scale): finer rays and a half-resolution march are one number each when a real card is timed. Mavis 1102 is the one giant with the scenes (Cinnabar is not in this game); Sol's giants have the same code.
  **Stage 3a is ported as it was (2026-12-13):** next the user improves the water's surfaces and the storms (above all from afar) on the
  GPU: the shader is `src/flight/gpu-ocean-glsl.js`, its parity page `dev/gpu-parity.html`'s water worlds section (`node tools/gpu-parity.mjs ocean`).
- [x] **The old galaxy is removed; the Milky Way is the only one.** The earlier seeded, infinite procedural galaxy (its
      10 ly cells, its own density noise and settled cores, its sky, its map with the faction regions and density haze,
      the pause menu's OLD GALAXY CAREER / MILKY WAY CAREER switch, the seed's galaxy choice) is gone, and every
      `isMw1` branch with it. New careers start in the Milky Way, docked at its starting station. A career saved in the
      old galaxy (and an exported file from it) moves into the Milky Way when it loads (`src/persist/legacy.js`): credits,
      rank and progress, the ships and their fit, cargo, crew, settings and bindings kept; missions that led to old
      systems, bookmarks, charts, visited marks, bounties, bonds and vouchers there dropped; a stored ship (or a payment
      plan's issuer) at an old port put at the starting station; the old flight dropped, so the ship starts docked; a
      one-line notice, "Your career moved to the Milky Way". A career already in the Milky Way loads as it was.
      *(done, untested in the browser by hand)*
- [x] **A real accretion disk for black holes** (`src/flight/accretion.js`, `render.js` `blackHole`): a volume, not a
      texture, traced through bent light: a thin flared slab of gas from 3 to about 16 Schwarzschild radii, each pixel's ray
      followed past the hole along a Schwarzschild photon path (a table by impact parameter, made once), so edge-on it
      is a bright band with the far side arched over and under the shadow, and a thin photon ring; hotter and whiter
      inward, Doppler beaming (the near-moving side brighter and bluer), streaks and clumps orbiting at Keplerian
      speeds. A lone black hole has no disk, one with a companion star a bright one, Sagittarius A* and other catalog
      holes a faint dim ring. Black holes can now have companion stars (`data/space.json` `binary.primaries`).
      Traced a few rows a frame on the hole's own grid. *(done, untested: checked in Chromium by screenshots and frame
      times only; the companion's stream of gas into the disk is not drawn; the lens stays drawn 3,000 times the
      hole, the rays taken as parallel)*
- [x] **Menu scene 16, Sagittarius A\* (true disk)**: scene 6's shot with the flight's own disk; scene 6 and its painted
      disk are unchanged to compare. *(done, untested: Sagittarius A\* is fed here, as scene 6's was painted; in the
      flight it is the quiet ring)*
- [x] **The menu scene selector stays open**: DEVELOPER, MENU SCENES: choosing a scene no longer returns to the menu's
      first page; the list stays open, the backdrop behind it fades to black and into the chosen scene, and the pick can
      step on and choose again; BACK leaves. *(done, untested: checked by Playwright screenshots)*
- [x] **An audio test page** (`dev/audio.html`; the main menu's Developer page, built on another branch, is to link to
      it): every music track and every sound in the game, each with a play/stop button and a line on where it is
      used or "not in the game yet: meant for ...". The game's score in its three moods, Codex's ten scores (Crush
      Depth with its depth slider), Cosmic Sirens, the original WAV picked from disk; every `FlightAudio.play`
      sound, thunder, the scanner ping, the flight layers held steady, the ship's bed and `synth.js`'s recipes. One
      thing at a time per group, Stop all, a master volume, a dark page in the HUD's colors. *(done, untested: 123
      entries; `tests/audiopage.test.mjs` fails if the audio code gains a sound the page doesn't list)*
- [x] **Music levels, small speakers and four improved tracks** (the player: "in headphones they vary in volume; on
      speakers you can't hear some of them, or the details"): every track measured offline in Chromium
      (`tools/measure-audio.mjs`, K-weighted loudness: 29 LU apart), one table of gains to -17 LUFS-eq
      (`src/audio/levels.js`; now within 1 LU of each other, final peaks under -0.5 dBFS) with a glue compressor, a
      limiter and a bass reinforcement (harmonics of the bass line above 150 Hz) on the bus every track plays through,
      on the audio page and in the game's score; improved explore, Unbounded, Last Stand and Ore Run as separate
      "(improved)" entries beside the originals (`src/audio/improved/`). *(done, untested: by ear; measured by
      `tests/levels.test.mjs` against `data/audio-levels-measured.json`)*
  - [ ] Hear the four improved versions against the originals and say which should replace them (the originals stay the
        default until then), and whether the levels and the small-speaker bass sound right on a laptop speaker.
- [x] **Delivered scores on the audio test page**: every folder in `proposals/scores/` (`score.js`, `score.json`,
      `README.md`) is listed under "Delivered scores" with its name and use, play/stop and a slider per declared input,
      from `dev/scores.json` (`node tools/scores-index.mjs` writes it; `tests/scores-index.test.mjs` fails while it is
      stale). The first is the newer Far Shore (`proposals/scores/far-shore/`; the older one on the page is labeled
      "the first"). *(not yet heard by a person)*
- [x] **Menu polish: the game's name, headings, the Controls frame, nothing outside a frame.** The title reads
      EMPTYFISHTANK over DEEP-SPACE WANDERER (page title too); page headings are underlined as the HUD underlines a
      name; CONTROLS has a bordered frame over the dimmed game (main and pause menus); every option screen's text is
      wrapped or cut to its frame (GAME's note, CONTROLS' help line, the pause lines), the UI layer is never smaller
      than 320×180 (a large UI SIZE on a non-whole scale used to cut the panels off). `tests/menu-layout.test.mjs`.
- [x] **A Back row on the Controls screen** (pad, mouse and keyboard, as on the other option screens).
- [x] **Cosmic Sirens, rebuilt as code** (`src/audio/sirens-score.js`, the arrangement in
      `src/audio/sirens-arrangement.js`): the player's 3 min 15 s recording, section by section (fifteen sections with
      their times from it), as parts that can be switched off, turned up or down, removed or reordered, with a
      seamless loop, mono-safe stereo (the recording's was out of phase; this is not), a dark tone, scheduled on the
      audio clock ahead. On the test page the edited arrangement is kept in the browser and exported/imported as
      JSON. *(done, untested: not heard by an ear yet; the offline render follows the recording's loudness contour
      and its sirens line up in time)*
  - [ ] Hear it against the recording and say what to change (levels of the sirens against the drone, the bass lift,
        which parts to drop), then hand back the exported arrangement JSON to be made the default.
  - [ ] Wire the scores into the game (they are only on the test page): Codex's routing in
        `proposals/audio-score-handoff.md` (explore, planet, mining, giant, combat), and where Last Stand, Far Shore
        and Cosmic Sirens belong (a bigger fight; the edge of the known; the loneliest stretches of deep space).
- [x] **The Huygens Carrier's interior has missing textures** (seen in play): faces inside it (the Keel Gallery and
      the ways in from the pads) drawn without their finishes. Find which and give them their textures.
      *(done: they weren't missing a texture, they were wound the wrong way and culled: both end walls with their
      departure boards, the five lifts' doors and PAD signs, the core's pad 3 door and crew board; tests/keel-textures.test.mjs)*
- **Landing that follows the ground.** (its open part is in docs/TODO.md): done parts
  - [x] A landing angle each vehicle accepts (by its gear: a ship's legs take less slope than the rover's wheels);
        trying to set down on ground steeper than that doesn't work. Say so, and keep the craft from settling, or let
        it slide or tip as the slope demands. *(done, untested: a ship 14°, the skiff 20°, the rover 34°; too steep, it
        says so and slides off downhill)*
  - [x] Each leg or wheel finds its own ground, so a craft rests on uneven ground as it would (the hull tilted to
        the contact points, the gear compressing). *(done, untested: four feet each on its own ground, the hull
        tilted to the plane through them, the landing assist leveling to it near the ground; the gear's compressing
        not drawn yet)*
- [x] Controller button styles: Xbox, PlayStation (✕ ○ □ △, L1/R1/L2/R2), Switch (the face buttons as a diamond of
      rings, the one meant filled; L/R/ZL/ZR), generic (the diamonds by position, L1/R1); auto by the pad's name.
- [x] The galaxy map names systems in full; hints and controls set apart with dots.

## Cities that feel alive (planned 2026-12-18, from the user's references; our own style, nothing copied)

- [x] **1. City generator** (v1 done 2026-12-18, `src/city/`, README "Tamsin and the city generator"; Port Merrow on Tamsin first; the street graph and doors are hooks, the alien-script signs' translation takes `o.translate` and is not wired to the player's Parley yet) for settled worlds: districts of towers, blocks and industrial yards round the ports (size by population and economy), instanced on the card; seeded lit-window patterns in a palette per world, faction or colony (a mining colony's own colors, a capital's), roof trims, beacons, signs in several languages and scripts mixed, as real cities have (human languages, and the peoples' own scripts where they live; the translation device reads those).
- [x] **2. City life** (done 2026-12-18, `src/city/life.js`, `src/flight/gpu-city-life-draw.js`, README "City life", `tests/city-life.test.mjs`, pictures `docs/cities/life*.png`; card only, one instanced draw, zero readbacks added; untested on a real card): ground traffic that queues at signals and jams in the rush hours (simulated within 330 m of the player, statistical beyond), cars stopping for the player's rover, flying cars and shuttles on stacked sky lanes (kept off the player's ship), ships landing and leaving on the pads, an elevated monorail on a timetable, pedestrians with a day's routine to the doors (within 170 m), workers and cranes in the yard and at the port, ad blimps with screens in the signs' scripts. *Left:* pedestrians as real sprites (the pilots' sets), turn signals and wheels, giving way inside intersections, the blimps' separate ads on each side, workers at solar arrays, shopfronts' interiors (job 5), and a real card's timings.
- [x] **3. City lights from orbit** (done 2026-12-18, `src/city/lights.js`, `src/flight/gpu-lights-draw.js`, README "City lights, smog and haze", `tests/city-lights.test.mjs`, pictures `docs/cities/lights*.png`, `smogDay.png`, `hazeDusk.png`, `hazeInside.png`, `earthNight.png`; card only, zero readbacks added; untested on a real card): the night side lit from a short list of sites (a generated city, any port by its people and economy, a seeded scatter of towns over the land with highways; Tamsin and Earth), continuous from orbit to the ground (the far level is a box a block, its windows an impostor with the near windows' own lit share), industrial smoke plumes lit by the star, a haze dome over big cities (glow by night, brown by day, thicker inside). *Left:* towns generated on demand (`townPlan` is the hook), clouds hiding the lights, the smoke's sorting, a real card's timings.
- [x] **4. Ambient city sound** (done 2026-12-18, `src/audio/city-ear.js`, `city-sound.js`, `city-synth.js`, README "City sound", `tests/city-sound.test.mjs`, scenes `docs/cities/sound/`, `tools/city-sound-render.mjs`): a distant roar from orbit down, beds by district and hour (traffic, crowd murmur, signs' hum, yard machinery, quiet stacks with a TV through the wall, clubs' bass bleeding at night, rain on the `o.post.wet` hook), 24 spatial voices from the sim (cars with doppler and horns in queues, buses' air brakes and chimes at their stops, the monorail, sky lanes and blimps, people's babble, footsteps and laughter, club doors, lamps, crossing ticks), a street-canyon reverb, the music ducked in dense streets, through the ambience slider. *Left:* nobody has listened to it (measures and spectrograms only), interiors' room tone and door muffling (stage E), real weather, speech tied to stage B2's lines, a real card's browser.
- [x] **A3. City conditions and weather** (done 2026-12-18, `src/city/conditions.js`, `src/flight/gpu-city-wx.js`, README "City conditions and weather", `tests/city-conditions.test.mjs`, pictures `docs/cities/wx*.png`, `docs/cities/sound/storm.wav`): a seeded climate per city and fronts on the clock, wet streets with the neon smeared, rain streaks, fog and low cloud over the towers, grayer daylight, wind in trees and smoke, lightning and thunder, people sheltering and umbrellas, slower traffic, lower sky traffic, the wet hook set, clouds hiding city lights from orbit. *Left:* snow and heat shimmer unseen, slanted rain, cockpit glass, a real card's numbers.
- [x] **City scale from the rover** (done 2026-12-19, `src/flight/beetle-scale.js`, README "City scale", `tests/city-scale.test.mjs`, pictures `docs/cities/scale/`): measured, the city's meters and the lens were right; the Beetle was too big (6.8 x 3.9 x 4.4 m, eye 3.9 m over the road). Now 0.65 of that (4.4 x 2.6 x 2.9 m, eye 2.5 m). *Left:* the rover's chase camera distance (15 m back, 5 m up) is unchanged; the rover bay's hangar and the stow animation were not re-looked at.

## Shipping on Steam

- **Background throttling off** (done in the spike: the window's `backgroundThrottling: false` plus Chromium's renderer-backgrounding and timer-throttling switches), so the game and
  its audio don't stall when the overlay or another window takes focus.
- **Open items from the spike:** *(done 2026-12-18: packaging, `electron/build-files.mjs` + `electron/electron-builder.json`, `npm run dist:linux`; F11 reported back, `fullscreen.onChange` in `electron/preload.js` and `src/platform.js`)*
  the shell serves the whole repo folder (a packaged build should bundle only the files the game loads, the same list as `precache-manifest.js`); `window.open` is denied.
- [ ] **A field-of-view setting** (PC players on Steam expect one): when it is added, switch the flat cab and strut art to the reference lens in the same change (`gpu-last.js CABOPT.cabPinned`, built and off; the user's call 2026-12-17), so the rover cab, the ship struts and the visor keep their size on screen instead of shrinking to a window. Today only the free camera's zoom changes the lens, and the cab is never drawn there (comparison: `docs/cab-lens/`).

## Everything on the GPU (for the Quest)

- **Coasts and rivers on the ground and the sea** (`coast.js`, ground rings with water in them; the sea over a surveyed coast or shallows): the card's ground refuses a ring with
  water in it and its sea does not draw over a surveyed coast, so Earth's lowlands are the processor's. A coast mask as a texture (a signed distance, made once per cell and kept)
  read by both shaders; about one stage for the ground and one for the sea.

- [x] **Shaders built for Direct3D 11 too** *(2026-12-30, untested on the owner's card as a whole warm-up: `docs/engine/d3d-shaders.md`, `docs/DECISIONS.md` 2026-12-30)*. The warm-up took 241 s on D3D11 (Chrome's and Electron's default on Windows) and left the sea on the processor. Tools: `tools/shader-build-times.mjs` (each program built cold, ranked, crash-safe, `--from`), `tools/shader-audit.mjs` / `glsl-audit.mjs` (the static ranking), `tools/shader-variants.mjs` (which part a program's build goes to). Fixes: one call site per heavy function across the sea, cloud, giant, air and models shaders; `noUnroll` on vertex shaders and down-counts; every pass kicked at the start of the warm-up; the shade pass out of the sea's pixel; the cloud march with one density call. Measured: sea mesh 139 → 37 s, far 122 → 34 s on D3D11 at the halfway point. Tests: `tests/d3d-shader-budget.test.mjs`, `tests/gpu-warm-prefetch.test.mjs`.
- [x] **One color output a program on Direct3D 11** *(2027-01-02 on SwiftShader and the local ANGLE D3D11 + FXC, untested on the owner's card: `docs/engine/d3d-outputs.md`, `docs/DECISIONS.md` 2027-01-02)*. ANGLE built a second pixel shader in the first draw of every pass with two outputs (about 120 s of FXC here in the loading screen, one after another, and hitches of up to 54 s here in play: the clouds' march, the sea's mesh, the terrain). The frame passes now draw one RGBA32UI output on Direct3D (the color and the depth packed, the frame's own depth buffer kept), unpacked by two one-output programs; the depth-alone draws and the nodes by one-output halves; the clouds' march and fogs packed. No converted program compiles anything in its first draw; the packing is bit-exact against the two targets (`tools/d3d-pack-exact.mjs`). Guard: `tests/d3d-outputs.test.mjs`.
- [x] **The Direct3D packing's frame cost** *(2027-01-02 on SwiftShader, untested on the owner's card: `docs/engine/d3d-outputs.md` "The frame cost", `docs/DECISIONS.md` 2027-01-02)*. The packed passes cost 3 to 5 ms a frame on the owner's RTX 3060 Ti: `packBegin`/`packEnd` asked the context for its color mask and scissor box (`getParameter`, a wait for the GPU process each, 30 to 39 a frame). They read the state cache's shadow now: waiting calls a frame with the packing on 30.4 / 39.0 -> 4.6 / 4.2 (calmHigh / underwater; off: 4.8 / 4.4, gl-check's budget), the pictures unchanged. `tools/d3d-pack-cost.mjs` (the waiting calls with their lines, wall against the card's own time, packed against not), `tools/d3d-pack-exact.mjs` sorts overflow and one-level byte differences itself, `gpu-frame-audit --q`, `tests/d3d-pack-syncs.test.mjs`.
- [x] **Direct3D 11 warm-up, round 3** *(2026-12-31 on SwiftShader and the local ANGLE D3D11 + FXC, untested on the owner's card: `docs/engine/d3d-shaders.md` "Round 3", `docs/DECISIONS.md` 2026-12-31)*. The giant cloud map's shader builds again (`compose()`'s new argument). Every program built through `buildProgram`, taking the warm-up's kicked program (SwiftShader, fake parallel: 282 links → 149, 119 adopted, 1 cold); programs still building deleted only once built (the retry freeze); every pass and item kicked in the first frames; blind status queries counted in the diagnostics. The shade pass a clear under the mean sea (its point was NaN; identical pictures, about a quarter of an under-water frame on SwiftShader). Found: ANGLE D3D11's draw-time pixel shaders (`tools/d3d-variants.mjs`), the noise table's lattice period. Tests: `tests/d3d-shader-compile.test.mjs`, `tests/d3d-program-pool.test.mjs`.
- [x] **Direct3D 11 warm-up, round 2** *(2026-12-31, untested on the owner's card: `docs/engine/d3d-shaders.md` "Round 2", `docs/DECISIONS.md` 2026-12-31)*. The clouds' noise from a 128^3 lattice texture (`wx-noise.js`, the processor's rain twin on the same lattice), every loop of the near sea's fragment shaders at most two deep once calls are in (the cells and the shore search flat), the pooled fog and the canyons a pass of their own (`SEA_FS_CLOUDF`), the nodes' shade from the shade pass's node mode, the near sea's programs kicked at the warm-up's first step biggest first, `noUnroll` by the card's backend (`?looprule=`). FXC under Wine here (`tools/fxc-wine.mjs`): the near sea's six programs 78 s of processor time against round 1's 268 (cloud layers 138.5 to 24.5, nodes 38 to 0.5), the whole warm-up's 131 programs 123 s. `tests/d3d-shader-structure.test.mjs`.

## The main menu and the editor (planned 2026-12-08, in this order)

> **The ship editor is retired (2026-12-15).** Modeling is done in Blender now, brought into the game with
> `tools/model-import.mjs` (exports in `assets/models/<id>/`, see `assets/models/README.md`). `editor/index.html`,
> `src/editor/` and the `tests/editor-*.test.mjs` files are gone, and so is Ship editor on the DEVELOPER page. The
> editor items below are kept as a record of what was built; the open ones are marked retired and will not be done.
>
> **Four developer pages are retired (2026-12-16):** Feed gallery, Ship tester, Ocean preview and Ship layout (`dev/gallery.html`, `dev/tester.html`, `dev/ocean-preview/`, `dev/ship3d.html` with `tools/ship3d-viewer.mjs`), and the staged scenarios they shared (`src/dev/scenarios.js`). `data/ship3d.json`, `src/ship3d/` and the `tools/ship3d*.mjs` checker and DXF stay. The items below that mention them are a record.
- [x] **The main menu and the options reorganized, with real volume settings.** The main menu is Continue, New career,
      Options, Developer; Options is Audio, Video (the old Graphics screen plus the UI's size, the screen fit and the FPS
      counter), Game (the old general options: controller, inverts, reticle, version), Controls, Save data (export and
      import progress), Fullscreen, the same in the main menu and the pause menu; Developer links Audio tests, Ship
      editor, the feed gallery, the ship tester, the fauna calls, the ocean preview, the ship layout, the alien gallery and
      GPU parity (the feed gallery, ship tester, ocean preview and ship layout are retired, 2026-12-16; Speeder racing was added), each with a line while picked, dimmed with a note when its page isn't in the build. Audio has Master,
      Music, Effects and Ambience (0 to 100 in steps of 5, 100 the gains the game always had, a squared taper) and a Mute
      the M key and the SND button agree with, each level kept in the browser and applied to the audio graph live.
      *(done, untested: in a browser by script only: every page and back, the pause menu's options, the gain nodes' values
      per slider, levels kept over a reload; `dev/audio.html` comes from another branch, so its item is dimmed here;
      the score files not yet wired into the game (`src/audio/*-score.js`) will need routing to the music bus
      (`FlightAudio.bus.music`) when they are)*
- [x] **A main menu** when the game loads: Continue, New career, Ship editor, Options (the graphics and controls
      screens), exporting and importing progress; pad, mouse and keyboard as the pause menu. Behind it, a station small
      in the distance with a planet beyond, its lights blinking, under film effects (grain, color fringing, scan lines,
      a slight flicker), in the mood of Alien Isolation's menu but the game's own. A trailer (an attract mode flying
      through the game's places) maybe later. *(done, untested: a spire station 60 km off in front of Mavis 1102, the
      camera drifting; New career asks with No picked and offers the export first, and starts over in the same
      galaxy; Ship editor opens `editor/index.html`, dimmed with a note while the build has no such page; the walk's
      touch controls out of the way under it; Main menu on the pause screen; `?skipmenu` straight aboard)*
- [x] **Five main-menu backdrops, one picked at random each time the game opens** (never the same twice running; the
      last in localStorage), the film look, the title and the items as they were, the slow drift in each: 1 Sagan Spire in
      front of Mavis 1102 (as it was); 2 Tsiolkovsky Station over Earth's lit limb, Africa below; 3 an outpost at Pluto
      with Charon and the Sun a bright point beyond; 4 Earthrise over the Moon's cratered ground, black sky, Earth half
      lit; 5 the air at Sagan Spire, its pads' traffic arriving and leaving, Aero-glints and Vesper Rays about.
      `?menuscene=1..5` (or an id) picks one for testing; the scene showing is on `<html data-menu-scene>` and
      `window.__menuScene`, not on the menu. *(done, untested: checked by Playwright screenshots only; Charon is drawn
      three times its size and Earth in scene 4 six times, to read at 320×180; scene 5's 3D is drawn eight times a
      second, about 30 ms a frame; the Huygens Carrier was tried for it and left, its envelopes hiding its deck)*
- [x] **Ten more main-menu backdrops (15 in all) and a scene selector.** 6 Sagittarius A* (the lens bending a core's
      crowd of stars and a hot disk into a ring, a ship for scale); 7 a station at a generated black hole, a companion
      star lensed into arcs; 8 Saturn's real rings in perspective, a refinery orb in front; 9 the deep of Mavis 1102,
      Knockbells glowing green, lightning webbing across now and then; 10 an asteroid belt outpost, a miner working a
      rock; 11 Sirius, a station silhouetted against A, B a point beside it; 12 a ship in a hangar, the camera circling
      it; 13 Jupiter with Io crossing, a habitat cylinder; 14 Luna's drum and a queue of ships slipping into its slot; 15
      Earth eclipsing the Sun, the ring of light through its air (the flight's worlds draw none round a disc lit from
      behind: added for the menu in `menurender.js`, no other view changed). DEVELOPER, MENU SCENES: the numbered list,
      choosing one fades the backdrop to black and the new scene in (half a second each way, no reload); `?menuscene=1..15`
      and the random pick (never twice running) take all fifteen. *(done, untested: checked by Playwright screenshots
      and frame times only; liberties with scale: Sirius B brought in from 20 AU, Jupiter 3 times and Io 3.5 times their size,
      the Knockbells a few hundred meters off, Saturn's station 21,000 km over the ring plane; scene 12's 3D is about
      28 ms a frame at 8 a second, scene 5's older cost being about 30)*
- [x] **The editor, with a prefab library at its core** (`dev/` page, linked from the main menu): objects made of parts
      (boxes, wedges, cylinders, hull sections from outlines), moved, rotated, scaled, mirrored and grouped; any object
      saved as a prefab and reused, every copy following its prefab unless unlinked; snap points on objects to join
      them; whether each is solid (collision) and its mass. Your designs in their own folder (`designs/`), not
      `proposals/`; drafts kept in the browser, Export writing the files. *(done, untested: the page is
      `editor/index.html`; Export downloads the files, for you to put in `designs/<id>/`)*
  - [x] Its core (`src/editor/`, no page yet): designs of parts, groups and prefab instances; the primitives, sweeps
        (a profile along a path, scaled and twisted) and chamfers; moving, turning, scaling and mirroring in world,
        object or camera space about a pivot; coordinates typed in, rounded to a chosen tolerance, and the snap nudge
        (exactly the snap increment, nothing rounded); snap points and joins; solid and mass; prefabs (nested,
        unlinked, carried between designs); undo and redo; saving, and the export as a ship proposal. *(done,
        untested: the page is built on it next)*
  - [x] Its page (`editor/index.html`, `src/editor/ui/`): perspective, top, front and side views (one or four) drawn
        by the game's own rasterizer and finishes, at the window's resolution or the game's 320×180; a grid, the axes
        and gizmos (move, rotate, scale, by axis, in world, object or camera space); objects, faces and edges picked;
        positions typed in to a tolerance, the snap nudge (buttons and keys), turns by an angle about X, Y or Z in any
        space and pivot; primitives, the sweep (a profile picked or drawn, a path of points, scale, twist, caps), the
        chamfer; duplicate, delete, group, mirror; snap points and joins; solid and mass; prefabs made, placed, edited
        (every copy following) and unlinked; undo and redo; drafts autosaved in the browser, Open, Save, Export and
        Import, Export for the game; a help overlay. *(done, untested)*
  - [x] **Reference images** under the Top, Front and Side views (a picture per view from disk or from the concept
        art in `assets/concepts/ships/`; position, scale with a two-point set-scale helper, turn, opacity, flip, show,
        lock, behind or in front; saved with the design, kept out of Export for the game). *(done, untested)*
        - [-] RETIRED: A reference as a camera-facing plane in the perspective view (optional, not built).
  - [-] RETIRED: Left from its review (minor): Stop after an undo or redo during Play leaves the axes at the played angle (and
        it's saved); Export for the game names the folder and finishes after the design's first name, not its
        current one; a fresh page shows "saving…" while nothing is being saved; the README says camera-space Z
        points toward you (it points the way the view looks).
- [x] **Textures in the editor:** the ship finishes are 16×16 palette tiles, so a pixel painter: add, paint, recolor,
      delete a finish, and apply it to a part or a face.
  - [x] Its core: finishes in the game's own format, pixels painted and filled, palettes edited, a finish applied to
        a part or a face; a texture library exported to a file and imported elsewhere; the game's own finishes
        brought in from a ship's `materials.json`. *(done, untested)*
  - [x] On the page: the design's finishes and the texture library (kept in the browser), new, duplicate, rename,
        delete; a pixel painter (pencil, fill, picker; palette colors by hex, added, removed; a tiled preview;
        tileMeters, glow, glass); applied to parts or faces and seen in the views; the library exported to a file and
        imported in another browser; the game's own finishes copied in. *(done, untested)*
- [x] **Everything in the proposal format opens in the editor, and Codex's pack with it** (`proposals/codex-editor-assets/`:
      fourteen models, 114 finishes, Codex's own editor for reference). *(done, untested)*
  - [x] Import (core, `src/editor/proposal.js`): a proposal's geometry and materials as a design, turned into the
        editor's frame (Y over, loops turned round, outward kept); the exterior gathered into named parts by its ids'
        stems, names or editorId and by what touches, points welded; every fitting the pack uses a part (beveled and
        plain boxes, panels with a depth, flat polygons), the interior's in a group for each room; each face's finish
        kept and the finishes added; rooms, portals, windows, interactions, ladders, shafts, landmarks, spawn, every
        other field, unread records, actions and wiring kept untouched and written back by the export, which writes a
        fitting still its shape as its record. Tested on all fourteen models and the game's proposals: import, export,
        the same records within rounding, the same finishes, the kept data back, the frame turned the right way.
        *(done, untested)*
  - [x] The Catalog on the page: one click opens any of the pack's models or the game's own proposals as a new design
        (the current one kept); Import from the game picks a geometry.json and its materials.json from disk. Big ones
        stay usable (the tree makes only the rows in sight; each part's polygons kept between redraws); a draft too big
        for the browser's storage is said to be and the other drafts are left alone. The Latchwing, the biggest, opens
        in about a quarter of a second and redraws in under a tenth. *(done, untested)*
  - [x] **Game assets in the Catalog:** every 3D thing the game builds in code (ships and cockpits, the eight station
        kinds, the aerostats, the bastion, the settlement, the skiff and the Beetle, the fauna at four frames, the loose
        objects and ground details) opens as an editable copy (editing it doesn't change the game), in meters, Y turned
        over, plain colors as plain finishes, lamps and glass kept; Spar's own `spar.json` opens too. The review's fixes
        with it: drafts seen across tabs, a lost texture library said so, an empty room's group, every proposal file
        kept, the catalog's drafts named by source, the missing-materials message kept. *(done, untested)*
  - [x] The pack's finishes: one action adds them all to the texture library (the same one not doubled, a different
        one of a taken name kept under a new name), to paint and apply. *(done, untested)*
  - [x] Cutaway and deck views: the rooms drawn as the game builds them, seen from inside; a cut along any axis
        (clipped, the hull opened, its outline drawn), picking and editing what's inside; the deck view, the top view
        looking down into a deck's rooms. *(done, untested)*
- [-] RETIRED: **Union and cut:** parts merged into one object, the faces buried inside removed and the seams joined; one part
      cut out of another (windows, door openings, intakes).
- [-] RETIRED: **Axes:** an object's rotation axes shown in the editor and working in the game: a station turning on its axis,
      a thruster gimballing on its own within limits.
  - [x] Axes as data on objects, with limits, a speed and a preview angle (`src/editor/axes.js`), and in the export.
        *(done, untested; shown in the editor's page and working in the game still to come)*
  - [x] Shown in the editor's page: a ring and an arrow on the axis, its limits drawn, its turn previewed with a slider
        or played at its speed. *(done, untested; working in the game still to come)*
  - [-] RETIRED: When this stage comes, read Codex's format for the same thing first: the `drives` in
        `proposals/codex-editor-assets/catalog-assets/*/editor-wiring.json` (the Latchwing's twin drives: pivot, hinge
        axis, travel limits by gear, the parts that move, the exhaust) and its editor's
        `proposals/codex-editor-assets/editor-source/ship-editor/drives.js` and `wiring.js`. The editor already keeps
        each proposal's `editor-wiring.json` and writes it back untouched.
- [-] RETIRED: **Wiring:** switches, buttons and panels (prefabs too) wired to what they work: lights on and off, a door or the
      rear hatch opening, a thing activated; with interlocks (a hatch that won't open unless another is shut) and
      sequences (cycling the airlock: the inner hatch shut, the chamber emptied, the outer hatch opened), each step
      timed. Written as the hull controls the game already runs (`src/ships/controls.js`, as the Latchwing's), so a
      wired ship works on board as soon as it's in. Read Codex's wiring format first, as the reference:
      `proposals/codex-editor-assets/catalog-assets/*/editor-wiring.json` (nodes, links, surfaces, drives, components;
      the rover bay's is the fullest) and its editor's `editor-source/ship-editor/wiring.js` and `drives.js`; a
      proposal's `editor-wiring.json` is already kept by the editor and written back as it was.
- [-] RETIRED: **Parts from CAD:** import DXF meshes (3DFACE, polyface meshes, MESH), STL and OBJ (solids converted to a mesh
      in the CAD program on export, kept coarse), the units read and scaled to meters, points welded, faces turned
      outward and flat triangles merged back into faces; 2D polylines as sweep profiles; re-importing a revised part
      keeps its place and finishes. And parts exported back out as DXF.
- [-] RETIRED: **Stairs and ramps:** floors that slope, walked smoothly (stairs drawn as steps), headroom kept, the crowds
      using them; drawn into floor plans in the editor. Ladders and lifts already work.
- [-] RETIRED: **Interiors in the editor:** floor plans per deck (rooms, floor and ceiling heights, doors, windows), fittings
      placed from the prefab library, and a walk-through. (A proposal's rooms are shown, kept and written back now,
      the deck view looks down into them, and its fittings are parts in a group for each room; editing the rooms
      themselves is still to come.)
- [-] RETIRED: **Test flight:** from the editor, the game opens on a sandbox with the ship as it stands (at a station or near a
      world, the career untouched), Escape back to the editor; the ship's mass, thrust, cockpit eye point, gear and
      weapon mounts set in the editor.

## From Codex's December review (2026-12-02)

### Correctness bugs (confirmed)

- [x] The Wanderer sandbox writes the playable career (`save()` and the page-hide save ignore `game`). *(done, untested)*
- [x] Stowing the rover saves mid-way: the flight saved with the rover still out, the cargo already in the hold.
      Save once, after the whole stow. *(done, untested)*
- [x] The terrain cache keys a body by its local ID (`p0`), so another system's ground can be drawn. Key it by
      system, body and terrain revision; check the dressing and texture caches the same way. *(done, untested)*
- [x] A ship can set down on a water world: make it all sea to the flight, as the map says. *(done, untested)*
- [x] A few settlements stand on open water (about 1 in 300): pick a dry site, keeping the port's ID. *(done, untested)*
- [x] The atlas counts `earthlike` (the generator says `earth_like`), so earth-like worlds don't count as water. *(done, untested)*
- [x] The Beetle's leftovers are a bare number: a pallet's minerals become lab samples after a refit. Keep them by
      kit or commodity, with the fraction. *(done, untested)*
- [x] A hovering lab gathers: gathering needs the wheels on the ground. *(done, untested)*

### Resuming

- [x] Probes in flight, the coverage so far, a ship on its way to the rover and the rover's return to the helm are
      lost on reload: save them, or cancel them plainly on loading. *(done, untested)*
- [x] Reloading inside a job on foot drops the encounter: a checkpoint at entry. *(done, untested)*
- [x] An export of the real game's progress (career, flight, fleet, discoveries), with the same checkpoint. *(done, untested)*

### The Beetle as a vehicle you sit in

- [x] Six-wheel steering from one curvature: front and rear axles in counter-phase, the middle straight; the
      path and the wheels agree. *(done, untested)*
- [ ] The cab drawn in 3D through the lit cockpit pass (seat, wheel, console, canopy pillars), from the model's
      own eye point; the wheel turns with the steering.
      *(Moved to DONE.md: done by the Trailglass Beetle's real cab and cockpit view; see the Beetle item in TODO.md.)*
- [x] The aft camera from the model's lens (now 0.30 m, the housing ~1.1–1.2 m up), on its own monitor. *(done, untested)*
- [ ] The suspension solver in the game: each wheel on its own ground; parked entry kneels, opens, boards,
      seals and rises.
      *(Moved to DONE.md: done by the Beetle's rig, six stations on the suspension, kneeling and the airlock; see the Beetle item in TODO.md.)*

### Water, fauna, the giant, the galaxy

- [x] The finite Milky Way as a versioned world model in its own profile (see the finite galaxy item below). *(done, untested; its saves keep the `terrarium.mw1.` keys and the `milky-way-v1` tag)*
- [x] Split `src/ui/pilot.js`: the rover's entry, stow and sampling first. *(done, untested: its fit, kits, gathering,
      the ship's recall, unloading and the wave scanner are in `src/ui/pilot-rover.js`; boarding and stowing stay, as they
      change what you're flying and the panel)*

## Decided 2026-12-05 (the galaxy, terrain, HUD)

### The new galaxy (replaces the galaxy-map items you listed; following the galaxy map spec and the density file)

- [x] A new galaxy, the Milky Way, for new careers. Z is height (the
      third coordinate); Sol at (0, 0, 0) on the grid; the core 26,000 ly away; the bar's near end at +28°
      galactic longitude; arms placed from published maps (two major, two minor, the Orion Spur through Sol);
      a thin and a thick disk and a sparse halo. *(done, untested)*
- [x] Star counts per ~20 ly cube drawn at random around the density (seeded), scaled by the cube's volume; the
      project's own integer hash, not Math.sin, so every browser builds the same galaxy. *(done, untested)*
- [x] The galaxy map per the spec: 140,000 ly zoom-out, the zoom tiers of stars, labels, stems and footprints, the
      powers-of-ten grid, Sol and the selected system exempt from culling, the grid 1 ly under a selected system.
      *(done, untested: src/flight/galview.js works it out, src/flight/galmw.js and src/render/galmacro.js draw it, on
      the Canvas 2D; a budget of 3,000 stars loaded a few cubes a frame; the whole galaxy cast from its density map on
      the plane plus 24,000 proxy points, faded in from 150 to 1,000 ly; the arms, Sol, Sagittarius A* and the settled
      regions named zoomed out; every catalog star found by the search at any distance, the map flying there)*
- [x] The Milky Way in the sky of its systems: the band from the galaxy's light as seen from where you are (the
      density summed to the galaxy's edge through the dust: bright toward Sagittarius, a dark rift along the plane,
      dimmer toward the anticenter, a glow over one side from the rim), the core in its true direction, the
      catalog's stars by their real magnitudes from anywhere (Sirius the brightest from Sol), and a system's own
      frame (Sol's ecliptic) turning all of it. *(done, untested)*
- [x] The flight view is drawn mirrored (its camera takes right as up × forward, a left-handed frame; the system
      map's 3D views are right-handed): Earth's continents, the real sky and the planets' turning all show as in a
      mirror. Make the flight camera right-handed throughout. *(done, untested)*
- [x] Mavis 1102 in a system of its own: not Sol, not a well known star. *(so it is: the nearest settled generated
      system to the start with a gas giant (`mavisAt`, src/space/authored.js). When the Milky Way comes, keep it to a
      generated star, clear of the real ones.)*
- [ ] The renderer on the GPU (WebGL) if it can be done, keeping the pixel look. *(stage 1 done, untested on real
      graphics cards (tried only on SwiftShader, the processor standing in for one): GRAPHICS → RENDERER: GPU, by
      hand only, SOFTWARE the default; the stars, the solid worlds without rings, their air and the specks among them
      drawn by WebGL2, the same pixels, where it's quicker than the processor; no WebGL2, a lost card or a failure and
      the processor draws the frame. Stages 1 (the giants) and 2 (rings and ringed worlds) are done too; next the seas and
      clouds from orbit, then proving it all on real cards and an AUTO.)*
      *(Moved to DONE.md: the card renderer is the default path now; what is left of it is the GPU roadmap's list and the real-card checks in TODO.md.)*

### Terrain and the rover (the terrain/SRV spec, adapted to the 3D planets the game already has)

- [x] Ridged spines and stamped craters in the height function, the craters the texture draws; a shared slope;
      seeded by system and body. *(done, untested)*
- [ ] The six-wheel chassis as data: counter-steering, grip by gravity, a slope limit, each wheel on its own ground.
      *(counter-steering, grip by gravity and the slope limit (34°) done, untested; each wheel on its own ground is the
      suspension solver's, above)*
      *(Moved to DONE.md: the Beetle's six stations on the suspension and each foot finding its own ground are in.)*
- [x] The rover rolls and pitches in the air (thrusters), the player leveling it before touchdown. *(done, untested)*
- [x] The wave scanner on the rover's dash, with directional sound. *(done, untested)*

### HUD and controls

- [x] The radar: check the flip (it looked flipped top to bottom and turned 90° anticlockwise). *(done, untested: it read the blips against the ship's axes in the frame it flies in, a world's turning frame or a station's, so it turned with that frame; now the world's axes)*
- [x] Automatic leveling near the ground: a switch on the ship's panel (FUNCTIONS). *(done, untested)*
- [x] Chase view: the reticle, the horizon line and the speed fence placed for the chase camera, along the way
      the ship is moving. *(done, untested)*
- [x] The hardpoint dots orange. *(done, untested)*
- [x] Hardpoints out and in with X; a setting for whether the fire triggers put them out. *(done, untested)*
- [x] A compass for flying near worlds (a heading tape along the top of the view, as Elite's). *(done, untested)*
- [x] The hardpoints' HUD when they're out, as Elite's: curved brackets either side of the reticle, the primary
      group's weapons down one side and the secondary's down the other, each with its ammunition or charge. *(done, untested)*
- [x] Hardpoints sized (small, medium, large, huge) and slots sized the same; a weapon fits a slot its size or
      bigger; more than one kind of weapon on a ship; weapons bought, sold and moved between slots at a station's
      outfitting. *(done, tested: each ship type's hardpoints have sizes and places; each holds its own weapon (src/flight/loadout.js); old saves' one laser is made over onto each hardpoint; the OUTFIT tab is folders: hardpoints, utilities, and the other slots, each a level down, with the controller, keys and mouse on one model (src/flight/outfitmenu.js), docs/outfitting/. Left: the mounts are still ship-wide; fire groups still hold "the weapons" and "the mining laser" as two items; no ship has a huge hardpoint yet)*
- [x] A fire groups panel, as Elite's: each weapon set to the primary trigger, the secondary or neither, in groups. *(done, untested)*
- [x] Weapons fire with a little jitter and spread rather than dead straight (to be gone over). *(done, untested)*

### Mavis 1102's fauna (from your sheets, once the giant is in a good spot)

- [x] Aero-glint, Vesper Ray, Keelhook, Knockbell, each from its sheet (`assets/concepts/fauna/<creature>/<creature>-sheet.webp`), at its
      pressure: the Aero-glint's adults huge (56 m) with their spawn as swarms of specks round them; the Keelhook gripping
      hulls in the storm; the Knockbell's double knock its vanes snapping shut. *(done, untested)*
- [x] **The Knockbell from your Blender model** (`assets/fauna/knockbell/`, `KNOCKBELL_HANDOVER.md`): imported (`tools/fauna-import.mjs`: bones, morphs, motion), both levels
      by distance, posed on the processor and drawn by the models' pass on the card (`src/flight/gpu-skin.js`), your motion, height formula, spine, glow; its double knock is
      the two snaps a second apart (no other call). The procedural one is archived (`src/flight/fauna/archive/knockbell-procedural.js`, `?knockbell=procedural`).
      *(done; pictures in `docs/fauna/knockbell/`; `tests/knockbell-model.test.mjs`)* Left rough: a creature coming out of the haze is not faded (drawn whole at its edge,
      where it is under four pixels, so it shows as its dot first); the glow's lights on the processor are placed by its rest shape, not the swaying spine; the posing is on
      the processor (a full level about 0.8 ms and 1 MB a frame): the bones and morphs could move into the vertex shader for the Quest's two eyes.

## Places made by hand

- [x] **An ice giant beside Mavis 1102** *(done 2026-12-28 on SwiftShader, untested in play and on a real card: `docs/ice-giant/README.md`, `tests/ice-giant.test.mjs`; the real-card check is in TODO.md, Waiting)*: the next world out from Mavis 1102,
      in every galaxy, as an ice giant: light blue and turquoise with white bands and touches of other colors here and there. It keeps the generated
      system's name for it. (One like it was seen in Codex's preview, whose galaxy is new at every load, so that one is lost; the pause menu now shows
      the galaxy's seed, so a world seen again can be found.) A close match found since: Wren 4061 g, an ice giant of 10.61 Earth masses, 29,113 km
      across its radius, 0.51 g, 161 K, a day of 16.1 hours, tilted 16°, no rings, one moon; pale blue with white streaks and bands. *Built:* in the
      Milky Way it is Gauss 2724 f (the icy world just past Mavis 1102, remade; where no world lies past Mavis, one is added); those numbers, one small
      icy moon; its look on the card from orbit (`looks.js mavis_ice`: soft bands, turquoise, white bands and streaks, lavender, sea-green and gold
      touches, a faint dark storm and spots) and its air descending (the giant air in its colors, hazier and colder layers, methane taking the red out
      of the light deep down, card only); no fauna, no aerostats; planetshine from its map. Saves: every port where it was, a save sitting at the
      world it was made from keeps that world as generated (flight saves and the voyage's snapshot, `STATE_VERSION` 13).

- [x] **Sol**: the Solar System made in full, everything in it. The Sun; all eight planets; the dwarf planets
      (Ceres, Pluto and Charon, Eris, Haumea, Makemake and the rest); every major moon and the many small ones;
      Saturn's rings and the other giants' ring systems; the asteroid belt, the Trojans and Hildas, the near-Earth
      asteroids; the Kuiper belt and the scattered disc; the Oort cloud far out. Real sizes, orbits (their
      eccentricities and inclinations, at an epoch) and looks, placed where Sol is in the galaxy (with the finite
      Milky Way, or as a named system until then). *(done, untested: the Sun; the eight planets; the dwarf planets;
      sixty-odd moons, the major ones and many small; Saturn's real bands and gaps, and Jupiter's, Uranus's, Neptune's,
      Haumea's, Chariklo's and Quaoar's rings; the main belt's families clear of the Kirkwood gaps, the Trojans and
      Hildas with Jupiter, the near-Earth asteroids, the Kuiper belt with its plutinos, the scattered disc, the Oort
      cloud's near edge (2,000 to 5,000 AU; beyond, the sky); real sizes, Kepler orbits and IAU poles, the planets where
      they are on 2026-12-06 when a career begins; at the Milky Way's origin, its frame the ecliptic; its ports placed
      by hand. The looks done too: every look sol.json names, in a registry of looks (`src/render/looks.js`) that
      Mavis 1102 and Damian 1020 are in too, unchanged; the giants' real bands, storms and weather, Venus's and Titan's
      hazes, Earth's real continents and seas from Natural Earth's map (`tools/earth-map.mjs`), the Moon's maria, Mars's
      markings and caps, the moons' and dwarfs' own faces, the real craters stamped in the ground. Haumea is drawn
      round: its elongated shape waits for the renderer and the ground to take ellipsoids.)*

- [x] **Flying inside the gas giants: gusts, the great storm, auroras** *(built 2026-12-28 on SwiftShader, untested in play and on a real card: `docs/giant-polish/README.md`, `tests/giant-gusts.test.mjs`, `tests/giant-greatstorm.test.mjs`, `tests/giant-aurora.test.mjs`)*: (1) gusts that push a ship about whether it flies through the air or drifts with the wind (the owner: "only turbulence when traveling"), with flight assist on as well as off, and turn and shake it, stronger in shear, storms, fast wind and deeper down; `giant-gusts.js gustAt` for the Redline Burn to read; a smooth camera shake. (2) A great storm on Mavis 1102 and every generated giant, from the seed: a round cyclone with a clear deep eye, a towering eyewall, the fastest winds and its lightning, two or three spiral bands; in the winds, the air's settings, the face from orbit and the cloud map. (3) Polar auroras over every giant, card only: hydrogen pink to violet curtains on an oval round each magnetic pole, from orbit on the night side and over the limb, and in the sky from inside the upper air.

## Requested (the latest list)

### 2026-12-06

- [x] **Oriented to the pad to dock, and the pad in the radar's place:** manual docking asks the ship to lie along the
      pad and be level with it, within a tolerance; within a distance of the pad given, the radar morphs into it, the pad
      held still and the ship shown over it in 3D, live, as it hovers and lines up. *(done, untested)*
- [x] **Holograms that show only what faces you:** the target's and your ship's holograms drawn as solid holograms,
      only the side toward the viewpoint; a targeted world's hologram without the scan-line look, its north up. *(done, untested)*
- [x] **The rover deployed only at ports on the ground:** not from a station in space, an ocean port or one on the
      water, or an aerostat in a giant's air; only from a port standing on terrain (a settlement, a surface station). *(done, untested)*
- [x] **The glide after dropping from gravity drive at a world:** dropping out toward a target on a world (a port, a
      settlement, a marked spot), the ship glides on down toward it in its own fast, steep descent, the controls
      limited to steering it; the glide ends by itself once it's come near the target. Worlds only. *(done, untested)*
- [x] **Asteroid belts to go to:** now they're only on the system map (not in the 3D system: nothing to drop to). Make
      each a place: clusters along it to drop out at from gravity drive, the rocks to fly among and mine (ice, or rock and
      metal, as the map says), resource extraction sites and pirates as in the rings, and an outpost in a hollowed rock. *(done, untested)*
- [x] **A cursor on the system map and the world view.** A round cursor moved with the stick picks things on
      screen, instead of cycling through them one by one. Over something, it splits and morphs into the four corner
      brackets used now. Plotting a course to a world or station from the system map is a hold of A, with the
      filling ring the galaxy map uses. *(done, untested)*
- [x] **Controller prompts everywhere while a pad is connected.** Every function shown on screen names the
      controller's button, not the key. *(done, untested)*
- [x] **Up to 10 lettered fire groups (A–J).** In each, any weapon or utility fitted (guns, the mining laser,
      chaff, shield cells, the heat sink launcher, the ECM) goes on 1 (the right trigger), 2 (the left) or neither. *(done, untested)*
- [x] **The Vesper Ray in game,** to look at (see Mavis 1102's fauna). *(done, untested)*

### Controls

- [x] Invert free look, X and Y each, apart from the ship's own aim inversion (and both axes of the ship's aim). *(done, untested)*
- [x] **The sticks' buttons as modifiers, like A/B/X/Y held.** LS held shows the A/B/X/Y functions on screen; RS
      held shows the D-pad functions. LS also works with the D-pad for players who don't mind reaching over. While
      a stick is held, A/B/X/Y take the D-pad's place in the middle, and the D-pad's functions show as single
      direction buttons farther out, clear of them. Every overlay a modifier brings up is translucent. Clicked and
      let go, each stick button still does its own job; held, it doesn't (as A/B/X/Y behave now). *(done, untested)*

### HUD

- [x] The reticle can be turned off, or drawn as a dot. The weapons' aim dots show either way. *(done, untested)*
- [x] Radar contacts keep one shape whichever way the ship faces: a hostile is a triangle pointing up (north). *(done, untested)*
- [x] Targeted planets, moons and stars as holograms in the target panel (their texture kept, but holographic, like
      ships and stations). *(done, untested)*
- [x] Name the star ("Achebe A"), never "the star". *(done, untested)*
- [x] Messages from the middle of the screen move to the upper left, clear of the modifier overlays. *(done, untested)*
- [x] A meter like the gravity drive drop's when coming up on a star's drop radius. *(done, untested)*
- [x] The pitch ladder's degree lines fade out at the edges, as the gravity drive fence posts do. *(done, untested)*

### System map

- [x] Stars pixelated like the planets and moons, with their own texture showing. *(done, untested)*
- [x] A body with a settlement shows only the orbit dots: no house icon on a stem (that's for orbiting stations). *(done, untested)*
- [x] The map as a tree: stations orbiting the primary hang south of it; anything orbiting a body that isn't the
      primary stems out to its right; a body's stations come first on its stem, then its bodies. *(done, untested)*
- [x] Station icons by station type (to be drawn), and a settlement icon that looks like a ground settlement. *(done, untested)*
- [x] More than one station and settlement in a system (now each has one station and one settlement at most). *(done, untested)*

### Galaxy map

- [x] The plotted route updates as you travel: jumps made shown as a gray dashed line back to where the route was
      plotted from; the jumps left solid, turning dashed past where the fuel runs out (if none is scooped on the
      way). *(done, untested)*
- [x] **A finite galaxy, the Milky Way's real size:** its real diameter and thickness, Sagittarius A* (a
      supermassive black hole) at its center, real star data and well known systems where they really are (Sol,
      Betelgeuse, Polaris and more), with real body sizes, rings and belts (and the Oort cloud). No endless
      faction spheres. *(done, untested)*
- [x] Galaxy map: the stems and footprints read clearly in both views (brighter, the footprint larger), and the
      realistic view draws each star as it really is: its spectral type's color (O to M, white dwarfs, neutron
      stars, black holes; real stars by their catalog type, giants and supergiants included, a pair by its
      brighter star), a size by its radius on a compressed log scale (a dot for a red dwarf up to an 8 pixel disc for
      a red supergiant, the same at every zoom), and a small legend of the types and sizes. *(done, untested)*
- [x] Galaxy map: the far cutoff of the stars in front of the camera (150 ly, 200 from 500 ly out) is the star's
      distance from the camera's eye, not its depth along the view axis. *(done, untested)* At the default tip a map
      zoomed out past about 300 ly has the camera well over the plane, so few plane stars are within reach: the
      foreground stars come back as the camera is tipped low.
- [x] Galaxy map: only systems within a radius of the grid's center (the focus, where the selection sits) get a stem
      and footprint, the rest are just stars, the stems fading out toward the radius's edge. A slider in the map's
      filter panel (VIEW group, "Stems out to": off, 2 to 100 ly) sets it, kept with the record; it starts at 10 ly
      (`STEM_RADIUS_DEFAULT`, `src/flight/galview.js`; the player will choose the default). *(done, untested)*
- [x] Galaxy map: five other ways to mark a settled system, each live behind a setting (the filter panel's "Settled
      mark" row, kept with the record; `docs/galmap-markers/` has a sheet of the same view in each): slow, faint
      dots; a steady ring; a soft halo; a station glyph; a stem tick; a colored footprint. Today's orbiting dots stay
      the default. *(done, untested)* **Open:** the player picks one (or none, and the rest are then removed).
      The player has picked: the colored footprint (by the main faction's color) is now the default, and with no stem
      a system shows just its star (the pale mark beside it is gone); the others stay. *(done, untested)*
- [x] Galaxy map: the controller's Y combinations (search, bookmarks, clear route, system map, view, recenter) work with
      the filters, the route settings or the bookmarks open (they came after the panels' own D-pad steps, which
      swallowed them; Y+D-DOWN also moved the panel's row). *(done, untested)*
- [x] Galaxy map: system names in the realistic view as in the standard; a System names row (VIEW group, on, both
      views). Your own system shows its name with a ship icon on a rule under it instead of "YOU" (stem kept).
      *(done, untested)*
- [x] Galaxy map: Faction bubbles (VIEW group row, on to start): a transparent bubble round each settled system in its
      main faction's color, radius by population on a log scale, each faction's bubbles one union (no seams), a rim on
      its outer edge only. *(done, untested)* Tests: `tests/galmap-names-bubbles.test.mjs`.
- [x] Galaxy map: **Territory: HAZE or BUBBLES** (a VIEW row on the DISPLAY page, a picker like the settled mark's, kept with
      the record as `galTerritory`; `?territory=bubbles|haze` overrides it for testing; **HAZE is the default**, BUBBLES is
      exactly what was). The haze is the bubbles' territory without the surface: the same spheres, faction colors, filters,
      visibility and zoom, the same filled pockets, drawn as a volume glow (the line integral through each sphere, a soft ball
      of density), no shell, wall or rim. One faction's overlapping spheres are a smooth max (a p-norm, P = 4: two on top of each
      other are 1.19 of one, not 2), two factions blend softly by how much glow each puts on the ray, a foreign sphere in a pocket
      keeps its own color, the pockets get a few extra balls of their faction (`hazeBlobs`, from the fill's atlas). Cheap: the
      processor rasterizes a 80..128-texel-wide buffer (1 to 3 ms at 320 x 180 on the dense views, 2 to 6 ms at 1280 x 720; the
      bubbles take 30 to 160 ms there) and scales it up; the card does one instanced splat draw into two float targets, a resolve and a
      bilinear blit (`src/render/haze.js`, `src/render/gpu/haze-gl.js`, `src/flight/territory.js`). The two match within 8 levels
      on 100% of the pixels. The benchmark has `map-sol-haze`, `map-thal-haze` and `map-route-haze` beside the bubbles' rows
      (`hz` in the report). Screenshots: `docs/territory-haze/` (`node tools/galmap-haze.mjs --shots`). *(done, untested on a real
      card)* Tests: `tests/galmap-haze.test.mjs`. **Open:** the card's real timing (only SwiftShader here); a slow drift or noise in
      the haze (optional: sampled by place in space with the bubbles' cloud volume, on both paths) is not done; the player picks
      the default and whether the bubbles stay.
- [x] Galaxy map: MAP MODE page (Tab pages, `O`; RB/LB on the pad): Default, Allegiance (None, Independent, the four
      factions), Economy (None and the ten), Government (the full list), Security (the seven tiers), Star class
      (O to M, giants, supergiants, L, T, white dwarfs, neutron stars, black holes) and Visited (from the record):
      each recolors every star by its category with its own legend (Toggle all, each category with a swatch,
      Apply filter to route, which makes the route planner go round the hidden systems). Kept with the record.
      *(done, untested)* Tests: `tests/galmap-modes.test.mjs`, `tests/galmap-modes-data.test.mjs`.
- [x] Galaxy map: DISPLAY page: display grid, system names, region names, constellations (the real constellations'
      lines between the catalog's real stars, in 3D), system lanes, navigation route, previous route path, mission
      marker, ship locations and bookmarks, each on or off, kept with the record; the old view rows and the names
      moved there, the filter rows stay on the FILTERS page. *(done, untested)*
- [x] Galaxy map fixes: Criminal as its own government (own weights, criminal security tiers, own legend color);
      A toggles a legend row, Toggle all, Apply filter to route and the DISPLAY switches both ways; the D-pad only
      navigates (left and right step only rows with several values or a slider, in the map's panels, the options,
      graphics, audio and the ship's panels); Visited cyan, backfilled from the charts, where you are and where you began;
      what a mode or filter hides is hidden (Sol, here, the pick too; only the plotted route's stops stay drawn); the
      picked name keeps a constant gap from its star's marks; stems and footings drawn fine. Tests:
      `tests/galmap-fixes-data.test.mjs`, `tests/galmap-fixes-modes.test.mjs`, `tests/dpad-rule.test.mjs`.
      **Open:** the user's report that faction bubbles and the modes' colors fail in their own game could not be
      reproduced on the Milky Way seed, fresh or saved, reloaded and seated at Gauss 2724 (every mode colors its settled
      systems, the bubbles draw); see claude_review notes if it turns up again.
- [x] Systems' data: Tourism, Service, Refinery, High Tech, Military and Terraforming economies beside Extraction,
      Industrial, Agriculture and Colony; the full government list weighted per faction (Criminal its own government beside Anarchy,
      mostly on the frontier and in outposts); Security as High, Medium, Low, Unpoliced and the three Criminal tiers from government and population;
      Independent allegiance for frontier outposts. *(done, untested)*
- [x] **Markets by the new economies**: Military makes Munitions and Armor Plating and wants fuel, grain, medicines,
      titanium, superconductors and robotics; Terraforming makes Atmospheric Processors and Soil Cultures and wants
      purifiers, mining and farm machinery, fuel and robotics; Colony makes Algae and Handicrafts and wants Prefab
      Habitats (made by Industrial), purifiers, medicines, clothing, grain and fuel. Mixed economies blend as before.
      *(`src/flight/market.js`, tests/market-new-economies.test.mjs)*
- [x] **Map mode: State** (a mode with the minor factions' states, and the states themselves reaching the map's
      legend): None, Retreat, War, Lockdown, Civil Unrest, Civil War, Boom, Expansion, Bust, Outbreak, Famine,
      Election, Investment, Civil Liberty, Incursion, Blight, Natural Disaster, Infrastructure Failure, Drought,
      Terrorist Attack, Public Holiday, Counterstrike. (Today a system's factions have None, Boom, Expansion,
      Investment, Election, Civil unrest, Bust, Lockdown, Outbreak, War, Famine and Retreat.) *(done: all 22 in
      `STATE_WEIGHTS` (`src/space/atlas.js`), seeded per system, faction and period (`systemProfile`'s `period`, 0 for now: nothing
      turns it yet); the State mode colors a star by its ruling faction's state (None for empty systems); the sale price reads
      the new troubles and disasters (`STATE_EFFECTS`, `resale.js`); Civil War is a war for the combat zones. Left for later:
      Lockdown and Civil War raising a system's security, Famine, Drought and Blight touching the market's food prices, Election
      and Public Holiday on the boards, and a period that turns with the game's calendar. docs/galaxy-map/state-mode.png)*
- [x] **Galactic sectors and sector names** on the galaxy map (a DISPLAY switch for each: the sectors drawn, and their
      names): 1,300 ly cubes on the galaxy's frame (Sol and Sagittarius A* each at a sector's center), named from
      their index, the 26 round Sol by constellation; the pick's sector in its info.

### Systems and exploration

- **More race disciplines, to slot into the racing hub** (its open part is in docs/TODO.md): done parts
      - [x] **Water surface racing** (built: the ocean station's WATER SURFACE events, `src/flight/watertrack.js`): hover racers skimming an ocean world's sea (`src/flight/sea*.js` has the waves), buoy gates, spray, swell as the course.
      - [x] **Gas giant cloud racing** (built 2026-12-28, `docs/cloud-racing/`, README "Gas giant cloud racing"): a course round each aerostat over Mavis 1102 (`src/flight/cloudtrack.js`):
        at Sagan Spire a ring of gates hung on cables between the four pad platforms, under them, and one from the intake funnel; at the Huygens Carrier gates over its
        bow, deck and stern and past its fan pods; then down through the haze to the main deck's top, a ribbon of fast air (the deck top's shear layer, along the prevailing
        wind of `atmosphere.js`) ridden downwind and another fought upwind (the better line climbs out of it), a gate inside the deck where strike cells charge and strike
        (the lightning grown by `lightning.js` and drawn as the storm's own bolts, pinned to their columns), and back up. Flown in your own ship over the flight as it is:
        entered on the aerostat's board or its racing hub (the RACING row now shows at `spire:` ports, the DISCIPLINES card is open), the docking computer lifts you off,
        you hold in the start box for the lights; the race's bookkeeping, purse, best times and HUD formats are the speeder races' own (`race.js`, `racemission.js`,
        `speederhud.js`); the rivals are other pilots' ships on the line at the ship's own limits (`src/flight/cloudrace.js`). Its HUD stands beside the ship's (stepping over the pitch markers)
        (`src/flight/cloudhud.js`), its models are drawn on the card in the pixel style (`src/flight/cloudmesh.js`). Tests: `tests/cloud-racing.test.mjs`; a scripted lap with
        pictures: `node tools/cloud-race-shots.mjs [--realgpu]`; the developer's address `?cloudrace=sagan|huygens&auto=1`.
      - [x] **Race standings per faction** (built with the cloud racing): every race with a field counts in its venue's faction's league (`src/flight/racestandings.js`, kept by
        `racemission.js finishRace` in `profile.racing.factions`), scored as the license scores a race, against the faction's own seeded pilots; shown on the cloud race's finish card.
- **Tube racing** (its open part is in docs/TODO.md): done parts
      - [x] **Stage 1, the tube and the ride** *(done, untested on a controller; README "Tube racing")*: the seeded generator (`src/flight/tubetrack.js`:
        sweepers, S-bend, loop, corkscrew, pinch, hills, closed tube / half-pipe / trough, superellipse sections 48 m across, a wide low start),
        the tube-frame physics (`tubephys.js`), the three looks as chunked meshes (`tubemesh.js`), the camera locked to the craft's up, power-ups
        (boost refill, overcharge), the time trial (the hub's TUBE card is open; `dev/speeder.html`), the `track.json` loader for the Blender-made
        track, pictures in `docs/speeder/tube/`.
      - [x] **Stage 2: AI rivals and real tube races** *(done, untested on a controller; README "Rivals in tubes")*: the racing line per craft (`src/flight/tubeline.js`: up the outside wall in
        a bend, the floor in a loop and on a drop, the speed from the pad load, detours to power-ups), the driver (`tubedriver.js`: the real `stepTube` physics, the ROOKIE / PRO / ACE tiers and the RACE
        DIFFICULTY of the ground races, the rubber band, overtaking up and down the walls, slips), contact between racers (`tubepack.js`, swept in (s, theta)), the race of eight (`tuberace.js`: the grid on
        skids, positions, laps, finish order, DNF on three falls, respawns, results into the career and the license points), the board's TUBE races (the generated tube and the Lava Noodle), the HUD
        (standings, gaps to the racer ahead and behind, the cross-section gauge), the minimaps, `dev/speeder.html` (rivals to 7, DIFFICULTY), the pictures in `docs/speeder/tube/race/`.
      - [x] **Tube-specific sounds** (done: `flightsound.js` layers `hollow` (by section and speed), `grind` (the wall's press, `c.wall`), `surge` (the overcharge's whine), one-shots `chime` (crystal) and `ringpass` (ring gates); driven by `pilot-race.js` `audio()`; on the audio test page).
- **Race circuits with more variety:** (its open part is in docs/TODO.md): done parts
      - [x] **Part delivered by the BUILT track** (`src/flight/builttrack.js`, README "Built tracks"): a raised raceway with three seeded
        templates (technical, mixed, fast) of sweepers, hairpins on banked bends and a chicane; crests and dips; banked turns the hover rides
        (the inside edge down, the craft in the deck's plane, a banked bend holds more); ramp jumps with ballistic flight and landings
        (gravity per world); a fork between a high deck and a ground shortcut that rejoin (a gate that takes either); the 3D minimap that
        shows the height and the branches (`racemap3d.js`). *Still to do for the ground circuits and runs:* the same shapes on the natural
        ground (graded berms, jumps where the terrain gives a crest), crossovers or figure-eights (the 3D map is ready for them), a track
        between a settlement's domes and through canyons, a built run between two settlements, and tube tracks that loop and corkscrew
        (the 3D map's camera and ribbon already handle a track that overlaps itself).
- **Ground and low-air vehicles and their missions** (its open part is in docs/TODO.md): done parts
      - [x] **First stage: the surface speeder and its races** *(done, untested)*: a hired hover speeder (a simple
        tile-like slab, `src/flight/speedermesh.js`), hover physics that feel fast (`speeder.js`: 150 m/s, a boost
        meter, drifting), circuit and point to point tracks laid over a settlement's ground from a seed
        (`racetrack.js`), races with 3 to 5 rivals, laps, gates, splits, best times and prizes (`race.js`,
        `racemission.js`, on the settlement's board), the speed-feel effects with a SPEED EFFECTS setting
        (`speedfx.js`, `render/speedpost.js`), a racing HUD and sounds, and `dev/speeder.html` to iterate on the
        feel. See the README's "Speeders and racing". The feel is still to be judged on a real controller; what's
        rough is listed there.
- [x] Points of interest: satellites, debris fields from faction wars, combat zones, escape pods, SOS signals (for
      missions too) and more, seen in gravitational cruise and within some range in normal space. *(done, untested)*
- [x] A new system starts uncharted: bodies are found by coming within range of them, or with the FSS scanning
      the system. Surface detail later, with a specialized module. *(done, untested: in a system no one lives in, a world's
      in the Navigation list and on the system map once it's resolved, by the scanner or by coming within 30 radii
      (200,000 km at least), which resolves it; a settled system's nav beacon has them all. The orrery still shows
      everything.)*
- [x] Constellations: faint lines and names on the sky while flying in a system. *(done, untested)*

### Graphics

- [x] Higher resolutions and graphics settings with presets: bloom, upscalers (DLSS, FSR, XeSS), refresh rate and
      VSync, global illumination, volumetric lighting, fog, ray tracing where there is any, depth of field, motion
      blur, anti-aliasing and post-processing. (Most of these need the picture drawn on the GPU, by WebGL or
      WebGPU in the browser, instead of the software rasterizer.) *(done, untested: the pause menu's GRAPHICS
      screen, LOW to ULTRA presets; render scale up to 3× for flying and walking, and AUTO; FXAA and SSAA; bloom;
      fog per pixel; light shafts; ambient occlusion in its place of global illumination; shadows and ground detail
      on or off; depth of field in the chase view; motion blur; PIXEL, SHARP and SMOOTH upscaling; sharpening; a 30,
      60 or uncapped frame rate. Still in software, but for RENDERER: GPU's worlds (above). DLSS, XeSS, FSR 2+,
      hardware ray tracing, real-time global illumination, VSync off and a choice of refresh rate can't be done in a
      browser; the screen and the README say so.)*
- [x] **Planet surface textures less repetitive; rocks with real surfaces** (`render.js` ground() and detail(),
      `rocks.js`, `grain.js`, `walk/raster.js`; pictures in `docs/surfaces/`, `tools/surface-shots.mjs`): the ground's
      grain turned, mirrored and shifted cell by cell, a second broader grain at 3.7 times its tile over it, macro
      patches of tone and tint, dust in hollows, scree on slopes; boulders and stones faceted, seeded, per-facet lit
      and tinted with a rock grain near, two levels of detail, and the rover's wheels and the landing gear standing
      on the same facets. The GPU path has nothing to change: the near ground is the processor's raster, which both
      paths show.

- [x] **The rings' rocks and the rings (the flora treatment for rings)** *(2026-12-31 on SwiftShader, untested on a real card and in play: `docs/ring-rocks/README.md`, `docs/DECISIONS.md` 2026-12-31, `tests/ring-rocks.test.mjs`, `tests/ring-field.test.mjs`, `tests/gpu-ring-rocks.test.mjs`, `tools/ring-rocks-shots.mjs`)*: 64 space-rock shapes in five kinds (potatoes, elongated bodies, contact binaries, shards, rubble piles) with craters and cavities, four LODs crossfading by a screen door; five materials (water ice with sparkle and frost, dirty ice, silicate, carbonaceous, iron-nickel) by each ring's temperature and tint; a field of pebbles to mountain-sized bodies streamed round the eye in twelve octave shells by a broken power law, the same rocks always in the same places, fading in and never popping; on ring version 2 the field's bodies 20 m and up are the solid rocks (save pins keep a ring you are in on its version); generated rings with Saturn-like or Uranus-like structure (divisions, resonance gaps, ringlets, color and optical depth across the radius), sparkle close up, the layer's haze from inside and a near carpet; mining sites and belt clusters use the same rocks. Card only; the processor keeps its picture.

## Long-term goals

- [x] **The saucer's cockpit, canopy, jets and pilots** *(done, 2026-12-16)*: `hover-saucer` is in `KITS` (the wheel, hand brake, pedals and skid lever; the canopy by the boarding clock; the side jets; the player's color) with the handover's new fields: the drive ring's `spins` (alias-guarded: nine vanes), the dice's `swings`, the pilot's `holds` (the right hand to the hand brake while drifting, a quaternion blend), `src/vehicles/motion.js`; `docs/saucer/`, `tests/saucer-cockpit.test.mjs`.
      Still to do: the card shows glass opaque (the canopy glass is left out wherever the cockpit is drawn, so a closed canopy has only its frame in the cockpit view); the hand blend is a straight line between rest and full lock (up to 12 mm off the rim, the handover's known miss) and the female pilot's hand ends 2.4 cm short of the eject handle (nothing ejects yet: `eject` is posable only); the ring, the dice and the screens stand as modeled seen from outside.
- [x] **Opponents' cockpits only for the nearest two** *(done, 2026-12-16)*: of the rivals at least 56 px long only the nearest two (`INTERIOR_MAX`) draw the cockpit and the pilot; the others have the opaque canopy glass and a hull
      without the parts behind it (`SKIP_HIDDEN`: `cockpit`, `cabin`), on both rasters. Timed over a whole fixed-step race on SwiftShader (`node tools/opponent-cockpits-times.mjs`; `docs/opponent-cockpits/`): the rivals' models are
      about 10% of the processor's frame and 2% of the card path's at the median, so the full-hull switch (`LOD.up` 120 px) is unchanged. Still to do: the same timing on a real card.
- [x] **A gloss on opaque canopy glass** *(done, 2026-12-16)*: a sun glint (Blinn-Phong, feathered by `sunSoft`) and a faint sky rim on `glass` faces, `GLASS_SPEC` in `lighting.js`, on the processor and the card with the same numbers; `docs/glass-spec/`.
      Still to do, if wanted: the same on the survey ship's and the stations' glass (they have their own light), and per-vertex normals so a curved canopy glints smoothly rather than a facet at a time.

## Characters: 3D models and sprites together

- [x] **Speeders keep racing after the finish:** once you cross the line, the AI takes over your speeder and keeps it racing
      (a cool-down lap or more, among the rivals still racing) while you're in the results, the menus or the UI; you take it
      back or leave when you choose.
      *done:* `AFTER`, `handOver`, `afterInput` and `afterDrive` in `src/flight/race.js` (a cool-down lap at the AI's pace, taken back when the player lets go and then moves), and `afterDrive` in `src/flight/tuberace.js` for tube races.

## From the Elite binds, not in the game yet

- [x] **Ship:** subsystem targeting (A+RB, A+LB). *(done, tested: drives, power plant, shields, weapons and sensors of another ship, cycled with the target locked; the target panel and hologram show the pick; a hit's side of the hull and the pick decide what's damaged; the other ship reacts (src/flight/subsys.js, docs/subsystems/). Left: the player's own ship has none; no cargo hatch or warp drive subsystems; traffic ships and ships in gravitational cruise can't be picked)*
- [x] **Cameras, the free camera:** move, rise and sink, look, roll, speed (steps and fast), level, the HUD off, depth of
      field and the film look kept, the game held while it roams, 8 km from the ship; the pad as the ship's with the
      gear down, the keyboard and mouse, all bindable (the FREE CAMERA page); in by its binding or the view key, out
      back to where you were. *(done, untested)*
- [x] **The rover:** drive assist, the jump thrusters, the power distributor, recalling the ship, the comms, role
      and right panels, the galaxy map from the rover. *(done, untested)*
- [x] **Exploration:** the full-spectrum scanner's zoom, targeting a signal and its help. *(done, untested)*
- [x] **Exploration:** surface mapping probes (mapping is by orbit now). *(done, untested)*

## Flight and HUD

- [x] **The plumes vanish in a giant's air on the card** *(2027-01-02 on SwiftShader, untested on a real card: `docs/air-occlusion/README.md`; the plumes' discs, the halos and the beams now go in after the air's pass, each fogged by its own distance from the air's fog map)* (found 2026-12-31 with the trails, `docs/trails/README.md`): the burns' discs (and the old trail's puffs) are laid into the frame before the giant's air pass, which fogs each pixel by the frame's depth (the sky's, behind them) and so paints over them. The trails are laid after the air now (`render.js trailsLate`); the plume discs should be too, fogged by their own distance. Left for the thrusters' glow work (claude/wip-lamp-occlusion) so the two don't collide.
- [x] **The world's navigational grid** *(built 2026-12-28 on SwiftShader, untested on a real card: `docs/planet-grid/README.md`, `tests/planet-grid.test.mjs`, `tools/planet-grid-shots.mjs`)*: the owner's description of latitude and longitude on a world's ground from high up (the card's pass over the frame by its depth) and in the sky from the air (the HUD's dome, your own lines crossing overhead, fading before the horizon), a gas giant's in its air and on its cloud tops, the prime meridian amber and solid, the 180th blue and dotted, the poles marked, NAV GRID on the VIDEO screen. Replaces the pitch ladder's first-pass meridians, latitudes and UP/DOWN crosses.
- [x] The system map's world close-up shows where you are over it: a small pointer down to the spot, zoomed out; an
      arrowhead turned the way you're heading, zoomed in; set to one side and faded where it would sit on a port's icon;
      round the far side, a faint caret at the edge. *(done, untested)*
- [x] Supercruising into a world's rings should drop you out when you come too close to them, as coming too close
      to a world or the station does (now you can gravity drive straight through the ring plane). *(done, untested)*
- [x] The engines' trail sometimes streams off in a direction the ship isn't coming from (seen near a station).
      Likely cause: the trail's puffs are kept in the system's world coordinates, while the ship near a world or a
      station flies in that body's moving frame, so the puffs are left behind at the body's orbital speed. Keep
      them in the frame the ship flies in. *(done, untested)*
- [x] A true widescreen view: FILL SCREEN draws the picture wider on a wider screen (up to 21:9) while walking or
      flying, more of the world to the sides, nothing stretched. *(done, untested)* Still to do: the ship's cameras
      (16:9 still), and a taller picture on a screen narrower than 16:9.
- [x] Ships in gravitational cruise show through worlds. Anything drawn as a marker or speck (ships, their labels and
      brackets, stations far off) should be hidden by whatever is between it and you: a world, a moon, rings, the
      station. *(done, untested)*
- [x] Touch controls for flying (walking has them already). *(done, untested)*
- [x] The X-hold wheel: on a narrow screen the bumpers' labels run into each other (the fire groups' "previous"
      and "next"); wrap or shorten them. *(done, untested)*
- [x] The target's hologram as big as your ship's where the screen has room. *(done, untested)*
- [x] The dashboard for the rover (it keeps the old layout: bars down the left, the throttle on the right). *(done, untested)*
- [x] Hardpoints as Elite has them: weapons fire only deployed (firing deploys them now), and deploying them in
      gravity drive drops you out. *(done, untested)*
- [x] Bolder shield ripples, if they read too faint in play. *(done, untested)*
- [x] The walking view's caption (what you look at) grows downward in more lines to hold all its text, beside the
      prompts' box and never under it, at every UI size and FILL SCREEN on or off. *(done, untested)*
- [x] Every menu and list scrolls with the mouse wheel (the main menu's pages, the option screens, CONTROLS, the pause
      menu, the nav, contacts, services, ship and role panels), and W/S or Up/Down held keep stepping through it
      (a step, then again after a short delay, as the D-pad does). *(done, untested)*
- [x] The menus keep the filled green selection bar. The mouse pointer there is the system map's morphing cursor in
      place of the arrow: a round sight that follows the mouse and, over an item, morphs into corner brackets round its
      label and value, back to the ring between items; hidden with the keys or a pad, back when the mouse moves, on
      the main menu, every option screen, CONTROLS and the pause menu. *(done, untested)* The main menu showed the
      browser's arrow too (the walking and passive menu rules out-ranked the hiding one); fixed in `src/ui/cursor.js`.
      *(done, untested)*
- [x] The orb's new hull, cockpit, pilots and boarding (`assets/models/ORB_HANDOVER.md`): a second craft with a cockpit; floats, player color, boarding and side jets; on the card and the processor. *(done, untested on a real card; pictures in docs/orb/)*
- [x] The boarding runs at 2.2 times real time to fit the grid's countdown; a longer grid (or a pre-race parked scene) would play it as modeled. *done: a race's grid is parked first (`RACE.park`, `RACE.board`, `gridLead()` in `src/flight/race.js`) and `stepBoard` in `src/vehicles/boarding.js` times the launch to end at the go at about real time (`st.untilGo`); `BOARD.launchRate` 2.2 is only the fallback for a clock outside a race; `tests/board-long.test.mjs`.*
- [x] The racer's rework (`assets/models/RACER_HANDOVER.md`): canopy boarding, side jets, the gravity-following level, player colors; grid pictures in `docs/racer/`. *(done, untested in the real window; the card path was checked in software on the grid)*
- [x] The racer's canopy is closed before the lift-off by the 2.2x launch clock; with the canopy modeled to 3 s it would show open for the first ~1.4 s of the countdown only. Check the pace against the lights by eye. *done (superseded): the grid now sits parked with canopies open for `RACE.park` s and the boarding runs at about real time to the go (see the entry above); the by-eye check of the pace against the lights is still worth one look in the real window.*
- [x] **The drives' trails: a continuous boost trail and a smoke or contrail trail** *(2026-12-31 on SwiftShader, untested on a real card: `docs/trails/README.md`, `docs/DECISIONS.md` 2026-12-31, `tests/engine-trail.test.mjs`, `tools/trail-shots.mjs`)*: the owner's "the boosting trail is choppy and not a full trail. The trail that is left behind when not boosting needs to be more like a smoke or chem trail before it fades away." On the card each cluster of nozzles leaves one ribbon (`src/flight/engine-trail.js`): sampled 20 times a game second into a fixed ring buffer, filled in between slow frames, drawn as a Catmull-Rom spline of instanced quads facing the eye (`gpu-fx-glsl.js RIBBON_*`). Boosting (or in a Redline Burn), a hot glow, white near the nozzles and blue along 0.9 s of trail. Always, a smoke lit by the star, the worlds' light and the sky: in vacuum faint and gone in 1.8 s, in cold air (a giant's, or high in a world's) a contrail that shows a moment behind the nozzles, lingers up to 14 s, widens and softens. In a giant's air the trails are laid after the air, with their own fog. The processor keeps its puffs.

- [x] **The gravity drive seen engaging and dropping out** *(2027-01-02 on SwiftShader, untested on a real card: `docs/gc-fx/README.md`, `docs/DECISIONS.md` 2027-01-02, `tests/gc-fx.test.mjs`, `tools/gc-shots.mjs`)*: the owner's "I want the gravity cruise engaging to be visible like the boosters glowing and then extinguishing or something that would realistically happen." The charge spools the engines (longer, whiter plumes, the boost's trail glow, white-hot nozzles) and builds a faint blue-white field shell on the hull's edges, under a rising hum. The engage flashes at the nozzles and cuts the engines: the plumes gutter out in 0.45 s, the nozzles cool white-blue to orange to dull red over about 7 s, the trail is left behind, and the field flares and settles to a steady shimmer. The drop ripples the field away nose to tail and relights the engines in three stutters. NPC traffic does the same. Card only (`src/flight/gc-fx.js`; hooks in view.js, render.js plumes, engine-trail.js boostOf, gpu-models.js texel 12 and its shader, flightsound.js); tier from the preset's bloom.

## World generator: plates (round 2 done)

- Done: plates and boundary types (src/flight/terrain.js, lazy per-face cube map), plate-driven heights and tectonic seas, climate and biome map (celestial.js plateTexture), near-ground biome at the ground's own height (ground.js), before/after maps in docs/worlds/ (tools/world-maps.mjs, `--legacy` for before), in-game shots there (surface-*.png). Authored worlds (Sol, Mavis, Damian) keep the old generator; Tamsin gets plates since 2026-12-20 (README "Tamsin's ground and its coast").
- Weak: continents are still few and large; rivers and lakes are not tectonic; the near ground's biome uses the 384 x 192 map's rain, so it is coarse; no orbit shot tool; icy and barren worlds only have the dichotomy and maria.

## Beetle glass HUD

- Done: the HUD on the windshield in the cockpit view (`docs/vehicles/beetle/glass-hud/`), defaults in `src/vehicles/beetle-hud-layout.js`, `layout.json` overrides.

## Survey ship's bridge (simplified for the helm view)

- Done: consoles, their screens and the canopy's center rib and mullions gone; a bollard on the centerline (docs/ship/bridge-simplify/).

## Field of view (docs/settings/fov/)

- Done: the FIELD OF VIEW row (VIDEO screen), the live lens for flight, chase, free, the helm and walk views, the Beetle's cab and glass HUD, racing (as an offset), the HUD's markers and picks.

## Single-frame hitches in normal play (docs/engine/hitches.md)

- Done: `tools/hitch-run.mjs` (a scripted session; every frame timed, each slow frame's cause named; `--realgpu`). The Latchwing hull made ahead in slices and
  sent to the card before its first sight. The moons' look textures sliced by time (1 ms, was up to 70 ms a frame). The target hologram's raster 2x faster
  (same pixels). Noise and rooms made once an audio context. The galaxy map's lanes 3x faster, its records and lanes made while it is shut. Saves written
  between frames. Guards: `tests/hitches.test.mjs`, `tests/write-behind.test.mjs`.

## The card's memory and asset streaming (docs/engine/memory.md)

- Done (2026-12-31): `tools/memory-run.mjs` (a long scripted session, the memory after every step by category and creation site, the game's caches, the residency report,
  the upload queue, LEAKS; `--realgpu`, `--sample`, `--buffers`, `--uasm`) and `tools/memory-report.mjs`. The residency manager (`src/render/gpu/residency.js`: budgets
  from the card's estimated memory, LRU eviction, idle release, in the GPU diagnostics). The models' atlas grown on the card as its shelves fill (32 MB instead of
  256 MB outside Sol). The built models' palette atlases on the card as indices (lossless, a quarter of the memory; their RGBA words no longer kept in the page). The
  interior's atlas let go while flying. BC7 (our own, checked against the card's decoder), KTX2 read/write and compressed uploads through the queue, `.glb` textures
  read, `tools/ktx2-pack.mjs`. Guards: `tests/residency.test.mjs`, `tests/bc7-ktx2.test.mjs`.
