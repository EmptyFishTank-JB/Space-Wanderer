// A race's effects on the graphics card (races on the GPU, stage 4: src/flight/gpu-fx.js, gpu-fx-glsl.js, gpu-fx-draw.js, gpu-clouds.js, the ground's own pools and shadows in gpu-ground-glsl.js, the racers' shadows
// and the belt haze in src/render/gpu/post-gl.js, the hooks in render-post.js), as far as Node can see them: the particle list is the processor's own projection (toBlend: the discs and lines it laid, pixel for
// pixel), in world space and so the same at any render scale; the belt haze's gain is the loop's; the clouds' shadow field is the sea's own cloud function; the card's effects are the card's only (a frame
// with no card, or with the effects not asked for, is the processor's, the same bytes); the gate; the shaders' names and blocks agree. The card itself is tried in a browser: node tools/gpu-parity.mjs fx.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { v3 } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { drawSpeedCues } from '../src/flight/speedcues.js';
import { FxList, FX, beltGain, SEA_SHARE, SHADOW_K, seaBlur } from '../src/flight/gpu-fx.js';
import { cloudShadeField, CLOUD_NODES, CLOUD_NODES_H } from '../src/flight/gpu-clouds.js';
import { BlendList } from '../src/render/gpu/compose-gl.js';
import { gpuFxWanted } from '../src/render/gpu/context.js';
import { DISC_VS, DISC_FS, LINE_VS, LINE_FS } from '../src/flight/gpu-fx-glsl.js';
import { groundVS, groundFS, GROUND_VS, GROUND_FS } from '../src/flight/gpu-ground-glsl.js';
import { packGround, SH, GROUND_FLOATS } from '../src/flight/gpu-ground.js';
import { bodyTexture } from '../src/render/celestial.js';
import { rotate } from '../src/flight/world3d.js';
import { groundShots, groundPoint, lookFrom } from '../dev/gpu-ground-shots.js';
import { W as W0, H as H0, hash } from '../src/render/gfx.js';
import { FOCAL as F0 } from '../src/render/celestial.js';

const pack = (c) => (255 << 24) | (Math.min(255, Math.max(0, c[2])) << 16) | (Math.min(255, Math.max(0, c[1])) << 8) | Math.min(255, Math.max(0, c[0]));
const cam = { p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] };
/** A frame's worth of the speeder's cues, as racesession.js makes them: streaks and flecks (lines), dust and spray (puffs), in the world (km). */
function cues() {
  const lines = [], puffs = [];
  for (let i = 0; i < 60; i++) {
    const x = (hash(i, 1, 9) - 0.5) * 0.05, y = (hash(i, 2, 9) - 0.5) * 0.02, z = 0.004 + hash(i, 3, 9) * 0.05;
    lines.push({ a: [x, y, z], b: [x - 0.002, y, z - 0.004], c: [205, 218, 238], w: 0.3 + 0.3 * hash(i, 4, 9), ...(i % 7 === 0 ? { fade: false } : {}) });
  }
  lines.push({ a: [0.001, 0, -0.002], b: [0.001, 0, 0.01], c: [255, 255, 255], w: 0.5 }); // (cut at the near plane)
  for (let i = 0; i < 25; i++) puffs.push({ p: [(hash(i, 5, 9) - 0.5) * 0.02, -0.001, 0.002 + hash(i, 6, 9) * 0.03], r: 0.5 + hash(i, 7, 9) * 2, c: [225, 205, 175], a: 0.3 });
  return { lines, puffs };
}
const stub = (extra = {}) => ({ color: new Uint32Array(W0 * H0), depth: new Float32Array(W0 * H0), w: W0, h: H0, focal: F0, ...extra });

