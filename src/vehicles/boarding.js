// Boarding the orb (assets/models/hover-sphere/boarding.json, ORB_HANDOVER.md "Boarding"; brought in by tools/model-import.mjs as the hull module's `boarding`): the doors, the wing tips and their locks, the ladders, the chair
// and the eject handle, and the side thrusters' puffs. Every move at 0 is as modeled (flying) and at 1 parked and open: it turns by `degrees` about its `point` and `axis`, or slides, after its `parent`'s.
//
// The `sequence` is the launch in seconds (chair, ladder, door, engines, wing tips, locks, lift, skids), each step a smoothstep over its `at`, run backward to land. The game runs it on one clock a racer, `u` (s into the
// launch, 0 parked and open .. the end flying): forward from the first moment of a race (the grid's countdown is shorter than the modeled launch, so it runs faster than real time, BOARD.launchRate; the lift and the
// skids at its end are the game's own, src/vehicles/skids.js), and backward once the finished racer has set down on its skids. The three `rules` hold at every u: a tip folds only with its lock back, a door opens
// only with its tip folded up, a ladder turns only with its door open (boardRules checks them; the sequence's order keeps them).
// Pure: no DOM.
import { modelOf, turnMatrix, turned, turnAbout } from './model.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (s) => { const k = clamp(s, 0, 1); return k * k * (3 - 2 * k); };

/** How fast the launch's sequence runs (sequence seconds per second): launching in the countdown (the pre-lift steps take 8.5 s modeled, the grid's lights 4.2), after the start (it must be done), landing (as modeled). */
export const BOARD = { launchRate: 2.2, goRate: 8, landRate: 1, window: 8.5 };
// (in a race the grid is parked first and the launch starts as late as lets it end at the go at real time or a little over: stepBoard's st.untilGo, the seconds to the go; launchRate is the fallback for a clock outside a race)
/** The side jets: how far the steer must be before they fire, how fast they come on and go off (1/s). */
export const JETS = { from: 0.2, full: 0.7, attack: 18, release: 7 };
const EPS = 1e-4;

/** A craft's boarding ({ ease, moves, sequence, seconds, rules }) or null. */
export const boardingOf = (craft) => { const M = modelOf(craft); return (M && M.boarding) || null; };
/** A craft's side jets ([{ id, part, p, d, r, firesWhen }]) or []. */
export const sideJetsOf = (craft) => { const M = modelOf(craft); return (M && M.sideJets) || []; };
/** The steps that need the craft's own game (the lift off the ground and the skids): the game's states, not this clock's. */
const GAME_STEPS = new Set(['lift', 'skids']);
/** The sequence second at which the pre-lift steps are done (the last wing lock: where the craft is ready to rise). */
export const boardPre = (B) => Math.max(...B.sequence.filter((q) => !GAME_STEPS.has(q.do)).map((q) => q.at[1]));

/** A sequence step's value at u: from, to, eased by smoothstep over its window. */
export const stepValue = (q, u) => q.from + (q.to - q.from) * smooth((u - q.at[0]) / (q.at[1] - q.at[0]));
/** The sequence step that drives a move: the one named as the move (`chair`), as its group (`door` for door_port, `ladder`, `wing_tip`, `wing_lock`), or as its parent has. */
export function stepOf(B, name) {
  const by = new Map(B.moves.map((m) => [m.name, m]));
  for (let q = by.get(name); q; q = q.parent ? by.get(q.parent) : null) {
    const s = B.sequence.find((x) => x.do === q.name || x.do === q.name.replace(/_(port|stbd)$/, ''));
    if (s) return s;
  }
  return null;
}
/**
 * Every move's value (0 flying .. 1 parked and open) at u seconds into the launch, and the three steps that are not moves: { <move>: v, engines (0 off .. 1 running), lift (0 on the ground .. 1 risen), skids (0 down .. 1 stowed) }.
 */
export function boardValues(craft, u) {
  const B = boardingOf(craft);
  if (!B) return null;
  const out = {};
  for (const mv of B.moves) { const q = stepOf(B, mv.name); out[mv.name] = q ? stepValue(q, u) : 0; }
  for (const q of B.sequence) if (!(q.do in out) && ['engines', 'lift', 'skids'].includes(q.do)) out[q.do] = stepValue(q, u);
  return out;
}
/** Whether the values leave the craft as modeled (all the moves at 0): nothing to pose. */
export const boardFlying = (vals) => !vals || Object.entries(vals).every(([k, v]) => ['engines', 'lift', 'skids'].includes(k) || v < EPS);

