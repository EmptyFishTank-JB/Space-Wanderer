// The galaxy map on the card, stage 4 (docs/galaxy-map/gpu-stage4.md): the bubbles' scene kept in the world and updated, not rebuilt
// (render/gpu/bubbles-world.js), binned to the screen's tiles by the card each frame (its rules checked here on the processor against
// buildScene's own lists), the textures sent up only where they changed, the world ray shader, the haze's instances kept in the world, the
// fill's worker, and the map's per-frame shortcuts (the drawn stars' lists) giving the same picks.
import test from 'node:test';
import assert from 'node:assert/strict';
// (2026-12-29: the bubble view removed with src/render/bubbles3d.js and src/render/gpu/bubbles-*.js; the glass world's six tests here retired, the haze's and the fill's kept)
import { buildHaze, hazeWorld, hazeTexels, hazeDims, STRIDE as HSTRIDE } from '../src/render/haze.js';
import { FillCache, fillSignature, fillSignatures, computeFill, setFillWorker } from '../src/render/bubblefill.js';

const size = { w: 320, h: 180 }, view = { x0: 0, y0: 18, x1: 212, y1: 162 };
const COLS = [[255, 205, 110], [120, 200, 255], [200, 150, 255]], FACS = ['lantern', 'meridian', 'cobalt'];
function camAt(C, at) {
  const d = at.map((v, i) => v - C[i]), l = Math.hypot(...d), f = d.map((v) => v / l);
  let r = [f[1], -f[0], 0]; const rl = Math.hypot(...r) || 1; r = r.map((v) => v / rl);
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { C, f, r, u, cx: 106, cy: 96, foc: 184 };
}
/** A seeded cluster of settled systems: three factions in clumps, radii as bubbleRadius gives them (1.2 to 7.5 ly). */
function cluster(n, seed = 7, spread = 40) {
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
  const out = [];
  for (let i = 0; i < n; i++) {
    const fi = Math.floor(rnd() * 3), c = [[-12, 0, 0], [10, 6, 2], [2, -10, -3]][fi];
    out.push({ pos: [c[0] + (rnd() - 0.5) * spread, c[1] + (rnd() - 0.5) * spread, c[2] + (rnd() - 0.5) * spread * 0.4], r: 1.2 + rnd() * 5, fi });
  }
  return out;
}
const sortNum = (a) => a.slice().sort((x, y) => x - y);

// (retired 2026-12-29 with the bubble view, the glass bubbles' world's own: 'a full build is buildScene's world scene ...', 'an update is a fresh build of the same
// set ...', 'a camera that only moves changes nothing ...', 'the texture copies send their changed runs ...', 'the card's binning rule gives buildScene's tile
// lists ...', 'the world ray shader ...')

test('the haze\'s world instances, placed as the card\'s vertex shader places them, are buildHaze\'s list', () => {
  const S = cluster(150, 5), cam = camAt([0, -60, 25], [0, 0, 0]), O = cam.C.map((v) => Math.round(v));
  const ref = buildHaze(S, COLS, cam, size, view, {}), wv = hazeWorld(S, COLS, O), [ti0, tj0, ti1, tj1] = hazeTexels(size, view), { S: TS } = hazeDims(size.w, size.h);
  const placed = [];
  for (let k = 0; k < wv.n; k++) {
    const o = k * HSTRIDE, m = [wv.inst[o] + O[0] - cam.C[0], wv.inst[o + 1] + O[1] - cam.C[1], wv.inst[o + 2] + O[2] - cam.C[2]], rad = wv.inst[o + 3];
    const mf = m[0] * cam.f[0] + m[1] * cam.f[1] + m[2] * cam.f[2], mr = m[0] * cam.r[0] + m[1] * cam.r[1] + m[2] * cam.r[2], mu = m[0] * cam.u[0] + m[1] * cam.u[1] + m[2] * cam.u[2], D2 = mf * mf + mr * mr + mu * mu;
    if (mf < -rad) continue;
    let b = [-1e9, 1e9, -1e9, 1e9];
    if (!(D2 <= rad * rad * 1.0001 || mf < rad * 1.0001)) { const kk = mf * mf - rad * rad, ex = rad * Math.sqrt(Math.max(0, mr * mr + kk)), ey = rad * Math.sqrt(Math.max(0, mu * mu + kk)); b = [cam.cx + (cam.foc * (mr * mf - ex)) / kk - 1, cam.cx + (cam.foc * (mr * mf + ex)) / kk + 1, cam.cy - (cam.foc * (mu * mf + ey)) / kk - 1, cam.cy - (cam.foc * (mu * mf - ey)) / kk + 1]; }
    const i0 = Math.max(ti0, Math.ceil(b[0] / TS - 0.5)), i1 = Math.min(ti1, Math.floor(b[1] / TS - 0.5)), j0 = Math.max(tj0, Math.ceil(b[2] / TS - 0.5)), j1 = Math.min(tj1, Math.floor(b[3] / TS - 0.5));
    if (i1 < i0 || j1 < j0) continue;
    placed.push([mf, mr, mu, rad, i0, j0, i1 + 1, j1 + 1, ...wv.inst.subarray(o + 8, o + 12)]);
  }
  assert.equal(placed.length, ref.n, 'the same spheres reach the picture');
  placed.forEach((p, k) => { const q = Array.from(ref.inst.subarray(k * HSTRIDE, k * HSTRIDE + HSTRIDE)); p.forEach((v, i) => assert.ok(Math.abs(Math.fround(v) - q[i]) < 1e-3, `instance ${k} [${i}]: ${v} vs ${q[i]}`)); });
});

