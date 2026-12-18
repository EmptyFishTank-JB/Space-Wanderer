// The racing line of a tube track, per craft and precomputed: along s, the ideal theta (the position round the section) and the speed the pads can carry. Pure: no DOM.
//
// What a driver wants in a tube (README "Tube racing", "Rivals in tubes"):
//  - IN A BEND the line rides up the OUTSIDE WALL, the theta where the wall's inward normal is the bend's own pull (the wall that the centrifugal press `v^2 k` bears straight into): there the
//    pads carry the whole press and nothing pushes the craft along the wall, so it needs no steering to hold. On a gentle bend the line is only part of the way up (a share that grows with the
//    bend's pull), on a hard one the wall itself; a sweeper climbs the wall and comes back down. The corkscrew's own twist is in the section's frame, so the same rule follows it round.
//    In a LOOP, on a DROP or a steep climb, and over a crest (where the pull is away from the floor) it stays on the floor; in a half-pipe or a trough it stays inside the edge.
//  - the TARGET SPEED is what the pads carry there: the press at that theta (v^2 times the bend's pull into the wall) against the craft's pad load (tubephys.js padLoad, which grows with the
//    speed over the top), at a share `q` of it (a driver's nerve), and over a crest the pads' pull; the braking points are worked back from every limit with a share of the craft's brake. The
//    drop and climb model (gravity along the line) is the craft's own: the driver reads its speed, it does not plan it.
//  - POWER-UPS: where one floats within a short sideways reach of the line, the line has a detour to it (a smooth bump, away and back within 150 m on each side), kept as a second theta so a
//    driver chooses by its own skill whether to take it.
// The line is smoothed (a moving average and a sideways-speed limit), so a driver that follows it sways like one.
import { wallAt, wrapPi } from './tubetrack.js';
import { TUBEP } from './tubephys.js';
import { SPEEDER } from './speeder.js';

export const LINE = {
  ride: { from: 12, to: 40, ref: 1.1 }, // m/s^2 of the bend's pull (at ref x the craft's top speed) at which the line starts up the wall, and at which it is all the way
  thetaMax: 1.75, // rad: the wall a closed tube's line rides up to (100 degrees: the side wall and a little over; never the ceiling)
  edge: 0.34, // rad: the line stays this far inside the edge of a half-pipe or a trough
  steep: [0.22, 0.55], // |tangent z| over which the line goes to the floor (a drop, a climb)
  smooth: { span: 60, passes: 3 }, // m: the moving average's half width, and how many times
  slope: 0.3, // the most sideways meters the line moves per meter along (and no more than the craft's own sideways speed allows at slopeV x its top: see smooth)
  slopeV: 1.6, // the speed (x the craft's top) at which the sideways speed a craft can make (its turn rate over the section's width) is held to the line's slope
  detour: { reach: 16, window: 150, clear: 9.5 }, // m: a power-up this far (sideways) from the line has a detour; the detour's half length; the sideways room a driver gives one it does not want
  crest: 0.8, // the share of the pads' pull a crest's press (away from the wall) may use
  top: 400, // m/s: the search's ceiling for a limit
  brakeMin: 0.2, // the least share of the brake the plan counts on (a long drop pulls the craft on against it)
  dropBuild: 2, // the share of its base pull that a long drop builds to, as the plan counts it
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The pads' load (m/s^2) of a craft with handling P at speed v: tubephys.js's, as the craft is held to it. */
export const padLoadAt = (P, v) => TUBEP.padLoad * (P.latMax / SPEEDER.latMax) * (1 + TUBEP.padSpeed * clamp((v / P.top) ** 2 - 1, 0, 1.5));
/** The press (m/s^2) at which the pads bottom out: what tubephys.js calls `push` (g is the world's gravity there; the line is made for its floor of 4.5). */
export const pushAt = (P, v, g = TUBEP.gMin) => Math.max(P.upMax, g * 2.2, padLoadAt(P, v));

/** The press coefficient of the wall at theta: k . n, with k the bend's curvature vector and n the wall's inward normal (positive: the bend presses the craft into the wall there, 1/m). */
export const pressK = (q, th) => dot(q.curvature, wallAt(q, th).n);

/**
 * The highest speed (m/s) at which a press coefficient K (1/m; signed: negative is a crest, the bend pulling the craft off the wall) stays within a share `q` of what the pads carry: the speed
 * at which v^2 K meets q times the pad load (a press), or q times the crest's allowance of the pads' pull (a crest). Bisection on the very expressions the physics uses.
 */
export function padSpeedLimit(K, q, P) {
  if (K > 1e-9) {
    if (K * LINE.top * LINE.top <= q * padLoadAt(P, LINE.top)) return LINE.top;
    let lo = 0, hi = LINE.top;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (m * m * K <= q * padLoadAt(P, m)) lo = m; else hi = m; }
    return lo;
  }
  if (K < -1e-9) return Math.min(LINE.top, Math.sqrt((q * LINE.crest * P.latMax * TUBEP.padPull) / -K));
  return LINE.top;
}

