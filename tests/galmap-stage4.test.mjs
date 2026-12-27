// The galaxy map on the card, stage 4 (docs/galaxy-map/gpu-stage4.md): the bubbles' scene kept in the world and updated, not rebuilt
// (render/gpu/bubbles-world.js), binned to the screen's tiles by the card each frame (its rules checked here on the processor against
// buildScene's own lists), the textures sent up only where they changed, the world ray shader, the haze's instances kept in the world, the
// fill's worker, and the map's per-frame shortcuts (the drawn stars' lists) giving the same picks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScene, SMOOTH_REACH } from '../src/render/bubbles3d.js';
import { BubbleWorld, WorldTex, binWorldCPU, REBASE_LY } from '../src/render/gpu/bubbles-world.js';
import { TEXW } from '../src/render/gpu/bubbles-pack.js';
import { BUBBLES_FS, bubblesWorldFragment, BOX_FS, BIN_FS } from '../src/render/gpu/bubbles-glsl.js';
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

test('a full build is buildScene\'s world scene: the same neighbors, walls, live spheres and smooth groups, sphere k in slot k', () => {
  const S = cluster(220), cam = camAt([0, -70, 30], [0, 0, 0]);
  for (const kS of [0, 2]) {
    const sc = buildScene(S, COLS, cam, size, view, { world: true, smooth: kS, smoothMode: 'march' }), w = new BubbleWorld();
    w.sync(S, FACS, COLS, null, { kS, C: cam.C });
    assert.equal(w.n, S.length);
    for (let i = 0; i < sc.n; i++) {
      assert.deepEqual(sortNum(w.nb[i]), sortNum(Array.from(sc.nb.subarray(sc.nbS[i], sc.nbS[i + 1]))), `sphere ${i}'s neighbors`);
      assert.deepEqual(w.nb[i], Array.from(sc.nb.subarray(sc.nbS[i], sc.nbS[i + 1])), `sphere ${i}'s neighbors in buildScene's order (the deepest first)`);
      assert.equal(w.live[i], sc.live[i], `sphere ${i} shows as buildScene says`);
      assert.equal(w.grp[i] >= 0, sc.grp[i] >= 0, `sphere ${i} blended as buildScene says`);
    }
    // the groups: the same partition (the world numbers its groups its own way)
    const m = new Map();
    for (let i = 0; i < sc.n; i++) if (sc.grp[i] >= 0) { const k = `${sc.grp[i]}`; if (!m.has(k)) m.set(k, w.grp[i]); assert.equal(w.grp[i], m.get(k), 'one group in both'); }
    assert.equal(new Set(m.values()).size, m.size, 'and no two of buildScene\'s groups share a number');
    const A = new Set(), B = new Set();
    for (let q = 0; q < sc.nw; q++) A.add(`${sc.wi[q]},${sc.wj[q]},${sc.wk[q].toFixed(6)},${sc.wpm[q].toFixed(6)}`);
    const O = w.O;
    for (let q = 0; q < w.wcap; q++) if (w.wi[q] >= 0) { const nx = w.wn[3 * q], ny = w.wn[3 * q + 1], nz = w.wn[3 * q + 2], k = w.wk[q] + nx * (O[0] - cam.C[0]) + ny * (O[1] - cam.C[1]) + nz * (O[2] - cam.C[2]); B.add(`${w.wi[q]},${w.wj[q]},${k.toFixed(6)},${w.wpm[q].toFixed(6)}`); }
    assert.deepEqual([...B].sort(), [...A].sort(), 'the same walls (each plane the same, moved from the origin to the eye)');
    assert.ok(kS === 0 || m.size > 0, 'the scene has smooth groups to compare');
  }
});

