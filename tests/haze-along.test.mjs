// A giant's air, from its review: what's drawn in it is fogged by just the air between, worked out within the step of
// the march it's in (haze.js GiantAir.along), so a ship in clear air in front of a cloud isn't fogged as if half inside
// it. Against a fine march of the same air, the same ray's settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3, atLatLon, fromBody } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GiantAir } from '../src/flight/haze.js';
import { weatherOf } from '../src/flight/atmosphere.js';

const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId], Wx = weatherOf(b);
const sun = v3.norm(v3.mul(b.c, -1)), up0 = v3.norm(v3.add(sun, [0, 0, 0.2])), east0 = v3.norm(v3.cross(up0, [0, 0, 1]));
/** alt km over the sunward side, looking east and `look` up (or down). */
function camAt(alt, look = 0) { const f = v3.norm(v3.add(east0, v3.mul(up0, look))), r = v3.norm(v3.cross(f, up0)), u = v3.cross(r, f); return { p: v3.add(b.c, v3.mul(up0, b.R + alt)), f, r, u }; }
/** alt km over a place (the world's own lat, lon), looking along the ground. */
function camLevel(lat, lon, alt) {
  const n = fromBody(b, atLatLon(b, lat, lon)), f = v3.norm(v3.cross(n, [0, 0, 1])), r = v3.norm(v3.cross(f, n));
  return { p: v3.add(b.c, v3.mul(n, b.R + alt)), f, r, u: v3.cross(r, f) };
}
const straightDown = (alt) => ({ p: v3.add(b.c, v3.mul(up0, b.R + alt)), f: v3.mul(up0, -1), r: east0, u: v3.cross(east0, v3.mul(up0, -1)) });

/**
 * The frame's air marched, every `every`th ray's settings kept; and for those, how much gets through to each of `ss`
 * km by along() and by a fine march of the same air (steps of at most 100 m, and short enough that none crosses more
 * than 0.03 of thickness or 20 m of height).
 */
function compare(cam, ss, every = 23, t = 100) {
  const Rn = new SpaceRenderer(), A = (Rn.medium = new GiantAir()), kept = new Map(), ray = GiantAir.prototype.ray;
  A.ray = function (S, k, d0, d1, d2, jit, OB, R, dist, dist2, Rt, Rf) {
    if (k % every === 0) kept.set(k, { S: Object.assign(Object.create(Object.getPrototypeOf(S)), S), d: [d0, d1, d2], OB: OB.slice(), R, dist, Rt, Rf });
    return ray.call(this, S, k, d0, d1, d2, jit, OB, R, dist, dist2, Rt, Rf);
  };
  Rn.giantAir(b, { cam, scene, t });
  const rows = [], t4 = [0, 0, 0, 0];
  for (const [k, { S, d, OB, R, dist, Rt, Rf }] of kept) {
    const bq = OB[0] * d[0] + OB[1] * d[1] + OB[2] * d[2], dist2 = dist * dist;
    let t0 = 0;
    if (dist > Rt) { const dT = bq * bq - (dist2 - Rt * Rt); if (dT <= 0) continue; t0 = -bq - Math.sqrt(dT); if (t0 < 0) continue; }
    const dT = bq * bq - (dist2 - Rt * Rt), dF = bq * bq - (dist2 - Rf * Rf);
    let t1 = dT > 0 ? -bq + Math.sqrt(dT) : 0;
    if (dF > 0) { const tf = -bq - Math.sqrt(dF); if (tf > 0 && tf < t1) t1 = tf; }
    A.SE = S; // (lightAt samples the air with these settings: the ray's own)
    let tt = t0, tau = 0, i = 0;
    while (i < ss.length && ss[i] <= tt) rows.push([A.along(k, ss[i++], t4)[3], 1]);
    while (tt < t1 && tau < 12 && i < ss.length) {
      const px = OB[0] + d[0] * tt, py = OB[1] + d[1] * tt, pz = OB[2] + d[2] * tt, rr = Math.hypot(px, py, pz);
      const sig = A.lightAt(px, py, pz, tt).sig, dh = Math.abs((px * d[0] + py * d[1] + pz * d[2]) / rr);
      let dt = Math.max(0.002, Math.min(0.03 / Math.max(sig, 1e-6), 0.1, 0.02 / Math.max(dh, 1e-4)));
      if (tt + dt > t1) dt = t1 - tt;
      while (i < ss.length && ss[i] <= tt + dt) { rows.push([A.along(k, ss[i], t4)[3], Math.exp(-(tau + sig * (ss[i] - tt)))]); i++; }
      tau += sig * dt; tt += dt;
    }
    while (i < ss.length) rows.push([A.along(k, ss[i++], t4)[3], Math.exp(-tau)]);
  }
  const off = rows.filter(([a, r]) => Math.abs(a - r) > 0.25).length, mean = rows.reduce((q, [a, r]) => q + Math.abs(a - r), 0) / rows.length;
  return { n: rows.length, off: off / rows.length, mean, A };
}
const span = (lo, hi, n = 40) => Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n);

