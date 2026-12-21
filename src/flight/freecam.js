// The free camera's movement model: a camera that roams on its own, with the game held still, to frame a shot.
// It is flown as the ship is with the gear down: travel (forward and back, left and right) and rise and sink in the
// camera's own frame, pitch and yaw to look, roll about the line of sight. Pure functions of plain data, so the
// feel can be tested without a game (tests/freecam.test.mjs); pilot.js feeds it the pad, the keys and the mouse.
//
// Units: positions in km (the game's world), speeds in m/s, angles in radians. A camera is
// { p, f, r, u, v, speed, fov?, lock?, attach?, rel? } : its place, its forward, right and up (unit, square to one
// another), the velocity it has now (km/s, in the world), the index of its cruising speed in SPEEDS, its field of
// view (radians across; none: the game's lens), whether its turning is locked, and what it is fixed to: the world
// ('world', or none: it stays where it is put) or the ship ('ship': it keeps its place and heading in the ship's own
// frame, `rel`, so it goes where the ship goes).

import { fovRad } from '../render/fov.js';

/** The cruising speeds a step of the speed control picks (m/s): a creep to frame a shot with, up to a dash across a station. */
export const SPEEDS = [0.25, 0.5, 1, 2, 5, 10, 25, 50, 100, 250, 500, 1000];
/** Where the speed starts (10 m/s: along a ship's length in a second or two). */
export const START_SPEED = 5;
/** Held fast (the fast control): four times the cruising speed. */
export const FAST_K = 4;
/**
 * How far from the ship the camera may roam (km). The sensors' reach (TARGET_KM in pilot.js): what the game keeps
 * modeled near the ship, a station seen whole (the biggest, the habitat cylinder, reaches 5.9 km from its drum) and
 * ships and canisters drawn; beyond it the camera would look at dots and at a frame the game isn't running. At the
 * top speed it is eight seconds' travel.
 */
export const REACH_KM = 8;
/** The turn at full stick or key (rad/s), pitch and yaw, and roll; the finer the speed, the slower, to frame with. */
export const LOOK_RATE = 1.5, ROLL_RATE = 1.2;
/** The game's own lens (radians across: render/celestial.js FOV), and the free camera's zoom between a long lens and a wide one. */
export const FOV_DEFAULT = 1.25, FOV_MIN = 0.35, FOV_MAX = 2.2;
/** The zoom's rate at full push or a held key: the lens's half-width (its tangent) changes by this factor each second (in and out the same, so it feels even all the way). */
export const ZOOM_RATE = 1.6;
/** How quickly the camera's speed follows the stick (s): a short glide, not a jerk, as a camera on a rig. */
export const EASE_S = 0.18;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** A vector turned about a unit axis (Rodrigues). */
const turn = (v, axis, a) => { const c = Math.cos(a), s = Math.sin(a); return add(add(mul(v, c), mul(cross(axis, v), s)), mul(axis, dot(axis, v) * (1 - c))); };