/**
 * The handover's rules against a set of values; the list of those broken (empty when all hold). tol: how far into a step's start a neighbor may overlap (the model's sequence has the ladder end 0.08 s after the door
 * starts: a hundredth).
 */
export function boardRules(vals, tol = 0.01) {
  const bad = [];
  for (const side of ['port', 'stbd']) {
    const tip = vals[`wing_tip_${side}`], lock = vals[`wing_lock_${side}`], door = vals[`door_${side}`], ladder = vals[`ladder_${side}`];
    if (tip == null) continue;
    if (tip > tol && lock < 1 - tol) bad.push(`a wing tip folds only with its lock back (${side})`);
    if (door > tol && tip < 1 - tol) bad.push(`a door opens only with its wing tip folded up (${side})`);
    if (ladder > tol && door < 1 - tol) bad.push(`a ladder turns only with its door open (${side})`);
  }
  // (the saucer's canopy tips only once it has come all the way up: boarding.json's rule)
  if (vals.canopy_tip != null && vals.canopy_tip > tol && vals.canopy_lift < 1 - tol) bad.push('the canopy tips only once it has come all the way up');
  return bad;
}

// ───────── the racer's clock ─────────
/**
 * A step of dt seconds of a racer's boarding clock (k: the racer's skids state, src/vehicles/skids.js; it holds u, and the side jets' strengths `sj`). st: { go (the lights have gone out), finished (it has crossed the line),
 * steer (-1 left .. 1 right) }. The launch runs from the first moment to the pre-lift end; once a finished racer has set down on its skids it runs back to parked.
 */
export function stepBoard(k, dt, st) {
  const B = boardingOf(k.craft);
  if (!B) return k;
  const pre = boardPre(B), settled = !!st.finished && k.rise <= 0 && k.s <= 0, want = settled ? 0 : pre, rate = want > k.u ? (st.go ? BOARD.goRate : st.untilGo != null ? (st.untilGo > pre ? 0 : Math.max(1, (pre - k.u) / Math.max(st.untilGo, 0.05))) : BOARD.launchRate) : BOARD.landRate; // (a race's grid: still until the launch's own length is left to the go, then as fast as ends it there, at least real time)
  k.u += Math.sign(want - k.u) * Math.min(Math.abs(want - k.u), rate * Math.max(0, dt));
  // the side jets: the diagonal pairs by the way it steers, while it is flying
  const steer = clamp(st.steer || 0, -1, 1), fly = k.lift >= 0.95 && !st.crash ? 1 : 0;
  for (const j of sideJetsOf(k.craft)) {
    const want = fly * clamp(((j.firesWhen === 'steer right' ? steer : -steer) - JETS.from) / (JETS.full - JETS.from), 0, 1), s = k.sj[j.id] || 0;
    k.sj[j.id] = s + (want - s) * (1 - Math.exp(-(want > s ? JETS.attack : JETS.release) * Math.max(0, dt)));
    if (k.sj[j.id] < 0.004) k.sj[j.id] = 0;
  }
  return k;
}
/** A racer's boarding at the start: parked, open. */
export const newBoard = (craft) => (boardingOf(craft) ? { u: 0, sj: Object.fromEntries(sideJetsOf(craft).map((j) => [j.id, 0])) } : {});

