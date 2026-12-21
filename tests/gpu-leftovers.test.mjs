// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// GPU stage 5c: the flight frame's leftovers on the card (a belt's haze, the lights' beams, a neutron star's jets, creatures and specks, more ships in gravitational cruise).
// What Node can check without a card: the passes' own sequence on a stand-in card (a draw each, no readback, the newest slot read and the other written), that no
// shader has a picture's size in it, the numbers the card is handed (one source: the processor's drawers' own beltHazeOf, spotOf, neutronOf), the processor's loops after
// the refactor (byte for byte what they were: reference copies of the old loops here), the renderer's gate and fallback (the card's pass where the frame has the
// passes, the processor's with the frame brought back where not), specks and creatures' dots recorded as blends, and the faded layer. The card against the
// processor on real shaders is dev/gpu-parity.html's leftovers section (node tools/gpu-parity.mjs leftovers).
import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuPost, PU, JET_MAX } from '../src/render/gpu/post-gl.js';
import { leftoverShaders } from '../src/render/gpu/leftovers-glsl.js';
import { GpuFrame, Z_PLACEHOLDER } from '../src/render/gpu/frame.js';
import { BlendList } from '../src/render/gpu/compose-gl.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { Raster, pack } from '../src/walk/raster.js';
import { FOCAL } from '../src/render/celestial.js';
import { v3 } from '../src/flight/world3d.js';
import { coneFalloff, rangeFalloff, bayer } from '../src/flight/lighting.js';
import { HAZE, G as GSCAT } from '../src/render/scatter.js';
import { mix } from '../src/render/gfx.js';

const W = 320, H = 180;
function standIn() {
  const calls = [], consts = { NO_ERROR: 0, RGBA8: 1, R32F: 7, RGBA32F: 8, R8: 9, DEPTH_COMPONENT32F: 2, COLOR_ATTACHMENT0: 10, COLOR_ATTACHMENT1: 11, NONE: 0, FRAMEBUFFER_COMPLETE: 5, FRAMEBUFFER: 3, READ_FRAMEBUFFER: 4, DRAW_FRAMEBUFFER: 6, TEXTURE0: 100, TRIANGLES: 4, FLOAT: 12, RGBA: 13 };
  const gl = new Proxy(consts, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'checkFramebufferStatus') return () => 5;
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return () => true;
      return (...a) => { calls.push([String(k), a]); return {}; };
    },
  });
  return { gl, calls, names: () => calls.map((c) => c[0]) };
}
const card = () => {
  const s = standIn(), dev = { gl: s.gl, generation: 1, zMode: 'float', canvas: {} }, X = new GpuPost(dev), F = new GpuFrame(s.gl, 'float');
  F.size(W, H); F.deferred = true; F.where = 'gpu'; F.resetCounts();
  s.calls.length = 0;
  return { X, F, ...s };
};
const draws = (c) => c.calls.filter(([n]) => n === 'drawArrays').length;
const raster = (w = W, h = H) => new Raster(w, h, FOCAL * (w / W));
const seeded = (R, seed = 1) => {
  let s = seed;
  const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  for (let k = 0; k < R.w * R.h; k++) { R.color[k] = pack([rnd() * 255, rnd() * 255, rnd() * 255]); R.depth[k] = rnd() < 0.2 ? 0 : 1 / (5 + rnd() * 3000); }
  // (a smooth patch, so the lights' facing is worked out from a surface and not only the edges' middling guess)
  for (let y = 40; y < 120; y++) for (let x = 60; x < 260; x++) R.depth[y * R.w + x] = 1 / (40 + 0.05 * x + 0.1 * y);
  return R;
};
const same = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

const camera = { p: [1000, 0, 0], f: [0, 1, 0], r: [1, 0, 0], u: [0, 0, 1] };
const scene = { star: { c: [1000, 5e6, 2e6], b: { cls: 'G' } } };
const rocksOf = (n, tint = [150, 140, 128]) => Array.from({ length: n }, (_, i) => ({ p: [0, 0, 0], r: 0.001, seed: i, tint }));

