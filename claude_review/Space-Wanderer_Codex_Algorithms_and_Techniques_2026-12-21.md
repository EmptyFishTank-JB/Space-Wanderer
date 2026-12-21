# Algorithms and techniques for the engine and game

- **Prepared:** 2026-12-21 2:02 PM CST (Texas, UTC−06:00)
- **Repository:** EmptyFishTank-JB/Space-Wanderer
- **Branch:** `codex/review-engine-game-2026-12-15`
- **Baseline reviewed:** `3c3c5b7a5b990038abd394ebb8a345f6e8b57942`
- **Scope:** Flight, docking, rover, saves and drive migration; near-ground frame time; GPU frame residency/readbacks; unified terrain; Blender material conversion; tone mapping/baked lighting; cab HUD/FOV; future Continuum travel.

This note explores techniques that fit the code and constraints already in the review. It does not propose changing the engine or replacing working systems without measurements. Preserve the 320×180 palette/dither output, controller-first operation, deterministic world generation and a processor fallback throughout.

## 1. Flight, docking, rover, and persistence

### Make mode transitions explicit

Represent flight, approach, docked, cabin, rover-deployed, rover-driving, stowed and launch as a small transition graph. Each transition should validate its preconditions and perform its state changes as one operation: for example, docking assigns the station frame and interior state together; deploying the rover establishes the rover state and the helm return reference together. Reject or repair invalid combinations at load boundaries rather than letting partially initialized states reach a frame update.

This is especially useful for investigating correctness bugs because it makes the legal state space testable. Build transition tests for allowed and rejected edges, plus a save/load round trip at each stable state. Avoid turning every transient animation frame into a persisted mode unless saves during that animation are an actual requirement.

### Use swept collision selectively

If a fast craft or rover can move farther than a small collider in a simulation step, test the segment from previous to next position against the collider (swept sphere/capsule or ray expanded by the body radius), then resolve at the earliest hit. Keep the simulation step fixed and order collision resolution deterministically. Retain discrete collision for slow interactions if profiling and tests show it is sufficient; swept tests add cost and can alter contact feel.

### Treat migrations as a chain of pure, idempotent transforms

For future save formats, record an integer schema version and migrate sequentially (`vN -> vN+1`) before validation and unpacking. Each step should tolerate missing optional fields, avoid mutating shared defaults, and produce the same result if applied twice. Keep fixtures from each supported old version and assert both the migrated shape and a working resumed simulation. This extends the current drive-name migration without making that narrow mapping responsible for every future format change.

## 2. Near-ground and rover frame time

### Incremental queues with deadlines

For expensive, camera-dependent work such as detail packing and terrain preparation, split work into deterministic chunks with a per-frame budget. Prioritize visible near-field work and defer distant work. Track queue age, backlog, and worst chunk duration in development stats so gradual overload is visible before it becomes a hitch. Keep first-frame work out of the steady-state median and report median, p95, worst, and dropped/deferred work.

### Cache by stable spatial identity

Cache rocks, plants, static terrain records and other immutable data by stable world/cell key. Update only cells that enter/leave the view window or whose inputs changed. Keep eye-relative projection and final visibility checks separate from the reusable world data. Use bounded ring/LRU storage to cap memory, and include seed, terrain revision, and relevant toggles in cache keys. The correctness test is an ordered comparison against the existing full scan while the camera crosses cell boundaries and cube-face seams.

### Separate frequency bands

Classify updates by how quickly they must respond: nearest collision and contact every simulation step; near visuals every frame; mid-distance waves or cloud shade at a measured lower cadence; static background only when view/world inputs change. This is a temporal LOD policy. Make cadence thresholds visible and test transitions, so it does not create visible jumps or stale data when the eye crosses a boundary.

## 3. GPU frame path and readbacks

