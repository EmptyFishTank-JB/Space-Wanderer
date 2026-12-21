// Walking inside the Trailglass Beetle (the rover parked, you on foot in its cabin): your place is in the rover's own frame (x fore, y starboard, meters from the craft's origin on the
// ground), moved over the cabin's floor grid (worked out of the model's inside geometry by tools/beetle-import.mjs: free where a person of a hunched walk fits between the fittings, with the
// side doors' ways in from the aisle and the aisle to the seats), the rover's kneeling taking the floor down with it. The suit craft (session.suit, `c.inRover`) carries it: each step puts
// its position and frame in the world where the rover is, so the camera, the lamps and the saves see an ordinary walker. Pure: the cabin's data from beetleModel().
import { v3, rotate } from './world3d.js';
import { beetleModel, BEETLE } from '../vehicles/trailglass.js';
import { doorOpen } from './roverlock.js';

export const CAB = { walk: 1.5, run: 2.6, feet: BEETLE.floor - (1.7 - BEETLE.standEye), door: { x: 0.62, sill: 1.22 } }; // (feet: where the suit camera's 1.7 m puts the eye at the hunched walk's height)
/** The seat: where you stand to take it (the aisle beside the driver's seat) and how near. */
export const SEAT = { stand: [2.06, -0.1], near: 1.15, at: [2.317, -0.472] };
const SIDE = (y) => (y < 0 ? 'port' : 'stbd');

/** Whether a point of the cabin's floor (x, y in the rover's frame, m) is clear to stand on. */
export function cabFree(x, y) {
  const m = beetleModel();
  if (!m) return false;
  const { cell, x0, y0, nx, ny, free } = m.cabin, i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell);
  return i >= 0 && j >= 0 && i < nx && j < ny && free[j * nx + i] === 1;
}
/** Move from (x, y) by (dx, dy) over the floor, sliding along what's in the way (one axis at a time). */
export function cabMove(x, y, dx, dy) {
  if (cabFree(x + dx, y + dy)) return [x + dx, y + dy];
  if (cabFree(x + dx, y)) return [x + dx, y];
  if (cabFree(x, y + dy)) return [x, y + dy];
  return [x, y];
}
/** Which side's door way in you stand in (the step well between the benches), or null. */
export const doorZone = (x, y) => (Math.abs(y) > 0.55 && x > 0.42 && x < 0.82 ? SIDE(y) : null);
/** Whether you are at the driver's seat (its aisle and near it). */
export const nearSeat = (x, y) => Math.hypot(x - SEAT.at[0], y - SEAT.at[1]) < SEAT.near;

/** The rover's frame as world vectors (f, r, u) and where a point of its frame is (km), with the body kneeling: its floor sinks with it. */
export function worldOf(rover, x, y, z, drop = 0) { return v3.add(rover.p, v3.mul(v3.add(v3.add(v3.mul(rover.f, x), v3.mul(rover.r, y)), v3.mul(rover.u, z - drop)), 0.001)); }
/** A rover-frame point of a world point (m). */
export const localOf = (rover, p) => { const d = v3.mul(v3.sub(p, rover.p), 1000); return [v3.dot(d, rover.f), v3.dot(d, rover.r), v3.dot(d, rover.u)]; };

/** Put the walker's craft in the world from its place in the rover (its position and frame; its heading is kept as its own f and r about the rover's up). */
export function poseSuit(c) {
  const R = c.roverRef, W = c.inRover, drop = (R.lock ? R.lock.kneel : 0) * BEETLE.kneel;
  c.p = worldOf(R, W.x, W.y, CAB.feet, drop);
  c.u = R.u.slice();
  // (the heading: kept about the rover's up: f and r projected flat and squared)
  const f = v3.sub(c.f, v3.mul(c.u, v3.dot(c.f, c.u)));
  c.f = v3.len(f) < 1e-9 ? R.f.slice() : v3.norm(f);
  c.r = v3.norm(v3.cross(c.f, c.u)); // (r = f x u: starboard on the right, the flight's frame)
}
/** One step of walking in the cabin: turned by input.yaw (rad), moved by input.fwd and side (-1..1) at the hunched walk, over the floor. Returns the step-out side if you walked out of an open door, else null. */
export function roverWalkStep(scene, c, input, dt) {
  const R = c.roverRef, W = c.inRover;
  if (!R || !W) return null;
  if (input.yaw) { const a = input.yaw * (v3.dot(v3.cross(c.u, c.f), c.r) >= 0 ? 1 : -1); c.f = rotate(c.f, c.u, a); c.r = rotate(c.r, c.u, a); }
  const fl = [v3.dot(c.f, R.f), v3.dot(c.f, R.r)], rl = [v3.dot(c.r, R.f), v3.dot(c.r, R.r)];
  let mx = fl[0] * (input.fwd || 0) + rl[0] * (input.side || 0), my = fl[1] * (input.fwd || 0) + rl[1] * (input.side || 0);
  const ml = Math.hypot(mx, my);
  if (ml > 1) { mx /= ml; my /= ml; }
  const sp = input.run ? CAB.run : CAB.walk, L = R.lock;
  let [nx, ny] = cabMove(W.x, W.y, mx * sp * dt, my * sp * dt);
  // through an open door: out past its sill, and you are on the steps (the pilot takes you down to the ground)
  let out = null;
  const zone = doorZone(nx, ny);
  if (zone && L && doorOpen(L, zone) && Math.abs(ny) >= CAB.door.sill - 0.05 && Math.sign(my) === Math.sign(ny)) out = zone;
  W.moving = ml > 0.05 && (nx !== W.x || ny !== W.y); W.x = nx; W.y = ny;
  c.stride = (c.stride || 0) + (W.moving ? Math.hypot(mx, my) * sp * dt : 0);
  c.v = [0, 0, 0]; c.hz = 0; c.vz = 0;
  poseSuit(c);
  return out;
}
