// The tube driver: what a rival does with the controls in a tube (README "Rivals in tubes"). It drives the craft through the same stepTube physics as the player, with the same handling
// and the same pads (tubephys.js): all it has is the stick, the throttle, the brake and the boost button, like a human. Pure: no DOM, no clock but the race's.
//
// It is the ground driver's idea (driver.js) on tube coordinates:
//  - the RACING LINE (tubeline.js): the theta to hold along s (up the outside wall in a bend, the floor in a loop and on drops, a detour to a power-up when it is cheap) and the SPEED PLAN
//    (what the pads carry, the braking points worked back from every limit);
//  - STEERING: it aims at the line a moment ahead and works out the sideways speed that closes the gap, then the stick that makes it: the craft's own turn rate, its grip, the bend's pull along the
//    wall (the feel a driver has in the stick: the press and the slide), so the line is held in a hard bend as on a straight;
//  - the THROTTLE and the BRAKE hold the plan's speed, the BOOST goes where the way ahead is open (a straight, a drop), the power-ups it chooses to take are taken;
//  - OVERTAKING: it sees a slower racer in its way, picks the side with the room (left or right round the wall, up it or down it), holds that line until it is clear, and goes back to its own; and DEFENDING: a faster racer close behind is covered once (the line moves toward him a little, for 2 s at most, then a rest), no rubber band, no speed it does not have;
//  - a SKILL (0 to 1, race.js TIERS) sets how well: its reaction, how far ahead it looks, its line's error and noise, how close to the pads' limit it dares (its nerve), how late it brakes,
//    how it uses the boost, whether it sees a power-up and how well it aims at one, and how often it slips (a bend taken too fast or too wide: a scrape, a long way up the wall, a fall).
//  - NO RUBBER BAND any more (race.js RACE.band is 0 and 0): a rival drives its own pace, behind the player or ahead.
import { wallAt, wrapPi } from './tubetrack.js';
import { TUBEP, POWER, powerStanding, powerGrant } from './tubephys.js';
import { tubeLine, speedPlan, lineAt } from './tubeline.js';
import { rngOf } from './racetrack.js';
import { hash } from '../render/gfx.js';
import { RACE, slipChance } from './race.js';

const POWER_OVER_TIME = POWER.over.time; // s (the overcharge a plan is checked for)
/** The skill of the balance expert (tubeExpert below): above every rival's (race.js TIERS top out at 1.2 with HARD), so what it adds is its own and the rivals' pace is as it was. */
export const EXPERT_SKILL = 1.4;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** What a skill (0..1.2) makes of the driving. Every number is a share of what the craft can do, so a craft keeps its character at any skill. */
export function tubeSkill(s) {
  s = clamp(s, 0, EXPERT_SKILL + 0.1);
  const u = clamp(s, 0, 1), over = (s - u) / 0.2;
  return {
    s, u,
    q: 0.5 + 0.41 * u + 0.04 * over, // its nerve: the share of the pads' load it takes a bend at
    brakeUse: 0.5 + 0.3 * u + 0.1 * over, // the share of the craft's brake it trusts to brake with (the plan's braking points)
    cap: 0.9 + 0.1 * u, // the share of its top speed it holds on the throttle on the flat (a drop and the boost take it over)
    react: 0.3 - 0.24 * u, // s: how long its hands take
    look: 0.6 - 0.24 * u, // s ahead it aims
    noise: 3.4 * (1 - u) ** 1.6 + 0.3, // m: the line's wander
    gain: 1.0 + 1.1 * u, // 1/s: how hard it closes a sideways error
    boostMin: 0.97 - 0.62 * u, // the meter it wants before it lights the boost
    boost: u, // how well it uses the boost (the rookie leaves it on the straights only)
    seek: clamp(0.2 + 0.9 * u, 0, 1), // how often it goes for a power-up it sees
    aim: 6.5 * (1 - u) ** 1.4, // m: how far off it aims at one
    notice: 38 + 62 * u, // m ahead it sees a slower racer
    margin: 0.8 + 3.2 * u, // m it leaves a racer it passes
    tol: 1.5 + 12 * (1 - u), // m/s over the plan it lets itself run before it brakes
    // the expert's economy (skill over the best rival's 1.2 only): it boosts wherever the way ahead is open for a short stretch (not a long one), and takes an overcharge only where most of the
    // next kilometer is fast (one spent in bends is braked against)
    econ: s > 0.55, // a driver this good carries its speed (no cap on the throttle) and lights the boost wherever the plan wants more than it has
    openK: s > 1.25 ? 1.0 : 1.45, openW: s > 1.25 ? 250 : 440, overK: s > 1.25 ? 1.4 : 1.2, overF: s > 1.25 ? 0.15 : 0,
  };
}