test('along() follows a fine march of the same air: by the storm\'s wall, looking down on the decks from over them', () => {
  const S = Wx.storm;
  for (const [name, cam, ss] of [
    ['level, 15 km up by the storm\'s wall, 2-8 km off', camLevel(S.latitude - 0.71 * S.width, S.longitude, 15), span(2, 8)],
    ['10 km up, looking 0.4 down, 8-30 km off', camAt(10, -0.4), span(8, 30)],
    ['14 km up, straight down, 10-16 km off', straightDown(14), span(10, 16)],
  ]) {
    const r = compare(cam, ss);
    assert.ok(r.n > 2000, `${name}: ${r.n} samples`);
    // (with the old checkpoints doubling out from the eye, 13%, 15% and 68% of these were off by more than 0.25)
    assert.ok(r.off < 0.03, `${name}: ${(r.off * 100).toFixed(1)}% of samples off by more than 0.25 (mean ${r.mean.toFixed(3)})`);
    assert.ok(r.mean < 0.03, `${name}: off by ${r.mean.toFixed(3)} on average`);
  }
});

test('a ship in the clear air over the decks is seen whole: straight down from 14 km, 12 km off', () => {
  const Rn = new SpaceRenderer(), o = { cam: straightDown(14), scene, t: 0 };
  Rn.giantAir(b, o);
  const A = Rn.medium, T = A.through(A.w / 2, A.h / 2, 12);
  // (the old checkpoints spread the deck's top below it back over the clear air: 0.40 of it showed)
  assert.ok(T > 0.9, `12 km down, over the deck's top: ${T.toFixed(3)} of it shows`);
  assert.ok(A.through(A.w / 2, A.h / 2, 24) < 0.1, 'deep in the deck, gone');
});

test('the steps kept come to the end the march found, and nothing before the air begins', () => {
  const Rn = new SpaceRenderer(), o = { cam: camAt(60, -0.3), scene, t: 100 };
  Rn.giantAir(b, o);
  const A = Rn.medium, t4 = [0, 0, 0, 0], n = A.nbx * A.nby;
  let worst = 0;
  for (let k = 0; k < n; k++) {
    if (A.stN[k] === 0) continue;
    const s0k = A.stT[A.st0[k]], end = A.tEnd[k];
    assert.equal(A.along(k, s0k * 0.5, t4)[3], 1, 'before the air: all of it');
    // (just short of where the ray ends, the same as at its end: no step between)
    if (end < 1e8 && A.endTau[k] < 29) { A.along(k, end * (1 - 1e-6), t4); worst = Math.max(worst, Math.abs(t4[3] - A.endT[k]), Math.abs(t4[0] - A.endL[k * 3]) / 255); }
  }
  assert.ok(worst < 0.01, `just short of the end against the end: ${worst}`);
  assert.ok(A.nst <= A.stCap && A.nst < n * 50, `the steps kept: ${A.nst} for ${n} rays`);
});