test('the fill\'s worker: the job goes out once the set has settled, the last fill is shown meanwhile, and the answer is kept by its set', async () => {
  const S = cluster(60, 21, 24), sp = S.map((s) => ({ ...s, pos: s.pos.slice() }));
  assert.deepEqual(fillSignatures(sp, 1.2), [fillSignature(sp, 1.2), fillSignature(sp, 0)], 'both signatures in one pass, the same');
  const posted = [];
  globalThis.Worker = class { constructor() { this.l = []; } addEventListener(t, f) { this.l.push(f); } removeEventListener(t, f) { this.l = this.l.filter((g) => g !== f); } postMessage(m) { posted.push(m); setTimeout(() => { const res = computeFill(m.spheres, { close: m.close }); for (const f of this.l.slice()) f({ data: { id: m.id, res } }); }, 0); } };
  setFillWorker(true);
  try {
    const fc = new FillCache(5, 3);
    for (let i = 0; i < 3; i++) assert.equal(fc.request(sp, 1.2), null, 'settling: nothing yet');
    fc.request(sp, 1.2);
    assert.equal(posted.length, 1, 'posted once');
    assert.equal(fc.active, true);
    fc.request(sp, 1.2); assert.equal(posted.length, 1, 'not again while it is out');
    await new Promise((ok) => setTimeout(ok, 20));
    const got = fc.request(sp, 1.2);
    assert.ok(got && got.regions, 'the worker\'s fill handed back');
    assert.equal(got.sig, computeFill(sp, { close: 1.2 }).sig, 'the same fill as on the main thread');
    assert.equal(got.posOf[0], sp[0].pos, 'naming its spheres by their places');
  } finally { delete globalThis.Worker; setFillWorker(false); }
});

test('the haze\'s kept list follows the set: the live slots are hazeWorld\'s list, only the written slots go up', async () => {
  const { HazeWorld } = await import('../src/render/haze.js');
  const all = cluster(200, 9), C = [0, -60, 25], hw = new HazeWorld();
  let set = all.slice(0, 150);
  hw.sync(set, COLS, C, { setSig: 'a' });
  assert.equal(hw.take().full, true, 'the first list whole');
  const live = () => { const out = []; for (let q = 0; q < hw.cap; q++) { const o = q * HSTRIDE; if (hw.inst[o + 3] > 0) out.push(Array.from(hw.inst.subarray(o, o + 4)).map((v) => v.toFixed(3)).join()); } return out.sort(); };
  for (let step = 0; step < 5; step++) {
    set = set.slice(3).concat(all.slice(150 + step * 3, 153 + step * 3));
    assert.equal(hw.sync(set, COLS, C, { setSig: `s${step}` }), true);
    const ref = hazeWorld(set, COLS, hw.O), want = [];
    for (let k = 0; k < ref.n; k++) want.push(Array.from(ref.inst.subarray(k * HSTRIDE, k * HSTRIDE + 4)).map((v) => v.toFixed(3)).join());
    assert.deepEqual(live(), want.sort(), 'the same spheres live');
    const up = hw.take();
    assert.ok(!up.full && up.runs.reduce((a, [x, y]) => a + y - x, 0) <= 6, 'only the six slots written go up');
  }
  assert.equal(hw.sync(set, COLS, [1, -59, 25], { setSig: 's4' }), false, 'the camera alone: nothing');
});