test('the particle list is the processor\'s own projection: the speeder\'s cues laid by toBlend are the pixels drawSpeedCues lays on the blend list, record for record', () => {
  const o = { cam, speedCues: cues() }, env = { R: stub(), W: W0, H: H0, FOCAL: F0, pack, hash };
  const A = new BlendList(), L = new FxList();
  drawSpeedCues(o, { ...env, BL: A });
  L.begin(cam, W0, H0, F0);
  const n = drawSpeedCues(o, { ...env, FX: L });
  assert.equal(n.lines, o.speedCues.lines.length); assert.equal(n.puffs, o.speedCues.puffs.length);
  const B = new BlendList(); L.toBlend(B);
  assert.equal(B.np, A.np, 'the same number of pixels');
  assert.equal(B.nd, A.nd, 'the same number of discs');
  assert.ok(A.np > 100 && A.nd > 10);
  // (the discs: the same screen places and amplitudes; the pixels: the same, whichever order (a line each, then discs: the lists keep the order they were made in))
  const key = (BL) => { const out = []; for (let i = 0; i < BL.np; i++) out.push([...BL.pts.subarray(i * 8, i * 8 + 8)].map((v) => Math.round(v * 1e4) / 1e4).join()); return out.sort(); };
  assert.deepEqual(key(B), key(A));
  for (let i = 0; i < A.nd; i++) for (let k = 0; k < 8; k++) assert.ok(Math.abs(A.discs[i * 8 + k] - B.discs[i * 8 + k]) < 1e-3, `disc ${i} field ${k}`);
});

test('the burns\' discs (render.js plumes) are the same through the list: the card projects them, toBlend gives the processor\'s own', () => {
  SpaceRenderer.oldTrails = true; // (2026-12-31: the card's trail is engine-trail.js's ribbons now, tests/engine-trail.test.mjs; the old puffs, kept behind this switch, are what this parity is about)
  const m = { mesh: 'skiff', p: [0, 0, 0.03], f: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0], burnK: 1, id: 'a' };
  const mk = (extra) => { const R = new SpaceRenderer(); Object.assign(R, { R: stub(), ...extra }); R.plumes({ cam, t: 3, models: [m] }); R.plumes({ cam, t: 3.05, models: [m] }); return R; };
  const A = mk({ BL: new BlendList() }), L = new FxList(); L.begin(cam, W0, H0, F0);
  const B = mk({ FX: L, BL: null }), BL = new BlendList(); L.toBlend(BL);
  assert.ok(A.BL.nd > 20, `the burn has discs (${A.BL.nd})`);
  assert.equal(BL.nd, A.BL.nd);
  for (let i = 0; i < BL.nd * 8; i++) assert.ok(Math.abs(A.BL.discs[i] - BL.discs[i]) < 1e-3, `disc field ${i}`);
  assert.equal(B.R.color.every((v) => v === 0), true, 'nothing drawn on the raster itself');
  SpaceRenderer.oldTrails = false; // (back to the game's: see above)
});

test('nothing in a particle is the picture\'s size: the same world at twice the render scale lands twice as far from the middle, twice as wide', () => {
  const o = { cam, speedCues: cues() }, at = (s) => { const L = new FxList(); L.begin(cam, W0 * s, H0 * s, F0 * s); drawSpeedCues(o, { R: stub(), FX: L, W: W0 * s, H: H0 * s, FOCAL: F0 * s, pack, hash }); const B = new BlendList(); L.toBlend(B); return B; };
  const a = at(1), b = at(2);
  assert.equal(b.nd, a.nd);
  for (let i = 0; i < a.nd; i++) {
    const x1 = a.discs[i * 8] - W0 / 2, x2 = b.discs[i * 8] - W0, rr1 = a.discs[i * 8 + 2], rr2 = b.discs[i * 8 + 2];
    assert.ok(Math.abs(x2 - 2 * x1) < 1e-6 * Math.max(1, Math.abs(x1)) + 1e-6);
    if (rr1 > 1.5 && rr1 < 25) assert.ok(Math.abs(rr2 - 2 * rr1) < 1e-6 * rr1 + 1e-6, 'a disc twice as many pixels across');
  }
});

test('the list takes what the card holds and no more, and keeps the camera it was begun with', () => {
  const L = new FxList(); L.begin(cam, 64, 36, 64);
  for (let i = 0; i < FX.discs + 10; i++) L.disc([0, 0, 0.01], 1, [255, 255, 255], 1);
  assert.equal(L.nd, FX.discs); assert.equal(L.dropped, 10);
  L.clear(); assert.ok(L.empty && L.dropped === 0);
  L.line([0, 0, 0.01], [0, 0.001, 0.01], [1, 2, 3], 0.5);
  assert.equal(L.nl, 1);
  assert.equal(FX.floats * 8 % 4, 0); // (three vec4 a particle: the card's vertex attributes)
});

