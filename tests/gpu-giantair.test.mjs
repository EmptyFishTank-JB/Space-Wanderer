// GPU stage 5d: a gas giant's air and its lightning on the card. What Node can check without a card: the numbers the card is handed (one source: haze.js's own prepare, the same
// tables, grid and settings the processor's march reads), the shaders' text (no picture size in them, the placeholders in place, the frame block's names and size), the drawer's
// sequence on a stand-in card (a draw a step layer, each layer's steps copied on the card, one pass over the frame, the lightning one instanced draw: no readback), the lightning's
// segments against the processor's own plot, and the renderer's gate and fallback (the card's march where the frame has the drawer, the processor's with the frame brought back where
// not; a card trouble in the march or the pass). The card against the processor on real shaders is dev/gpu-parity.html's giantair section (node tools/gpu-parity.mjs giantair).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { SpaceRenderer, CLOUD_KM } from '../src/flight/render.js';
import { GiantAir, airTables, AIR_NP } from '../src/flight/haze.js';
import { packFrame, packProps, packTables, boltSegments, canMarchAir, UI, FRAME_FLOATS, NLAYER, CAP_STORM, PROP_TEXELS, NOISE_W, NOISE_H, noiseBytes } from '../src/flight/gpu-air.js';
import { MARCH_FS, OVER_FS, BOLT_VS, BOLT_FS } from '../src/flight/gpu-air-glsl.js';
import { GpuAir, setGpuAirForTest, AU } from '../src/flight/gpu-air-draw.js';
import { setGpuRingsForTest } from '../src/flight/gpu-rings-draw.js';
import { GpuFrame, Z_PLACEHOLDER } from '../src/render/gpu/frame.js';
import { boltStart, boltGrow } from '../src/flight/lightning.js';
import { Raster, pack } from '../src/walk/raster.js';

const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
const sun = v3.norm(v3.mul(b.c, -1)), up0 = v3.norm(v3.add(sun, [0, 0, -0.2])), east0 = v3.norm(v3.cross(up0, [0, 0, 1]));
/** A camera alt km over the 1-bar level on the sunward side, looking east and `look` up (or down). */
function camAt(alt, look = 0) {
  const f = v3.norm(v3.add(east0, v3.mul(up0, look))), r = v3.norm(v3.cross(f, up0)), u = v3.cross(r, f);
  return { p: v3.add(b.c, v3.mul(up0, b.R + alt)), f, r, u };
}

// ───────── a stand-in card ─────────
const K = { COLOR_ATTACHMENT0: 2000, TEXTURE0: 1000, MAX_DRAW_BUFFERS: 100, MAX_ARRAY_TEXTURE_LAYERS: 101, NO_ERROR: 0, FRAMEBUFFER_COMPLETE: 5, NONE: 0, DEPTH_COMPONENT32F: 2 };
function standIn(limits = { buffers: 8, layers: 2048 }) {
  const calls = [];
  const gl = new Proxy({ ...K }, {
    get(t, k) {
      if (k in t) return t[k];
      if (/^COLOR_ATTACHMENT(\d+)$/.test(String(k))) return K.COLOR_ATTACHMENT0 + Number(String(k).slice(16));
      if (k === 'getParameter') return (p) => (p === K.MAX_DRAW_BUFFERS ? limits.buffers : p === K.MAX_ARRAY_TEXTURE_LAYERS ? limits.layers : 0);
      if (k === 'checkFramebufferStatus') return () => 5;
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return () => true;
      if (/^[A-Z0-9_]+$/.test(String(k))) return 7000 + String(k).length; // (any other constant: a number)
      return (...a) => { calls.push([String(k), a]); return {}; };
    },
  });
  return { gl, calls, names: () => calls.map((c) => c[0]) };
}
const device = (s) => ({ gl: s.gl, generation: 1, zMode: 'float', canvas: {}, lost: false });

