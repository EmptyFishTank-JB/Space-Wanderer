// GPU stage 5f: the light of a gas giant's air on ships and creatures, per pixel on the card. What Node can check without a card: what the models' pass is handed (the eye's place in the air,
// the bolts as lights in the camera's axes, the frame's block, all from haze.js's own prepare), the shader's text (the air's own GLSL shared with the march, one source; the steps a named
// constant; no picture size; the voices of the vertex shader's flags), the instance record's new fields, and the renderer's gate (the plan carries the air where the frame's air is the card's and
// the setting is on, and not otherwise: the processor's path and the one-sample light stay as they were). The card against the one sample, and the hull's own variation, the flash's falloff,
// the readbacks, are dev/gpu-parity.html's giantair section (node tools/gpu-parity.mjs giantair airHull).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { airLitK, AIR_NP } from '../src/flight/haze.js';
import { packFrame, packAirLight, eyeSettings, boltLights, AIRLIGHT, AL_VEC4, FRAME_FLOATS } from '../src/flight/gpu-air.js';
import { MARCH_FS, OVER_FS, AIR_SAMPLE, AIR_LIGHT, AIR_DEFS } from '../src/flight/gpu-air-glsl.js';
import { MODELS_VS, MODELS_FS } from '../src/flight/gpu-models-glsl.js';
import { AIR_SAMPLERS, SAMPLERS } from '../src/flight/gpu-models-draw.js';
import { modelInstance, packInstance, instAt, IT, LIGHT, MODE } from '../src/flight/gpu-models.js';
import { setGpuAirForTest, AU } from '../src/flight/gpu-air-draw.js';
import { setGpuModelsForTest } from '../src/flight/gpu-models-draw.js';
import { COST } from '../src/flight/gpu-models.js';
import { boltStart, boltGrow } from '../src/flight/lightning.js';
import { Raster } from '../src/walk/raster.js';