/** The rubber band (race.js RACE.band), a factor on a rival's pace: 1 for most of a race. */
export function tubeBand(race, r) {
  const B = RACE.band, P = race.player;
  if (!P || P === r || P.finished != null || race.practice) return 1;
  const gap = P.c.sTotal - r.c.sTotal;
  return gap > B.start ? 1 + B.behind * Math.min(1, (gap - B.start) / B.span) : gap < -B.start ? 1 - B.ahead * Math.min(1, (-gap - B.start) / B.span) : 1;
}

const wrapS = (L, d) => { d = ((d % L) + L) % L; return d > L / 2 ? d - L : d; };

/** A racer's driver state, made on first use: its numbers, the noise's phases, what it is passing, the lap's slips and power-ups. */
function brainOf(race, r) {
  if (r.ai && r.ai.skill === r.skill) return r.ai;
  const rr = rngOf(`${race.track.id}:${race.seed}:${r.id}:brain`);
  return (r.ai = { skill: r.skill, D: tubeSkill(r.skill), ph: [rr() * 6.28, rr() * 6.28, rr() * 6.28], cmd: 0, pass: null, passT: -9, slip: null, slipLap: -1, seek: new Map(), s0: r.c.sTotal, boosting: false, stuck: 0, lane: r.c.th, dbg: {}, idh: [...`${r.id}:${race.seed}`].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7) });
}

/** The slips of a rival's lap (or null): { kind: 'late' (it carries too much speed into a bend), 'wide' (it runs wide, up the outside wall), a, b (the stretch of the line, m) }. Seeded by the track, the race, the rival and the lap. */
export function tubeSlip(race, r, line) {
  if (r.skill > 1.25) return null; // (the balance expert never slips)
  const tr = race.track, rr = rngOf(`${tr.id}:${race.seed}:${r.id}:tslip:${r.lap}`), chance = slipChance(r.skill) * 1.15, out = [], rolls = Math.max(1, Math.round(tr.length / 4500)), N = line.N;
  for (let k = 0; k < rolls; k++) {
    if (rr() >= chance) continue;
    const lo = Math.floor((N * k) / rolls), hi = Math.floor((N * (k + 1)) / rolls), bends = [];
    for (let i = Math.max(30, lo); i < Math.min(N - 12, hi); i++) if (line.K[i] > 1 / 650 && line.K[i] >= line.K[i - 1] && line.K[i] >= line.K[i + 1]) bends.push(i);
    if (!bends.length) continue;
    const i = bends[Math.floor(rr() * bends.length)];
    out.push({ kind: rr() < 0.55 ? 'late' : 'wide', a: (i - 22) * line.ds, b: (i + 8) * line.ds });
  }
  return out.length ? out : null;
}