test('the belt haze\'s gain is render.js beltHaze\'s loop: every pixel of a raster it hazes gets the light the loop adds, and none else', () => {
  const R = new SpaceRenderer(), rocks = Array.from({ length: 2000 }, () => ({ tint: [150, 140, 128] })) // (a belt's thousands: a race's few dozen rocks are 3% of the dust a belt has);
  const o = { cam, rocks, scene: { star: { c: [0.2, 0.1, 1] } } };
  const B = R.beltHazeOf(o);
  assert.ok(B && B.dens === 1);
  const w = 64, h = 36, F = 64, depth = new Float32Array(w * h), bytes = new Uint8ClampedArray(w * h * 4);
  for (let k = 0; k < w * h; k++) { depth[k] = k % 5 === 0 ? 0 : 1 / (5 + (k % 40)); bytes.set([30, 40, 50, 255], k * 4); }
  const raster = { w, h, focal: F, depth, bytes };
  R.R = raster; R.beltHaze(o);
  let lit = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, g = beltGain(B, (x + 0.5 - w / 2) / F, -(y + 0.5 - h / 2) / F, depth[k]);
    for (let q = 0; q < 3; q++) assert.equal(bytes[k * 4 + q], Math.max(0, Math.min(255, Math.round([30, 40, 50][q] + B.c[q] * g))) , `pixel ${x},${y} channel ${q}`);
    if (g > 0) lit++;
  }
  assert.ok(lit > 200, `the haze shows (${lit} pixels)`);
  assert.equal(R.beltHazeOf({ ...o, rocks: [{}] }), null, 'one rock is no belt');
});

test('the clouds\' shadow field is the sea\'s cloud function read at a coarse grid: a world with no clouds is lit everywhere, one under a deck of cloud is shaded in places, within the sea\'s own darkest (1 - 0.72)', async () => {
  const shots = await groundShots(data), sc = shots[0].scene, D2R = Math.PI / 180;
  const view = { W: W0, H: H0, focal: F0 }, out = new Uint8Array((CLOUD_NODES + 1) * (CLOUD_NODES_H + 1));
  const at = (b, la, ln) => { const pt = groundPoint(b, la * D2R, ln * D2R, 3), c = lookFrom(b, pt, 60, 12), rot = (v) => rotate(v, b.axis, -b.spin); return { body: b, tex: bodyTexture(b.b, sc.texSeed), eyeB: rot(v3.sub(c.p, b.c)), fB: rot(c.f), rB: rot(c.r), uB: rot(c.u), Lb: rot(v3.norm(v3.mul(b.c, -1))), overG: 0.003, cloudOff: 0, sun: pt.sun }; };
  assert.equal(cloudShadeField(at(sc.byId.mars, 5, 40), view, out), false, 'Mars has no clouds');
  assert.ok(out.every((v) => v === 255));
  let shaded = 0, lo = 255;
  for (let ln = 0; ln < 360 && !shaded; ln += 10) for (let la = -40; la <= 40; la += 20) {
    const c = at(sc.byId.venus, la, ln);
    if (c.sun < 25) continue;
    if (cloudShadeField(c, view, out)) { shaded++; for (const v of out) lo = Math.min(lo, v); break; }
  }
  assert.ok(shaded, 'a place on Venus with clouds over it');
  assert.ok(lo >= Math.floor(0.28 * 255) - 1, `the darkest ${lo} is no darker than the sea's 1 - 0.72`);
  assert.equal(out.length, (CLOUD_NODES + 1) * (CLOUD_NODES_H + 1));
});