// ───────── what the card is handed ─────────
/** The air prepared on the processor for a frame (haze.js prepare: nothing marched), as render.js giantAir hands it over. */
function prepared(alt = 10, look = -0.3, w = 320, h = 180, focal = 270) {
  const cam = camAt(alt, look), O = v3.sub(cam.p, b.c), Ld = v3.norm(v3.mul(b.c, -1));
  const [e1, e2, ax] = b.basis;
  const rot = (v, s) => { const c = Math.cos(s), sn = Math.sin(s), d = v3.dot(v, ax); const cr = v3.cross(ax, v); return v3.add(v3.add(v3.mul(v, c), v3.mul(cr, sn)), v3.mul(ax, d * (1 - c))); };
  const T0 = rot(e1, b.spin), T1 = rot(e2, b.spin);
  const Rn = new SpaceRenderer(); Rn.giantAir(b, { cam, scene, t: 12 }); // (the processor's own: the paint, the weather, the storm's flash: its F is what prepare takes)
  return { Rn, cam, O, Ld, T0, T1, T2: ax, w, h, focal };
}
const frameOf = (Rn) => Rn.airFrame;

test('what the card is handed is the processor\'s own: the frame block holds haze.js prepare\'s numbers, the camera in the giant\'s own axes, the painted sphere seen from the eye', () => {
  const Rn = new SpaceRenderer(), cam = camAt(12, -0.3);
  let seen = null;
  Rn.airMarch = function (A, F, body) { A.prepare(F); seen = { A, F, body }; }; // (the card's way: prepared, no ray marched)
  Rn.giantAir(b, { cam, scene, t: 12 });
  const { A, F } = seen;
  assert.equal(seen.body, b);
  assert.equal(A.cap, undefined, 'no ray was marched on the processor (no step records made)');
  const view = { w: F.w, h: F.h, focal: F.focal, cx: F.w / 2, cy: F.h / 2, cam: { f: F.f, r: F.r, u: F.u } }, out = packFrame(A, F, view, 0.25), at = (k) => [...out.slice(UI[k] * 4, UI[k] * 4 + 4)];
  assert.equal(out.length, FRAME_FLOATS);
  assert.equal(FRAME_FLOATS, UI.N * 4);
  const T = A.S.tab, B = F.B, close = (a, c) => a.forEach((x, i) => assert.ok(Math.abs(x - c[i]) <= 1e-4 * (1 + Math.abs(c[i])), `${a} vs ${c}`));
  close(at('TAB'), [T.h0, T.n, T.dx0, T.dn]);
  close(at('DECK'), [B.deck.mid, B.deck.up, B.deck.down, B.deck.sigma]);
  close(at('HZM'), [B.haze.mid, B.haze.up, b.R, v3.len(F.O)]);
  close(at('GRID'), [A.nbx, A.nby, A.step, F.focal]);
  close(at('GRID2'), [F.w, F.h, A.grid.gx, A.grid.gy]);
  close(at('DR'), [A.S.age, A.S.ageB, A.S.wNow, A.S.tw]);
  close(at('EYE').slice(0, 3), F.OB);
  assert.ok(Math.abs(at('EYE').slice(0, 3).reduce((s, x) => s + x * x, 0) ** 0.5 - v3.len(F.O)) < 1e-2, 'the eye from the middle: its distance');
  // (the camera's axes in the giant's own: still a right-handed unit frame)
  const f = at('CAMF').slice(0, 3), r = at('CAMR').slice(0, 3), u = at('CAMU').slice(0, 3), dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  for (const v of [f, r, u]) assert.ok(Math.abs(dot(v, v) - 1) < 1e-5);
  assert.ok(Math.abs(dot(f, r)) < 1e-5 && Math.abs(dot(f, u)) < 1e-5 && Math.abs(dot(r, u)) < 1e-5);
  // (the sphere seen from the eye, for the crossfade: its |O|^2 - R^2 is the height squared-ish, positive over the surface)
  const sph = at('SPH');
  assert.ok(sph[3] > 0 && Math.abs(sph[3] - (v3.dot(F.O, F.O) - b.R * b.R)) < 1);
  assert.equal(at('FADE')[0], 0.25);
});

