// The docking computer: optional, and it does what a careful pilot would.
// In: out to a hold point on the station's axis, turned square to the slot and
// rolling with it, then down the axis, through the tunnel, over the pad and
// gently onto it, gear down. Out: up off the pad, turned about, along the axis
// and out through the slot to a few km clear, then the controls are yours.
// It rolls with the station only where it must, lined up on the slot and
// inside; out in the open it holds the ship's roll as it is.
// It steers the ship's attitude at a limited rate and flies by the same
// thrusters and flight assist you do. Pure: no DOM.
import { v3, rotate, stationFrame, STATION, PADS } from './world3d.js';
const capV = (v, m) => Math.max(-m, Math.min(m, v));
import { dirToWorld, dirFromWorld, inStation, toWorld } from './craft.js';

const HOLD_M = STATION.L / 2 + 2050; // the hold point, out along the axis (m): 2050 m from the front plate, inside the approach corridor's 3 km
const CLEAR_M = STATION.L / 2 + 2450; // (2450 m out from the front plate: as it was for the old drum's 3000)
const TURN = 0.55; // rad/s the computer turns the ship at

/** Turn a craft's attitude toward a wanted one (in its frame's coordinates), at most `rate` rad/s; with no `uWant`, the roll is held. */
function slew(c, fWant, uWant, rate, dt) {
  const lim = rate * dt;
  let ax = v3.cross(c.f, fWant), s = v3.len(ax), a = Math.atan2(s, v3.dot(c.f, fWant));
  if (s < 1e-9 && v3.dot(c.f, fWant) < 0) { ax = c.u; s = 1; a = Math.PI; }
  if (a > 1e-5) { const ang = Math.min(a, lim), k = v3.mul(ax, 1 / (s || 1)); c.f = rotate(c.f, k, ang); c.r = rotate(c.r, k, ang); c.u = rotate(c.u, k, ang); }
  // then roll about the nose to bring the top round to the wanted up
  const up = uWant ? v3.norm(v3.sub(uWant, v3.mul(c.f, v3.dot(uWant, c.f)))) : c.u;
  const roll = uWant ? Math.atan2(v3.dot(v3.cross(c.u, up), c.f), v3.dot(c.u, up)) : 0;
  if (Math.abs(roll) > 1e-5) { const ang = Math.sign(roll) * Math.min(Math.abs(roll), lim); c.u = rotate(c.u, c.f, ang); c.r = rotate(c.r, c.f, ang); }
  const ok = (x) => x.every(Number.isFinite);
  if (!ok(c.f) || !ok(c.u)) return Math.PI;
  c.u = v3.norm(v3.sub(c.u, v3.mul(c.f, v3.dot(c.u, c.f)))); c.r = v3.cross(c.f, c.u); // keep it square (right-handed, as craft.js's ortho)
  return a + Math.abs(roll);
}

/** Thrust toward a wanted velocity (station-local m/s), as throttle and the side and vertical thrusters. */
function thrustFor(scene, c, vWantLocal, fr) {
  // station-local into the craft's own frame of reference
  const inSt = c.fr.kind === 'station';
  const vw = inSt ? vWantLocal.map((x) => x / 1000) : v3.mul(v3.add(v3.add(v3.mul(fr.f, vWantLocal[0]), v3.mul(fr.r, vWantLocal[1])), v3.mul(fr.u, vWantLocal[2])), 0.001);
  const v = inSt ? vw : dirFromWorld(scene, c.fr, vw);
  const S = c.spec;
  const fwd = v3.dot(v, c.f), side = v3.dot(v, c.r), up = v3.dot(v, c.u);
  c.throttle = fwd >= 0 ? Math.min(1, fwd / S.vmax) : Math.max(-0.4, (fwd / S.rev) * 0.4);
  return { side: Math.max(-1, Math.min(1, side / S.lat)), up: Math.max(-1, Math.min(1, up / S.lat)) };
}