test('each leftover is one draw of the frame (a light each): no readback, the newest slot read and the other written, the frame stays on the card', () => {
  const c = card(), a = c.F.read();
  assert.equal(c.X.beltHaze(c.F, { dens: 1, Lf: 0.9, Lr: 0.1, Lu: 0.1, c: [200, 190, 180], g: 0.65, ga: 1.4225, reach: 8, K: 0.012 }, FOCAL), true);
  assert.equal(draws(c), 1);
  assert.notEqual(c.F.read(), a, 'the other slot is the newest now');
  const S = { tc: [105, 98, 84], lp: [0, 0, 0], ld: [0, 0, 1], izMin: 1e-4, co: 0.9, ci: 0.99 };
  c.X.spotlight(c.F, [{ L: { range: 300, k: 1 }, S }, { L: { range: 100, k: 2 }, S }, { L: { range: 50, k: 0.5 }, S }], FOCAL);
  assert.equal(draws(c), 4, 'a pass a light');
  const discs = Array.from({ length: 92 }, (_, i) => ({ px: i, py: 10, rad: 5, a: 0.3, iz: 1e-4 }));
  assert.equal(c.X.jets(c.F, { discs, c: [150, 190, 255], star: { sx: 100, sy: 50, x: 100, y: 50, rad: 10, c: [200, 220, 255], a: 0.9 } }), true);
  assert.equal(draws(c), 5);
  assert.equal(c.X.jets(c.F, { discs: Array.from({ length: JET_MAX + 1 }, () => discs[0]), c: [1, 1, 1], star: null }), false, 'more clouds than the table holds: the processor\'s');
  assert.ok(!c.names().includes('readPixels'));
  assert.equal(c.F.counts.readbacks, 0);
  assert.equal(c.F.where, 'gpu');
  // the jets' clouds went up as one small float texture (a row of their middles and strengths, a row of their depths), one upload
  const subs = c.calls.filter(([n]) => n === 'texSubImage2D');
  assert.equal(subs.length, 1);
  assert.deepEqual(subs[0][1].slice(2, 6), [0, 0, JET_MAX, 2]);
  assert.equal(subs[0][1][8].length, JET_MAX * 8);
  assert.deepEqual([...subs[0][1][8].slice(0, 4)], [0, 10, 5, Math.fround(0.3)]);
  assert.equal(subs[0][1][8][JET_MAX * 4], Math.fround(1e-4));
});

test('the programs have no picture size in them, take it from the frame and the focal length from a uniform, and keep the depth snippet\'s place', () => {
  const stub = (e) => `HEAD /*Z_GLSL*/ uniform sampler2D uBase; ${e}`;
  const P = leftoverShaders(stub('head'), '\n  ivec2 N = textureSize(uBase, 0);', (c) => `OUT(${c})`);
  assert.deepEqual(Object.keys(P).sort(), ['beltHaze', 'jets', 'spotlight']);
  for (const [name, src] of Object.entries(P)) {
    assert.ok(!/\b(320|180|319|179|1920|1080)\b/.test(src), `${name} has no picture size in it`);
    assert.ok(src.includes(Z_PLACEHOLDER) && (src.includes('textureSize(uBase, 0)') || name === 'jets'), `${name} reads the frame's size and has the depth snippet's place`); // (the jets' pass is given the size's pixel by uniform: its cloud table is the frame's own)
    assert.ok(!/uintBitsToFloat|floatBitsToUint|readPixels/.test(src), name);
  }
  assert.ok(/uniform vec4 uL;.*\n.*uniform vec4 uK/.test(P.beltHaze) && /uniform float uF;/.test(P.spotlight), 'the focal length is a uniform');
  // and the lights' dither is the processor's table
  assert.ok(P.spotlight.includes('int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5)'));
  for (const y of [0, 1, 2, 3]) for (const x of [0, 1, 2, 3]) assert.ok(Math.abs(bayer(x, y)) < 0.5);
});