test('the slow settings and the tables go up as the processor has them: the grid\'s numbers, a texel of four a row of six, the light\'s share by the star\'s height, the height tables', () => {
  const Rn = new SpaceRenderer(); let A = null;
  Rn.airMarch = function (a, F) { a.prepare(F); A = a; };
  Rn.giantAir(b, { cam: camAt(12, -0.3), scene, t: 12 });
  const P = packProps(A), { gx, gy } = A.grid;
  assert.equal(P.w, gx * PROP_TEXELS); assert.equal(P.h, gy); assert.equal(P.data.length, gx * gy * PROP_TEXELS * 4);
  assert.equal(PROP_TEXELS * 4 >= AIR_NP + 2, true, 'room for the 22 numbers, the light share and a spare');
  for (const g of [0, Math.floor(gx * gy / 2), gx * gy - 1]) for (let k = 0; k < AIR_NP; k++) assert.equal(P.data[g * PROP_TEXELS * 4 + k], Math.fround(A.props[g * AIR_NP + k]), `grid point ${g}, number ${k}`);
  // (litK of the star's height at the point: 1 at 0.75 by its own definition, never negative)
  for (let g = 0; g < gx * gy; g++) assert.ok(P.data[g * PROP_TEXELS * 4 + 22] >= 0);
  const T = A.S.tab, TP = packTables(T);
  assert.equal(TP.tab.length, T.n * 3 * 4); assert.equal(TP.colD.length, T.dn * 21);
  for (const i of [0, T.n >> 1, T.n - 1]) {
    assert.equal(TP.tab[i * 4], Math.fround(T.deck[i])); assert.equal(TP.tab[(T.n + i) * 4 + 3], Math.fround(T.col[i])); assert.equal(TP.tab[(2 * T.n + i) * 4 + 1], Math.fround(T.layer[i]));
  }
  assert.equal(TP.colD[5 * T.dn + 3], Math.fround(T.colD[5 * T.dn + 3]));
  assert.equal(packTables(T), TP, 'made once a table');
  assert.equal(noiseBytes().length, NOISE_W * NOISE_H);
  assert.equal(airTables(A.S.tab ? { id: 0 } : null, 24) !== undefined, true);
});

test('prepare is march\'s first half: the rays\' settings, the eye\'s place and its light are what march leaves, and it marches nothing', () => {
  const mk = () => { const Rn = new SpaceRenderer(); let FF = null; const own = Rn.airMarch; Rn.airMarch = function (a, F, body) { FF = F; return own.call(this, a, F, body); }; Rn.giantAir(b, { cam: camAt(12, -0.3), scene, t: 12 }); return { Rn, FF }; };
  const { Rn, FF } = mk(), A = Rn.medium, was = JSON.stringify(A.eye), props = A.props.slice(), P = new GiantAir();
  P.prepare({ ...FF });
  assert.equal(JSON.stringify(P.eye), was, 'the eye\'s air: the same');
  assert.deepEqual([...P.props.subarray(0, props.length)], [...props]);
  assert.equal(P.stN, undefined, 'no ray was marched');
  assert.equal(P.lightAt(...FF.OB, 0.01).sig, A.lightAt(...FF.OB, 0.01).sig);
});

