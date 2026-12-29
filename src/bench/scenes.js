// The in-game benchmark's tour (src/bench/): the heavy scenes, in order, each a fixed camera path over a fixed place and clock.
// Pure data and path arithmetic (no engine, no DOM): src/bench/live.js builds each scene from the game's own code and data and
// draws it; this file says which, where, how long and along what path, so the tour is the same on every machine and in every
// report, and a change to it is a change to BENCH_VERSION.
//
// Every scene is drawn in the Milky Way's one seed (the same stars for everyone), at a fixed scene clock, with the camera put by a
// function of the seconds since the scene's measuring began (so a slow card sees fewer frames of the same path, never another path).
import { MW1_SEED } from '../space/world.js';

/** The tour's version: bump it when a scene, a path or its seed changes, so reports are only compared like with like. */
export const BENCH_VERSION = 2; // (2: the scenes' worlds are made ready first and prepTick runs each frame, as the game does it: the 300 km handoff and the descent no longer pay for a world's whole build inside the measured frames)
/** The world every scene is drawn in: the Milky Way's seed (src/space/world.js). */
export const BENCH_SEED = MW1_SEED;
/** Seconds of each scene drawn before its measuring starts (shaders compiled, models and maps loaded, the first frames' hitches kept out of the numbers). */
export const WARMUP_S = 1.5;
/** The longest a scene may take to be built (a model or a map still loading) before it is skipped, seconds. */
export const BUILD_TIMEOUT_S = 25;

/**
 * The scenes. id: the key in the report; name: what the screen says (the pixel font's letters); kind: 'flight' (the flight renderer),
 * 'map' (the galaxy map); seconds: how long it is measured; clock: the scene's own clock at its start (s, as the dev pages' shots do).
 * path: the numbers its camera follows (see each in src/bench/live.js).
 */
export const BENCH_SCENES = [
  { id: 'earth-orbit', name: 'ORBIT OVER EARTH', kind: 'flight', seconds: 12, clock: 12.5, system: 'real:sol', body: 'earth',
    why: 'an Earth-like world from orbit: its seas, glint, cloud sheet and air, the camera circling a quarter turn',
    path: { k: 1.9, phase: [20, 110], lift: 0, nudge: 0.15 } },
  { id: 'handoff-300km', name: 'THE 300 KM HANDOFF', kind: 'flight', seconds: 12, clock: 12.5, system: 'real:sol', body: 'earth',
    why: 'down through 300 km, where the world\'s ball gives way to the near ground and its clouds, looking forward and down',
    path: { altKm: [340, 260], pitchDeg: [-38, -38], lat: 0.33, lon: 1.2, headingDeg: 40 } },
  { id: 'cloud-descent', name: 'DESCENT THROUGH THE CLOUDS', kind: 'flight', seconds: 14, clock: 12.5, system: 'real:sol', body: 'earth',
    why: 'from 30 km down through the cloud deck to the ground, the camera easing level as it falls',
    path: { altKm: [30, 0.06], pitchDeg: [-30, -6], lat: 0.33, lon: 1.2, headingDeg: 40 } },
  { id: 'city-night', name: 'A CITY AT NIGHT', kind: 'flight', seconds: 12, clock: 3000, system: 'mavis', body: 'pw', hour: 23,
    why: 'Port Merrow on Tamsin after dark, along its main street: the lights, the signs, the traffic',
    path: { from: [-300, 48, 120], to: [800, 48, 14], look: [600, 0, -10] } },
  { id: 'drum-approach', name: 'THE DRUM STATION', kind: 'flight', seconds: 12, clock: 14, system: 'menu', menu: 'drum',
    why: 'a drum station and its traffic: the built hull and its lamps from far out, closing on the face',
    path: { dolly: [-0.4, 0.2] } },
  { id: 'drum-hangar', name: 'IN THE HANGAR', kind: 'flight', seconds: 10, clock: 9, system: 'menu', menu: 'hangar',
    why: 'inside the drum\'s hangar: the pads, the parked ships, the floodlit faces',
    path: { drift: true } },
  { id: 'courser-close', name: 'THE COURSER, CLOSE UP', kind: 'flight', seconds: 12, clock: 12.5, system: 'real:sol', body: 'earth',
    why: 'the Blender-built Courser at a few hull lengths, the camera circling it over a lit world',
    path: { radiusM: 42, elevDeg: 12, turn: 360, ahead: 120 } },
  { id: 'galaxy-map', name: 'THE GALAXY MAP', kind: 'map', seconds: 12, clock: 2,
    why: 'the galaxy map round Sol: the stars, the territory haze, the grid and labels, the camera turning',
    path: { focus: [0, 0, 0], dist: [60, 90], yaw: [-1.2, -0.2], pitch: 0.45, budget: 3000 } },
  { id: 'deep-space', name: 'DEEP SPACE', kind: 'flight', seconds: 10, clock: 12.5, system: 'real:sol', body: null,
    why: 'the baseline: stars and the Milky Way, far from any world, the camera turning slowly',
    path: { distKm: 6.0e9, yawDeg: [0, 40], pitchDeg: 8 } },
];
/**
 * Scenes outside the tour (the tour's list, its test and its numbers are untouched): tools/scene-perf.mjs asks for them by id. The unified terrain's descents (docs/terrain/unified/): from orbit to the ground,
 * evenly in the logarithm of the height, over a world with seas (Earth) and a dry one (Mars), the camera easing from looking down to the horizon.
 */
