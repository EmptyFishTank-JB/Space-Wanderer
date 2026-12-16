// A racer's skids over a race: down on the grid (it sits on them), lifted off the ground at the lights and retracted, lowered again once
// it has finished and settles. One small state a racer (newSkids), stepped by stepSkids; it only says how far the skids are (t, 0 down to
// 1 stowed, eased as the export's gear says), how high the craft stands over the ground (lift, 0 resting on its skids to 1 hovering) and what
// that makes of the craft's drawn height (drop). The physics don't know: the speeder always floats at its clearance, the picture sets the
// craft down by the clearance while it rests. Pure, no DOM.
import { gearOf, gearEase } from './model.js';
import { newBoard, stepBoard } from './boarding.js';

/** Seconds the craft takes to rise from its skids to its hover, how far into that rise the skids start to retract, and the speed (m/s) under which a finished racer sets down. */
export const SKIDS = { rise: 0.9, retractAfter: 0.3, settleBelow: 8 };
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (s) => { const k = clamp01(s); return k * k * (3 - 2 * k); };

/** A racer's skids at rest: down, the craft on them. craft: a craft's id. */
export function newSkids(craft) { return { craft, gear: gearOf(craft), s: 0, t: 0, rise: 0, lift: 0, ...newBoard(craft) }; } // (the orb also has its boarding: u, the second of the launch it stands at, and its side jets' strengths sj: src/vehicles/boarding.js)

/**
 * A step of dt seconds. st: { go (the lights have gone out), finished (the racer has crossed the line), speed (m/s) }. After GO the craft rises
 * (SKIDS.rise s, a smoothstep) and, a little way up, the skids retract over the gear's own seconds; once it has finished they are lowered again
 * (the same motion backwards), and when they are down and it has slowed it sets down on them. Returns the state. A craft with boarding (the orb) also runs its doors, chair and ladders (before the lift, and
 * backward once it has set down) and its side jets (st.steer: -1 left .. 1 right).
 */
export function stepSkids(k, dt, st) {
  const g = k.gear;
  if (!g) { k.rise = k.lift = st.go ? 1 : 0; k.t = 0; if (k.u != null) stepBoard(k, dt, st); return k; }
  const flying = st.go && !st.finished;
  // the rise: on from GO to the finish, and on until a finished racer that has slowed has its skids down again (then it sets down on them)
  const wantRise = !st.go ? 0 : flying ? 1 : st.speed < SKIDS.settleBelow && k.s < 0.05 ? 0 : 1;
  k.rise = clamp01(k.rise + Math.sign(wantRise - k.rise) * Math.min(Math.abs(wantRise - k.rise), dt / SKIDS.rise));
  k.lift = smooth(k.rise);
  // the skids: they retract once it is clear of the ground and come back down at the finish (or on the grid); eased in time, so backwards is the same motion
  const wantS = flying ? (k.rise >= SKIDS.retractAfter ? 1 : k.s) : 0;
  k.s = clamp01(k.s + Math.sign(wantS - k.s) * Math.min(Math.abs(wantS - k.s), dt / g.seconds));
  k.t = gearEase(g, k.s);
  if (k.u != null) stepBoard(k, dt, st);
  return k;
}
/** How far the craft is drawn under its hover (m): all its clearance while it rests on its skids, none hovering. */
export const skidDrop = (k, hover) => hover * (1 - k.lift);