// ───────── the processor's loops, as they were ─────────
/** render.js beltHaze before stage 5c (the one block of numbers worked out in it), for the refactor to be held to. */
function oldBeltHaze(R, o) {
  const dens = Math.min(1, o.rocks.length / HAZE.BELT_ROCKS);
  if (dens <= 0.01) return;
  const { cam } = o, dep = R.depth, B = R.bytes, st = o.scene.star ? o.scene.star.c : [0, 0, 0];
  const Ld = v3.norm(v3.sub(st, cam.p)), Lf = v3.dot(Ld, cam.f), Lr = v3.dot(Ld, cam.r), Lu = v3.dot(Ld, cam.u);
  const tn = o.rocks[0].tint || [150, 140, 128], c = mix(tn, [255, 240, 220], 0.6), g = GSCAT.BELT_DUST, ga = 1 + g * g, w = R.w, h = R.h, F = R.focal, reach = HAZE.BELT_REACH;
  for (let y = 0; y < h; y++) {
    const dy = -(y + 0.5 - h / 2) / F;
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / F, cT = (Lf + Lr * dx + Lu * dy) / Math.sqrt(1 + dx * dx + dy * dy);
      if (cT < 0.2) continue;
      const k = y * w + x, z = dep[k] > 0 ? Math.min(reach, 1 / (dep[k] * 1000)) : reach;
      const gl = HAZE.BELT_K * dens * (1 - Math.exp(-z / (reach / 3))) * (Math.pow(ga / (ga - 2 * g * cT), 1.5) - 1);
      if (gl < 0.002) continue;
      const i4 = k * 4;
      B[i4] += c[0] * gl; B[i4 + 1] += c[1] * gl; B[i4 + 2] += c[2] * gl;
    }
  }
}
/** render.js spotlight before stage 5c. */
function oldSpotlight(R, o) {
  const { cam } = o, dep = R.depth, B = R.bytes, hw = W / 2, hh = H / 2, FOC = FOCAL;
  const at = (x, y, z) => [((x + 0.5 - hw) / FOC) * z, ((hh - y - 0.5) / FOC) * z, z];
  for (const L of o.spots) {
    const tc = L.c || [105, 98, 84], dw = v3.sub(L.p, cam.p);
    const lp = [v3.dot(dw, cam.r) * 1000, v3.dot(dw, cam.u) * 1000, v3.dot(dw, cam.f) * 1000];
    const ld = [v3.dot(L.d, cam.r), v3.dot(L.d, cam.u), v3.dot(L.d, cam.f)];
    const izMin = 1 / (L.range + Math.hypot(lp[0], lp[1], lp[2])), co = Math.cos(L.outer), ci = Math.cos(L.inner);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = y * W + x, iz = dep[k];
      if (iz <= izMin) continue;
      const P = at(x, y, 1 / iz), vx = P[0] - lp[0], vy = P[1] - lp[1], vz = P[2] - lp[2], dl = Math.hypot(vx, vy, vz);
      if (dl > L.range || dl < 0.5) continue;
      const cs = (vx * ld[0] + vy * ld[1] + vz * ld[2]) / dl;
      if (cs <= co) continue;
      const cone = coneFalloff(cs, co, ci);
      let face = 0.6;
      const kx = x + 1 < W ? k + 1 : k - 1, ky = y + 1 < H ? k + W : k - W, izx = dep[kx], izy = dep[ky];
      if (izx > 0 && izy > 0 && Math.abs(izx - iz) < iz * 0.08 && Math.abs(izy - iz) < iz * 0.08) {
        const Px = at(x + (x + 1 < W ? 1 : -1), y, 1 / izx), Py = at(x, y + (y + 1 < H ? 1 : -1), 1 / izy);
        const ax = Px[0] - P[0], ay = Px[1] - P[1], az = Px[2] - P[2], bx = Py[0] - P[0], by = Py[1] - P[1], bz = Py[2] - P[2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        if (nx * P[0] + ny * P[1] + nz * P[2] > 0) { nx = -nx; ny = -ny; nz = -nz; }
        face = 0.25 + 0.75 * Math.min(1, Math.max(0, -(nx * vx + ny * vy + nz * vz) / dl));
      }
      const s = L.k * cone * rangeFalloff(dl, L.range) * face;
      if (s < 0.0015) continue;
      const i4 = k * 4, lum = (B[i4] * 0.3 + B[i4 + 1] * 0.59 + B[i4 + 2] * 0.11) / 255, g = s * (1 - lum) ** 2, bd = bayer(x, y);
      B[i4] += g * (tc[0] + B[i4] * 1.6) + bd; B[i4 + 1] += g * (tc[1] + B[i4 + 1] * 1.6) + bd; B[i4 + 2] += g * (tc[2] + B[i4 + 2] * 1.5) + bd;
    }
  }
}