/** The cruising speed at an index (m/s), the index kept inside the list. */
export const speedOf = (i) => SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, Math.round(i)))];
/** A step of the speed control (d: +1 faster, -1 slower), kept inside the list. */
export const stepSpeed = (i, d) => Math.max(0, Math.min(SPEEDS.length - 1, Math.round(i) + Math.sign(d)));
/** A frame made square: f kept, u squared to it, r = f × u (the game's frame: r to the right of f, with u up). */
export function square(f, u) {
  const F = norm(f);
  let U = sub(u, mul(F, dot(u, F)));
  if (len(U) < 1e-9) U = Math.abs(F[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], U = sub(U, mul(F, dot(U, F)));
  U = norm(U);
  return { f: F, u: U, r: norm(cross(F, U)) };
}

/** A field of view zoomed for dt seconds (zoom: +1 in, -1 out, or between; the lens kept inside FOV_MIN..FOV_MAX). */
export function zoomFov(fov, zoom, dt) {
  const f = fov > 0 ? fov : fovRad(), // (a camera with no lens of its own starts at the game's: the FIELD OF VIEW setting)
    k = Math.exp(-Math.max(-1, Math.min(1, zoom || 0)) * ZOOM_RATE * Math.max(0, dt || 0));
  return Math.max(FOV_MIN, Math.min(FOV_MAX, 2 * Math.atan(Math.tan(f / 2) * k)));
}
/** The camera's field of view now (radians): its own, or the game's lens. */
export const fovOf = (cam) => (cam.fov > 0 ? cam.fov : fovRad());
/** How much the lens magnifies against the game's own (1 = as it is; 2 = twice as close). */
export const zoomOf = (cam) => Math.tan(fovRad() / 2) / Math.tan(fovOf(cam) / 2);

/** A pose seen in a frame ({ p, f, r, u }, the ship's): its place and axes along the frame's own. */
const toFrame = (pose, fr) => ({ p: [dot(sub(pose.p, fr.p), fr.f), dot(sub(pose.p, fr.p), fr.r), dot(sub(pose.p, fr.p), fr.u)],
  f: [dot(pose.f, fr.f), dot(pose.f, fr.r), dot(pose.f, fr.u)], r: [dot(pose.r, fr.f), dot(pose.r, fr.r), dot(pose.r, fr.u)], u: [dot(pose.u, fr.f), dot(pose.u, fr.r), dot(pose.u, fr.u)] });
/** A pose kept in a frame, put back in the world as the frame is now. */
const fromFrame = (rel, fr) => { const w = (l) => add(add(mul(fr.f, l[0]), mul(fr.r, l[1])), mul(fr.u, l[2])); return { p: add(fr.p, w(rel.p)), f: w(rel.f), r: w(rel.r), u: w(rel.u) }; };
/** Fix the camera to the ship ('ship', whose frame is `frame`: { p, f, r, u }) or to the world ('world'): where it is stays where it is, and from now on it is held in that. */
export function attach(cam, mode, frame) {
  if (mode === 'ship' && frame) { cam.attach = 'ship'; cam.rel = toFrame(cam, frame); } else { cam.attach = 'world'; cam.rel = null; }
  return cam;
}
/** Whether the camera is fixed to the ship. */
export const attachedToShip = (cam) => cam.attach === 'ship' && !!cam.rel;

/** A camera at a pose ({ p, f, u }; its right follows), still, at a cruising speed. */
export function startCam(pose, speed = START_SPEED) {
  const q = square(pose.f, pose.u);
  return { p: [...pose.p], f: q.f, r: q.r, u: q.u, v: [0, 0, 0], speed };
}

/**
 * One step. inp: { fwd, side, up } travel, each -1..1 (the stick's own length, so a half push is half the speed),
 * { pitch, yaw, roll } turning, each -1..1 (pitch + up, yaw + right, roll + right: a clockwise lean as seen),
 * { fast } held, { zoom } -1..1 (+ in: a narrower lens), and { dyaw, dpitch } a turn in radians as it comes (the mouse's, not scaled by the speed). dt in s. opts: { home: the ship's place (km), reach: km, look: extra scale on the turn, frame: the ship's { p, f, r, u }, for a camera fixed to it }. The camera's own lock stops the turning (not the travel or the zoom).
 * The camera is returned (mutated in place and given back).
 */
export function stepCam(cam, inp, dt, opts = {}) {
  if (!(dt > 0) && !inp.dyaw && !inp.dpitch) return cam;
  // fixed to the ship: carried with it first, to where the ship has taken it since the last step (its frame is opts.frame)
  const carried = opts.frame && attachedToShip(cam);
  if (carried) { const w = fromFrame(cam.rel, opts.frame); cam.p = w.p; cam.f = w.f; cam.r = w.r; cam.u = w.u; }
  const cl = (x) => Math.max(-1, Math.min(1, x || 0));
  // the turn: about the camera's own right (pitch), up (yaw) and forward (roll), as the frame is now; the finer
  // speeds turn slower, the faster ones at the full rate
  const fine = 0.45 + 0.55 * (Math.max(0, Math.min(SPEEDS.length - 1, cam.speed)) / (SPEEDS.length - 1));
  const k = (opts.look ?? 1) * fine * dt;
  let { f, r, u } = cam;
  // (the rotation lock: no turn at all, from stick, keys or mouse; the travel and the zoom go on)
  // (and zoomed in, the aim turns as much finer as the lens is narrower: a long lens takes a gentle hand)
  const free = !cam.lock, lens = 1 / zoomOf(cam);
  const yaw = free ? (cl(inp.yaw) * LOOK_RATE * k + (inp.dyaw || 0)) * lens : 0, pitch = free ? (cl(inp.pitch) * LOOK_RATE * k + (inp.dpitch || 0)) * lens : 0, roll = free ? cl(inp.roll) * ROLL_RATE * dt : 0;
  if (yaw) { f = turn(f, u, -yaw); r = turn(r, u, -yaw); }
  if (pitch) { f = turn(f, r, pitch); u = turn(u, r, pitch); }
  if (roll) { u = turn(u, f, roll); r = turn(r, f, roll); }
  const q = square(f, u); // (kept square and whole, turn after turn)
  cam.f = q.f; cam.u = q.u; cam.r = q.r;
  if (inp.zoom) cam.fov = zoomFov(cam.fov, inp.zoom, dt); // (the lens: in narrows it, out widens it)
  // the travel: along the camera's own axes, eased
  let want = add(add(mul(cam.f, cl(inp.fwd)), mul(cam.r, cl(inp.side))), mul(cam.u, cl(inp.up)));
  if (len(want) > 1) want = norm(want); // (a diagonal is no faster)
  const top = (speedOf(cam.speed) * (inp.fast ? FAST_K : 1)) / 1000; // km/s
  const a = 1 - Math.exp(-dt / EASE_S);
  cam.v = add(cam.v, mul(sub(mul(want, top), cam.v), a));
  cam.p = add(cam.p, mul(cam.v, dt));
  // the leash: kept inside the reach of the ship, sliding along its edge (the outward part of the velocity lost)
  if (opts.home) {
    const reach = opts.reach ?? REACH_KM, d = sub(cam.p, opts.home), L = len(d);
    if (L > reach) {
      const n = mul(d, 1 / L);
      cam.p = add(opts.home, mul(n, reach));
      const out = dot(cam.v, n);
      if (out > 0) cam.v = sub(cam.v, mul(n, out));
    }
  }
  if (carried) cam.rel = toFrame(cam, opts.frame); // (and kept in the ship's frame as it is now)
  return cam;
}

/** The roll taken out: the camera's up swung toward `up` (the world's, the ship's) while it keeps looking where it does. */
export function level(cam, up = [0, 1, 0]) {
  const q = square(cam.f, up);
  // looking straight along the up (or its opposite): no horizon to level
  if (Math.abs(dot(cam.f, norm(up))) > 0.999) return cam;
  cam.f = q.f; cam.u = q.u; cam.r = q.r;
  return cam;
}

/** How far the camera is from a place (km). */
export const distance = (cam, p) => len(sub(cam.p, p));
