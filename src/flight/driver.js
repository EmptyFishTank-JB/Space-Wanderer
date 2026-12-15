// The driver: what a racer does with the controls on a track (a rival's, and the expert reference the balance is measured against). Pure: no DOM, no world.
//
// It is built the way a good driver thinks, from the track and the craft's own numbers (src/flight/speeder.js, `s.P`):
//  - a RACING LINE per route: the offsets from the center line that make the line's bends gentlest (a minimum-curvature path, relaxed within the room there is: the
//    deck's edges, a gate's mouth, the rocks beside the line), so it runs wide into a bend, clips the apex and runs wide out, and is straight over a jump;
//  - a SPEED PROFILE along it: in a bend, the speed the pads hold (sqrt(grip use x latMax / curvature); a banked deck holds more, the way the physics carves), and
//    the BRAKING POINTS worked back from every bend with the craft's own brake, so it brakes where a driver would and no sooner; a jump has the speed its kicker needs;
//  - pure pursuit down the line, the turn it asks for worked out against the craft's own turn rate;
//  - the BOOST where it pays (out of a bend, on a straight, before a jump: never in a bend, where it narrows the turn) and the DRIFT in a hairpin where the craft
//    gets its mini-boost back;
//  - a SKILL (0 to 1, a little over for the best) that sets all of these: how much of the grip it dares to use, how well it finds the apex, how late it brakes, how
//    well it uses the boost, whether it drifts, whether it takes the shortcut, how steady its line is, and how often it slips (src/flight/race.js has the tiers and fields).
// The EXPERT reference is a skill of 1 with no slips: a strong player's lap, which the balance is measured against (tools/race-gap.mjs).
import { SPEEDER } from './speeder.js';
import { TRACK, nearestPoint, obstaclesNear } from './racetrack.js';
import { BUILT, routePts } from './builttrack.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The skill of the expert reference driver: what a strong player does. */
export const EXPERT = 1;

/**
 * What a skill (0..1.2) makes of the driving: every number is a share of what the craft can do, so a craft keeps its character at any skill.
 *  q: the share of the pads' sideways pull a bend is taken at; brakeUse: the share of the air brake it brakes with (the plan's braking points);
 *  apex: how much of the best line's offset it finds; cap: the share of the craft's top speed it holds without the boost; boost (0..1): how well the boost is used;
 *  drift (0..1): how willing it is to drift a hairpin; shortcut (0..1): how well it picks the route at a fork; wander: the steadiness of the line, meters;
 *  late: how far into a bend (m) its braking drifts when it misjudges (the slips); look: the lookahead's scale.
 */
export function driverOf(s) {
  s = clamp(s, 0, 1.2);
  const u = clamp(s, 0, 1), over = (s - u) / 0.2; // (over: 0 to 1 for the skills past the expert's)
  return {
    s, q: 0.55 + 0.36 * u + 0.09 * over, brakeUse: 0.45 + 0.39 * u + 0.1 * over, apex: 0.2 + 0.8 * u, cap: 0.88 + 0.12 * u,
    boost: u, drift: 0, shortcut: clamp((s - 0.25) / 0.65, 0, 1), wander: 1.5 + 8 * (1 - u) ** 1.5, lag: 0.16 * (1 - u) + 0.02, climb: 0.4 + 0.3 * u + 0.06 * over,
  };
}

// ───────── the racing line ─────────
const cache = new WeakMap();
const planCache = new WeakMap();
const isCircuit = (tr) => tr.kind === 'circuit';

