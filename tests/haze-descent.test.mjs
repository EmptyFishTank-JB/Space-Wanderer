// A giant's air, from its second review (haze.js lookDown, lookFrom, setRay, lightAt): coming down from over the air the
// world's look goes over from the painted sphere's to the air's own a little at a time, not all at once crossing the
// haze; the decks under the haze aren't darkened by the look from above at a low star; a hull over the air is lit as out
// in space, so nothing changes where the air begins to be marched (600 km); and a banked horizon's edge is as straight as
// the rays are close, with nothing along it repeating at the grid of the rays' settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GiantAir } from '../src/flight/haze.js';

const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
const Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(b.basis[2], Ld)); // (the other way round than with the old galaxy's Mavis 1102: on the Milky Way's, the descent is as gradual as the test was written for on this side)
/** alt km over where the star stands mu high, looking along the ground (across the star's way) `pitch` rad down, rolled. */
function cam(mu, alt, pitch, roll = 0) {
  const s = Math.sqrt(1 - mu * mu), n = v3.norm(v3.add(v3.mul(Ld, mu), v3.mul(side, s)));
  const toSun = v3.norm(v3.sub(Ld, v3.mul(n, v3.dot(Ld, n)))), fw = v3.norm(v3.cross(n, toSun));
  const f = v3.norm(v3.add(v3.mul(fw, Math.cos(pitch)), v3.mul(n, -Math.sin(pitch)))), r0 = v3.norm(v3.cross(f, n)), u0 = v3.cross(r0, f);
  const r = v3.norm(v3.add(v3.mul(r0, Math.cos(roll)), v3.mul(u0, Math.sin(roll))));
  return { p: v3.add(b.c, v3.mul(n, b.R + alt)), f, r, u: v3.cross(r, f), n, fw };
}
const draw = (c, { scale = 1, models = [] } = {}) => { const Rn = new SpaceRenderer(); Rn.render(null, { scene, cam: c, t: 40, models, orbits: false, halos: false /* the lamps' halos are not what this measures: the hull's own light */ }, scale); return Rn; };
/** The mean color of rows y0..y1 (fractions of the frame). */
function mean(Rn, y0, y1) {
  const C = Rn.R.color, w = Rn.R.w, h = Rn.R.h, m = [0, 0, 0]; let n = 0;
  for (let y = Math.floor(h * y0); y < Math.floor(h * y1); y++) for (let x = 0; x < w; x++) { const p = C[y * w + x]; m[0] += p & 255; m[1] += (p >>> 8) & 255; m[2] += (p >>> 16) & 255; n++; }
  return m.map((x) => x / n);
}

test('coming down through the air the frame changes a little at a time: no 5 km of height changes it by more than about 10 levels', () => {
  // (the review's framing, 20° down, the frame's upper half; before, the look from above was let go within the haze,
  // 8 km: red 91 -> 18 at a star 0.1 high, 132 -> 51 at 0.3, 161 -> 137 -> 149 at 0.75)
  const alts = [120, 90, 60, 55, 50, 45, 40, 35, 30, 25, 20, 15];
  for (const mu of [0.1, 0.3, 0.75]) {
    const F = alts.map((a) => mean(draw(cam(mu, a, 0.35)), 0.05, 0.55));
    for (let i = 1; i < alts.length; i++) {
      const per5 = (Math.max(...[0, 1, 2].map((c) => Math.abs(F[i][c] - F[i - 1][c]))) * 5) / (alts[i - 1] - alts[i]);
      assert.ok(per5 <= 10.5, `star ${mu} high, ${alts[i - 1]} -> ${alts[i]} km: ${F[i - 1].map(Math.round)} -> ${F[i].map(Math.round)}, ${per5.toFixed(1)} a 5 km`);
    }
  }
});

test('at a low star the decks seen from just under the haze are as bright as from over it, not darkened by the look from above', () => {
  // (the frame's lower 40%, the decks, 0.2 rad down: before, 114 -> 61 red at a star 0.3 high from 45 km to 33)
  for (const mu of [0.15, 0.3, 0.5]) {
    const hi = mean(draw(cam(mu, 45, 0.2)), 0.6, 1), lo = mean(draw(cam(mu, 33, 0.2)), 0.6, 1);
    assert.ok(lo[0] >= 0.9 * hi[0], `star ${mu} high: the decks from 33 km ${lo.map(Math.round)} against from 45 km ${hi.map(Math.round)}`);
  }
});

/** A courser seen from 70 m behind and a little above, alt km over where the star stands mu high: its pixels' mean color. */
function hull(mu, alt) {
  const c = cam(mu, alt, 0), p = c.p, f = c.fw, u = c.n, r = v3.norm(v3.cross(f, u));
  const view = { p: v3.add(p, v3.add(v3.mul(f, -0.07), v3.mul(u, 0.017))), f, r, u };
  const A = draw(view, { models: [{ mesh: 'courser', p, f, r, u, fit: {} }] }), B = draw(view);
  const m = [0, 0, 0]; let n = 0;
  for (let k = 0; k < A.R.color.length; k++) { const a = A.R.color[k]; if (a === B.R.color[k]) continue; m[0] += a & 255; m[1] += (a >>> 8) & 255; m[2] += (a >>> 16) & 255; n++; }
  return { n, mean: m.map((x) => x / n), air: !!A.airFrame };
}