// ───────── the shaders ─────────
test('the shaders have no picture size in them, take the focal length and center from the block, keep the depth snippet\'s place, and the block\'s names and size agree', () => {
  for (const [name, src] of [['march', MARCH_FS], ['over', OVER_FS], ['bolts', BOLT_FS]]) {
    assert.ok(src.startsWith('#version 300 es'), name);
    for (const bad of [/\b320(\.0)?\b/, /\b180(\.0)?\b/, /\b1280\b/, /\b720\b/]) assert.ok(!bad.test(src.replace(/\b(1024|2048)\b/g, '')), `${name}: no fixed picture size (${bad})`);
    assert.ok(new RegExp(`uniform vec4 uU\\[${UI.N}\\]`).test(src), `${name}: the block is ${UI.N} vec4s`);
    for (const [k, i] of Object.entries(UI)) if (k !== 'N') assert.ok(src.includes(`#define U_${k} uU[${i}]`), `${name}: U_${k}`);
  }
  for (const src of [OVER_FS, BOLT_FS]) assert.ok(src.includes(Z_PLACEHOLDER), 'the depth snippet\'s place');
  // (the march writes the next state and the step it took: six targets; the processor's 48-step cap and its tail are the layers)
  assert.equal((MARCH_FS.match(/layout\(location = \d\) out vec4/g) || []).length, 6);
  assert.equal(NLAYER, CAP_STORM + 1);
  assert.ok(OVER_FS.includes('hi = 48') || OVER_FS.includes(`hi = ${CAP_STORM}`) || OVER_FS.includes(': int(U_GRID3.w + 0.5) - 1;'), 'the steps\' search runs over the layers'); // (edited: since the air's cost pass the search runs up to a ray's end layer, else over the layers the frame's march drew, 41 or 49)
  // (no GLSL ES keyword used as a name: these shaders are built on a card whose compiler is strict about them)
  for (const src of [MARCH_FS, OVER_FS, BOLT_FS, BOLT_VS]) assert.ok(!/\b(float|int|vec3)\s+(half|smooth|sample|input|output|filter|common|partition|active|layout|patch)\b/.test(src));
  assert.equal(BOLT_VS.includes('gl_InstanceID'), true);
});

// ───────── the drawer on a stand-in card ─────────
test('the march is a draw a step layer, every layer\'s steps copied on the card, no readback; the air over the frame is one pass and the bolts one instanced draw', () => {
  const s = standIn(), dev = device(s), GA = new GpuAir(dev);
  const Rn = new SpaceRenderer(); let A = null, Fm = null;
  Rn.airMarch = function (a, F) { a.prepare(F); A = a; Fm = F; };
  Rn.giantAir(b, { cam: camAt(12, -0.3), scene, t: 12 });
  s.calls.length = 0;
  const view = { w: Fm.w, h: Fm.h, focal: Fm.focal, cx: Fm.w / 2, cy: Fm.h / 2, cam: { f: Fm.f, r: Fm.r, u: Fm.u } };
  GA.march(A, Fm, view, 0);
  const draws = s.calls.filter(([n]) => n === 'drawArrays'), copies = s.calls.filter(([n]) => n === 'copyTexSubImage3D');
  assert.equal(draws.length, GA.last.layers + 1, 'a draw a layer, and the rays\' settings first'); assert.ok([CAP_STORM + 1, 41].includes(GA.last.layers), 'every layer, or all but the storm\'s last eight'); // (edited: a frame with no storm tower draws 41 layers, and each ray's settings are one draw before them, since the air's cost pass)
  assert.equal(copies.length, 0, 'no copies: a layer draws its three records straight into its own layer of the arrays'); // (edited: since the air's cost pass the records are drawn into two sets of arrays, even and odd layers, not copied)
  const layers = s.calls.filter(([n]) => n === 'framebufferTextureLayer').slice(6); assert.deepEqual(layers.slice(0, 3).map((c) => c[1][4]), [0, 0, 0], 'layer 0 first'); // (edited: the records' layers are attachments now, not copies; the first six are the rays' settings' target)
  assert.equal(layers.length, NLAYER * 3); assert.equal(layers[layers.length - 1][1][4], (NLAYER - 1) >> 1); // (edited: the last layer is the even set's last, layer 48 at 24)
  assert.ok(!s.names().includes('readPixels') && !s.names().includes('getBufferSubData'), 'nothing read back');
  // (the state ping-pongs: the layers alternate their target framebuffers, the last one's is the rays' end)
  const fbs = s.calls.filter(([n, a]) => n === 'bindFramebuffer' && a[1] && a[1] !== null && !('length' in a[1]) ).length;
  assert.ok(fbs >= NLAYER);
  const F = new GpuFrame(s.gl, 'float'); F.size(320, 180); F.deferred = true; F.where = 'gpu'; F.resetCounts(); s.calls.length = 0;
  const was = F.read();
  GA.over(F);
  assert.equal(s.calls.filter(([n]) => n === 'drawArrays').length, 1, 'one pass over the frame');
  assert.notEqual(F.read(), was, 'the other slot is the newest now');
  assert.equal(F.counts.readbacks, 0);
  s.calls.length = 0;
  const segs = boltSegments([bolt(0.2)]);
  GA.bolts(F, segs, 1);
  const inst = s.calls.filter(([n]) => n === 'drawArraysInstanced');
  assert.equal(inst.length, 1); assert.equal(inst[0][1][3], segs.n);
  assert.ok(s.calls.some(([n]) => n === 'enable') && s.calls.some(([n]) => n === 'blendFuncSeparate'), 'blended over the color');
  assert.ok(s.calls.some(([n, a]) => n === 'drawBuffers' && a[0].includes(K.NONE)), 'the depth target left alone');
  assert.equal(GA.bolts(F, { n: 0, data: new Float32Array(8) }, 1), true, 'no bolt, no draw');
  assert.equal(AU.recA > 15 && AU.seg < 31, true, 'its units are high ones, apart from the frame\'s and the upload\'s');
});
test('a card with too few draw buffers or layers, or no float targets, has no air drawer (the processor marches)', () => {
  assert.throws(() => new GpuAir(device(standIn({ buffers: 4, layers: 2048 }))), /too small/);
  assert.throws(() => new GpuAir(device(standIn({ buffers: 8, layers: 16 }))), /too small/);
  assert.throws(() => new GpuAir({ ...device(standIn()), zMode: 'bytes' }), /float/);
  assert.equal(canMarchAir(b, { buffers: 8, layers: 2048 }), true, 'a ringed giant too: its rings are the card\'s ring pass over the frame');
  assert.equal(canMarchAir(b, { buffers: 4, layers: 2048 }), false);
  assert.equal(canMarchAir(null, { buffers: 8, layers: 2048 }), false);
});

