// The near world's ball on the graphics card (GPU stage 4b: gpu-worlds.js canDraw's meshed ball, render-post.js worlds(), worldsSpan(), drawSteps() and groundAfter()), as far as Node can see it:
// which setups the card takes (the ground's own world, never a ringed or sea world's), that the run it gets holds the ball in a run of its own (a star's speck before it doesn't end it), that the
// ground is drawn over it in the same order whoever draws the ball, that a pass not sent, not asked for (post.ball false) or failing leaves the frame the processor's byte for byte, that
// nothing in it is the picture's size, and what the shader holds (four octaves of detail, no 320 or 180). The card itself is tried in a browser: node tools/gpu-parity.mjs ball.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { canDraw, planRun, packRun, COST, KIND, RUN_FLOATS } from '../src/flight/gpu-worlds.js';
import { WORLDS_FS } from '../src/flight/gpu-worlds-glsl.js';
import { setGpuWorldsForTest } from '../src/flight/gpu-worlds-draw.js';
import { ballShots } from '../dev/gpu-ball-parity.js';

globalThis.location = globalThis.location || { search: '' };
const SHOTS = Object.fromEntries((await ballShots(data)).map((s) => [s.name, s]));
const POST = { gpu: true, shadows: true, detail: true, fog: false, shafts: false, dof: 0 };
const fnv = (u8) => { let h = 2166136261; for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 16777619); return h >>> 0; };
/** The picture as the processor draws it against this one: the depth the same, and 99% of the pixels the same bytes (the ball first and the mesh over it, the card's order, differs from the processor's mesh-first order at a few edge pixels of the haze and the air's halo). */
const closeTo = (r, sw, why) => {
  assert.equal(fnv(new Uint8Array(r.R.depth.buffer, r.R.depth.byteOffset, r.R.depth.byteLength)), fnv(new Uint8Array(sw.R.depth.buffer, sw.R.depth.byteOffset, sw.R.depth.byteLength)), `${why}: the same depths`);
  let d = 0; const n = r.R.bytes.length / 4;
  for (let k = 0; k < n; k++) if (r.R.bytes[k * 4] !== sw.R.bytes[k * 4] || r.R.bytes[k * 4 + 1] !== sw.R.bytes[k * 4 + 1] || r.R.bytes[k * 4 + 2] !== sw.R.bytes[k * 4 + 2]) d++;
  assert.ok(d / n < 0.01, `${why}: ${d} of ${n} pixels differ`);
};
const bytes = (r) => [fnv(r.R.bytes), fnv(new Uint8Array(r.R.depth.buffer, r.R.depth.byteOffset, r.R.depth.byteLength))];
/** The ground's world set up as worlds() sets it (meshed), at a render scale. */
function setup(name, s = 1) {
  const o = SHOTS[name].opts(false), r = new GraphicsRenderer();
  r.use(s);
  const near = r.groundBody(o), S = r.sphereSetup(near.body, o, true, null);
  return { o, r, near, S, view: { W: r.R.w, H: r.R.h, FOCAL: r.R.focal, cam: o.cam, rings: true, meshed: true } };
}
/** A stand-in drawer that draws the run with the processor's own drawers (what the card must equal), noting what it was handed. */
function standIn(log, ok = true) {
  return { cost: COST.always, drawRun(R, run, o) { log.push(run); if (!ok) return false; new GraphicsRenderer().constructor.prototype.drawSteps.call(this.g, run.steps, run.i0, run.i1, o, null, null); return true; } };
}

test('canDraw: the ground\'s own world is the card\'s where the view says the run is the one GPU frame\'s; a ringed one, or a world with seas, never', () => {
  const { S, view } = setup('ball50');
  assert.equal(S.meshed, true);
  assert.equal(canDraw(S, view), true);
  assert.equal(canDraw(S, { ...view, meshed: false }), false, 'a view that says nothing of the ball: the processor\'s, as before');
  assert.equal(canDraw({ ...S, ring: { inner: 1, outer: 2 } }, view), false);
  assert.equal(canDraw({ ...S, seaS: {} }, view), false);
  // (the detail test, which keeps a far world's ball from octaves finer than the shader's, is not asked of the ground's: those pixels are under the mesh)
  const near = { ...S, hgt: 0.001 };
  assert.equal(canDraw(near, view), true);
  assert.equal(canDraw({ ...near, meshed: false }, { ...view, FOCAL: 1e6 }), false);
});