test('the ground\'s fragment shader has the pixel\'s own light only with the effects: the plain program is the stage before\'s, byte for byte; the block carries the flags', () => {
  assert.equal(groundVS(false), GROUND_VS); assert.equal(groundFS(false), GROUND_FS);
  assert.ok(!/vPos|vLampK|uCloud/.test(GROUND_VS + GROUND_FS));
  const fv = groundVS(true), ff = groundFS(true);
  assert.ok(/nl = 0;/.test(fv), 'the vertex shader leaves the lamps to the pixel');
  for (const w of ['uCloud', 'vPos', 'vLampK', 'vSunK', 'lsCone', 'lsRange']) assert.ok(ff.includes(w), `fragment: ${w}`);
  assert.ok(ff.includes('flat in vec3 vSunK') && fv.includes('flat out vec3 vSunK'));
  const b = packGround({ body: { b: {} }, eyeB: [0, 0, 0], fB: [0, 0, 1], rB: [1, 0, 0], uB: [0, 1, 0], Lb: [0, 0, 1], landC: [0, 0, 0], lamps: [] }, { W: 64, H: 36, focal: 64, fx: 3 }, { slots: [] });
  assert.equal(b.length, GROUND_FLOATS); assert.equal(b[SH.VIEW * 4 + 3], 3);
  assert.equal(packGround({ body: { b: {} }, eyeB: [0, 0, 0], fB: [0, 0, 1], rB: [1, 0, 0], uB: [0, 1, 0], Lb: [0, 0, 1], landC: [0, 0, 0], lamps: [] }, { W: 64, H: 36, focal: 64 }, { slots: [] })[SH.VIEW * 4 + 3], 0);
});

test('the particles\' shaders project from the camera\'s axes in uniforms (no picture size in them) and add by the frame\'s depth', () => {
  for (const s of [DISC_VS, LINE_VS]) { for (const u of ['uView', 'uF', 'uR', 'uU']) assert.ok(s.includes(u)); assert.ok(!/320|180/.test(s)); }
  for (const s of [DISC_FS, LINE_FS]) { assert.ok(s.includes('zDecode(texelFetch(uBaseZ')); assert.ok(s.includes('floor(')); }
  assert.ok(LINE_VS.includes('A.z < zm'), 'a line is cut at the near plane in the shader');
});

test('the gate: RENDERER on GPU and a real card; a software card only with ?gpufx=1; never on SOFTWARE', () => {
  assert.equal(gpuFxWanted({ path: 'gpu', softwareGpu: false }, ''), true);
  assert.equal(gpuFxWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu'), false);
  assert.equal(gpuFxWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu&gpufx=1'), true);
  assert.equal(gpuFxWanted({ path: 'software' }, '?gpufx=1'), false);
  assert.equal(gpuFxWanted(null, ''), false);
});

test('the fallback: a frame with no card (or the effects not asked for) is the processor\'s, the same bytes, whatever o.post.raceFx says; the effects are the card\'s only', async () => {
  const shots = await groundShots(data), shot = shots.find((s) => s.name === 'groundNight') || shots[0];
  const draw = (post) => { const R = new GraphicsRenderer(); R.render(null, { ...shot.opts(false), post: { gpu: false, shadows: true, detail: true, fog: false, shafts: false, dof: 0, ...post } }, 1); return Buffer.concat([Buffer.from(R.R.bytes), Buffer.from(R.R.depth.buffer, R.R.depth.byteOffset, R.R.depth.byteLength)]); };
  const base = draw({}), asked = draw({ raceFx: true }), skipped = draw({ raceFx: true, fxSkip: ['particles', 'shadows', 'belt', 'lamps', 'clouds'] });
  assert.ok(base.equals(asked), 'raceFx without a card changes nothing');
  assert.ok(base.equals(skipped));
  const R = new GraphicsRenderer();
  assert.equal(R.fxOn({ post: { gpu: true, raceFx: true } }), false, 'no frame, no effects');
  assert.equal(R.FX == null, true);
});

test('the racers\' shadows: the card takes any number of casts, four to a mask, and the water\'s edge and share are the processor\'s', () => {
  assert.equal(SEA_SHARE, 28); assert.equal(SHADOW_K, 0.62);
  assert.equal(seaBlur(1), 2); assert.equal(seaBlur(2), 3); assert.equal(seaBlur(6), 9);
  // (render.js seaShare's constant is the same 28)
  const R = new GraphicsRenderer(); R.R = { w: 4, h: 4 };
  assert.ok(R.seaShare(R.R).every((v) => v === SEA_SHARE));
});