/** The controls for a racer this step: { steer, throttle, brake, boost, drift }. race: a tube race (tuberace.js); r: one of its racers (a rival, or the player standing in for a driver). */
export function tubeInput(race, r, dt) {
  const c = r.c, D0 = brainOf(race, r), D = D0.D, tube = race.tube, P = c.P, L = tubeLine(race.track, P), t = race.t, none = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };
  if (c.fell || c.crash > 0 || c.air) { D0.boosting = false; return { ...none, throttle: c.air ? 0.6 : 0 }; }
  const band = r.player ? 1 : tubeBand(race, r), plan = speedPlan(L, P, D.q, D.brakeUse, race.env.g);
  if (D0.slipLap !== r.lap) { D0.slipLap = r.lap; D0.slip = tubeSlip(race, r, L); }
  const here = (a, b) => { const d = (((c.s - a) % L.L) + L.L) % L.L; return d <= b - a; };
  const slip = D0.slip && D0.slip.find((q) => here(q.a, q.b));
  // ── where it wants to be: the line a moment ahead, with its detours, its lane from the grid, its wander and any slip
  const q = tube.tubeAt(c.s), w = wallAt(q, c.th), dl = Math.max(8, w.dl), look = Math.max(10, c.v * D.look), sA = c.s + look;
  const i0 = Math.floor((((sA % L.L) + L.L) % L.L) / L.ds) % L.N, pk = L.pick[i0];
  let seeks = false, avoid = false;
  if (pk >= 0) {
    const key = r.lap * 64 + pk;
    if (!D0.seek.has(key)) {
      // what this crystal would give HIM now (a race's pickups give by place and gap: tubephys.js powerGrant): one that is only a refill is not worth a detour to one in front (a leader
      // keeps his line); one that is an overcharge is, the more the farther back he is
      const u = L.ups[pk], gr = race.practice ? powerGrant(u.kind, null) : powerGrant(u.kind, powerStanding(race.racers, r)); let free = true;
      // (an overcharge cannot be braked against for its seconds, about 700 m: one is not taken into a hard bend)
      if (gr.kind === 'over') for (let k = 0, n = Math.round((800 * Math.max(0.4, gr.time / POWER_OVER_TIME)) / L.ds), slow = 0; k <= n; k++) if (plan.lim[(Math.round(u.s / L.ds) + k) % L.N] * Math.sqrt(0.9 / D.q) < P.top * D.overK && ++slow > n * D.overF) { free = false; break; }
      const worth = gr.kind === 'over' || gr.f >= 0.1 || race.practice; // (a refill is for one who is not leading; the leader's only when it is on his line anyway)
      const want = hash(r.lap * 97 + pk, D0.idh, 5) < clamp(D.seek * (gr.tier === 'catchup' ? 0.6 + 0.8 * gr.f : 1), 0, 1);
      D0.seek.set(key, { avoid: !free, go: free && worth && want, err: (hash(r.lap + 3, pk, D0.idh) - 0.5) * 2 * D.aim });
    }
    const sk = D0.seek.get(key);
    seeks = sk.go; avoid = sk.avoid && !sk.go; D0.dbg.err = sk.err;
  }
  let thT = lineAt(L, seeks ? L.thP : avoid ? L.thA : L.th, sA);
  if (seeks) thT += (D0.seek.get(r.lap * 64 + pk).err / dl) * (Math.abs(thT - lineAt(L, L.th, sA)) > 0.02 ? 1 : 0);
  const travelled = c.sTotal - D0.s0;
  thT += wrapPi(D0.lane - lineAt(L, L.th, sA)) * (1 - sm(40, 380, travelled)); // (its grid slot, eased out as the field spreads)
  const wob = (Math.sin(t * 0.43 + D0.ph[0]) + Math.sin(t * 0.97 + D0.ph[1]) + 0.6 * Math.sin(t * 1.9 + D0.ph[2])) / 2.6;
  thT += (D.noise * wob) / dl;
  if (slip && slip.kind === 'wide') thT += Math.sign(lineAt(L, L.thStar, sA) || 1) * 0.5;
  // ── the others: a slower racer in the way is passed on the side with room
  let vCap = Infinity, passing = null;
  const rsum = (o) => c.radius + o.c.radius;
  let blocker = null, bd = Infinity;
  for (const o of race.racers) {
    if (o === r || o.c.fell || o.c.air || o.finished != null) continue;
    const ds = wrapS(L.L, o.c.s - c.s), dlat = Math.abs(wrapPi(o.c.th - c.th)) * dl, need = rsum(o) * 1.25 + D.margin, rel = c.v - o.c.v;
    if (ds < 3.5 || ds > D.notice || dlat > need + 3) continue; // (one alongside is not in the way: the next block keeps clear of it)
    if (ds > 14 && rel < 3 && ds / Math.max(1, rel) > 4.5) continue; // (not closing)
    if (ds < bd) { bd = ds; blocker = o; }
  }
  if (blocker) {
    const o = blocker, qo = tube.tubeAt(o.c.s), dlo = Math.max(8, wallAt(qo, o.c.th).dl), clear = rsum(o) * 1.25 + D.margin;
    const lim = qo.span.open ? Math.max(0.2, qo.span.half - 0.2) : 2.0; // (a closed tube: up the wall to a little over the side, never over the ceiling, where the pads cannot hold a craft at speed: that was a fall)
    const cand = (dir) => {
      const th = wrapPi(o.c.th + (dir * clear) / dlo), out = Math.abs(th) > lim ? 1e3 : 0;
      let cost = Math.abs(wrapPi(th - thT)) * dl + out;
      for (const p of race.racers) {
        if (p === r || p === o || p.c.fell || p.c.air) continue;
        const dsp = wrapS(L.L, p.c.s - o.c.s);
        if (Math.abs(dsp) < 24 && Math.abs(wrapPi(p.c.th - th)) * dlo < rsum(p) * 1.2) cost += 60;
      }
      return { th, cost, dir };
    };
    const a = cand(1), b = cand(-1), keep = D0.pass && D0.pass.id === o.id ? D0.pass.dir : 0;
    let pick = a.cost <= b.cost ? a : b;
    if (keep && cand(keep).cost < 900 && cand(keep).cost <= pick.cost + 10) pick = cand(keep);
    if (pick.cost < 900) { D0.pass = { id: o.id, dir: pick.dir }; D0.passT = t; thT = pick.th; passing = o; }
    else { vCap = Math.min(vCap, o.c.v + 2); } // (no room either side: it follows)
    if (bd < 16 && c.v > o.c.v + 4) vCap = Math.min(vCap, o.c.v + 6); // (and it does not drive through him)
  } else if (D0.pass && t - D0.passT > 0.8) D0.pass = null;
  // DEFENDING: a faster racer close behind, in reach sideways, is covered once (the line moves toward him by a craft's width or so, no more than 2 s of it, then a rest of 3 s: a driver defends a position, he does not weave)
  if (!blocker && D.s > 0.5) {
    let ch = null, cd = Infinity;
    for (const o of race.racers) {
      if (o === r || o.c.fell || o.c.air || o.finished != null) continue;
      const ds = -wrapS(L.L, o.c.s - c.s);
      if (ds < 6 || ds > 30 || o.c.v < c.v + 2 || ds >= cd || Math.abs(wrapPi(o.c.th - c.th)) * dl > 16) continue;
      ch = o; cd = ds;
    }
    if (ch && t - (D0.defEnd ?? -9) > 3) {
      D0.defT = D0.defT ?? t;
      if (t - D0.defT < 2) { const gap = wrapPi(ch.c.th - thT), room = (4.5 * D.s) / dl; thT += clamp(gap, -room, room); D0.dbg.defend = ch.id; } else { D0.defEnd = t; D0.defT = null; }
    } else if (!ch && D0.defT != null) { D0.defEnd = t; D0.defT = null; }
  }
  // a racer alongside: the line is kept clear of him (a driver does not turn into the craft beside him)
  for (const o of race.racers) {
    if (o === r || o.c.fell || o.c.air || o.out) continue;
    const ds = wrapS(L.L, o.c.s - c.s);
    if (Math.abs(ds) > (c.radius + o.c.radius) * 1.35 + 2) continue;
    const side = wrapPi(c.th - o.c.th) >= 0 ? 1 : -1, edge = o.c.th + (side * (rsum(o) * 1.12 + 0.5)) / dl;
    if (side > 0 ? wrapPi(thT - edge) < 0 : wrapPi(thT - edge) > 0) thT = edge;
  }
  // ── the stick
  const rate = c.P.turn * TUBEP.turnK * (1 - 0.2 * (c.boosting ? 1 : 0)), rr = Math.max(1, w.dl - c.h), grip = c.drifting ? c.P.driftGrip : c.P.grip * (c.boosting ? 0.85 : 1), g = Math.max(3.7, TUBEP.gMin);
  const kap = q.curvature, v = c.v, aTh = -v * v * dot(kap, w.t), bias = q.span.open ? -TUBEP.bias * g * w.t[2] : 0;
  const e = wrapPi(thT - c.th), uMax = rate * rr * 0.92, uDes = clamp(e * dl * D.gain, -uMax * 0.8, uMax * 0.8), tau = 0.22;
  const uT = c.u + ((uDes - c.u) / tau - aTh - bias) / grip;
  let steer = clamp(uT / Math.max(1e-3, rate * rr), -1, 1);
  D0.cmd += (steer - D0.cmd) * (1 - Math.exp(-dt / Math.max(0.02, D.react * 0.5))); // (its hands: the quicker, the closer to what it wants)
  steer = D0.cmd;
  // ── the speed
  const sB = c.s + Math.max(0, c.v) * (D.react * 0.5 + 0.12);
  let vt = lineAt(L, plan.v, sB) * band * (slip && slip.kind === 'late' ? 1.5 : 1);
  vt = Math.min(vt, vCap);
  const tz = q.tangent[2], onDrop = tz < -0.1, top = c.P.top, capV = top * D.cap * band;
  let throttle = 1, brake = 0;
  if (!c.boosting && !onDrop && c.v > capV && c.ov <= 0 && !D.econ) throttle = 0.15; // (the expert has no cap: speed carried is speed kept, the drag takes what it takes)
  const overRun = c.v - (vt + D.tol);
  if (overRun > 0) { throttle = 0; brake = clamp(0.25 + overRun / 10, 0, 1); } else if (c.v > vt) throttle = Math.min(throttle, 0.3);
  // the boost: where the way ahead lets the craft go fast, or on a drop
  let boost = false;
  if (brake === 0 && c.ov <= 0) {
    let open = Infinity; for (let k = 0, n = Math.round(D.openW / L.ds); k <= n; k++) open = Math.min(open, plan.v[(i0 + k - Math.round(look / L.ds) + L.N * 4) % L.N] || 0);
    const clearAhead = D.econ ? Math.abs(e) < 0.9 && vt > c.v + 12 : open >= Math.min(top * D.openK, 215) && Math.abs(e) < 0.3 && vt > top * 1.05;
    if (D0.boosting) D0.boosting = c.boost > 0.04 && clearAhead && throttle > 0.5;
    else D0.boosting = clearAhead && throttle > 0.5 && c.boost >= D.boostMin && (D.boost > 0.8 || (D.boost > 0.5 && c.boost >= 0.8) || tz < -0.15 * (1 + 2 * (1 - D.boost)) || c.boost >= 0.99);
    boost = D0.boosting;
  } else D0.boosting = false;
  D0.dbg.vt = vt; D0.dbg.thT = thT; D0.dbg.e = e; D0.dbg.passing = passing ? passing.id : null; D0.dbg.slip = slip ? slip.kind : null;
  return { steer, throttle, brake, boost, drift: false };
}

/**
 * The balance expert (tests/craft-balance.test.mjs): the rivals' driver at EXPERT_SKILL. Deterministic (no dice, no slips, a wander of 0.3 m), the same line and the same physics as a
 * rival's, per craft: its turn, grip, top speed, brake and boost all come from the craft's own handling (tubeline.js), so its lap is what the craft can do, without the scrapes of a centered driver.
 */
export function tubeExpert(race) {
  const r = race.player;
  if (r.skill !== EXPERT_SKILL) r.skill = EXPERT_SKILL;
  return tubeInput(race, r, 1 / 60);
}