const cache = new WeakMap();
/** The racing line of a track for a craft (a handling record: speeder.js handlingOf): cached on the track. */
export function tubeLine(track, P) {
  let m = cache.get(track);
  if (!m) cache.set(track, (m = new Map()));
  const key = P.id || `top${P.top}`;
  let L = m.get(key);
  if (!L) m.set(key, (L = build(track, P)));
  return L;
}

function build(track, P) {
  const tube = track.tube, N = tube.N, ds = tube.ds, th = new Float32Array(N), K = new Float32Array(N), thStar = new Float32Array(N), bound = new Float32Array(N), dl = new Float32Array(N), pull = new Float32Array(N), flat = new Uint8Array(N);
  const vRef = P.top * LINE.ride.ref, scan = 96;
  for (let i = 0; i < N; i++) {
    const q = tube.tubeAt(i * ds), open = q.span.open, lim = open ? Math.max(0.2, q.span.half - LINE.edge) : LINE.thetaMax;
    bound[i] = lim;
    // the wall that bears the bend's press straight in: the theta (inside the limits) where k . n is greatest
    let best = 0, bv = -Infinity;
    for (let a = 0; a <= scan; a++) { const t = -lim + (2 * lim * a) / scan, v = pressK(q, t); if (v > bv) { bv = v; best = t; } }
    let lo = best - (2 * lim) / scan, hi = best + (2 * lim) / scan;
    for (let it = 0; it < 24; it++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (pressK(q, m1) < pressK(q, m2)) lo = m1; else hi = m2; }
    best = clamp((lo + hi) / 2, -lim, lim);
    thStar[i] = best;
    // the steep places and a loop: the floor; a crest (the best wall in reach takes little of the pull): the floor too, by the pull that wall bears
    const loop = tube.pieces[tube.pcAt[q.i]].type === 'loop';
    pull[i] = vRef * vRef * Math.max(0, bv);
    const w = sm(LINE.ride.from, LINE.ride.to, pull[i]) * (1 - sm(LINE.steep[0], LINE.steep[1], Math.abs(q.tangent[2]))) * (loop ? 0 : 1);
    th[i] = best * w;
    flat[i] = w === 0 ? 1 : 0;
    dl[i] = wallAt(q, th[i]).dl;
  }
  // (the floor stays the floor inside a loop or a steep stretch: where the way is flat (w = 0) 25 m either side too, the line is held at 0 through the sideways-speed passes, so it is down in time)
  const hold = new Float32Array(N).fill(Infinity), er = Math.round(25 / ds);
  for (let i = 0; i < N; i++) { let all = 1; for (let j = -er; j <= er && all; j++) all = flat[(((i + j) % N) + N) % N]; if (all) hold[i] = 0; }
  smooth(th, ds, bound, dl, P, hold);
  // the press under the line, and the same with each power-up's detour
  const thP = Float32Array.from(th), thA = Float32Array.from(th), pick = new Int16Array(N).fill(-1), ups = [];
  const pk = track.pickups || [];
  pk.forEach((p, n) => {
    const i0 = Math.round(p.s / ds) % N, q = tube.tubeAt(p.s);
    const d = wrapPi(p.th - th[i0]), lat = Math.abs(d) * dl[i0];
    const piece = tube.pieces[tube.pcAt[q.i]], within = Math.abs(p.th) <= (q.span.open ? q.span.half - 0.1 : Math.PI);
    const ok = lat <= LINE.detour.reach && piece.type !== 'loop' && within && Math.abs(q.tangent[2]) < LINE.steep[1];
    // (and the way round one it does not want: a sideways step to the far side of it, if the line passes within reach)
    const away = lat < LINE.detour.clear ? (d >= 0 ? -1 : 1) * (LINE.detour.clear / Math.max(8, dl[i0]) - Math.abs(d)) : 0;
    ups.push({ n, s: p.s, th: p.th, kind: p.kind, i: i0, d: ok ? d : 0, lat, cheap: ok, away });
    const W = Math.round(LINE.detour.window / ds);
    for (let j = -W; j <= W; j++) {
      const k = (((i0 + j) % N) + N) % N, b = 0.5 * (1 + Math.cos((Math.PI * j) / W));
      if (ok) thP[k] = th[k] + d * b;
      thA[k] = th[k] + away * b; pick[k] = n;
    }
  });
  for (let i = 0; i < N; i++) {
    const q = tube.tubeAt(i * ds);
    // (the greater press of the two lines: the plan holds for either)
    const a = pressK(q, th[i]), b = pick[i] >= 0 ? pressK(q, thP[i]) : a;
    K[i] = a >= 0 && b >= 0 ? Math.max(a, b) : Math.min(a, b);
  }
  const tz = new Float32Array(N);
  for (let i = 0; i < N; i++) tz[i] = tube.tubeAt(i * ds).tangent[2];
  return { id: P.id || null, tube, N, ds, L: tube.L, th, thP, thA, thStar, pick, K, tz, ups, bound, dl, plans: new Map() };
}