const s0 = fresh('clouds-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
const sun = v3.norm(v3.mul(b.c, -1)), up0 = v3.norm(v3.add(sun, [0, 0, -0.2])), east0 = v3.norm(v3.cross(up0, [0, 0, 1]));
function camAt(alt, look = 0) {
  const f = v3.norm(v3.add(east0, v3.mul(up0, look))), r = v3.norm(v3.cross(f, up0)), u = v3.cross(r, f);
  return { p: v3.add(b.c, v3.mul(up0, b.R + alt)), f, r, u };
}
/** The air prepared on the processor for a frame, as the card's march gets it (haze.js prepare: nothing marched). */
function prepared(alt = 2, look = 0) {
  const Rn = new SpaceRenderer(); let seen = null;
  Rn.airMarch = function (A, F) { A.prepare(F); seen = { A, F }; };
  const cam = camAt(alt, look);
  Rn.giantAir(b, { cam, scene, t: 12 });
  return { ...seen, Rn, cam, view: { w: seen.F.w, h: seen.F.h, focal: seen.F.focal, cx: seen.F.w / 2, cy: seen.F.h / 2, cam: { f: seen.F.f, r: seen.F.r, u: seen.F.u } } };
}
/** A bolt grown whole, laid out on the picture as render.js spawnBolt does; ph: boltPhase's own numbers. */
function bolt(over = {}) {
  const st = boltStart({ w: 32, h: 48, eta: 1.4, mode: 'down', seed: 7, maxSteps: 420 });
  boltGrow(st, 5000);
  return { st, rx: 100, ry: -9, cw: 3, ch: 2.6, doneAt: 0, ph: { leader: 0.25, stroke: 0.4, flash: 0.5 }, snd: { distKm: 0.4, spanKm: 4 }, ...over };
}

test('the eye\'s place in the air goes up as the processor\'s lightAt has it: the 22 settings, then the star\'s light share there', () => {
  const { A } = prepared(), q = eyeSettings(A);
  assert.equal(q.length, 24);
  for (let k = 0; k < AIR_NP; k++) assert.equal(q[k], Math.fround(A.q[k]), `setting ${k}`);
  assert.equal(q[22], Math.fround(airLitK(A.q[16])));
  assert.equal(q[23], 0);
});

test('everything handed to the models\' pass is one packing: the frame\'s block as the march has it, the eye\'s place, the bolts; and no model sends a table', () => {
  const { A, F, view } = prepared(), P = packAirLight(A, F, view, 0.25, [bolt()]);
  assert.deepEqual([...P.frame], [...packFrame(A, F, view, 0.25)]);
  assert.equal(P.frame.length, FRAME_FLOATS);
  assert.equal(P.al.length, AL_VEC4 * 4);
  assert.equal(P.bolts, 1);
  assert.equal(AL_VEC4, 1 + 2 * AIRLIGHT.maxBolts);
  // (the tables are the march's own, on the card already: the units are the air's, apart from the models' own)
  assert.deepEqual(AIR_SAMPLERS, { uNT: AU.nt, uTab: AU.tab, uColD: AU.colD });
  for (const u of Object.values(AIR_SAMPLERS)) assert.ok(!Object.values(SAMPLERS).includes(u), 'no unit shared with the models\' own');
});

test('a bolt is a light in the camera\'s axes: its channel the long axis of its box on the picture, at its distance along each pixel\'s way, the strength the flash the processor lights the cloud with', () => {
  const view = { w: 320, h: 180, focal: 270, cx: 160, cy: 90 };
  const q = bolt(), w = q.cw * q.st.w, h = q.ch * q.st.h;
  const { al, n } = boltLights([q], view);
  assert.equal(n, 1);
  assert.equal(al[0], 0, 'no sheet flash');
  const A = [al[4], al[5], al[6]], B = [al[8], al[9], al[10]], far = q.snd.distKm;
  assert.equal(al[7], Math.fround(0.5), 'its strength');
  // each end is on its pixel's ray at the bolt's distance (the way the air's own steps count a bolt's far)
  const ray = (x, y) => { const dx = (x - 160) / 270, dy = -(y - 90) / 270, ln = Math.sqrt(1 + dx * dx + dy * dy); return [dx, dy, 1].map((c) => (c * far) / ln); };
  A.forEach((x, i) => assert.ok(Math.abs(x - ray(q.rx + w / 2, q.ry)[i]) < 1e-5, `top ${i}`));
  B.forEach((x, i) => assert.ok(Math.abs(x - ray(q.rx + w / 2, q.ry + h)[i]) < 1e-5, `bottom ${i}`));
  assert.ok(Math.abs(Math.hypot(...A) - far) < 1e-5 && Math.hypot(...B) > 0);
  assert.ok(A[1] > B[1], 'a bolt that comes down: its top is up');
  // a crawler across the cloud: the long axis is the width
  const c = boltLights([bolt({ cw: 8, ch: 1, st: { ...q.st, w: 56, h: 24 } })], view).al;
  assert.ok(Math.abs(c[8] - c[4]) > 0.05 && Math.abs(c[9] / c[10] - c[5] / c[6]) < 1e-5, 'across, level (the same height on the picture)');
  // sheet lightning (no channel) is the one number at the eye, the strongest of them; bolts with no flash left give no light; the strongest bolts are kept
  assert.equal(boltLights([{ sheet: true, ph: { flash: 0.3 } }, { sheet: true, ph: { flash: 0.1 } }], view).al[0], Math.fround(0.3));
  assert.equal(boltLights([bolt({ ph: { leader: 0, stroke: 0, flash: 0 } })], view).n, 0);
  const many = boltLights(Array.from({ length: 7 }, (_, i) => bolt({ ph: { leader: 0.2, stroke: 0, flash: 0.1 * (i + 1) } })), view);
  assert.equal(many.n, AIRLIGHT.maxBolts);
  assert.equal(many.al[7], Math.fround(0.7), 'the strongest first');
  assert.equal(boltLights(null, view).n, 0);
});

test('the models\' shader takes the air\'s own GLSL (one source with the march), the steps a named constant, no picture size, and what the vertex shader passes on is in the instance', () => {
  // one source: the march and the models' fragment shader hold the very same text of the point of the air
  assert.ok(AIR_SAMPLE.includes('void sampleAt(vec3 p, float h, float dist)'));
  assert.ok(MARCH_FS.includes(AIR_SAMPLE) && MODELS_FS.includes(AIR_SAMPLE), 'sampleAt, the noise, the tables, setRay: shared');
  assert.ok(MODELS_FS.includes(AIR_LIGHT) && MODELS_FS.includes(AIR_DEFS));
  assert.ok(OVER_FS.includes('#define U_GRID3 uU['), 'the same block names');
  // the steps toward the star: one constant, the shader's define is made from it
  assert.ok(AIR_LIGHT.includes(`#define AL_STEPS ${AIRLIGHT.sunSteps}`) && AIRLIGHT.sunSteps >= 2 && AIRLIGHT.sunSteps <= 8, 'a few steps');
  assert.ok(AIR_LIGHT.includes(`#define AL_MAXB ${AIRLIGHT.maxBolts}`));
  assert.ok(/for \(int i = -1; i <= AL_STEPS; i\+\+\)/.test(AIR_LIGHT), 'the loop is the constant\'s'); // (changed by the D3D work, docs/engine/d3d-shaders.md: the pixel's own point is the loop's step -1)
  assert.equal((AIR_LIGHT.match(/sampleAt\(/g) || []).length, 1, 'the point of the air at the pixel and the steps toward the star: one call site'); // (changed by the D3D work: one call site, Direct3D's compiler copies each)
  // the march still marches with the frame's flash by the distance from the eye; the models' pass puts that out and lights by the bolts
  assert.ok(AIR_SAMPLE.includes('float gFlashK = 1.0;') && AIR_LIGHT.includes('gFlashK = 0.0;'));
  // resolution independent and stereo-ready: the pixel's own way from the block's focal length and center, its depth from the frame; no size of a picture
  assert.ok(AIR_LIGHT.includes('U_GRID3.x') && AIR_LIGHT.includes('U_GRID.w') && AIR_LIGHT.includes('U_CAMF'));
  for (const bad of [/\b320(\.0)?\b/, /\b180(\.0)?\b/, /\b1280\b/, /\b720\b/, /\b1920\b/]) assert.ok(!bad.test(AIR_LIGHT), `no fixed picture size (${bad})`);
  assert.ok(!/uView/.test(AIR_LIGHT), 'it does not read the models\' own view');
  // the vertex shader hands the fragment shader its face, the star's direction and the factors; polygons lit plainly only
  for (const v of ['vAir', 'vAirN', 'vAirL']) { assert.ok(MODELS_VS.includes(`flat out ${v === 'vAir' ? 'vec4' : 'vec3'} ${v};`), v); assert.ok(MODELS_FS.includes(`flat in ${v === 'vAir' ? 'vec4' : 'vec3'} ${v};`), v); }
  assert.ok(/airLit = true/.test(MODELS_VS));
  assert.ok(!/airLit = true[^}]*KIND_GLASS/.test(MODELS_VS));
  assert.ok(MODELS_FS.includes('airLam(gl_FragCoord.xy, iz,'));
  // (a stand-alone check of the strict compilers: no GLSL name that is a builtin function used as a variable)
  assert.ok(!/\bvec3 (round|floor|ceil|fract|mix|step|sign|abs)\b/.test(AIR_LIGHT));
});

test('the instance carries what the model has before the air: its sun and ambient, whether the air gives it its ambient; the light of the one sample stays for what is not lit plainly', () => {
  const { Rn } = prepared();
  const AF = Rn.airFrame, cam = camAt(2), at1 = v3.add(cam.p, v3.mul(cam.f, 0.06));
  const m = { mesh: 'courser', p: at1, f: cam.f, r: cam.r, u: cam.u, fit: {} };
  const o = { cam, scene, t: 12 };
  const off = modelInstance(m, o, { AF }), on = modelInstance(m, o, { AF, airLight: true }), none = modelInstance(m, o, { AF: null, airLight: true });
  assert.equal(off.air, 0, 'no per-pixel air: as stage 5e');
  assert.equal(on.air, 3, 'in the air, the air gives the ambient (the model has none of its own)');
  assert.equal(none.air, 0, 'no giant\'s air: none');
  assert.equal(on.sun0, 1); assert.equal(on.amb0, LIGHT.ambSpace);
  // the processor's one sample is still the instance's light (glass, lamps, windows read it; and a card without the per-pixel air lights the hull with it)
  assert.equal(on.sun, off.sun); assert.equal(on.amb, off.amb); assert.equal(on.top, off.top);
  const own = modelInstance({ ...m, amb: 0.3 }, o, { AF, airLight: true });
  assert.equal(own.air, 1, 'a model with an ambient of its own: its sun is the air\'s, its ambient is its own');
  assert.equal(own.amb0, 0.3);
  // the record: nothing grew (the new fields sit in texels that were spare)
  assert.equal(IT, 13); // (13 since the gravity drive's texel, gc-fx.js: the air's fields still sit in texels that were spare)
  const out = new Float32Array(IT * 4 * 2);
  packInstance({ ...on, tint: [0, 0, 0] }, out, instAt(1) - instAt(0) + 0);
  const base = instAt(1) - instAt(0);
  assert.equal(out[base + 8 * 4 + 3], Math.fround(on.amb0));
  assert.equal(out[base + 11 * 4 + 2], 3);
  assert.equal(out[base + 11 * 4 + 3], Math.fround(on.sun0));
  const plain = new Float32Array(IT * 4);
  packInstance({ ...off, tint: [0, 0, 0] }, plain, 0);
  assert.equal(plain[11 * 4 + 2], 0, 'no air flag: the shader keeps its own color');
  assert.equal(MODE.ship !== MODE.model, true);
});

// ───────── the renderer's gate ─────────
/** A frame as the renderer holds it with a stand-in card for the air and the models: what the models' drawer is asked is kept. */
function framed(post = {}) {
  const r = new GraphicsRenderer(), R = new Raster(320, 180, 270);
  const F = { where: 'gpu', size() {}, upload() {}, needCpu() { F.where = 'cpu'; return true; }, counts: {}, recover: () => true, w: 320, h: 180 };
  const GA = { limits: { buffers: 8, layers: 2048 }, fails: 0, tab: { t: {} }, colD: { t: {} }, nt: {}, march() { return true; }, over() { return true; }, bolts() { return true; }, ok() {}, failed() {} };
  setGpuAirForTest(GA);
  r.R = R; r.F = F; r.G = { X: { leftovers: () => false }, C: {}, F }; r.syncs = [];
  const o = { cam: camAt(2), scene, t: 12, post: { gpu: true, frame: true, ...post } };
  r.o = o;
  return { r, R, GA, o };
}
test('in the air on the card the models\' pass is handed the air: the frame\'s block, the eye\'s settings, the bolts; the instances are flagged; off, or with the air on the processor, none', () => {
  const run = (post, tweak) => {
    const { r, GA, o } = framed(post);
    if (tweak) tweak(r);
    r.giantAir(b, o);
    r.bolts = [bolt({ ph: { leader: 0.25, stroke: 0.4, flash: 0.6 } })];
    const cam = o.cam, m = { mesh: 'courser', p: v3.add(cam.p, v3.mul(cam.f, 0.05)), f: cam.f, r: cam.r, u: cam.u, fit: {} };
    let plan = null;
    setGpuModelsForTest({ cost: COST.always, drawScene(R, p) { plan = p; return true; } });
    try { r.sceneOnCard(o, [], [m]); } finally { setGpuModelsForTest(undefined); setGpuAirForTest(undefined); }
    return { plan, r, GA };
  };
  const on = run({});
  assert.ok(on.plan && on.plan.airLight, 'the plan carries the air');
  const L = on.plan.airLight;
  assert.equal(L.GA, on.GA, 'the march\'s own drawer: its tables');
  assert.equal(L.frame.length, FRAME_FLOATS); assert.equal(L.qe.length, 24); assert.equal(L.al.length, AL_VEC4 * 4); assert.equal(L.bolts, 1);
  assert.equal(L.al[7], Math.fround(0.6), 'the bolt\'s strength');
  assert.equal(on.plan.inst[instAt(0) + 11 * 4 + 2], 3, 'the instance asks for the per-pixel air');
  // the setting off (the parity page's before, and what the processor-only tests use): the stage 5e frame, one sample a hull
  const off = run({ airLight: false });
  assert.ok(off.plan && !off.plan.airLight);
  assert.equal(off.plan.inst[instAt(0) + 11 * 4 + 2], 0);
  // the air on the processor (the settings' air off): no air on the card, nothing for the models' pass
  const cpuAir = run({ air: false });
  assert.ok(cpuAir.plan && !cpuAir.plan.airLight);
  assert.equal(cpuAir.plan.inst[instAt(0) + 11 * 4 + 2], 0);
  // the processor's own light on a ship (model(), the path the card does not take) is the one sample, as before: nothing in render.js knows the per-pixel air
  const Rn = new SpaceRenderer();
  assert.equal(typeof Rn.model, 'function');
});