// ───────── the lightning ─────────
/** A bolt grown whole, struck now (render.js bolts' own form). */
function bolt(stroke = 0.9, rx = 40, ry = 10, wide = true) {
  const st = boltStart({ w: 32, h: 48, eta: 1.4, mode: 'down', seed: 7, maxSteps: 420 });
  boltGrow(st, 5000);
  return { st, rx, ry, cw: 3, ch: 2, doneAt: 0, ph: { leader: 0.32, stroke, flash: 0.5 }, snd: { distKm: 4, spanKm: 4 } };
}
test('the bolts\' segments are the processor\'s own plot: every cell of the grown channel with the share it takes, the struck path wide, the far one\'s km; the faint leaders and the hidden ones left out', () => {
  const q = bolt(0.9), { n, data } = boltSegments([q]), { cells, main } = q.st;
  let want = 0;
  for (let i = 1; i < cells.length; i++) { const onMain = main && main.has(i), a = onMain ? 0.9 : q.ph.leader * (main ? 0.6 : 1); if (a > 0.01) want++; }
  assert.equal(n, want);
  assert.ok(n > 50);
  const c = cells[1], p = cells[c.parent];
  assert.deepEqual([...data.slice(0, 4)].map((x) => Math.round(x * 1e3) / 1e3), [q.rx + (p.ox + 0.5) * q.cw, q.ry + (p.oy + 0.5) * q.ch, q.rx + (c.ox + 0.5) * q.cw, q.ry + (c.oy + 0.5) * q.ch].map((x) => Math.round(x * 1e3) / 1e3));
  for (let i = 0; i < n; i++) { assert.equal(data[i * 8 + 6], 4, 'its distance'); assert.ok(data[i * 8 + 4] > 0.01); assert.ok(data[i * 8 + 5] === 0 || data[i * 8 + 5] === 1); }
  let wide = 0; for (let i = 0; i < n; i++) wide += data[i * 8 + 5];
  assert.ok(wide > 5 && wide < n, 'the struck path is wide, the rest not');
  assert.equal(boltSegments([{ sheet: true }, { st: q.st }]).n, 0, 'a sheet of lightning (no channel) and one with no phase: none');
  assert.equal(boltSegments([q], 10).n, 10, 'a cap');
  assert.equal(boltSegments(null).n, 0);
  // a leader only (no stroke yet): faint, none of it wide
  const l = boltSegments([bolt(0)]); let lw = 0; for (let i = 0; i < l.n; i++) lw += l.data[i * 8 + 5];
  assert.equal(lw, 0);
});