// ───────── posing the hull ─────────
/** The hull's rig for a frame: the moves' values and the jets' strengths. null where nothing is off the model (flying, no jet burning). */
export function hullRigOf(craft, vals, jets = null) {
  const B = boardingOf(craft);
  if (!B) return null;
  const board = !boardFlying(vals) && B.moves.some((mv) => mv.hull.length && (vals[mv.name] || 0) > EPS), burning = !!jets && Object.values(jets).some((s) => s > 0.02);
  if (!board && !burning) return null;
  return { craft, B, vals: vals || {}, jets: jets || {}, board, burning, by: new Map(B.moves.map((m) => [m.name, m])), mats: {}, puffs: jets || {} };
}
/** Whether a hull group (hx:board, hx:jets) has anything to pose under a rig. */
export const hullGroupMoves = (grp, rig) => !!rig && (grp === 'hx:board' ? rig.board : grp === 'hx:jets' ? rig.burning : false);
/** A move's step under the values: the turn { point, axis, ang, R } or the slide { d }; null at rest. */
export function moveStep(mv, v, cache = null) {
  if (!(v > EPS)) return null;
  if (mv.degrees != null) { const ang = mv.degrees * D2R * v; return { point: mv.point, axis: mv.axis, ang, R: cache && cache[mv.name] && cache[mv.name].ang === ang ? cache[mv.name].R : turnMatrix(mv.axis, ang) }; }
  return { d: [mv.slide[0] * v, mv.slide[1] * v, mv.slide[2] * v] };
}
/** A point carried by a chain of moves (the part's own, then its parents'), as the handover has it: do a move, then its parent's. */
export function boardPoint(B, vals, chain, p) {
  const by = new Map(B.moves.map((m) => [m.name, m]));
  let q = p;
  for (const name of chain) { const st = moveStep(by.get(name), vals[name] || 0); if (!st) continue; q = st.d ? [q[0] + st.d[0], q[1] + st.d[1], q[2] + st.d[2]] : turnAbout(q, st, st.ang, st.R); }
  return q;
}
/**
 * A hull polygon under a rig: for a boarding part { pts, n } turned and slid by its chain; for a side jet's part its color moved toward the jet's lit one by its strength (kind 'lamp' while it burns): { c, kind }. null where it stands at rest.
 */
export function hullPosePoly(p, rig) {
  if (!rig) return null;
  if (p.xs) {
    let pts = p.pts, n = p.n, any = false;
    for (const name of p.xs) {
      const mv = rig.by.get(name), v = rig.vals[name] || 0;
      if (!(v > EPS)) continue;
      any = true;
      if (mv.degrees != null) { const ang = mv.degrees * D2R * v, R = turnMatrix(mv.axis, ang); pts = pts.map((q) => turnAbout(q, mv, ang, R)); n = turned(R, n); } else { const d = [mv.slide[0] * v, mv.slide[1] * v, mv.slide[2] * v]; pts = pts.map((q) => [q[0] + d[0], q[1] + d[1], q[2] + d[2]]); }
    }
    return any ? { pts, n } : null;
  }
  if (p.jet) {
    const s = rig.jets[p.jet] || 0;
    if (!p.lit || s < 0.02) return null;
    return { c: [0, 1, 2].map((i) => Math.round(p.c[i] + (p.lit[i] - p.c[i]) * s)), kind: 'lamp' };
  }
  return null;
}

/**
 * The side jets' puffs for a model m: [{ p, d, r, k }] (the model's own frame, m; k 0..1: how hard it fires), those of m.hrig's jets that burn. A short pale puff, drawn by the renderer's plumes.
 */
export function jetPuffs(m) {
  if (!m.hrig || !m.hrig.burning || !m.craft) return [];
  const out = [];
  for (const j of sideJetsOf(m.craft)) { const k = m.hrig.jets[j.id] || 0; if (k > 0.05) out.push({ p: j.p, d: j.d, r: j.r, k }); }
  return out;
}

/**
 * A hull model's boarding for the frame (the session's 'speeder' model m, k the racer's skids state with its boarding clock u and its jets): m.board (the moves' values: the cockpit's and the pilot's follow them; none while
 * it flies as modeled), m.hrig (the hull's rig, null where nothing stands off the model), and the drives that are off while it is parked: the burn and the thrust glow follow the launch's `engines`.
 */
export function boardOnModel(m, k) {
  if (!k || k.u == null || (m.craft && m.craft !== k.craft)) return m; // (a racer whose craft is not the one its clock was made for has no boarding)
  const vals = boardValues(k.craft, k.u);
  m.board = boardFlying(vals) ? null : vals;
  m.hrig = hullRigOf(k.craft, vals, k.sj);
  const e = vals.engines ?? 1;
  if (e < 1) { if (m.burnK != null) m.burnK *= e; if (m.thrust != null) m.thrust *= e; }
  return m;
}
