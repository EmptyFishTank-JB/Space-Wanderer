// The processor's black hole when the view turns (render.js gasGrid, gasTurn): the gas is traced into a grid kept between
// frames and refreshed a few rows at a time, and the rows not yet re-traced used to show the disk as it was before the view
// rolled, bands of old and new across it. Now the grid keeps the picture's axes of the frame it was begun in, every row is
// traced in them whatever its age, and the picture's turn is a rotation of where blackHole reads the cells. Here: the turn
// measured from the view's axes, the grid kept as it is when the view is still or turns a hair and made afresh when the eye's
// direction moves on, the rows of any age agreeing (a fresh trace in the grid's axes, where the old rows were stale in the
// picture's), the rotation reading the right cell (the same ray), and the picture a turned grid draws against one traced afresh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, v3, rotate } from '../src/flight/world3d.js';
import { SpaceRenderer, ROLL_MIN, C_JUMP } from '../src/flight/render.js';
import { holeGas, makeView, traceRay, B_CRIT } from '../src/flight/accretion.js';

const sc = systemScene(MW1_SEED, 'mw1:-1.-1.-1.32', data.space, 0);
sc.wlead = 0; sc.stations = []; sc.station = null; sc.bases = [];
const G = holeGas(sc.star, sc);
const C0 = v3.norm([1, 0.2, 0.4]);
/** The gas's view with the eye `c` and the picture turned `roll` rad about it (right ex, up ey = c x ex), at time t. */
function view(roll = 0, c = C0, t = 4) {
  const a = Math.abs(c[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], ex0 = v3.norm(v3.cross(a, c)), ex = rotate(ex0, c, roll), ey = v3.cross(c, ex);
  return makeView(G, c, ex, ey, t);
}
const CX = 160, CY = 90, RSPX = 6;
/** A renderer at 1x whose rows take far longer than the budget (K = 8: a pass of the grid takes eight frames). */
function renderer(follow = true) {
  const r = new SpaceRenderer();
  r.use(1); r.gasBudget = 1e-6; r.followTurns = follow;
  return r;
}
const identity = (m) => m.every((v, i) => Math.abs(v - [1, 0, 0, 1][i]) < 1e-12);
const rayAt = (V, px, py) => { const d = Math.hypot(px, py), out = [0, 0, 0, 1]; traceRay(V, d / RSPX, px / d, py / d, out); return out; };

test('the turn of the view is the turn of its axes from the grid\'s: a roll is its angle, a jump of the eye\'s direction is flagged, a still view is none', () => {
  const r = renderer(), V0 = view(0), ref = { c: V0.c, ex: V0.ex, ey: V0.ey };
  assert.deepEqual([r.gasTurn(view(0), null).angle, r.gasTurn(view(0), ref).angle], [0, 0], 'no grid yet, and the same view again');
  for (const roll of [0.001, 0.03, -0.2, 0.9]) {
    const T = r.gasTurn(view(roll), ref);
    assert.ok(Math.abs(T.angle - Math.abs(roll)) < 1e-9, `a roll of ${roll}: ${T.angle}`);
    assert.equal(T.jump, false);
    // m takes a point of the picture to the grid's: the same direction, in the grid's axes
    const [m0, m1, m2, m3] = T.m;
    assert.ok(Math.abs(m0 - Math.cos(roll)) < 1e-9 && Math.abs(m3 - Math.cos(roll)) < 1e-9 && Math.abs(m1 + m2) < 1e-9 && Math.abs(Math.abs(m2) - Math.abs(Math.sin(roll))) < 1e-9);
  }
  assert.equal(r.gasTurn(view(0, v3.norm([1, 0.2 + 2 * C_JUMP, 0.4])), ref).jump, true, 'the eye moved round the hole: another view of it');
  assert.equal(r.gasTurn(view(0, v3.norm([1, 0.2 + 0.2 * C_JUMP, 0.4])), ref).jump, false, 'a small move is not a jump');
  assert.ok(ROLL_MIN > 0 && ROLL_MIN < 1e-3);
});

test('a still view leaves the grid as it is; a turn is a rotation of where it is read, the grid itself kept; a jump of the eye makes it afresh', () => {
  const r = renderer();
  r.gasGrid(view(0), CX, CY, RSPX);
  assert.equal(r.stats.gasMode, 'new');
  const C = r.gasC, ref = C.ref, buf = C.buf;
  assert.deepEqual(C.m, [1, 0, 0, 1]);
  r.gasGrid(view(0), CX, CY, RSPX);
  assert.equal(r.stats.gasMode, 'rows'); assert.equal(r.stats.gasTurn, 0); assert.ok(identity(r.gasC.m));
  r.gasGrid(view(0.02), CX, CY, RSPX);
  assert.equal(r.stats.gasMode, 'turned'); assert.ok(Math.abs(r.stats.gasTurn - 0.02) < 1e-4);
  assert.equal(r.gasC, C, 'the same grid'); assert.equal(r.gasC.buf, buf, 'its cells never resampled'); assert.equal(r.gasC.ref, ref, 'in the axes it was begun in');
  assert.ok(Math.abs(r.gasC.m[0] - Math.cos(0.02)) < 1e-6 && Math.abs(r.gasC.m[2]) > 0.019);
  assert.ok(r.stats.gasK > 1, `rows are staggered (K ${r.stats.gasK}): the case that smeared`);
  // a turn of a hair (under ROLL_MIN): the rows go on in the picture's own axes
  const small = renderer();
  small.gasGrid(view(0), CX, CY, RSPX); small.gasGrid(view(ROLL_MIN / 3), CX, CY, RSPX);
  assert.equal(small.stats.gasMode, 'rows');
  // the eye's direction jumping: a new grid in the new axes (every third row now, as a new one of a dear style is)
  r.gasGrid(view(0.02, v3.norm([1, 0.2 + 3 * C_JUMP, 0.4])), CX, CY, RSPX);
  assert.equal(r.stats.gasMode, 'new'); assert.notEqual(r.gasC, C); assert.ok(identity(r.gasC.m));
  // with the turning off, the old behavior: every row in its own frame's axes, whatever the turn
  const off = renderer(false);
  off.gasGrid(view(0), CX, CY, RSPX); off.gasGrid(view(0.1), CX, CY, RSPX);
  assert.equal(off.stats.gasMode, 'rows'); assert.ok(identity(off.gasC.m));
});

test('turning the view, rows of every age agree (a fresh trace in the grid\'s axes); with the turning off they were stale in the picture\'s', () => {
  const run = (follow) => {
    const r = renderer(follow);
    let V;
    for (let i = 0; i < 14; i++) { V = view(0.03 * i); r.gasGrid(V, CX, CY, RSPX); }
    return { C: r.gasC, V, K: r.gasC.K };
  };
  const err = (C, Vt) => {
    let e = 0, mag = 0, n = 0;
    for (let iy = 0; iy < C.N; iy += 2) for (let ix = 0; ix < C.N; ix += 2) {
      const dx = (ix - C.hw) * C.s, dy = (C.hw - iy) * C.s, d = Math.hypot(dx, dy);
      const px = CX + C.m[0] * dx + C.m[2] * dy, py = CY - (C.m[1] * dx + C.m[3] * dy);
      if (d < 1e-6 || d / RSPX > 40 || px < 0 || px > 320 || py < 0 || py > 180) continue;
      const o = rayAt(Vt, dx, dy), k = (iy * C.N + ix) * 4;
      e += Math.abs(o[0] - C.buf[k]) + Math.abs(o[1] - C.buf[k + 1]) + Math.abs(o[2] - C.buf[k + 2]); mag += o[0] + o[1] + o[2]; n++;
    }
    return { err: e / n, mag: mag / n };
  };
  const turned = run(true), stale = run(false);
  assert.ok(turned.K >= 4, `a pass of the grid takes ${turned.K} frames (so most rows are old at any moment)`);
  const ref = turned.C.ref, Vref = makeView(G, ref.c, ref.ex, ref.ey, 4);
  const a = err(turned.C, Vref), b = err(stale.C, turned.V);
  assert.ok(a.err < 1e-3 * a.mag, `rows of every age agree in the grid's axes: error ${a.err} of light ${a.mag.toFixed(3)}`);
  assert.ok(b.err > 0.15 * b.mag, `with the turning off the rows are stale in the picture's own: error ${b.err.toFixed(3)} of light ${b.mag.toFixed(3)}`);
});

test('reading the grid through the rotation gets the same ray: the grid\'s point a picture point maps to is the same direction, in the grid\'s axes', () => {
  const r = renderer();
  let V;
  for (let i = 0; i < 6; i++) { V = view(0.11 * i); r.gasGrid(V, CX, CY, RSPX); }
  const C = r.gasC, m = C.m, Vref = makeView(G, C.ref.c, C.ref.ex, C.ref.ey, 4);
  assert.ok(Math.abs(Math.atan2(m[2] - m[1], m[0] + m[3]) - 0.55) < 1e-6, 'five turns of 0.11');
  for (const [px, py] of [[30, 12], [-22, 40], [-60, -5], [15, -48], [70, 30]]) {
    // the picture's point (right px, up py) from the hole: where blackHole reads the grid is m times it
    const gx = m[0] * px + m[1] * py, gy = m[2] * px + m[3] * py, there = rayAt(V, px, py), exact = rayAt(Vref, gx, gy);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(exact[k] - there[k]) < 1e-9 * Math.max(1, there[k]), `the same ray: ${exact[k]} and ${there[k]}`);
    assert.ok(Math.abs(Math.hypot(gx, gy) - Math.hypot(px, py)) < 1e-9, 'the same distance from the middle');
    // and the picture's place of a grid cell is the inverse: the grid's point turned back (as the rows are laid out for the picture)
    const bx = m[0] * gx + m[2] * gy, by = m[1] * gx + m[3] * gy;
    assert.ok(Math.abs(bx - px) < 1e-9 && Math.abs(by - py) < 1e-9, 'the transpose is the inverse');
  }
});