The best fit for the stated card-first rule is continued GPU residency: upload a processor-produced layer once, chain GPU passes through ping-pong color/depth targets, and quantize/present at the end. Use `readPixels` only for an explicit fallback or diagnostic path. WebGL treats it as a read operation whose results must include prior drawing; moving it behind a pixel-pack buffer and fence can defer waiting, but it remains a readback and does not meet a strict zero-readback frame goal. [WebGL 2 specification](https://registry.khronos.org/webgl/specs/latest/2.0/)

Instrument each picture with pass count, frame uploads, readbacks, context loss and fallback reason. Assert zero readbacks for the supported high/ultra parity scenes in automated tests, while maintaining separate assertions for scenes that intentionally use processor fallback. Keep the visible canvas `drawImage` boundary distinct from GPU-to-CPU pixel readback: the former copies a rendered canvas for composition/presentation, the latter synchronizes pixel data to JavaScript.

## 4. Unified terrain and close-range world data

### Keep the quadtree unless measurements favor another LOD structure

The current terrain uses a cube-sphere quadtree and geomorphing. Geometry clipmaps are a possible alternative for the near-ground rings: they keep nested regular grids centered near the eye and incrementally refill only changed regions, giving predictable work and smooth transitions. They are not a drop-in replacement for the six-face sphere, so any hybrid must explicitly handle cube-face boundaries and world-coordinate continuity. Compare the measured CPU cost, patch count, vertex bandwidth and seam quality before choosing. [GPU Gems: GPU-based geometry clipmaps](https://developer.nvidia.com/gpugems/gpugems2/part-i-geometric-complexity/chapter-2-terrain-rendering-using-gpu-based-geometry)

### Define one height contract for draw, contact and placement

Before unified terrain owns scatter or collision, define the shared inputs and outputs: seeded world parameters, direction, height, material/biome class, and terrain revision. The card can evaluate that contract for vertex shading; CPU collision and deterministic placement need an equivalent pure sampler or precomputed CPU data. Do not read terrain layers back from the GPU to answer per-frame contact queries. Validate CPU/card samples within a documented tolerance and test rover wheels, landing gear, race decks and resource placements across patch boundaries.

### Give procedural objects stable identities

Derive object placement from a hash of `(world seed, terrain revision, cell direction, object slot)`, not frame order or mutable random state. Culling and LOD can then change without changing which resource, rock or plant is at a location. Store discoveries by this stable identity so migration and world regeneration do not orphan saved finds.

## 5. Material conversion and lighting

### Keep Blender conversion closed and inspectable

Use a declared, small supported node graph subset. Convert each supported node to a named intermediate representation, validate sockets/types/ranges, then emit shader code. Unsupported nodes should fail with material and node context. Add golden tests for each supported combination: generated source fingerprint, shader compile, and a tiny material render compared to a reference. Run the Blender-dependent suite where Blender is installed; Node-only tests cannot establish that Blender’s evaluated graph matches the converter assumptions.

### Carry HDR values until the tone curve

If clustered lights need values above 1, use a floating-point color target through lighting and composition, apply the tone curve before the palette/dither stage, and then clamp/quantize to the game’s retro output. WebGL’s `EXT_color_buffer_float` makes RGBA16F and RGBA32F color-renderable when the extension is present; query capability and validate framebuffer completeness rather than assuming support. [Khronos `EXT_color_buffer_float` specification](https://registry.khronos.org/webgl/extensions/EXT_color_buffer_float/)

RGBA16F is a practical first candidate, but only a benchmark and screenshot/parity comparison can establish whether bandwidth and the visual response fit. Keep the existing 8-bit path as fallback. Tone mapping should remain a pure, deterministic transform with stable exposure and a documented linear-to-output conversion; do not change the palette/dither ordering to hide HDR clipping.

## 6. Cab HUD and FOV

Use declarative ship presentation metadata for default FOV, per-view overrides, HUD style, windshield bounds and hologram placement. Resolve metadata and user settings once when creating a view configuration, then share the data model and drawing rules across ships. This keeps ship-specific geometry out of the main render loop and lets controller-accessible user overrides remain consistent.

Test representative layouts in cockpit and chase views at 320×180, with default and overridden FOV, and with both processor and card rendering. Include focus order and pad navigation for any new setting row. Keep lens-dependent texture resolution tied to the live picture scale so changing FOV does not soften the pixel presentation.

## 7. Continuum travel

Prepare the destination system as a second, isolated scene while the current scene remains authoritative. Use a transition state machine (`preparing`, `ready`, `committing`, `failed`) and a deterministic commit boundary. At commit, atomically switch scene/system identifiers and initialize destination-relative clocks; on failure, release the staged scene and continue in the current one. If the game permits saving while in transit, persist a compact transition record (origin, destination, progress seed/time, and phase), not two mutable scene graphs. Otherwise, only permit saves at stable endpoints.

This approach supports asynchronous preparation without partially mutating the active scene. A prototype should measure peak memory when both scenes coexist, preparation latency, cancellation cleanup and deterministic replay before adding a full transition save format.

## Suggested evaluation order

1. Profile near-ground/rover steps on the target GPU and establish p95/worst-frame baselines with readback and fallback counters.
2. Close the terrain height/contact contract and deterministic object identity before unified terrain stages add scatter or rover contact.
3. Prototype the float frame behind a capability flag, keeping the current output quantization unchanged; compare lighting parity and bandwidth.
4. Add state-transition and migration fixtures around flight/docking/rover/save boundaries.
5. Introduce ship presentation metadata and a staged-scene Continuum prototype after the core performance and terrain contracts are stable.

## References

- Asirvatham and Hoppe, [Terrain Rendering Using GPU-Based Geometry Clipmaps](https://developer.nvidia.com/gpugems/gpugems2/part-i-geometric-complexity/chapter-2-terrain-rendering-using-gpu-based-geometry), *GPU Gems 2*.
- Khronos, [WebGL `EXT_color_buffer_float` extension specification](https://registry.khronos.org/webgl/extensions/EXT_color_buffer_float/).
- Khronos, [WebGL 2 specification](https://registry.khronos.org/webgl/specs/latest/2.0/).