test('a hull over the air is lit as out in space: the same just under 600 km, where the air begins to be marched, as just over', () => {
  // (before, at night it went from near black to lit in one frame: (14,16,17) -> (26,27,27) a mean)
  for (const mu of [-0.3, 0.05, 0.1, 0.75]) {
    const over = hull(mu, 601), under = hull(mu, 599), high = hull(mu, 120);
    assert.ok(!over.air && under.air && over.n > 500, `sun ${mu}: the air marched under 600 km only, the hull seen (${over.n} px)`);
    for (let c = 0; c < 3; c++) {
      assert.ok(Math.abs(under.mean[c] - over.mean[c]) <= 1, `sun ${mu}: 599 km ${under.mean.map(Math.round)} against 601 km ${over.mean.map(Math.round)}`);
      assert.ok(Math.abs(high.mean[c] - over.mean[c]) <= 1, `sun ${mu}: 120 km ${high.mean.map(Math.round)} against 601 km ${over.mean.map(Math.round)}`);
    }
  }
  // (and in the air it still is the air's: at a low star, the column's own dimming)
  const inAir = hull(0.05, 40), out = hull(0.05, 601);
  assert.ok(inAir.mean[0] < out.mean[0] - 5, `sun 0.05: in the air at 40 km ${inAir.mean.map(Math.round)} against out of it ${out.mean.map(Math.round)}`);
});

/**
 * The edge where the look from above meets the sky band under the sky, tracked down each column (the steepest rise of
 * red, to a fraction of a pixel), and how much of its wobble about a smooth curve repeats at a period (px along x).
 */
function edgeWobble(Rn, periods) {
  const C = Rn.R.color, w = Rn.R.w, h = Rn.R.h, xs = [], ys = [], red = (x, y) => C[y * w + x] & 255;
  for (let x = Math.floor(w * 0.08); x < Math.floor(w * 0.92); x++) {
    let best = 0, by = -1;
    for (let y = 2; y < h - 2; y++) { const g = red(x, y + 1) - red(x, y - 1); if (g > best) { best = g; by = y; } }
    if (by < 0 || best < 6) continue;
    const gm = red(x, by) - red(x, by - 2), gp = red(x, by + 2) - red(x, by), den = gm - 2 * best + gp;
    xs.push(x); ys.push(by + (den < 0 ? (0.5 * (gm - gp)) / den : 0));
  }
  // (a quadratic through it, least squares; what's left about it)
  const S = [0, 0, 0, 0, 0], T = [0, 0, 0];
  for (let i = 0; i < xs.length; i++) { const x = (xs[i] - w / 2) / w; let p = 1; for (let k = 0; k < 5; k++) { S[k] += p; if (k < 3) T[k] += p * ys[i]; p *= x; } }
  const M = [[S[0], S[1], S[2], T[0]], [S[1], S[2], S[3], T[1]], [S[2], S[3], S[4], T[2]]], q = [0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) { const f = M[j][i] / M[i][i]; for (let k = i; k < 4; k++) M[j][k] -= f * M[i][k]; }
  for (let i = 2; i >= 0; i--) { let s = M[i][3]; for (let k = i + 1; k < 3; k++) s -= M[i][k] * q[k]; q[i] = s / M[i][i]; }
  const res = xs.map((x0, i) => { const x = (x0 - w / 2) / w; return ys[i] - (q[0] + q[1] * x + q[2] * x * x); });
  const amp = (P) => { let c = 0, s = 0; for (let i = 0; i < xs.length; i++) { const a = (2 * Math.PI * xs[i]) / P; c += res[i] * Math.cos(a); s += res[i] * Math.sin(a); } return (2 * Math.hypot(c, s)) / xs.length; };
  return { n: xs.length, slope: q[1] / w, amps: periods((q[1] / w)).map((P) => [P, amp(P)]) };
}

test('a banked horizon over the haze is a straight edge: nothing along it repeats at the grid of the rays\' settings', () => {
  // (the grid's a step every 16 px at render scale 1, 32 at 2; an edge sloping across its rows lumps every row it
  // crosses. Before, those lumps were 3-10 px; the rays' own 4 px blocks, not the grid's, are what's left)
  for (const scale of [1, 2]) for (const alt of [45, 60, 120]) {
    const Rn = draw(cam(0.75, alt, 0.05, 0.35), { scale });
    const g = 16 * scale, e = edgeWobble(Rn, (slope) => [g, g / Math.abs(slope), g / Math.abs(slope) / 2]);
    assert.ok(e.n > 200 * scale, `scale ${scale}, ${alt} km: the edge found (${e.n} columns)`);
    for (const [P, a] of e.amps) assert.ok(a < 0.6, `scale ${scale}, ${alt} km: ${a.toFixed(2)} px repeating every ${P.toFixed(0)} px along the edge`);
  }
});

test('the march\'s room for its steps holds a frame looking down from over the haze without growing', () => {
  const P = GiantAir.prototype, grow = P.growSteps;
  let n = 0;
  P.growSteps = function (k) { n++; return grow.call(this, k); };
  try { draw(cam(0.75, 60, 0.35)); draw(cam(0.75, 60, 1.4)); } finally { P.growSteps = grow; }
  // (each renderer's march makes its room once; before, it then grew once or twice in the first frame at 60 km)
  assert.equal(n, 2, `grown ${n - 2} times`);
});