/** The line's theta smoothed round the loop (a moving average a few times) and its sideways speed limited: kept inside the bounds. */
function smooth(th, ds, bound, dl, P, hold) {
  const N = th.length, w = Math.max(1, Math.round(LINE.smooth.span / ds)), tmp = new Float32Array(N);
  for (let p = 0; p < LINE.smooth.passes; p++) {
    for (let i = 0; i < N; i++) { let s = 0; for (let j = -w; j <= w; j++) s += th[(((i + j) % N) + N) % N]; tmp[i] = s / (2 * w + 1); }
    th.set(tmp);
  }
  // (the sideways speed: forward and back round the loop, twice)
  // (the slope is the most the craft can make: its turn rate times the width it turns over, at a speed it carries; a line it cannot follow is a line it is off)
  const step = (i) => (Math.min(LINE.slope, (0.7 * P.turn * TUBEP.turnK * Math.max(1, dl[i] - 0.5)) / (P.top * LINE.slopeV)) * ds) / Math.max(8, dl[i]);
  for (let r = 0; r < 2; r++) {
    for (let k = 1; k <= N + 2; k++) { const i = k % N, h = (k - 1) % N; th[i] = Math.min(hold[i], Math.abs(clamp(th[i], th[h] - step(i), th[h] + step(i)))) * Math.sign(clamp(th[i], th[h] - step(i), th[h] + step(i))); }
    for (let k = N; k >= -1; k--) { const i = ((k % N) + N) % N, h = (((k + 1) % N) + N) % N; th[i] = Math.min(hold[i], Math.abs(clamp(th[i], th[h] - step(i), th[h] + step(i)))) * Math.sign(clamp(th[i], th[h] - step(i), th[h] + step(i))); }
  }
  for (let i = 0; i < N; i++) th[i] = clamp(th[i], -bound[i], bound[i]);
}

/** A value of a per-sample array of the line at arc length s (linear between samples, wrapping). */
export function lineAt(L, arr, s) {
  const f = (((s % L.L) + L.L) % L.L) / L.ds, i = Math.floor(f) % L.N, j = (i + 1) % L.N, t = f - Math.floor(f);
  return arr[i] + (arr[j] - arr[i]) * t;
}

/**
 * The speed plan of a line for a driver's nerve `q` (the share of the pad load it dares, 0.5 to 0.97) and brake share `b` (of the craft's brake): the target speed (m/s) at each sample, the
 * pad limit worked back from every tighter place with the braking the driver trusts. Cached on the line by its numbers.
 */
export function speedPlan(L, P, q, b, g = 3.7) {
  const key = `${q.toFixed(3)}|${b.toFixed(3)}|${g.toFixed(1)}`;
  let plan = L.plans.get(key);
  if (plan) return plan;
  const N = L.N, ds = L.ds, v = new Float32Array(N), lim = new Float32Array(N), gg = Math.max(g, TUBEP.gMin);
  for (let i = 0; i < N; i++) lim[i] = padSpeedLimit(L.K[i], q, P);
  v.set(lim);
  // (worked back from each limit round the loop twice, so the braking points reach over the start; on a drop the slope pulls the craft on against the brake, by what a long drop builds to, about twice the base pull)
  for (let k = 2 * N; k >= 0; k--) {
    const i = k % N, n = (i + 1) % N, a = Math.max(LINE.brakeMin * P.brake, P.brake * b - gg * TUBEP.drop.gain * Math.max(0, -L.tz[i]) * LINE.dropBuild);
    v[i] = Math.min(v[i], Math.sqrt(v[n] * v[n] + 2 * a * ds));
  }
  plan = { v, lim, q, b };
  L.plans.set(key, plan);
  return plan;
}
