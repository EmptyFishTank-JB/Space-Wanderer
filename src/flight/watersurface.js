// The sea a water race is run on, as a function: the height of the water at a place in the track's own frame (m east and north of the station,
// the way racetrack.js lays a track) at a moment of the mission's clock. It is the sea the picture draws (sea.js: the anchor's swell trains, the
// wind sea's biggest waves from its spectrum, sea-fft.js) summed directly at a point, so a craft riding it rises and falls with the swell the eye
// sees; to be cheap enough to ask a few dozen times a frame for every racer, the wind sea is its largest waves only (the swell's three trains in
// full, 128 of the wind sea's long waves and 48 of its short ones), with the sway undone by one step: under 10 cm off the flight's own sea. On top of it go the rogue swells (below), which are the race's hazard and are drawn as models of their own.
// Everything is a function of the place and the moment: no randomness, nothing kept between calls but caches. Pure: no DOM.
import { anchorFor, anchorsAt, planeXY, phaseNow, oceanOf, seaState, hsOf, beaufortOf } from './sea.js';
import { PHYS_K, sampleHeight } from './sea-fft.js';
import { rngOf } from './racetrack.js';

const TAU = Math.PI * 2;
/** How many of each wind-sea cascade's biggest waves the race takes (with the sway undone: about 8 cm off the flight's own sea, root mean square, at the test station, where two patches blend; 36 and 12 without the sway were 13 cm). */
export const TAKE = [128, 48];
/** How many of them move the point (the sway): the biggest, which carry most of it. */
export const SWAY = [48, 16];

/**
 * The handling of the sea: the multiples and numbers speeder.js reads from env.water. grip: the share of the ground's grip (the slide lasts longer);
 * driftGrip: the same for a drift; drag: extra drag on the hover pads (a share); press: how hard the pads can press the craft down (m/s2: the ground's
 * is 34, so a swell lifts it off); airAt: how far over its hover height (m) counts as air; lat: the share of the sideways pull the pads hold that a
 * driver plans a bend at (the AI's, driver.js).
 */
export const WATER_RACE = { grip: 0.62, driftGrip: 0.82, drag: 0.07, press: 9, airAt: 0.7, lat: 0.9 };

/** A rogue swell: one great crest, running down the sea at its own speed, steep in front and long behind, across the course. */
export function rogueParams(seed, storm) {
  const rnd = rngOf(`${seed}:rogue`), dir = rnd() * TAU;
  return {
    dir: [Math.cos(dir), Math.sin(dir)], period: storm ? 52 : 380, speed: 21 + rnd() * 5, amp: storm ? 4.6 : 3.4, sigma: storm ? 17 : 15, half: 170 + rnd() * 90, off: rnd() * (storm ? 52 : 380), seed,
  };
}
/** Where rogue swell k's crest is at time t: along its direction from the course's middle (m), and its across-line (the crest's own line runs along `across`). */
const crestAt = (R, k, t) => R.speed * (t - (R.off + k * R.period));
/** The height of the rogue swells at (x, y) at time t (m). */
export function rogueHeight(R, x, y, t) {
  if (!R) return 0;
  const u0 = x * R.dir[0] + y * R.dir[1], v = -x * R.dir[1] + y * R.dir[0];
  const k0 = Math.round((t - R.off - u0 / R.speed) / R.period);
  let h = 0;
  for (let k = k0 - 1; k <= k0 + 1; k++) {
    const u = u0 - crestAt(R, k, t); // (m ahead of the crest: positive is in front of it, where it is steep)
    const sg = u > 0 ? R.sigma * 0.55 : R.sigma * 2.4, a = u / sg, b = v / R.half;
    if (a * a > 18 || b * b * b * b > 12) continue;
    h += R.amp * Math.exp(-a * a) * Math.exp(-b * b * b * b);
  }
  return h;
}
/** The crests near a point at a time: [{ k, u (m from the crest, + ahead), x, y (its middle on the across line through the point's own v) }] for the HUD's warning and the model. */
export function roguesNear(R, x, y, t, reach = 260) {
  if (!R) return [];
  const u0 = x * R.dir[0] + y * R.dir[1], k0 = Math.round((t - R.off - u0 / R.speed) / R.period), out = [];
  for (let k = k0 - 2; k <= k0 + 2; k++) { const u = u0 - crestAt(R, k, t); if (Math.abs(u) < reach) out.push({ k, u }); }
  return out;
}
/** A crest's line as two points (m): its middle point nearest the point (x, y), and the way it runs; for drawing it. */
export function crestLine(R, k, t, x, y) {
  const c = crestAt(R, k, t), v = -x * R.dir[1] + y * R.dir[0];
  return { x: R.dir[0] * c - R.dir[1] * v, y: R.dir[1] * c + R.dir[0] * v, dir: R.dir, along: [-R.dir[1], R.dir[0]], half: R.half };
}