test('an update is a fresh build of the same set: spheres in and out, the neighbors, walls, live spheres and blends follow', () => {
  const all = cluster(300, 3), cam = camAt([0, -70, 30], [0, 0, 0]), w = new BubbleWorld();
  let s = 99;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
  let set = all.slice(0, 200);
  w.sync(set, FACS, COLS, null, { kS: 2, C: cam.C });
  for (let step = 0; step < 12; step++) {
    const out = new Set(); while (out.size < 5) out.add(Math.floor(rnd() * set.length));
    set = set.filter((_, i) => !out.has(i));
    for (let k = 0; k < 6; k++) set.push(all[200 + ((step * 6 + k) % 100)]);
    set = [...new Set(set)];
    assert.ok(w.sync(set, FACS, COLS, null, { kS: 2, C: cam.C }), 'a changed set changes the world');
    assert.ok(w.stats.updates > 0 && w.stats.builds === 1, 'updated, not built afresh');
    const f = new BubbleWorld(); f.sync(set, FACS, COLS, null, { kS: 2, C: cam.C });
    const slotOf = (W, p) => W.slotOf.get(p);
    for (const sp of set) {
      const a = slotOf(w, sp.pos), b = slotOf(f, sp.pos), posOf = (W, q) => W.posOf[q];
      assert.deepEqual(w.nb[a].map((q) => posOf(w, q)).sort(), f.nb[b].map((q) => posOf(f, q)).sort(), 'the same neighbors');
      assert.equal(w.live[a], f.live[b], 'shows the same');
      assert.equal(w.grp[a] >= 0, f.grp[b] >= 0, 'blended the same');
      // the texture's copy says what the world says
      const A = w.tex.uSph.data.subarray(8 * a, 8 * a + 8);
      assert.ok(Math.abs(A[0] - (sp.pos[0] - w.O[0])) < 1e-4 && A[3] === Math.fround(sp.r * sp.r) && A[6] === w.nb[a].length, 'the sphere\'s texels');
      const at = A[5]; assert.deepEqual(Array.from(w.tex.uIdx.data.subarray(at, at + A[6])), w.nb[a], 'its neighbor list in the index texture');
    }
    // the groups: every fresh group lies in one of the world's (a split is renumbered within RELABEL_FRAMES: till then the pieces share a number)
    const m = new Map();
    for (const sp of set) { const b = f.grp[slotOf(f, sp.pos)]; if (b < 0) continue; const a = w.grp[slotOf(w, sp.pos)]; if (!m.has(b)) m.set(b, a); assert.equal(a, m.get(b), 'a group is never split in the world'); }
    const walls = (W) => { const o = new Set(); for (let q = 0; q < W.wcap; q++) if (W.wi[q] >= 0) o.add([W.posOf[W.wi[q]], W.posOf[W.wj[q]]].map((p) => p.join()).sort().join('|')); return [...o].sort(); };
    assert.deepEqual(walls(w), walls(f), 'the same walls');
  }
});

test('a camera that only moves changes nothing: no sync work, nothing to send up; the origin moves only when the camera goes far', () => {
  const S = cluster(120), w = new BubbleWorld();
  w.sync(S, FACS, COLS, null, { kS: 2, C: [0, -60, 20] });
  for (const t of Object.values(w.tex)) t.take();
  assert.equal(w.sync(S, FACS, COLS, null, { kS: 2, C: [5, -55, 22] }), false);
  for (const [k, t] of Object.entries(w.tex)) { const r = t.take(); assert.ok(!r.full && r.runs.length === 0, `${k}: nothing to send`); }
  assert.equal(w.sync(S, FACS, COLS, null, { kS: 2, C: [REBASE_LY + 10, -60, 20] }), true, 'far from the origin: built again round the camera');
  assert.equal(w.stats.builds + w.stats.rebases, 2); // (2026-12-27, galmap-hitch: a far camera moves the origin under the world, a rebase, not a full build)
});