test('the processor\'s belt haze and lights are byte for byte what they were (the numbers now come from beltHazeOf and spotOf, the loops are the same)', () => {
  const o = { cam: camera, scene, rocks: rocksOf(800), spots: [{ p: [1000, -0.1, 0.02], d: v3.norm([0, 1, 0.1]), range: 600, k: 1.2, inner: 0.2, outer: 0.6 }, { p: [1000.02, 0, 0], d: [0, 1, 0], range: 90, k: 0.8, inner: 0.05, outer: 0.3, c: [140, 170, 255] }] };
  const A = seeded(raster()), B = seeded(raster()), r = new SpaceRenderer();
  r.R = B;
  oldBeltHaze(A, o); r.beltHaze(o);
  assert.ok(same(A.bytes, B.bytes), 'the haze');
  const base0 = seeded(raster()).bytes;
  let lit = 0; for (let i = 0; i < A.bytes.length; i++) if (A.bytes[i] !== base0[i]) lit++;
  assert.ok(lit > 500, `the haze changed ${lit} bytes: a scene that shows it`);
  oldSpotlight(A, o); r.spotlight(o);
  assert.ok(same(A.bytes, B.bytes), 'the lights');
  // a thin field draws nothing, and no star at the origin does not throw
  const C = seeded(raster()), D = seeded(raster()), q = new SpaceRenderer(); q.R = D;
  oldBeltHaze(C, { ...o, rocks: rocksOf(10) }); q.beltHaze({ ...o, rocks: rocksOf(10) });
  assert.ok(same(C.bytes, D.bytes) && same(D.bytes, seeded(raster()).bytes));
  assert.equal(q.beltHazeOf({ ...o, rocks: rocksOf(10) }), null);
  const P = r.beltHazeOf(o), S = r.spotOf(o.spots[0], camera);
  assert.ok(P.dens === 0.5 && Math.abs(P.Lf * P.Lf + P.Lr * P.Lr + P.Lu * P.Lu - 1) < 1e-12 && P.K === HAZE.BELT_K && P.reach === HAZE.BELT_REACH);
  assert.ok(S.izMin > 0 && S.co < S.ci && S.tc.length === 3 && S.lp.length === 3);
});

test('a neutron star: the processor\'s jets, glow and hard point are what they were, drawn from neutronOf\'s numbers, which are what the card gets', () => {
  const st = { c: [1000, 3e6, 1e6], axis: [0, 0, 1], b: { cls: 'N', spinS: 0.08 } }, o = { cam: camera, scene: { star: st }, t: 1.3 };
  const r = new SpaceRenderer(), A = seeded(raster()), B = seeded(raster());
  r.R = A; r.exotic(o);
  const N = r.neutronOf(o);
  assert.ok(N.discs.length > 40 && N.discs.length <= 92, `${N.discs.length} clouds`);
  assert.ok(N.discs.every((d) => d.rad >= 1.2 && d.a !== 0 && d.iz > 0));
  assert.ok(N.star && N.star.rad === 10 && N.star.c[0] === 200);
  // the same clouds drawn one by one (the old loop's cloud calls), then the glow and the point
  const q = new SpaceRenderer(); q.R = B;
  for (const d of N.discs) q.cloud(d.px, d.py, d.rad, N.c, d.a, 0, d.iz);
  q.cloud(N.star.sx, N.star.sy, 10, [200, 220, 255], 0.9);
  if (N.star.x >= 0 && N.star.y >= 0 && N.star.x < W && N.star.y < H) B.color[N.star.y * W + N.star.x] = pack([255, 255, 255]);
  assert.ok(same(A.color, B.color));
  assert.deepEqual({ ...r.starAt }, { x: N.star.sx, y: N.star.sy, r: 1, c: [190, 215, 255], k: -1, iz: 0 });
  // behind you: no star, no glow
  const away = new SpaceRenderer(); away.R = seeded(raster());
  assert.equal(away.neutronOf({ ...o, cam: { ...camera, f: [0, -1, 0], r: [-1, 0, 0] } }).star, null);
  // on the processor's own path the card is not asked
  assert.equal(r.neutronOnCard(o, N), false);
});