/**
 * The sea round a place on a world: { h(x, y, t) (m over the sea's level), t0, now, hs (the swell and the wind sea's significant height, m), tp (the swell's period, s),
 * beaufort, params (WATER_RACE), rogue (the rogue swells' parameters), storm }. body, nb: the place (the station); frame: racetrack.js makeFrame's; seed and storm for
 * the rogue swells.
 */
export function waterSurface(body, nb, frame, o = {}) {
  const A = anchorFor(body, nb);
  // the patches' seas round the course (most courses lie in one patch; where two meet each has its own plane and its share)
  const set = [];
  for (const [x, y] of [[0, 0], [1500, 0], [-1500, 0], [0, 1500], [0, -1500]]) for (const { A: B } of anchorsAt(body, frame.dir(x, y), [])) if (!set.includes(B)) set.push(B);
  const XY = [0, 0], AT = [];
  // (the patches' shares vary over tens of kilometers: taken at the corners of a square round the course and blended between, not asked at every point)
  const HALF = 2000, corners = [[-HALF, -HALF], [HALF, -HALF], [-HALF, HALF], [HALF, HALF]].map(([x, y]) => anchorsAt(body, frame.dir(x, y), []).map((o) => ({ A: o.A, w: o.w })));
  const patches = set.map((B) => {
    const plane = (x, y) => planeXY(B, frame.dir(x, y), XY).slice();
    // (the track's frame onto the patch's plane: an affine fit through three points, good to a few centimeters over the few km a course covers)
    const p0 = plane(0, 0), px = plane(1000, 0), py = plane(0, 1000), ax = (px[0] - p0[0]) / 1000, ay = (px[1] - p0[1]) / 1000, bx = (py[0] - p0[0]) / 1000, by = (py[1] - p0[1]) / 1000;
    const O = oceanOf(B), cas = O.cascades.map((c, i) => {
      const T = c.topWaves(PHYS_K[i]), n = Math.min(TAKE[i] ?? 0, T.n), cut = (a) => a.subarray(0, n);
      return { n, kx: cut(T.kx), ky: cut(T.ky), ux: cut(T.ux), uy: cut(T.uy), om: cut(T.om), ar: cut(T.ar), ai: cut(T.ai) };
    });
    const w = corners.map((c) => c.find((o) => o.A === B)?.w || 0);
    return { A: B, p0, ax, ay, bx, by, trains: B.trains, cas, w };
  });
  const storm = !!o.storm, rogue = o.rogue === false ? null : rogueParams(o.seed ?? 0, storm), st = seaState(body, nb);
  /** The height at (x, y) of the track's frame at mission time t. */
  const h = (x, y, t) => {
    let r = 0, k = 1;
    const u = Math.min(1, Math.max(0, (x + HALF) / (2 * HALF))), v = Math.min(1, Math.max(0, (y + HALF) / (2 * HALF)));
    if (patches.length > 1) {
      let s2 = 0;
      for (let i = 0; i < patches.length; i++) { const q = patches[i].w, s = (q[0] * (1 - u) + q[1] * u) * (1 - v) + (q[2] * (1 - u) + q[3] * u) * v; AT[i] = s; s2 += s * s; }
      k = s2 > 0 ? 1 / Math.sqrt(s2) : 0; // (their squares summing to one, as anchorsAt's)
    }
    for (let i = 0; i < patches.length; i++) {
      const P = patches[i], share = patches.length > 1 ? AT[i] * k : 1;
      if (share < 0.005) continue;
      const X = P.p0[0] + P.ax * x + P.bx * y, Y = P.p0[1] + P.ay * x + P.by * y;
      let s = 0;
      for (const T of P.trains) s += T.a * Math.sin(T.kx * X + T.ky * Y + phaseNow(T, t));
      for (let c = 0; c < P.cas.length; c++) s += sampleHeight(P.cas[c], X, Y, t, SWAY[c]);
      r += share * s;
    }
    return r + rogueHeight(rogue, x, y, t);
  };
  return {
    h, t0: o.t0 ?? 0, now: o.t0 ?? 0, hs: Math.hypot(hsOf(A.trains), A.st.wind.Hs), tp: A.trains[0] ? TAU / A.trains[0].omega : 8, beaufort: beaufortOf(st.U ?? 0), wind: st.U ?? 0,
    params: { ...WATER_RACE }, rogue, storm, anchor: A,
  };
}
