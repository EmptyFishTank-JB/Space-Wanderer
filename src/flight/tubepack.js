// Craft against craft in a tube: the contact between racers, in the tube's own coordinates (s along the line, theta round the section, so a meter of theta is the wall's length there: wallAt's `dl`).
// Each craft is an ellipse on the wall, as wide as the sum of the two craft's collision radii (a craft's `radius`: the stowed values of vehicles/model.js while its skids are up: racer 3.55 m,
// saucer 3.63 m, sphere 1.43 m; the beams are 7.8, 10.2 and 5.8 m) and a little longer along the line. Two craft in contact are pushed apart along the contact's normal, shared by mass (the lighter
// is moved and knocked more), and the closing speed is mostly lost (a knock and a rumble: a 'bump' event for the player). The test is SWEPT: the closest approach over the step is looked for, not
// only where the craft ended, so a craft meeting another at 200 m/s does not pass through it; a pair that did cross is put back on the side it came from. Pure: no DOM.
import { wallAt, wrapPi } from './tubetrack.js';
import { placeCraft } from './tubephys.js';

export const PACK = {
  len: 1.35, // the contact ellipse's length along the line against its width
  rest: 0.55, // the closing speed given back as each craft's share (race.js's bump: 0.55; the pair ends almost together)
  keep: 0.997, // the speed kept by each in a bump
  min: 3, // m/s of closing speed that is a bump to tell the player of
};
const wrapS = (L, d) => { d = ((d % L) + L) % L; return d > L / 2 ? d - L : d; };
/** Whether a racer takes part in contacts: on the wall, still in the race. */
export const inPlay = (r) => !r.out && !r.c.fell && !r.c.air;

/** Remember where each racer is, before the step (the swept test's start). */
export function markPack(race) { for (const r of race.racers) r.p0 = { s: r.c.s, th: r.c.th }; }

/**
 * Resolve the contacts of the racers after a step (markPack was called before it). Returns the events: { type: 'bump', impact, a, b } for each closing contact of two racers (the race passes on
 * those that concern the player).
 */
export function packContacts(race) {
  const R = race.racers, tube = race.tube, L = tube.L, ev = [];
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) {
    const A = R[i], B = R[j], a = A.c, b = B.c;
    if (!inPlay(A) || !inPlay(B) || !A.p0 || !B.p0) continue;
    const ds1 = wrapS(L, b.s - a.s);
    if (Math.abs(ds1) > 60 && Math.abs(wrapS(L, B.p0.s - A.p0.s)) > 60) continue;
    const q = tube.tubeAt(a.s), dl = Math.max(8, wallAt(q, a.th).dl);
    const W = a.radius + b.radius, S = W * PACK.len;
    const x0 = wrapS(L, B.p0.s - A.p0.s) / S, y0 = (wrapPi(B.p0.th - A.p0.th) * dl) / W, x1 = ds1 / S, y1 = (wrapPi(b.th - a.th) * dl) / W;
    const dx = x1 - x0, dy = y1 - y0, den = dx * dx + dy * dy, t = den > 1e-12 ? Math.max(0, Math.min(1, -(x0 * dx + y0 * dy) / den)) : 1;
    if (Math.hypot(x0 + dx * t, y0 + dy * t) >= 1) continue;
    // the side it came from: where B was against A before the step if that was clear, else where it is now
    let nx = x0, ny = y0;
    if (Math.hypot(x0, y0) < 1) { nx = x1; ny = y1; }
    let nl = Math.hypot(nx, ny);
    if (nl < 1e-6) { nx = 0; ny = i % 2 ? 1 : -1; nl = 1; }
    nx /= nl; ny /= nl;
    // where B sits against A when they just touch (the contact ellipse's edge), and the move that puts it there, shared by mass
    const tx = nx * S * 1.002, ty = ny * W * 1.002, mx = tx - ds1, my = ty - y1 * W;
    const ma = a.P ? a.P.mass : 1, mb = b.P ? b.P.mass : 1, fa = mb / (ma + mb), fb = ma / (ma + mb);
    shift(a, tube, -mx * fa, -my * fa, dl); shift(b, tube, mx * fb, my * fb, dl);
    // the closing speed along the normal (m/s: along the line, and round the wall)
    let nsx = nx / S, nsy = ny / W; const ln = Math.hypot(nsx, nsy) || 1; nsx /= ln; nsy /= ln;
    const rel = (b.v - a.v) * nsx + (b.u - a.u) * nsy;
    if (rel < 0) {
      const jx = -rel * PACK.rest, ga = fa * 2, gb = fb * 2;
      a.v -= nsx * jx * ga; a.u -= nsy * jx * ga; b.v += nsx * jx * gb; b.u += nsy * jx * gb;
      a.v *= PACK.keep; b.v *= PACK.keep; a.u *= PACK.keep; b.u *= PACK.keep;
      A.bumps = (A.bumps || 0) + 1; B.bumps = (B.bumps || 0) + 1;
      a.bumpT = a.t; b.bumpT = b.t;
      ev.push({ type: 'bump', impact: -rel, a: A.id, b: B.id });
    }
  }
  return ev;
}

/** Move a craft ds along the line and dlat round the wall (meters), and put it where that is. */
function shift(c, tube, ds, dlat, dl) {
  c.s = (((c.s + ds) % tube.L) + tube.L) % tube.L; c.sTotal += ds; c.th = wrapPi(c.th + dlat / dl);
  placeCraft(c, tube);
}