// ───────── the renderer's gate ─────────
/** A frame as the renderer holds it, with a stand-in for the post passes that records what it is asked. */
function framed(over = {}) {
  const r = new GraphicsRenderer(), R = seeded(raster()), asked = [], syncs = r.syncs;
  const F = { where: 'gpu', size() {}, upload() {}, needCpu() { F.where = 'cpu'; return true; }, counts: {}, recover: () => true };
  const X = { leftovers: () => true, beltHaze: (f, P, focal) => { asked.push(['belt', P, focal]); return true; }, spotlight: (f, ls, focal) => { asked.push(['lights', ls.length, focal]); return true; }, jets: (f, N) => { asked.push(['jets', N.discs.length]); return true; }, ...over };
  r.R = R; r.F = F; r.G = { X, C: {}, F }; r.syncs = syncs;
  return { r, R, F, X, asked };
}
const post = (extra = {}) => ({ gpu: true, frame: true, ...extra });
const oBase = { cam: camera, scene, rocks: rocksOf(800), spots: [{ p: [1000, -0.1, 0.02], d: [0, 1, 0], range: 600, k: 1, inner: 0.2, outer: 0.6 }], t: 1 };

test('in the GPU frame a belt\'s haze, the lights and a neutron star\'s jets go to the card with no sync, the raster untouched', () => {
  const { r, R, asked, F } = framed(), was = R.bytes.slice();
  r.beltHaze({ ...oBase, post: post() });
  r.spotlight({ ...oBase, post: post() });
  const st = { c: [1000, 3e6, 1e6], axis: [0, 0, 1], b: { cls: 'N', spinS: 0.08 } }, o = { ...oBase, scene: { star: st }, post: post() }, N = r.neutronOf(o);
  assert.equal(r.neutronOnCard(o, N), true);
  assert.deepEqual(asked.map((a) => a[0]), ['belt', 'lights', 'jets']);
  assert.equal(asked[0][2], R.focal);
  assert.equal(asked[0][1].dens, 0.5);
  assert.deepEqual(r.syncs, []);
  assert.equal(F.where, 'gpu');
  assert.ok(same(R.bytes, was), 'the processor drew nothing');
  assert.deepEqual(r.leftovers, { belt: 1, lights: 1, jets: N.discs.length });
});
test('where the card can\'t (no post passes, the settings off, the program not built, a card trouble) the processor draws it as before and the frame comes back once', () => {
  const asks = [
    ['no post passes', (f) => { f.r.G.X = null; }],
    ['the settings\' leftovers off', (f) => { f.o.post.leftovers = false; }],
    ['the program did not build', (f) => { f.r.G.X.leftovers = () => false; }],
  ];
  for (const [why, mod] of asks) {
    const f = framed(), want = seeded(raster());
    f.o = { ...oBase, post: post() };
    mod(f);
    oldBeltHaze(want, f.o);
    f.r.beltHaze(f.o);
    assert.ok(same(f.R.bytes, want.bytes), `${why}: the processor's haze`);
    assert.deepEqual(f.r.syncs, ['belt haze'], why);
    assert.equal(f.F.where, 'cpu');
    assert.equal(f.asked.length, 0);
  }
  // a card trouble in the pass: counted, the frame recovered, the processor draws
  const f = framed({ beltHaze() { throw new Error('lost'); } }), want = seeded(raster());
  oldBeltHaze(want, oBase);
  f.r.beltHaze({ ...oBase, post: post() });
  assert.ok(same(f.R.bytes, want.bytes), 'after a trouble the processor\'s haze');
  // a thin field: nothing to draw, nothing sent, no sync
  const g = framed();
  g.r.beltHaze({ ...oBase, rocks: rocksOf(5), post: post() });
  assert.equal(g.asked.length, 0); assert.deepEqual(g.r.syncs, []);
  // outside the GPU frame the base drawers run as ever
  const h = new GraphicsRenderer(); h.R = seeded(raster());
  const w2 = seeded(raster()); oldBeltHaze(w2, oBase); h.beltHaze({ ...oBase, post: { gpu: false } });
  assert.ok(same(h.R.bytes, w2.bytes));
  assert.equal(h.neutronOnCard(oBase, { discs: [] }), false);
});