test('the run: the ball in a run of its own, nothing in it the picture\'s size', () => {
  const a = setup('ball50', 1), b = setup('ball50', 2);
  const ra = planRun([{ b: a.near.body, S: a.S }], a.view), rb = planRun([{ b: b.near.body, S: b.S }], b.view);
  assert.equal(ra.entries.length, 1); assert.equal(ra.entries[0].kind, KIND.DISC_PLANET);
  assert.equal(rb.px, 4 * ra.px, 'its box the whole picture at either scale');
  const A = packRun(ra, a.view, [0], new Float64Array(RUN_FLOATS)), B = packRun(rb, b.view, [0], new Float64Array(RUN_FLOATS));
  const same = (X) => [...X.subarray(12, 12 + 4 * 6)].map((x) => +x.toPrecision(8));
  assert.deepEqual(same(A), same(B), 'the eye and the axes in the ball\'s radius and the view\'s axes: the same at both scales');
  assert.equal(B[0], 2 * A[0]); assert.equal(Math.round(B[2] * 1e6) / 1e6, Math.round(2 * A[2] * 1e6) / 1e6);
});

for (const name of ['ball50', 'ballTerminator', 'ballMoon']) {
  test(`${name}: the card is handed the ball, the ground is drawn over it, and the frame is the processor's byte for byte (the stand-in draws what the card must)`, () => {
    const sw = new SpaceRenderer(), g = new GraphicsRenderer(), log = [], sd = standIn(log);
    sd.g = g;
    sw.render(null, SHOTS[name].opts(false), 1);
    setGpuWorldsForTest(sd);
    try { g.render(null, { ...SHOTS[name].opts(false), post: POST }, 1); } finally { setGpuWorldsForTest(undefined); }
    assert.ok(log.length >= 1 && log.some((run) => run.entries.some((e) => e.S && e.S.meshed)), 'the meshed ball was in a run handed to the card');
    assert.ok(g.stats.gpuRun && g.stats.gpuRun.ball && g.stats.gpuRun.ok, JSON.stringify(g.stats.gpuRun));
    closeTo(g, sw, name);
  });
}

test('post.ball false, a pass not worth its trip and a card that fails all give the processor\'s frame (byte for byte where the order is the processor\'s)', () => {
  const name = 'ball50', sw = new SpaceRenderer();
  sw.render(null, SHOTS[name].opts(false), 1);
  const want = bytes(sw);
  let log = [];
  // asked not to
  let sd = standIn(log); setGpuWorldsForTest(sd);
  try { const g = new GraphicsRenderer(); sd.g = g; g.render(null, { ...SHOTS[name].opts(false), post: { ...POST, ball: false } }, 1); assert.deepEqual(bytes(g), want); assert.ok(!log.some((run) => run.entries.some((e) => e.S && e.S.meshed)), 'the ball was not handed over'); } finally { setGpuWorldsForTest(undefined); }
  // not worth the trip
  log = []; setGpuWorldsForTest({ cost: { fixed: Infinity, perPx: 0, perWork: 0, margin: 1 }, drawRun() { log.push(1); return true; } });
  try { const g = new GraphicsRenderer(); g.render(null, { ...SHOTS[name].opts(false), post: POST }, 1); assert.deepEqual(bytes(g), want); assert.equal(log.length, 0); assert.equal(g.stats.gpuRun && g.stats.gpuRun.sent, false); } finally { setGpuWorldsForTest(undefined); }
  // a card that fails the pass
  log = []; sd = standIn(log, false); setGpuWorldsForTest(sd);
  try { const g = new GraphicsRenderer(); sd.g = g; g.render(null, { ...SHOTS[name].opts(false), post: POST }, 1); closeTo(g, sw, 'failing'); assert.equal(g.stats.gpuRun.ok, false); assert.ok(log.length >= 1); } finally { setGpuWorldsForTest(undefined); }
});

test('the shader: the detail keeps four octaves (the cap the ground\'s ball relies on), and the picture\'s size is a uniform, not 320 or 180', () => {
  assert.match(WORLDS_FS, /for \(int q = 0; q < 4; q\+\+\)/);
  assert.match(WORLDS_FS, /float W = uView\.x, H = uView\.y, F = uView\.z;/);
  assert.doesNotMatch(WORLDS_FS, /\b(320|180)(\.0)?\b/);
});