/** The room either side of a route's points (m, [lo, hi] with lo <= 0 <= hi): the deck's edges, a gate's mouth, the rocks beside the line, the jump. */
function limitsOf(tr, route) {
  const pts = routePts(tr, route), n = pts.length, lo = new Array(n), hi = new Array(n), built = !!tr.built;
  const near = (x, y) => { let best = 0, bd = Infinity; for (let i = 0; i < n; i++) { const d = (pts[i].x - x) ** 2 + (pts[i].y - y) ** 2; if (d < bd) { bd = d; best = i; } } return best; };
  for (let i = 0; i < n; i++) {
    const p = pts[i], deck = built && p.deck, w = deck ? BUILT.halfWidth - 9 : 26;
    lo[i] = -w; hi[i] = w;
    // (rocks: on their side, keep their radius and a margin off; the near ones only)
    if (tr.index) for (const o of obstaclesNear(tr, p.x, p.y, 70)) {
      if (o.kind !== 'rock' && o.kind !== 'leg') continue; // (a rig's column is a rock to steer wide of)
      const dx = o.x - p.x, dy = o.y - p.y, along = dx * Math.cos(p.hd) + dy * Math.sin(p.hd), left = -dx * Math.sin(p.hd) + dy * Math.cos(p.hd), reach = o.r + 9;
      if (Math.abs(along) > o.r + 16) continue;
      if (left > 0) hi[i] = Math.min(hi[i], left - reach); else lo[i] = Math.max(lo[i], left + reach);
    }
    if (hi[i] < lo[i]) { const m = (hi[i] + lo[i]) / 2; hi[i] = lo[i] = m; }
  }
  // (a gate's mouth: it takes the middle 60% or so; a jump: the line is straight)
  for (const g of tr.gates) {
    const k = near(g.x, g.y), room = (g.hw ?? TRACK.halfWidth) * 0.55;
    for (let d = -1; d <= 1; d++) { const i = isCircuit(tr) ? ((k + d) % n + n) % n : clamp(k + d, 0, n - 1); lo[i] = Math.max(lo[i], -room); hi[i] = Math.min(hi[i], room); if (hi[i] < lo[i]) hi[i] = lo[i] = (hi[i] + lo[i]) / 2; }
  }
  const flag = new Array(n).fill(false);
  for (let i = 0; i < n; i++) if (pts[i].vmin != null || pts[i].kind === 'kicker' || pts[i].kind === 'gap' || pts[i].kind === 'landing') flag[i] = true;
  for (let i = 0; i < n; i++) if (flag[i]) for (let d = -3; d <= 3; d++) { const j = isCircuit(tr) ? ((i + d) % n + n) % n : clamp(i + d, 0, n - 1); lo[j] = Math.max(lo[j], -1.5); hi[j] = Math.min(hi[j], 1.5); }
  if (!isCircuit(tr)) { lo[0] = hi[0] = 0; lo[n - 1] = hi[n - 1] = 0; }
  return { lo, hi };
}

/** The best line of a route as offsets (m, left positive) from its points: the bends' curvature minimized (a little length too) within the room, relaxed to rest. Cached. */
export function bestOffsets(tr, route) {
  let m = cache.get(tr);
  if (!m) cache.set(tr, (m = new Map()));
  if (m.has(route)) return m.get(route);
  const pts = routePts(tr, route), n = pts.length, closed = isCircuit(tr), { lo, hi } = limitsOf(tr, route);
  const cx = pts.map((p) => p.x), cy = pts.map((p) => p.y), nx = pts.map((p) => -Math.sin(p.hd)), ny = pts.map((p) => Math.cos(p.hd)), o = new Float64Array(n);
  const wrapAt = (i) => (closed ? ((i % n) + n) % n : clamp(i, 0, n - 1));
  const X = Float64Array.from(cx), Y = Float64Array.from(cy), A = [], B = [], C = [], Dd = [];
  for (let i = 0; i < n; i++) { A.push(wrapAt(i - 2)); B.push(wrapAt(i - 1)); C.push(wrapAt(i + 1)); Dd.push(wrapAt(i + 2)); }
  // (the sum of the squared second differences' gradient along each normal, with a small length term: the point's own pull is 6 + 2 mu of its neighbors' weights; a few hundred sweeps, over-relaxed)
  const mu = 0.12, w = 1.6, h = 6 + 2 * mu;
  for (let sweep = 0; sweep < 500; sweep++) {
    let moved = 0;
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
      const g = nx[i] * (X[A[i]] + X[Dd[i]] - (4 + mu) * (X[B[i]] + X[C[i]]) + h * X[i]) + ny[i] * (Y[A[i]] + Y[Dd[i]] - (4 + mu) * (Y[B[i]] + Y[C[i]]) + h * Y[i]);
      const v = clamp(o[i] - (g / h) * w, lo[i], hi[i]), dv = v - o[i];
      if (dv) { o[i] = v; X[i] = cx[i] + nx[i] * v; Y[i] = cy[i] + ny[i] * v; if (Math.abs(dv) > moved) moved = Math.abs(dv); }
    }
    if (moved < 0.01) break;
  }
  const out = { o: Array.from(o), lo, hi };
  m.set(route, out);
  return out;
}