test('a speck and a creature\'s dot are recorded as blends for the card (no depth read from the raster), the glow of one that shines as adds', () => {
  const { r, R } = framed();
  const o = { ...oBase, post: post() }, was = R.color.slice(), wasD = R.depth.slice();
  r.airFrame = null;
  r.model({ mesh: 'speck', p: [1000, 0.05, 0.001], glint: 1 }, o);
  const BL = () => r.lay.bl;
  assert.equal(BL().np, 1, 'one point recorded');
  const P = BL().pts;
  assert.ok(P[0] >= 0 && P[0] < W && P[1] >= 0 && P[1] < H && P[2] > 0 && P[3] === 1, 'a lerp, at a pixel, with the depth');
  assert.ok(same(R.color, was) && same(R.depth, wasD), 'the raster untouched');
  // a creature too small for a shape: a dot; a Knockbell\'s glow: adds
  BL().clear();
  r.model({ id: 'k', mesh: 'fauna', sp: 'knockbell', p: [1000, 3.5, 0.2], f: [0, 1, 0], r: [1, 0, 0], u: [0, 0, 1], frame: 0, amb: 0.35 }, o);
  assert.ok(BL().np >= 1, 'the dot and its nodes');
  assert.ok(same(R.color, was), 'the raster untouched by it');
  // with no list (the processor\'s own way) the speck reads the raster\'s depth and writes the pixel, as ever
  const q = new SpaceRenderer(), Q = raster(); q.R = Q; q.BL = null;
  Q.color.fill(pack([10, 10, 10]));
  q.model({ mesh: 'speck', p: [1000, 0.05, 0.001], glint: 1 }, o);
  assert.ok(Q.color.some((c) => c !== pack([10, 10, 10])), 'a pixel written');
});

test('the faded layer: nearer than the frame, the pixel goes toward the creature\'s by the share in its alpha byte, the depth stays; emptied when merged', () => {
  const r = new GraphicsRenderer(), R = raster(32, 20), op = raster(32, 20), fd = raster(32, 20), bl = new BlendList();
  R.color.fill(pack([100, 100, 100])); R.depth.fill(0.2);
  const U = (c, a = 255) => pack(c, a) >>> 0;
  fd.color[3 * 32 + 3] = U([200, 0, 0], 128); fd.depth[3 * 32 + 3] = 0.5; // nearer: mixed by 128/255
  fd.color[4 * 32 + 4] = U([200, 0, 0], 128); fd.depth[4 * 32 + 4] = 0.1; // behind: left
  r.lay = { R, op, bl, fd, dirty: false, fdDirty: true };
  r.mergeLayers();
  const p = R.color[3 * 32 + 3], t = 128 / 255;
  assert.equal(p & 255, Math.trunc(100 + (200 - 100) * t));
  assert.equal((p >>> 8) & 255, Math.trunc(100 + (0 - 100) * t));
  assert.equal(R.depth[3 * 32 + 3], Math.fround(0.2), 'the depth stays');
  assert.equal(R.color[4 * 32 + 4], U([100, 100, 100]));
  assert.ok(!r.lay.fdDirty && fd.color.every((c) => c === 0));
});

test('more than four ships in gravitational cruise stay on the card (twelve now); with the leftovers off, four as stage 5b had it', () => {
  const r = new GraphicsRenderer(); r.G = { X: {} }; r.F = {};
  const mk = (n, leftovers) => ({ post: { leftovers }, scShips: Array.from({ length: n }, () => ({})) });
  for (const n of [3, 5, 6, 12]) assert.equal(r.tailOnCard_ok(mk(n)), true, `${n}`);
  assert.equal(r.tailOnCard_ok(mk(13)), false);
  assert.equal(r.tailOnCard_ok(mk(4, false)), true);
  assert.equal(r.tailOnCard_ok(mk(5, false)), false, 'stage 5b\'s four');
});
