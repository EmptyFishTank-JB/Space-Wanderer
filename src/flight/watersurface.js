// The sea a water race is run on, as a function: the height of the water at a place in the track's own frame (m east and north of the station,
// the way racetrack.js lays a track) at a moment of the mission's clock. It is the sea the picture draws (sea.js: the anchor's swell trains, the
// wind sea's biggest waves from its spectrum, sea-fft.js) summed directly at a point, so a craft riding it rises and falls with the swell the eye
// sees; to be cheap enough to ask a few dozen times a frame for every racer, the wind sea is its largest waves only (the swell's three trains in
// full, 36 of the wind sea's long waves and 12 of its short ones), and there is no chop's sway: a few centimeters off the picture's own height,
// nothing a hover craft feels. On top of it go the rogue swells (below), which are the race's hazard and are drawn as models of their own.
// Everything is a function of the place and the moment: no randomness, nothing kept between calls but caches. Pure: no DOM.
import { anchorFor, planeXY, phaseNow, oceanOf, seaState, hsOf, beaufortOf } from './sea.js';
import { PHYS_K } from './sea-fft.js';
import { rngOf } from './racetrack.js';

const TAU = Math.PI * 2;
/** How many of each wind-sea cascade's biggest waves the race takes. */
export const TAKE = [36, 12];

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
  const A = anchorFor(body, nb), XY = [0, 0], plane = (x, y) => planeXY(A, frame.dir(x, y), XY).slice();
  // (the track's frame onto the anchor's plane: an affine fit through three points, good to a few centimeters over the few km a course covers)
  const p0 = plane(0, 0), px = plane(1000, 0), py = plane(0, 1000), ax = (px[0] - p0[0]) / 1000, ay = (px[1] - p0[1]) / 1000, bx = (py[0] - p0[0]) / 1000, by = (py[1] - p0[1]) / 1000;
  const trains = A.trains.map((t) => ({ t, kx: t.kx, ky: t.ky, a: t.a }));
  const O = oceanOf(A), cas = O.cascades.map((c, i) => { const T = c.topWaves(PHYS_K[i]), n = Math.min(TAKE[i] ?? 0, T.n); return { n, kx: T.kx.slice(0, n), ky: T.ky.slice(0, n), om: T.om.slice(0, n), ar: T.ar.slice(0, n), ai: T.ai.slice(0, n) }; });
  const storm = !!o.storm, rogue = o.rogue === false ? null : rogueParams(o.seed ?? 0, storm), st = seaState(body, nb), amp = storm ? 1 : 1;
  /** The height at (x, y) of the track's frame at mission time t. */
  const h = (x, y, t) => {
    const X = p0[0] + ax * x + bx * y, Y = p0[1] + ay * x + by * y;
    let r = 0;
    for (let i = 0; i < trains.length; i++) { const T = trains[i]; r += T.a * Math.sin(T.kx * X + T.ky * Y + phaseNow(T.t, t)); }
    for (let c = 0; c < cas.length; c++) {
      const C = cas[c];
      let s = 0;
      for (let q = 0; q < C.n; q++) { const ph = C.kx[q] * X + C.ky[q] * Y - ((C.om[q] * t) % TAU); s += C.ar[q] * Math.cos(ph) - C.ai[q] * Math.sin(ph); }
      r += 2 * s;
    }
    return r * amp + rogueHeight(rogue, x, y, t);
  };
  return {
    h, t0: o.t0 ?? 0, now: o.t0 ?? 0, hs: Math.hypot(hsOf(A.trains), A.st.wind.Hs), tp: A.trains[0] ? TAU / A.trains[0].omega : 8, beaufort: beaufortOf(st.U ?? 0), wind: st.U ?? 0,
    params: { ...WATER_RACE }, rogue, storm, anchor: A,
  };
}