/** A line's signed curvature at its points (1/m, left positive), three points through a circle, eased. */
function curvaturesOf(L, closed) {
  const n = L.length, at = (i) => L[closed ? ((i % n) + n) % n : clamp(i, 0, n - 1)];
  const k = L.map((_, i) => {
    const a = at(i - 1), b = at(i), c = at(i + 1), abx = b.x - a.x, aby = b.y - a.y, bcx = c.x - b.x, bcy = c.y - b.y, cax = c.x - a.x, cay = c.y - a.y;
    const d = Math.hypot(abx, aby) * Math.hypot(bcx, bcy) * Math.hypot(cax, cay);
    return d > 1e-6 ? (2 * (abx * bcy - aby * bcx)) / d : 0;
  });
  return k.map((_, i) => (k[closed ? (i + n - 1) % n : Math.max(0, i - 1)] + 2 * k[i] + k[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]) / 4);
}

/**
 * The plan of a route for a craft and a driver: { line: [{ x, y, hd, k (curvature), v (the speed to hold), vmax }], time (s, an estimate of the lap) }. Cached by the numbers it depends on.
 */
export function planOf(tr, route, P, D) {
  let m = planCache.get(tr);
  if (!m) planCache.set(tr, (m = new Map()));
  const key = `${route}|${P.id || P.top}|${D.q.toFixed(3)}|${D.brakeUse.toFixed(3)}|${D.apex.toFixed(2)}|${D.climb.toFixed(2)}`;
  let plan = m.get(key);
  if (plan) return plan;
  const pts = routePts(tr, route), n = pts.length, closed = isCircuit(tr), best = bestOffsets(tr, route);
  const line = pts.map((p, i) => { const off = best.o[i] * D.apex; return { x: p.x - Math.sin(p.hd) * off, y: p.y + Math.cos(p.hd) * off, off, i }; });
  for (let i = 0; i < n; i++) { const a = line[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = line[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]; line[i].hd = Math.atan2(b.y - a.y, b.x - a.x); }
  const kv = curvaturesOf(line, closed), boostTop = P.top * Math.sqrt(P.boostThrust / P.thrust), drag = P.thrust / (P.top * P.top);
  const ds = line.map((p, i) => { const q = line[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]; return Math.max(1, Math.hypot(q.x - p.x, q.y - p.y)); });
  // the ground it floats over: where it climbs faster than the pads can follow (a rise starting: the slope grows by this much within 60 m), the speed it can carry is limited, by the climb the pads can start in the time they have
  const step = TRACK.lineStep, hz = line.map((p, i) => (tr.built && (pts[i].deck || pts[i].gap) ? pts[i].z : (tr.baseGround || tr.ground)(p.x, p.y))), kz = P.upMax * D.climb * 0.55;
  const at = (i) => (closed ? ((i % n) + n) % n : clamp(i, 0, n - 1)), slope = hz.map((_, i) => (hz[at(i + 1)] - hz[i]) / step);
  const grow = hz.map((_, i) => { let lo = Infinity, hi = -Infinity; for (let d = -3; d <= 0; d++) lo = Math.min(lo, slope[at(i + d)]); for (let d = 0; d <= 3; d++) hi = Math.max(hi, slope[at(i + d)]); return hi - lo; });
  const vcap = boostTop * 0.97, J = BUILT.jump;
  for (let i = 0; i < n; i++) {
    const p = pts[i], k = Math.abs(kv[i]), bank = tr.built && p.deck ? 1 + Math.min(0.5, Math.max(0, -p.bank * Math.sign(kv[i])) * 1.5) : 1;
    let v = vcap;
    if (k > 1e-5) v = Math.min(v, Math.sqrt((D.q * P.latMax * bank * (tr.water ? tr.water.params.lat : 1)) / k), (P.turn * 0.9) / k); // (on the sea the pads hold a little less)
    if (!(tr.built && p.deck) && grow[i] > 0.02) v = Math.min(v, kz / grow[i]);
    if (p.vmin != null) v = Math.min(v, J.v * 1.05);
    line[i].k = kv[i]; line[i].vmax = v; line[i].v = v;
  }
  // the braking points: the speed it must have here to be at the next point's by braking at brakeUse of the air brake (the drag helps a little: left out); round twice for a loop
  const aB = Math.max(10, D.brakeUse * P.brake);
  for (let pass = 0; pass < (closed ? 3 : 1); pass++) for (let j = n - 1; j >= 0; j--) {
    const i = j, nxt = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
    if (!closed && i === n - 1) continue;
    line[i].v = Math.min(line[i].v, Math.sqrt(line[nxt].v * line[nxt].v + 2 * aB * ds[i]));
  }
  // an estimate of the time: forward from the slowest point (accelerating by the pull, with the boost's share), the harmonic mean of the speeds
  const v2 = line.map((p) => p.v);
  let imin = 0;
  for (let i = 1; i < n; i++) if (v2[i] < v2[imin]) imin = i;
  let t = 0, v = v2[imin];
  const cnt = closed ? n : n - 1, start = closed ? imin : 0;
  if (!closed) v = Math.min(v2[0], 30);
  for (let q = 0; q < cnt; q++) {
    const i = closed ? (start + q) % n : q, nx2 = closed ? (i + 1) % n : i + 1;
    const a = Math.max(2, P.thrust * (1 + 0.5 * D.boost) - drag * v * v);
    const vn = Math.min(v2[nx2], Math.sqrt(v * v + 2 * a * ds[i]));
    t += ds[i] / Math.max(10, (v + vn) / 2); v = vn;
  }
  plan = { line, time: t, n, closed, route };
  m.set(key, plan);
  return plan;
}

/** The time a driver is expected to take over a route of a track (s): the plan's own estimate, for choosing a way. */
export const routeTime = (tr, route, P, D) => planOf(tr, route, P, D).time;
/**
 * The way a driver takes at a fork: the quicker by its own plan, the ground shortcut given a 1% credit (the plan leaves out what the ground route saves: no deck to climb to, the ramps and
 * the pylons' own corners; measured, the shortcut is quicker in every craft on every built track tried, by 0.5 to 9% over the race).
 */
export const bestRoute = (tr, P, D) => (!tr.routes || tr.routes.length < 2 ? 0 : routeTime(tr, 1, P, D) < routeTime(tr, 0, P, D) * 1.01 ? 1 : 0);

// ───────── the controls ─────────
/**
 * What a racer does with the controls this step. opts: { band (a speed factor from the race), mistake (a slip, or a list: { kind, a, b, side }), lane (m, an offset from the line) }.
 * State kept on r.dv: boost timing, the drift, the hint. Returns { steer, throttle, brake, boost, drift }.
 */
export function drive(race, r, dt, D, opts = {}) {
  const tr = race.track, c = r.c, P = c.P || SPEEDER;
  const dv = r.dv || (r.dv = { drift: 0, boostFor: 0, cool: 0 });
  if (c.air) return { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };
  const route = r.route | 0, plan = planOf(tr, route, P, D), L = plan.line, n = plan.n, closed = plan.closed;
  const near = nearestPoint(tr, c.x, c.y, r.hint, 30, L);
  r.hint = near.i;
  const i0 = near.i, idx = (i) => (closed ? ((i % n) + n) % n : Math.min(n - 1, i));
  const vf = Math.max(c.fwd, 4), step = TRACK.lineStep, mists = opts.mistake ? [].concat(opts.mistake) : [], hit = (kind) => mists.some((m) => m.kind === kind && i0 >= m.a && i0 <= m.b);
  // where it aims: a lookahead down the line, longer the faster it goes and the slower the craft turns
  const sluggish = Math.sqrt(SPEEDER.turn / P.turn) * (10 / Math.max(4, P.steerRate)) ** 0.25;
  const look = clamp((18 + vf * (0.2 + D.lag * 0.6) + near.d * 1.6) * sluggish, 20, 140);
  const kLook = Math.max(1, Math.round(look / step));
  const T = L[idx(i0 + kLook)];
  let lane = opts.lane || 0;
  const wide = mists.find((m) => m.kind === 'wide' && i0 >= m.a && i0 <= m.b);
  if (wide) lane = wide.side * (BUILT.halfWidth + 9);
  const tx = T.x - Math.sin(T.hd) * lane, ty = T.y + Math.cos(T.hd) * lane;
  let err = wrap(Math.atan2(ty - c.y, tx - c.x) - c.psi);
  // rocks on the ground ahead: steer round them
  if (!c.onDeck) {
    const cf = Math.cos(c.psi), sf = Math.sin(c.psi);
    for (const o of obstaclesNear(tr, c.x + cf * 45, c.y + sf * 45, 45)) {
      if (o.kind !== 'rock' && o.kind !== 'leg') continue;
      const dx = o.x - c.x, dy = o.y - c.y, ahead = dx * cf + dy * sf, left = -dx * sf + dy * cf, reach = o.r + 8;
      if (ahead > 0 && ahead < 80 && Math.abs(left) < reach) err += (left > 0 ? -1 : 1) * 0.55 * (1 - ahead / 80) * (1 - Math.abs(left) / reach + 0.3);
    }
  }
  // the turn rate it asks for, as a share of what the craft can turn at this speed (as the physics works it out)
  const dist = Math.max(8, Math.hypot(tx - c.x, ty - c.y)), sp = Math.max(c.speed, 1);
  const here = L[idx(i0)], bankK = tr.built && c.onDeck ? 1 + Math.min(0.5, Math.max(0, -(c.deckBank || 0) * Math.sign(-err || 1)) * 1.5) : 1;
  const turnMax = Math.min(P.turn, (P.latMax * (c.deckBank ? bankK : 1)) / sp) * (c.drifting ? P.driftTurn : 1) * (c.boosting ? 0.75 : 1);
  const omega = (Math.max(vf, 12) * 2 * Math.sin(clamp(err, -1.4, 1.4)) * 1.15) / dist + (Math.abs(err) > 1.4 ? Math.sign(err) * 4 : 0);
  const steer = clamp(-omega / Math.max(0.2, turnMax), -1, 1);
  // the speed it holds here: the plan's, by where it is between its points, with the band and a slip
  const f = clamp(((c.x - here.x) * Math.cos(here.hd) + (c.y - here.y) * Math.sin(here.hd)) / step, -0.5, 1), nxt = L[idx(i0 + 1)];
  let vWant = lerp(here.v, nxt.v, Math.max(0, f)) * (opts.band || 1);
  if (hit('late')) vWant *= 1.2;
  if (tr.water) vWant *= 1 - (1 - clamp(D.s, 0, 1)) * 0.1; // (reading a swell: a driver of less skill eases off more over it, as it does round a bend on the ground)
  vWant *= 1 - clamp(near.d / 60, 0, 0.18); // (off the line: easier)
  const brk = P.brake / SPEEDER.brake, vf0 = c.fwd;
  const over = vf0 - vWant * 1.012;
  const brake = over > 0 ? clamp(over / (7 * brk), 0, 1) : 0, throttle = brake > 0.05 ? 0 : clamp((vWant - vf0) / 8 + 0.2, 0, 1);
  // what is ahead: the lowest speed the plan asks for in the next stretch, and the next bend's size
  let vAhead = Infinity;
  const horizon = Math.round(clamp(vf * 1.6, 120, 320) / step);
  for (let j = 0; j <= horizon; j += 1) vAhead = Math.min(vAhead, L[idx(i0 + j)].v);
  // a jump coming: the speed its kicker needs (the plan caps the speed there; a craft below it takes the boost)
  let jumpIn = -1;
  if (tr.built) for (let j = 0; j < Math.round(260 / step); j++) { const q = routePts(tr, route)[idx(i0 + j)]; if (q && q.vmin != null) { jumpIn = j * step; break; } }
  // the boost: on a straight or out of a bend with the pull to use it, not in a bend, not with a braking point near
  dv.cool = Math.max(0, dv.cool - dt);
  const turning = Math.abs(steer) > 0.4, straightish = Math.abs(err) < 0.07;
  let wantBoost = false;
  if (throttle > 0.7 && !turning && straightish && c.boost > 0.02 && !c.drifting && D.boost > 0) {
    const room = vAhead > vf0 * (1 + 0.05) || vAhead > P.top * 1.05; // (no braking point inside the horizon that the boost would run it into)
    const exit = D.boost >= 0.35 && vf0 < P.top * 0.92 && L[idx(i0 + 2)].vmax > vf0 * 1.2; // (out of a bend, with the room to use it)
    const need = jumpIn >= 0 && vf0 < BUILT.jump.v * 0.97 && jumpIn < 240;
    if (need) wantBoost = true;
    else if (room && (exit || c.boost > 0.96 || (vf0 < P.top * (D.bFast ?? lerp(0.95, 1.1, D.boost)) && c.boost > (D.bMeter ?? lerp(0.95, 0.2, D.boost))))) wantBoost = true;
    if (jumpIn >= 0 && vf0 > BUILT.jump.v * 1.02) wantBoost = false;
  }
  // the drift: in a bend of a size, held just long enough to earn the mini boost and let go (the slide costs speed, so no longer)
  let drift = false;
  dv.driftT = Math.max(0, (dv.driftT || 0) - dt); dv.driftCool = Math.max(0, (dv.driftCool || 0) - dt);
  if (D.driftK != null && D.drift > 0) {
    const kk = Math.max(Math.abs(here.k), Math.abs(L[idx(i0 + 1)].k), Math.abs(L[idx(i0 + 2)].k)), hold = P.miniBoost.min * (D.driftHold ?? 1.15);
    if (c.drifting && dv.holding) { drift = dv.holding > 0; dv.holding -= dt; if (dv.holding <= 0 || kk < D.driftK * 0.5) { drift = false; dv.holding = 0; dv.driftCool = D.driftCool ?? 4; } }
    else if (kk > D.driftK && vf0 > (D.driftV ?? 55) && Math.abs(steer) > 0.25 && dv.driftCool <= 0 && !wantBoost && c.boost < (D.driftMeter ?? 1.1) && brake < 0.1) { drift = true; dv.holding = hold; }
  }
  // (without the boost it holds its cruise speed: it lifts off above it)
  const lift = !wantBoost && !c.boosting && c.miniT <= 0 && vf0 > P.top * D.cap && jumpIn < 0;
  return { steer, throttle: brake > 0.05 || lift ? 0 : throttle, brake, boost: wantBoost, drift };
}