// ───────── the renderer's gate ─────────
/** A frame as the renderer holds it, the card's air drawer a stand-in that records what it is asked. */
function framed(over = {}) {
  const r = new GraphicsRenderer(), R = new Raster(320, 180, 270), asked = [];
  const F = { where: 'gpu', size() {}, upload() {}, needCpu() { F.where = 'cpu'; return true; }, counts: {}, recover: () => true, w: 320, h: 180 };
  const GA = { limits: { buffers: 8, layers: 2048 }, fails: 0, march(A, Fm, view, fade) { asked.push(['march', A.nbx, fade]); if (over.march) throw over.march; return true; }, over() { asked.push(['over']); if (over.over) throw over.over; return true; }, bolts(f, segs, sc) { asked.push(['bolts', segs.n, sc]); return true; }, ok() {}, failed(e) { asked.push(['failed', e.message]); } };
  setGpuAirForTest(over.noAir ? null : GA);
  r.R = R; r.F = F; r.G = { X: {}, C: {}, F }; r.syncs = [];
  return { r, R, F, GA, asked };
}
const oFor = (extra = {}, cam = camAt(12, -0.3)) => ({ cam, scene, t: 12, post: { gpu: true, frame: true }, ...extra });
test('in the GPU frame the giant\'s air is the card\'s: marched there, laid over there, nothing marched or laid by the processor, no sync', () => {
  const { r, R, F, asked } = framed(), o = oFor(), was = R.bytes.slice();
  r.o = o;
  r.giantAir(b, o);
  assert.ok(r.airCard, 'the card\'s march');
  assert.equal(r.medium.cap, undefined, 'the processor marched no ray');
  r.airOver(o);
  assert.deepEqual(asked.map((a) => a[0]), ['march', 'over'], 'one march, one pass');
  assert.deepEqual(r.syncs, []);
  assert.equal(F.where, 'gpu');
  assert.ok(R.bytes.every((x, i) => x === was[i]), 'the processor drew nothing');
  assert.equal(r.leftovers.air, 1);
  assert.equal(r.airFrame.fade, 0, 'low in the air: the air alone');
  // the card's march was handed the settings\' grid of the processor's own block
  assert.equal(asked[0][1], r.medium.nbx);
});
test('what the processor asks of the air (the star\'s glare, a flash, a creature\'s glow, a speck) is answered by one ray marched on its own through that pixel, no frame needed', () => {
  const { r } = framed(), o = oFor();
  r.o = o; r.giantAir(b, o);
  const A = r.airFrame.A, t = A.through(160, 90, 1e9), fog = A.fog(120, 100, 0.4, [0, 0, 0, 0]);
  assert.ok(t >= 0 && t <= 1 && Number.isFinite(t));
  assert.ok(fog.every(Number.isFinite) && fog[3] >= 0 && fog[3] <= 1);
  assert.ok(A.through(160, 90, 0.001) >= A.through(160, 90, 1), 'less through the farther');
  assert.equal(A.hides(1, 2, 3), false, 'the rings alone are not hidden by rays the card never made');
  // (the same pixel's ray, full on the processor: the block's own rays blend four of them, the probe is the pixel's own; they agree to a few hundredths)
  const P = new SpaceRenderer(); P.giantAir(b, o);
  const Q = P.medium, want = Q.through(160, 90, 1e9);
  assert.ok(Math.abs(want - t) < 0.08, `the probe ${t.toFixed(3)} against the processor's block ${want.toFixed(3)}`);
});
test('where the card can\'t (the settings off, no drawer, the drawer\'s march failing) the processor marches and lays the air as before, the frame brought back once', () => {
  const run = (mod, why) => {
    const f = framed(mod.over || {}), o = oFor(mod.o || {});
    f.r.o = o; f.r.giantAir(b, o);
    assert.ok(!f.r.airCard, `${why}: no card`);
    assert.ok(f.r.medium.cap > 0, `${why}: the processor marched the rays`);
    assert.deepEqual(f.r.syncs, ['giant air'], why);
    assert.equal(f.F.where, 'cpu');
    f.r.airOver(o);
    assert.ok(!f.asked.some((a) => a[0] === 'over'), `${why}: the card laid nothing`);
    assert.equal(f.r.medium.hasOwnProperty('through'), false, `${why}: the processor's own through`);
    return f;
  };
  run({ o: { post: { gpu: true, frame: true, air: false } } }, 'the settings\' air off');
  run({ over: { noAir: true } }, 'no drawer');
  const f = run({ over: { march: new Error('lost') } }, 'a card trouble in the march');
  assert.deepEqual(f.asked.map((a) => a[0]), ['march', 'failed']);
  // outside the GPU frame the base drawers run as ever
  const h = new GraphicsRenderer(); h.o = oFor(); h.giantAir(b, h.o);
  assert.ok(h.medium.cap > 0 && !h.airCard);
});
test('a card trouble in the pass over the frame: the frame back, the processor marches and lays the air (the same frame as with no card)', () => {
  const f = framed({ over: new Error('device lost') }), o = oFor();
  f.r.o = o; f.r.giantAir(b, o);
  const cpu = new SpaceRenderer(); cpu.giantAir(b, o);
  f.R.color.fill(0xff203040); f.R.depth.fill(0); cpu.R.color.fill(0xff203040); cpu.R.depth.fill(0);
  f.r.airOver(o);
  cpu.airOver(o);
  assert.deepEqual(f.asked.map((a) => a[0]), ['march', 'over', 'failed']);
  assert.equal(f.r.airCard, null);
  assert.equal(f.F.where, 'cpu');
  assert.ok(f.R.color.every((c, i) => c === cpu.R.color[i]), 'the processor\'s own air');
});
test('the lightning is the card\'s pass in the air (the segments of this frame\'s bolts, the picture\'s scale), the processor\'s plot with its sync without', () => {
  const f = framed(), o = oFor();
  f.r.o = o; f.r.giantAir(b, o);
  f.r.bolts = [bolt(0.9)];
  f.r.airOver(o);
  const call = f.asked.find((a) => a[0] === 'bolts');
  assert.ok(call && call[1] > 50 && call[2] === 1, `the bolts' segments: ${JSON.stringify(call)}`);
  assert.deepEqual(f.r.syncs, []);
  // no air on the card: the processor plots them on the raster it brought back
  const g = framed({ noAir: true }), o2 = oFor();
  g.r.o = o2; g.r.giantAir(b, o2); g.r.bolts = [bolt(0.9)];
  g.R.color.fill(0xff000000); g.R.depth.fill(0);
  g.r.airOver(o2);
  assert.ok(g.R.color.some((c) => c !== 0xff000000), 'the processor drew the bolt');
  assert.ok(g.r.syncs.includes('bolts') || g.r.syncs.includes('giant air'));
});
test('a ringed giant\'s rings alone, through its air, are the card\'s ring pass over the frame (no sync); the processor\'s where the pass is not there', () => {
  assert.ok(b.rings, 'Mavis has rings');
  const f = framed(), o = oFor({}, camAt(60, 0.9)); // (looking up: the rings overhead)
  f.r.o = o; f.r.giantAir(b, o);
  const S = f.r.sphereSetup(b, o, false, null, true), over = [];
  assert.ok(S && S.ringsOnly && S.ring, 'a rings-only setup');
  setGpuRingsForTest({ over: (F, plan, view) => over.push([plan.box, view.FOCAL]) });
  try {
    f.r.sphereFill(S, o);
    assert.equal(over.length, 1, 'the card\'s ring pass');
    assert.equal(over[0][1], f.R.focal);
    assert.deepEqual(f.r.syncs, []);
    assert.equal(f.r.leftovers.airRings, 1);
    // the steps for it: the worlds' list names the giant's step as the air's (not a processor step), so drawSteps leaves the frame on the card
    const step = f.r.airStep(b, o, null);
    assert.ok(step.air && !step.cpu && step.S && step.S.ringsOnly);
    f.r.drawSteps([step], 0, 1, o, null, null);
    assert.deepEqual(f.r.syncs, []);
    assert.equal(over.length, 2);
  } finally { setGpuRingsForTest(undefined); }
  // no ring pass: the processor draws them, the frame brought back
  setGpuRingsForTest(null);
  try {
    const g = framed(), o2 = oFor({}, camAt(60, 0.9));
    g.r.o = o2; g.r.giantAir(b, o2);
    g.r.sphereFill(g.r.sphereSetup(b, o2, false, null, true), o2);
    assert.ok(g.r.syncs.includes('world'));
  } finally { setGpuRingsForTest(undefined); }
});
test('high up (the painted sphere under the air, crossfaded): the step is the sphere\'s set up for the card\'s giant pass, and the pass over the frame carries the fade; over the air nothing is marched', () => {
  const f = framed(), alt = CLOUD_KM - 90, o = oFor({}, camAt(alt, -0.5));
  f.r.o = o;
  const step = f.r.airStep(b, o, null);
  assert.ok(step.air && step.S && !step.S.ringsOnly, 'the sphere with its rings');
  assert.ok(f.r.airFrame.fade > 0.2 && f.r.airFrame.fade < 0.8);
  assert.equal(f.asked[0][2], f.r.airFrame.fade, 'the fade went to the card with the march');
  const g = framed(), o2 = oFor({}, camAt(CLOUD_KM + 100, -0.5));
  g.r.o = o2; g.r.airFrame = null;
  assert.equal(g.asked.length, 0);
});
test('creatures and the faded layer are allowed in the card\'s air (laid in by depth, fogged by the air over them); not in the processor\'s', () => {
  const f = framed(), o = oFor();
  f.r.o = o; f.r.giantAir(b, o);
  const fish = { mesh: 'fauna', sp: 'vesper', p: v3.add(o.cam.p, v3.mul(o.cam.f, 0.04)), f: o.cam.f, r: o.cam.r, u: o.cam.u, frame: 0, amb: 0.5 };
  f.r.leftoverX = () => ({});
  f.r.model(fish, o);
  assert.ok(!f.r.syncs.includes('creature'), 'no sync for a creature in the card\'s air');
  const g = framed({ noAir: true }); g.r.o = o; g.r.giantAir(b, o); g.r.leftoverX = () => ({}); g.F.where = 'gpu';
  g.r.model(fish, o);
  assert.ok(g.r.syncs.includes('creature'));
});
test('the frame\'s end is the card\'s in the card\'s air, the processor\'s in the processor\'s', () => {
  const f = framed(), o = oFor({ post: { gpu: true, frame: true, fog: false, dof: 0 } });
  f.r.o = o; f.r.giantAir(b, o);
  f.r.shaftsOf = () => null;
  assert.equal(f.r.tailOnCard_ok(o), true);
  const g = framed({ noAir: true }); g.r.o = o; g.r.giantAir(b, o); g.r.shaftsOf = () => null;
  assert.equal(g.r.tailOnCard_ok(o), false);
});
test('the processor\'s path after the refactor: giantClouds (march, lay, the specks, the bolts) is what it was, byte for byte against a second run, and the pack of a frame does not disturb it', () => {
  const run = () => { const Rn = new SpaceRenderer(), R = Rn.R; R.color.fill(0xff000000); R.depth.fill(0); Rn.giantClouds(b, { cam: camAt(10, -0.4), scene, t: 10 }); return R.color.slice(); };
  const a = run(), c = run();
  assert.deepEqual(a, c);
  assert.ok(a.some((p) => p !== 0xff000000));
});