test('the texture copies send their changed runs, merged, none across a row', () => {
  const t = new WorldTex(4, 3 * TEXW);
  t.take();
  t.mark(5, 3); t.mark(7, 4); t.mark(TEXW - 2, 4);
  const r = t.take();
  assert.equal(r.full, false);
  assert.deepEqual(r.runs, [[5, 11], [TEXW - 2, TEXW], [TEXW, TEXW + 2]]);
  assert.deepEqual(t.take().runs, [], 'taken once');
  t.ensure(5 * TEXW); assert.equal(t.take().full, true, 'grown: all of it');
});

test('the card\'s binning rule gives buildScene\'s tile lists: the spheres, the blended ones (by a partner that shows) and the walls', () => {
  const S = cluster(260, 11), kS = 2;
  for (const cam of [camAt([0, -70, 30], [0, 0, 0]), camAt([-4, -14, 3], [0, 0, 0]), camAt([30, 5, 8], [-10, 0, 0])]) {
    const sc = buildScene(S, COLS, cam, size, view, { cell: 8, max: 1e9, smooth: kS, smoothMode: 'march' }), w = new BubbleWorld();
    w.sync(S, FACS, COLS, null, { kS, C: cam.C });
    const B = binWorldCPU(w, cam, view, { tile: 8, kS, reach: SMOOTH_REACH * kS, shade: false });
    assert.deepEqual([B.gw, B.gh], [sc.gw, sc.gh]);
    let items = 0;
    for (let c = 0; c < sc.gw * sc.gh; c++) {
      const s = [], g = [], wl = [];
      for (let e = sc.sStart[c]; e < sc.sStart[c + 1]; e++) s.push(sc.orig[sc.sList[e]]);
      for (let e = sc.gStart[c]; e < sc.gStart[c + 1]; e++) g.push(sc.orig[sc.gList[e]]);
      for (let e = sc.wStart[c]; e < sc.wStart[c + 1]; e++) { const q = sc.wList[e]; wl.push(`${sc.orig[sc.wi[q]]},${sc.orig[sc.wj[q]]}`); }
      assert.deepEqual(B.s[c], sortNum(s), `tile ${c}'s spheres`);
      assert.deepEqual(B.g[c], sortNum(g), `tile ${c}'s blended spheres`);
      assert.deepEqual(B.w[c].map((q) => `${w.wi[q]},${w.wj[q]}`).sort(), wl.sort(), `tile ${c}'s walls`);
      items += s.length + g.length;
    }
    assert.ok(items > 0, 'the view holds bubbles');
  }
});

test('the world ray shader: the tiled shader\'s rules over the tiles\' bits, every place read eye-relative; the tiled shader itself unchanged', () => {
  for (const shade of [false, true]) {
    const fs = bubblesWorldFragment({ shade });
    for (const s of ['uniform highp usampler2D uBin', 'uniform vec3 uE', 'vec4 fetchSph(int k)', 'vec4 fetchWall(int k)', 'vec4 fetchReg(int k)', 'bool anyBits(', 'gRow = tile.y * uGrid.x + tile.x']) assert.ok(fs.includes(s), s);
    assert.doesNotMatch(fs, /fetch\(u(Sph|Wall|Reg), /, 'no place read as stored (relative to the origin)');
    assert.doesNotMatch(fs, /idxAt\([swgr]Start \+ e\)/, 'no tile list read: the bits are walked');
    assert.doesNotMatch(fs, /texelFetch\(uR?Tile/, 'no tile texture');
    const open = (fs.match(/{/g) || []).length, close = (fs.match(/}/g) || []).length;
    assert.equal(open, close, 'the braces balance');
  }
  assert.ok(!BUBBLES_FS.includes('uBin') && BUBBLES_FS.includes('texelFetch(uTile'), 'the tiled shader as it was');
  for (const s of ['out uvec4 o', 'floatBitsToUint', 'bool silh(', 'const float SILH_GRAZE = 1.0001']) assert.ok(BOX_FS.includes(s), s);
  for (const s of ['out uvec4 o', 'uintBitsToFloat', 'bool covers(', 'float area(', 'm |= 1u << uint(bit)']) assert.ok(BIN_FS.includes(s), s);
});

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