export const EXTRA_SCENES = [
  { id: 'terrain-descent-seas', name: 'ORBIT TO GROUND, SEAS', kind: 'flight', seconds: 14, clock: 12.5, system: 'real:sol', body: 'earth', log: true, agl: true,
    why: 'from 4000 km down to 30 m over a world with seas, the unified terrain (?terrain=unified) against the ball and the near ground',
    path: { altKm: [4000, 0.03], pitchDeg: [-55, -8], lat: 0.33, lon: 1.2, headingDeg: 40 } },
  { id: 'terrain-descent-dry', name: 'ORBIT TO GROUND, DRY', kind: 'flight', seconds: 14, clock: 12.5, system: 'real:sol', body: 'mars', log: true, sunHigh: true, agl: true,
    why: 'from 4000 km down to 30 m over a dry world, the unified terrain (?terrain=unified) against the ball and the near ground',
    path: { altKm: [4000, 0.03], pitchDeg: [-55, -8], lat: 0.2, lon: 0.6, headingDeg: 40 } },
];
/** Scenes for tools/first-use-probe.mjs only (outside the tour and outside EXTRA_SCENES): the first frames of a giant's air, before and after the loading screen. */
export const PROBE_SCENES = [
  { id: 'giant-air', name: 'IN A GIANT\'S AIR', kind: 'flight', seconds: 10, clock: 12.5, system: 'real:sol', body: 'jupiter',
    why: 'in Jupiter\'s upper air on its day side, sinking from 400 km to 120 km over the cloud tops, looking along them (the loading screen\'s first-use probe: tools/first-use-probe.mjs)',
    path: { altKm: [400, 120], pitchDeg: [-6, 2], sunDeg: 50 } },
];
/** A scene by id, or null. */
export const sceneById = (id) => BENCH_SCENES.find((s) => s.id === id) || null;
/** The whole tour's measured time (s). */
export const tourSeconds = (scenes = BENCH_SCENES) => scenes.reduce((a, s) => a + s.seconds, 0);

// ───────── path arithmetic ─────────
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, u) => a + (b - a) * u;
/** A smooth ease (0 to 1, flat at both ends). */
export const ease = (u) => { const x = clamp01(u); return x * x * (3 - 2 * x); };
/** Between two positive numbers, evenly in their logarithm (a descent covers equal ratios in equal times, so the last meters take as long as the first kilometers). */
export const logLerp = (a, b, u) => Math.exp(lerp(Math.log(a), Math.log(b), u));
/** How far along a scene's path it is: seconds since its measuring began, over its length (0..1). */
export const pathU = (spec, elapsed) => clamp01(elapsed / spec.seconds);
/** An orbit scene's angle round the world (degrees from its sunward side) at u. */
export const orbitPhase = (spec, u) => lerp(spec.path.phase[0], spec.path.phase[1], u);
/** A descent scene's altitude (km) at u: 'handoff' is level in distance (it crosses one height), the deep descent is logarithmic. */
export const altitudeKm = (spec, u) => (spec.id === 'cloud-descent' || spec.log ? logLerp(spec.path.altKm[0], spec.path.altKm[1], ease(u)) : lerp(spec.path.altKm[0], spec.path.altKm[1], u));
/** A descent scene's camera pitch (degrees, negative: down) at u. */
export const pitchDeg = (spec, u) => lerp(spec.path.pitchDeg[0], spec.path.pitchDeg[1], u);
/** Along the city's street: the eye at u, in the port's frame (m: x north, y east, z up). */
export const cityEye = (spec, u) => spec.path.from.map((a, i) => lerp(a, spec.path.to[i], ease(u)));
/** The city camera's look-at point (the eye plus the look vector). */
export const cityTarget = (spec, u) => cityEye(spec, u).map((a, i) => a + spec.path.look[i]);
/** The Courser's camera: the angle round it (radians) at u. */
export const courserAngle = (spec, u) => (spec.path.turn * Math.PI / 180) * u;
/** The map's camera at u: { dist (ly), yaw (rad) }. */
export const mapCamera = (spec, u) => ({ dist: lerp(spec.path.dist[0], spec.path.dist[1], u), yaw: lerp(spec.path.yaw[0], spec.path.yaw[1], u) });
/** The deep-space camera's turn (radians of yaw) at u. */
export const deepYaw = (spec, u) => (lerp(spec.path.yawDeg[0], spec.path.yawDeg[1], u) * Math.PI) / 180;
/** The scene's own clock at u (the same clock a shot's frame is drawn with: it runs at real pace through the scene). */
export const sceneClock = (spec, elapsed) => spec.clock + elapsed;