/** Velocity toward a point (m), quicker when far, gentle near, capped. */
function toward(q, target, vmax, k = 0.25) {
  const d = v3.sub(target, q), l = v3.len(d);
  if (l < 1e-6) return [0, 0, 0];
  return v3.mul(d, Math.min(vmax, l * k) / l);
}

/**
 * One step of the docking computer for a craft with a pad assigned (c.dock),
 * or leaving (c.undock). Sets the craft's attitude and throttle; returns the
 * input for flyStep and a word for the HUD, or null when it has nothing to do.
 */
export function dockingStep(scene, c, dt) {
  const st = scene.station;
  if (!st || (c.mode !== 'normal' && c.mode !== 'docked')) return null;
  const fr = stationFrame(st, scene.t);
  const { q } = inStation(scene, c);
  const inSt = c.fr.kind === 'station';
  // the station's axes in the craft's frame of reference
  const ax = (d) => (inSt ? d : dirFromWorld(scene, c.fr, v3.add(v3.add(v3.mul(fr.f, d[0]), v3.mul(fr.r, d[1])), v3.mul(fr.u, d[2]))));
  const input = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0, gear: false };
  let phase;
  if (c.undock) {
    c.ap = null;
    if (c.mode === 'docked') { c.throttle = 0; return { input: { ...input, up: 1, launch: true }, phase: 'LIFTING OFF' }; } // (it undocks only when asked to)
    // off the pad you were on (whichever face it's on), up from it along its up, then out to the axis and the slot
    const own = PADS.find((p) => p.n === c.dock) || PADS.reduce((b, p) => (v3.len(v3.sub(q, p.c)) < v3.len(v3.sub(q, b.c)) ? p : b));
    const hOwn = v3.dot(v3.sub(q, own.c), own.up);
    if (inSt && q[0] < STATION.hangar.x[1] - 40 && hOwn < 45 && v3.len(v3.sub(v3.sub(q, own.c), v3.mul(own.up, hOwn))) < own.r) {
      phase = 'LIFTING OFF';
      Object.assign(input, thrustFor(scene, c, v3.mul(own.up, 18), fr));
      slew(c, ax([1, 0, 0]), ax(own.up), TURN, dt);
      c.throttle = 0;
    } else if (inSt) {
      // square to the slot and turning with it, until clear of it
      phase = 'OUT THROUGH THE SLOT';
      const off = slew(c, ax([1, 0, 0]), ax([0, 0, 1]), TURN, dt);
      const lined = Math.abs(q[1]) < 25 && Math.abs(q[2]) < 10 && off < 0.08;
      // in to the axis first (from a pad on a wall or the ceiling), then forward to the slot
      const onAxis = Math.hypot(q[1], q[2]) < 80;
      const v = [onAxis && (lined || q[0] < STATION.hangar.x[1] - 60) ? 70 : 0, capV(-q[1] * 0.5, 50), capV(-q[2] * 0.5, 50)];
      Object.assign(input, thrustFor(scene, c, v, fr));
    } else if (q[0] < CLEAR_M) {
      phase = 'CLEARING THE STATION';
      slew(c, ax([1, 0, 0]), null, TURN, dt); // out of the slot: no more turning with it
      Object.assign(input, thrustFor(scene, c, [200, -q[1] * 0.3, -q[2] * 0.3], fr));
    } else { c.undock = false; return { input, phase: 'DONE', done: true }; }
    if (c.gear && q[0] > STATION.L / 2) input.gear = true;
    return { input, phase };
  }
  if (!c.dock || c.mode !== 'normal') { c.ap = null; return null; }
  const pad = PADS.find((p) => p.n === c.dock);
  const sit = c.spec.clear * 1000; // (its height off the pad, on its gear)
  const rel = v3.sub(q, pad.c), hPad = v3.dot(rel, pad.up), lat = v3.sub(rel, v3.mul(pad.up, hPad)); // where you are from the pad: up off it, and across it
  // the stages run forward, one into the next
  if (!c.ap) c.ap = !inSt && q[0] <= STATION.L / 2 + 60 && Math.max(Math.abs(q[1]), Math.abs(q[2])) > STATION.slotW / 2 ? 'clear' : 'approach';
  if (inSt && ['clear', 'approach', 'line', 'in'].includes(c.ap)) c.ap = 'tunnel';
  const hold = [HOLD_M, 0, 0];
  if (c.ap === 'clear') {
    // beside or behind the drum: out in front of it first, keeping clear of the hull
    phase = 'CLEARING THE HULL';
    slew(c, ax([1, 0, 0]), null, TURN, dt);
    Object.assign(input, thrustFor(scene, c, [150, Math.sign(q[1]) * 20, Math.sign(q[2]) * 20], fr));
    if (q[0] > STATION.L / 2 + 300) c.ap = 'approach';
  } else if (c.ap === 'approach') {
    // out to the hold point on the axis, nose toward it
    phase = 'APPROACH';
    const toHold = v3.sub(hold, q);
    slew(c, ax(v3.norm(toHold)), null, TURN, dt); // the roll to match the slot comes at the hold point
    Object.assign(input, thrustFor(scene, c, toward(q, hold, 240, 0.12), fr));
    if (v3.len(toHold) < 150 || (q[0] < HOLD_M && Math.hypot(q[1], q[2]) < 30)) c.ap = 'line';
  } else if (c.ap === 'line') {
    // square to the slot and rolling with it, held on the axis
    phase = 'LINING UP';
    const off = slew(c, ax([-1, 0, 0]), ax([0, 0, 1]), TURN, dt);
    Object.assign(input, thrustFor(scene, c, [0, -q[1] * 0.4, -q[2] * 0.4], fr));
    if (Math.abs(q[1]) < 12 && Math.abs(q[2]) < 6 && off < 0.05) c.ap = 'in';
  } else if (c.ap === 'in') {
    phase = 'INTO THE SLOT';
    const off = slew(c, ax([-1, 0, 0]), ax([0, 0, 1]), TURN, dt);
    Object.assign(input, thrustFor(scene, c, [-Math.min(90, Math.max(30, (q[0] - STATION.L / 2) * 0.05)), -q[1] * 0.5, -q[2] * 0.5], fr));
    if ((Math.abs(q[1]) > 40 || Math.abs(q[2]) > 18 || off > 0.2) && q[0] > STATION.L / 2 + 150) c.ap = 'line'; // drifted: stop and line up again
  } else if (c.ap === 'tunnel') {
    phase = 'THROUGH THE TUNNEL';
    slew(c, ax([-1, 0, 0]), ax([0, 0, 1]), TURN, dt);
    Object.assign(input, thrustFor(scene, c, [-50, -q[1] * 0.4, -q[2] * 0.4], fr));
    if (q[0] < STATION.hangar.x[1] - 80) c.ap = 'pad';
  } else if (c.ap === 'pad') {
    // over to the pad, whichever face it's on: to a point 90 m off it, rolling so its up is yours
    phase = `TO PAD ${pad.n}`;
    slew(c, ax([-1, 0, 0]), ax(pad.up), TURN, dt);
    const over = v3.add(pad.c, v3.mul(pad.up, Math.max(sit + 20, 90)));
    Object.assign(input, thrustFor(scene, c, toward(q, over, 60, 0.3), fr));
    if (v3.len(lat) < 6) c.ap = 'down';
  } else {
    phase = 'SETTING DOWN';
    slew(c, ax([-1, 0, 0]), ax(pad.up), TURN, dt);
    if (!c.gear) input.gear = true;
    Object.assign(input, thrustFor(scene, c, v3.add(v3.mul(lat, -0.5), v3.mul(pad.up, -Math.min(14, Math.max(2.5, (hPad - sit) * 0.25)))), fr));
  }
  return { input, phase };
}

export { HOLD_M, CLEAR_M, slew };