test("the picture a turned grid draws is nearer the one traced afresh than the stale rows' was (blackHole, one-pixel cells)", () => {
  const L = 30, rs = (L * 0.42) / B_CRIT, iz = 1e-6, N = 12, d = 0.045;
  const draw = (follow, budget) => {
    const r = new SpaceRenderer();
    r.use(1); r.gasScale = 1000; r.gasBudget = budget; r.followTurns = follow;
    for (let i = 0; i < N; i++) { r.R.color.fill(0xff000000); r.R.depth.fill(0); r.blackHole(CX, CY, L, 4, iz, 2 * iz, view(d * i)); }
    return Uint32Array.from(r.R.color);
  };
  const diff = (a, b) => { let e = 0, n = 0; for (let k = 0; k < a.length; k++) { const x = a[k], y = b[k]; if (!x && !y) continue; e += Math.abs((x & 255) - (y & 255)) + Math.abs(((x >>> 8) & 255) - ((y >>> 8) & 255)) + Math.abs(((x >>> 16) & 255) - ((y >>> 16) & 255)); n++; } return e / n; };
  const fresh = (() => { const r = new SpaceRenderer(); r.use(1); r.gasScale = 1000; r.gasBudget = 1e9; for (let i = 0; i < 2; i++) { r.R.color.fill(0xff000000); r.R.depth.fill(0); r.blackHole(CX, CY, L, 4, iz, 2 * iz, view(d * (N - 1))); } return Uint32Array.from(r.R.color); })();
  const turned = diff(draw(true, 1e-6), fresh), stale = diff(draw(false, 1e-6), fresh);
  assert.ok(rs > 3);
  assert.ok(stale > 8, `stale rows are well off a fresh picture: ${stale.toFixed(2)} levels`);
  assert.ok(turned < 0.5 * stale, `turned with the view: ${turned.toFixed(2)} against ${stale.toFixed(2)}`);
});
