// A gas giant on the graphics card (RENDERER: GPU), as far as Node can see it: what the shader is handed (gpu-giant.js
// packGiant, packField: round-tripped against giantflow.js's own field), what it's made of (the shader's text and the numbers it
// shares with giantflow.js), which giants go to the card and when it's worth the trip (canDrawGiant, planGiant,
// worthSending), the override in render-post.js with a stand-in for the card (one that fails gives the processor's picture
// exactly, one that draws with the processor's own drawers gives it too), and that the same frame packs the same. The card
// itself is tried in a browser (tools/gpu-parity.mjs: the giants' section).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solScene, views, offCenter } from '../tools/render-hash.mjs';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { NL, NI, TAPS, flowFrame } from '../src/flight/giantflow.js';
import { canDraw, planRun, worthSending, COST } from '../src/flight/gpu-worlds.js';
import { HEAD, VORT_AT, CHAIN_AT, FLASH_AT, STORM_AT, GIANT_VEC4, GIANT_FLOATS, MAX_V, MAX_C, MAX_F, GFLAG, NT_KEY, COST_GIANT, MIN_GIANT_PX, canDrawGiant, planGiant, packGiant, packField, ballBox } from '../src/flight/gpu-giant.js';
import { GIANT_FS, GIANT_VS } from '../src/flight/gpu-giant-glsl.js';
import { SAMPLERS, setGpuGiantForTest } from '../src/flight/gpu-giant-draw.js';
import { setGpuWorldsForTest } from '../src/flight/gpu-worlds-draw.js';
import { TEX_W, TEX_H } from '../src/render/celestial.js';

const { scene, sky } = solScene();
const VIEWS = Object.fromEntries(views(scene).map((v) => [v.name, v]));
const optsOf = (cam, t = 12.5) => ({ scene, sky, cam, t, orbits: false });
const fnv = (u8) => { let h = 2166136261; for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 16777619); return h >>> 0; };
const POST = { gpu: true, shadows: true, detail: true, fog: false, shafts: false, dof: 0 };
/** A giant's setup as render() would make it at a render scale, with the view it's for. */
function setupAt(cam, id, s, t = 12.5, sc = scene) {
  const r = new SpaceRenderer();
  r.use(s);
  const view = { W: r.R.w, H: r.R.h, FOCAL: r.R.focal, cam, scale: s };
  return { r, view, S: r.sphereSetup(sc.byId[id], { ...optsOf(cam, t), scene: sc }, false, null), o: { ...optsOf(cam, t), scene: sc } };
}
const jupiterCam = offCenter(scene, 'jupiter', 2.2, 50), saturnCam = offCenter(scene, 'saturn', 2.2, 60);

// ── 1. the block and the tables, round-tripped ──
/** The block read back by the layout alone (HEAD, VORT_AT, ...), as the shader reads it. */
function unpack(b) {
  const v4 = (j) => [b[j * 4], b[j * 4 + 1], b[j * 4 + 2], b[j * 4 + 3]];
  const head = Object.fromEntries(Object.entries(HEAD).filter(([k]) => k !== 'N').map(([k, j]) => [k, v4(j)]));
  const nv = head.EDGE[3], nc = head.TROUGH[3], nf = head.POL[3];
  const vort = Array.from({ length: nv }, (_, q) => [].concat(v4(VORT_AT + q * 4), v4(VORT_AT + q * 4 + 1), v4(VORT_AT + q * 4 + 2), v4(VORT_AT + q * 4 + 3)));
  const chains = Array.from({ length: nc }, (_, q) => [].concat(v4(CHAIN_AT + q * 2), v4(CHAIN_AT + q * 2 + 1)));
  const flashes = Array.from({ length: nf }, (_, q) => [].concat(v4(FLASH_AT + q * 2), v4(FLASH_AT + q * 2 + 1)));
  return { head, vort, chains, flashes };
}
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= Math.abs(b) * 1e-6 + 1e-30, `${what}: ${a} vs ${b}`); // (float32's 6e-8 either way)
test('the block: the layout, every number the field and the frame hold, read back as the shader reads it', () => {
  assert.equal(GIANT_FLOATS, GIANT_VEC4 * 4);
  assert.ok(GIANT_FLOATS * 4 <= 16384, `${GIANT_FLOATS * 4} bytes: under the 16 KB every WebGL2 card's uniform blocks hold`);
  assert.ok(HEAD.N <= VORT_AT && CHAIN_AT === VORT_AT + MAX_V * 4 && FLASH_AT === CHAIN_AT + MAX_C * 2 && STORM_AT === FLASH_AT + MAX_F * 2 && GIANT_VEC4 === STORM_AT + MAX_V, 'the header, then the vortices, the chains, the flashes: no overlap'); // (and the storms' looks after the flashes, a vec4 a vortex: giant-storm.js, 2026-12-31)
  for (const [name, cam, id, s] of [['jupiter', jupiterCam, 'jupiter', 1], ['saturn', saturnCam, 'saturn', 2], ['jupiter above', VIEWS.jupiter.cam, 'jupiter', 1]]) {
    const { S, view } = setupAt(cam, id, s), run = planGiant({ b: S.b, S }, 3, view);
    assert.ok(run, `${name}: a run`);
    const block = packGiant(run, view, new Float64Array(GIANT_FLOATS)), U = unpack(block), GF = S.flow.GF, FR = S.flow.FR, f = Math.fround;
    assert.deepEqual(U.head.VIEW, [view.W, view.H, view.FOCAL, s].map(f).map((x, i) => (i === 2 ? block[HEAD.VIEW * 4 + 2] : x)), `${name}: the view`);
    assert.deepEqual(U.head.BOX, run.box, `${name}: the box`);
    near(U.head.GEO[0], S.rad, 'R'); near(U.head.GEO[1], FR.relX, 'relX'); near(U.head.GEO[2], FR.nrm, 'nrm'); near(U.head.GEO[3], FR.mer, 'mer');
    near(U.head.FLD[0], GF.kh, 'kh'); near(U.head.FLD[1], GF.k, 'k'); assert.equal(U.head.FLD[2], GF.seed); assert.ok(U.head.FLD[3] === 4 || U.head.FLD[3] === 8, 'the octaves\' reach in cells');
    assert.deepEqual(U.head.LOOK, [GF.look.streakK, GF.look.billK, GF.look.exposure, GF.look.zonalK]);
    assert.deepEqual(U.head.RIM.slice(0, 3), GF.look.rim); assert.deepEqual(U.head.EDGE.slice(0, 3), [...GF.edge]); assert.deepEqual(U.head.TROUGH.slice(0, 3), [...GF.trough]);
    near(U.head.PAL[0], GF.chi0, 'chi0'); near(U.head.PAL[1], GF.iSpan, 'iSpan'); near(U.head.PAL[2], GF.sPol0, 'sPol0'); near(U.head.PAL[3], GF.sPol1, 'sPol1');
    near(U.head.POL[0], FR.polN, 'polN'); near(U.head.POL[1], FR.polS, 'polS'); near(U.head.POL[2], FR.khT, 'khT');
    near(U.head.OC[0], S.ocf / S.rad, 'ocf'); near(U.head.OC[3], S.c2 / (S.rad * S.rad), 'c2');
    // the axes, in the view's: unit vectors and the same angle to the view's forward as in the world's
    const dotv = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (const [k, T] of [['T0', S.T0], ['T1', S.T1], ['T2', S.T2], ['LD', S.Ld]]) { const v = U.head[k]; assert.ok(Math.abs(Math.hypot(v[0], v[1], v[2]) - 1) < 1e-3, `|${k}| a unit vector (the view's axes as the world makes them)`); near(v[0], dotv(T, cam.f), `${k} forward`); near(v[1], dotv(T, cam.r), `${k} right`); near(v[2], dotv(T, cam.u), `${k} up`); }
    // the phases, vortices, chains, flashes
    FR.ph.forEach((P, q) => { const h = U.head[q ? 'PH1' : 'PH0']; near(h[0], P.a, 'age'); near(h[1], P.w, 'weight'); near(h[2], P.ox, 'ox'); near(h[3], P.oy, 'oy'); near(U.head.PHZ[q], P.oz, 'oz'); });
    assert.equal(U.vort.length, FR.card.packed.length); assert.equal(U.chains.length, GF.chains.length); assert.equal(U.flashes.length, S.storms.length); // (the card's vortices are its frame's, the storms as their lives have them: storm-life.js, 2027-01-02)
    FR.card.packed.map((k) => FR.card.vs[k]).forEach((F, q) => { const v = F.v; // (the card's frame's vortices the eye sees, gpu-giant.js seenVortices, their life and outbreak in the processor's eye and wall slots: storm-life.js, 2027-01-02)
      const u = U.vort[q];
      [v.lat, F.lonC, v.w, v.chiK, v.om0, v.sgn, v.k, v.ob, v.armK, v.main ? 1 : 0, F.cs, F.sn, F.c2, F.s2, v.lon0, v.great ? 1 : 0].forEach((x, i) => near(u[i], x, `vortex ${q} slot ${i}`)); // (slots 6-7 life and outbreak; 15 the great storm's flag, now that the card's list may hold it: 2027-01-02)
    });
    GF.chains.forEach((c, q) => { [c.lat, c.del, c.lam, c.chiK, FR.kh[q], c.s, 0, 0].forEach((x, i) => near(U.chains[q][i], x, `chain ${q} slot ${i}`)); });
    S.storms.forEach((L, q) => { [L[0], L[1], L[2], L[3], L[4], 0, 0, 0].forEach((x, i) => near(U.flashes[q][i], x, `flash ${q} slot ${i}`)); });
    assert.equal(U.head.FLAGS[0] & GFLAG.HALO, S.halo ? GFLAG.HALO : 0);
    assert.equal(U.head.FLAGS[0] & GFLAG.BAKE, GF.look.stormPaint === 'bake' ? GFLAG.BAKE : 0);
    assert.equal(U.head.FLAGS[0] & GFLAG.LIMB, S.limbW ? GFLAG.LIMB : 0);
    near(U.head.AIR[3], S.aD / S.rad, 'air depth'); near(U.head.AIR2[0], S.atmo, 'air');
  }
});
test('the tables: the label, the jets\' turn and the rate by latitude, the colors by streamline, texel for texel', () => {
  const { S } = setupAt(jupiterCam, 'jupiter', 1), GF = S.flow.GF, P = packField(GF);
  assert.equal(P.tab.length, NL * 4); assert.equal(P.pal.length, NI * 3 * 4);
  for (const i of [0, 1, 700, 1023, 2047]) { near(P.tab[i * 4], GF.chi[i], 'chi'); near(P.tab[i * 4 + 1], GF.om[i], 'om'); near(P.tab[i * 4 + 2], GF.cr[i], 'cr'); }
  for (const i of [0, 5, 1000, NI - 1]) for (let q = 0; q < 10; q++) { const r = q >> 2, c = q & 3; assert.equal(P.pal[(r * NI + i) * 4 + c], Math.fround(GF.pal[i * 10 + q]), `pal ${i} ${q}`); }
  assert.equal(P.pal[(2 * NI + 7) * 4 + 2], 0); assert.equal(P.pal[(2 * NI + 7) * 4 + 3], 0);
  assert.equal(packField(GF), P, 'made once a field');
});

// ── 2. the shader's text, and the numbers it shares with giantflow.js ──
const FLOW_SRC = readFileSync(new URL('../src/flight/giantflow.js', import.meta.url), 'utf8');
test('the shader\'s text: its version first, its precisions, no discard, one Giant block, the five samplers the draw code binds, bounded loops, only what GLSL ES 3.00 has', () => {
  assert.ok(GIANT_FS.startsWith('#version 300 es\n') && GIANT_VS.startsWith('#version 300 es\n'));
  for (const p of ['precision highp float;', 'precision highp int;', 'precision highp sampler2D;']) assert.ok(GIANT_FS.includes(p), p);
  assert.ok(!/\bdiscard\b/.test(GIANT_FS), 'no discard: every pixel written whole');
  assert.equal((GIANT_FS.match(/layout\(std140\) uniform \w+/g) || []).length, 1);
  assert.ok(GIANT_FS.includes('layout(std140) uniform Giant { vec4 uG[GIANT_VEC4]; };') && GIANT_FS.includes(`const int GIANT_VEC4 = ${GIANT_VEC4};`));
  assert.deepEqual([...GIANT_FS.matchAll(/^uniform sampler2D (\w+);/gm)].map((m) => m[1]), Object.keys(SAMPLERS), 'the samplers are the draw code\'s, in its units\' order');
  assert.equal(new Set(Object.values(SAMPLERS)).size, Object.keys(SAMPLERS).length);
  assert.ok(GIANT_FS.includes('layout(location = 0) out vec4 oColor;') && GIANT_FS.includes('layout(location = 1) out vec4 oDepth;') && GIANT_FS.includes('zEncode(dep)')); // (stage 5: the depth is written through the shared frame's zEncode, src/render/gpu/frame.js)
  assert.ok(GIANT_FS.includes('dFdx(chi)') && GIANT_FS.includes('dFdy(chi)'), 'the streaks\' width from the label\'s change across the screen');
  assert.ok(!/\b(findMSB|findLSB|bitCount|imageLoad|textureGather|atomicAdd|compute)\b/.test(GIANT_FS.replace(/\/\/.*$/gm, '')), 'nothing from ES 3.10 (comments aside)');
  const loops = [...GIANT_FS.matchAll(/for \(int \w+ = 0; \w+ < (\w+);/g)].map((m) => m[1]);
  assert.equal(loops.length, (GIANT_FS.match(/for \(/g) || []).length, 'every loop of the form for (int i = 0; i < bound;');
  for (const b of loops) assert.ok(/^(\d+|MAX_V|MAX_C|MAX_F)$/.test(b), `a loop bound the compiler knows: ${b}`);
  for (const fn of ['corner', 'vortexAt', 'streaks', 'compose', 'shade', 'faceLit', 'heightAtPx', 'bakeAt', 'palAt']) assert.ok(new RegExp(`\\b${fn}\\(`).test(GIANT_FS), fn);
});
test('the constants the shader shares with giantflow.js and gpu-giant.js: the tables\' sizes, the relief taps, the block\'s layout, the field\'s own numbers', () => {
  const has = (s) => assert.ok(GIANT_FS.includes(s), s);
  has(`const int NL = ${NL};`); has(`const int NI = ${NI};`);
  assert.equal(NL, 2048); assert.equal(NI, 2048);
  has(`const float TAPS[6] = float[6](${TAPS.map((x) => `${x}.0`).join(', ')});`);
  has(`const int MAX_V = ${MAX_V};`); has(`const int MAX_C = ${MAX_C};`); has(`const int MAX_F = ${MAX_F};`);
  has(`const int VORT_AT = ${VORT_AT};`); has(`const int CHAIN_AT = ${CHAIN_AT};`); has(`const int FLASH_AT = ${FLASH_AT};`);
  has(`const int H_VIEW = ${HEAD.VIEW}, H_BOX = ${HEAD.BOX}, H_OC = ${HEAD.OC}, H_T0 = ${HEAD.T0}, H_T1 = ${HEAD.T1}, H_T2 = ${HEAD.T2}, H_LD = ${HEAD.LD}, H_GEO = ${HEAD.GEO};`);
  has(`const int H_FLD = ${HEAD.FLD}, H_LOOK = ${HEAD.LOOK}, H_RIM = ${HEAD.RIM}, H_LIMB = ${HEAD.LIMB}, H_EDGE = ${HEAD.EDGE}, H_TROUGH = ${HEAD.TROUGH}, H_PAL = ${HEAD.PAL}, H_POL = ${HEAD.POL};`);
  has(`const int H_FLAGS = ${HEAD.FLAGS}, H_GLOWC = ${HEAD.GLOWC}, H_AIR = ${HEAD.AIR}, H_AIR2 = ${HEAD.AIR2}, H_PH0 = ${HEAD.PH0}, H_PH1 = ${HEAD.PH1}, H_PHZ = ${HEAD.PHZ};`);
  for (const [k, v] of Object.entries(GFLAG)) has(`const int F_${k} = ${v};`);
  has(`const int TEX_WI = ${TEX_W};`); has(`const int TEX_HI = ${TEX_H};`);
  // the 1D noise's table is the hash itself: table entry i is h3(i, 7, 3, 9157) (giantflow.js NT), the shader's the same bits
  has(`const uint NT_KEY = ${NT_KEY}u;`);
  const imul = Math.imul, h3 = (x, y, z, s) => { let h = imul(x, 374761393) ^ imul(y, 668265263) ^ imul(z, 2147483647) ^ imul(s, 1274126177); h = imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const nt = (i) => { let h = (imul(i & 4095, 374761393) ^ NT_KEY) | 0; h = imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  for (const i of [0, 1, 2, 77, 4095, 4096, 12345]) assert.equal(nt(i), h3(i & 4095, 7, 3, 9157), `table entry ${i}`);
  // the field's own numbers, as written in giantflow.js (the left) and in the shader (the right)
  for (const [js, glsl] of [
    ['0.018 * Math.sin(2 * lon - FR.mer) * R * 0.6', '0.018 * sin(2.0 * lon - gMer) * R * 0.6'],
    // (the card's la1 is now lodNoise's finest octave and the size the pixel wants, crossfaded: the processor's max() made the giants' ripples, docs/ripples/README.md)
    ['2400 * kx, la0 = 9000 * kx, la1 = Math.max(250 * kx, kmPx * 30), minL = kmPx * 4 * gp, cap = FR.relX * 4 * k', 'lb0 = 2400.0 * kx, la0 = 9000.0 * kx, la1 = 250.0 * kx, la1w = kmPx * 30.0, minL = kmPx * 4.0 * gGp, cap = gRelX * 4.0 * k'],
    ['chi += warp * nr * 3000 * kx', 'chi += warp * nr * 3000.0 * kx'],
    ['A[o + 1] = clamp01(0.5 + amp0 * nr * 2.4)', 'c.a0 = clamp01(0.5 + amp0 * nr * 2.4)'],
    ['clamp01(0.5 + amp1 * nr * 2.6)', 'clamp01(0.5 + amp1 * nr * 2.6)'],
    ['bill * nr * 1.6 * L.billK * wk', 'bill * nr * 1.6 * gLook.y * wk'],
    ['wk = 1 + 1.5 * wall', 'wk = 1.0 + 1.5 * wall'],
    ['smooth(-0.08, 0.55, lam) * (0.25 + 0.75 * (lam > 0 ? lam : 0)) * 1.15', 'smth(-0.08, 0.55, lam) * (0.25 + 0.75 * max(lam, 0.0)) * 1.15'],
    ['const Em = 2.5, shK = 0.7', '2.5 * slope'], // (the relief's gain: Em, in the shader's tilt)
    ['Math.max(0.38, Math.min(1.5,', 'clamp((max(0.0, lamR) + 0.04) / (max(0.0, lam) + 0.04), 0.38, 1.5)'],
    ['rel *= 1 - shK * occ', 'rel *= 1.0 - 0.7 * occ'],
    ['0.02 + base * rel) * lim * L.exposure', '0.02 + base * rel) * lim * exposure'],
    ['170 + 85 * (1 - nexp((r - 170) / 85))', '170.0 + 85.0 * (1.0 - nexp((o.x - 170.0) / 85.0))'],
    ['(1 - nexp(0.035 / (mu > 0.01 ? mu : 0.01))) * smooth(-0.15, 0.3, lam) * 0.9', '(1.0 - nexp(0.035 / (mu > 0.01 ? mu : 0.01))) * smth(-0.15, 0.3, lam) * 0.9'],
    ['6000 * k', '6000.0 * k'], ['l < 900 * k', 'l < 900.0 * k'], ['st * iw * 3.2 * sk', 'st * iw * 3.2 * sk'],
    ['(0.35 + 0.65 * smooth(4, 60, FP)) * (1 - 0.5 * wall)', '(0.35 + 0.65 * smth(4.0, 60.0, FP)) * (1.0 - 0.5 * c.wall)'],
    ['0.6 * st + (0.18 + 0.3 * near) * bill + 0.14 * (arm - 0.5) * vm', '0.6 * st + (0.18 + 0.3 * near) * c.bill + 0.14 * (c.arm - 0.5) * c.vm'],
    ['pale = clamp01((bill - 0.35) * 1.2) * 0.15 + wall * 0.22 * (0.6 + 0.4 * clamp01(0.5 + st)) + kh * 0.2 * clamp01(st * 2)', 'pale = clamp01((c.bill - 0.35) * 1.2) * 0.15 + c.wall * 0.22 * (0.6 + 0.4 * clamp01(0.5 + st)) + c.kh * 0.2 * clamp01(st * 2.0)'],
    ['eye * 0.55 + clamp01(-st - 0.5) * 0.15', 'c.eye * 0.55 + clamp01(-st - 0.5) * 0.15'],
    ['smooth(2.6, 1.4, r)', 'smth(2.6, 1.4, r)'], // (the processor's wall, eye and arms' reach, r2 > 5.29, not the card's: its storms are giant-storm.js's ovals, 2026-12-31)
    ['(1 + 0.45 * s)', '1.0 + 0.45 * s'],
  ]) {
    if (js.startsWith('const Em') || js.startsWith('Math.max(0.38')) { assert.ok(FLOW_SRC.includes('Em = 2.5') && FLOW_SRC.includes('shK = 0.7'), 'Em, shK'); assert.ok(FLOW_SRC.includes(js.startsWith('const') ? 'const Em' : js), js); has(glsl); continue; }
    if (js === '(1 + 0.45 * s)') { assert.ok(FLOW_SRC.includes('gk = 1 + 0.45 * s')); has(glsl); continue; }
    if (js === 'r > 5.29') { assert.ok(FLOW_SRC.includes('r2 > 5.29')); has(glsl); continue; }
    assert.ok(FLOW_SRC.includes(js), `giantflow.js: ${js}`); has(glsl);
  }
});

// ── 3. which giants go to the card, and when it's worth the trip ──
test('canDraw (the worlds\' program) still refuses a giant and a ringed world; canDrawGiant takes a giant, rings or none, and refuses what it can\'t', () => {
  const { S, view } = setupAt(jupiterCam, 'jupiter', 1);
  assert.ok(S.flow && S.ring, 'Sol\'s Jupiter: a flow, and its faint rings');
  assert.equal(canDraw(S, view), false, 'the worlds\' own shader: neither a flow');
  assert.equal(canDraw({ ...S, flow: null, ring: S.ring }, view), false, '...nor rings');
  assert.equal(canDrawGiant(S, view), true, 'a giant with rings: the ball on the card, the rings the processor\'s');
  assert.equal(canDrawGiant({ ...S, ring: null }, view), true);
  for (const [what, more] of [['no flow', { flow: null }], ['rings alone', { ringsOnly: true }], ['the ground\'s world', { meshed: true }], ['a star', { star: true }], ['a speck', { kind: 'speck' }]]) assert.equal(canDrawGiant({ ...S, ...more }, view), false, what);
  assert.equal(canDrawGiant(null, view), false);
  assert.equal(canDrawGiant({ ...S, storms: new Array(MAX_F + 1).fill([0, 0, 1, 0.01, 1]) }, view), false, 'more lightning than the block holds');
  // Sol's giants and a few generated ones all fit the block
  for (const id of ['jupiter', 'saturn', 'uranus', 'neptune']) { const q = setupAt(offCenter(scene, id, 2.5, 40), id, 1); assert.ok(q.S.flow.GF.vort.length <= MAX_V && q.S.flow.GF.chains.length <= MAX_C, id); }
});
test('planGiant and worthSending: a run for a giant (its box, its pixels, what the processor would spend), sent where the card\'s cost says; rings or none', () => {
  const big = setupAt(jupiterCam, 'jupiter', 1), run = planGiant({ b: big.S.b, S: big.S }, 4, big.view);
  assert.ok(run && run.giant && run.i === 4 && run.S === big.S);
  assert.ok(run.px >= MIN_GIANT_PX && run.work > 0 && run.work <= run.px && run.cpu > run.work);
  assert.equal(run.ringPass, true, 'Jupiter\'s rings are the processor\'s, laid over the card\'s ball');
  const b = ballBox(big.S, big.view);
  assert.ok(b[0] >= big.S.x0 && b[2] <= big.S.x1 && b[1] >= big.S.y0 && b[3] <= big.S.y1, 'the ball\'s box within the rings\'');
  assert.deepEqual(planGiant({ b: big.S.b, S: { ...big.S, ring: null } }, 0, big.view).ringPass, false);
  assert.equal(worthSending(run, COST.always), true, 'worthSending takes a giant\'s run: a flow is no reason to refuse');
  assert.equal(worthSending(run, COST_GIANT.card), true, 'a real card: a big giant is worth the trip');
  assert.equal(worthSending(run, COST_GIANT.software), false, 'a software card (SwiftShader: no quicker than the processor): left to the processor');
  // a giant too far to be worth a trip: no run
  const far = setupAt(offCenter(scene, 'jupiter', 40, 40), 'jupiter', 1);
  assert.equal(planGiant({ b: far.S.b, S: far.S }, 0, far.view), null, 'under MIN_GIANT_PX of box');
  assert.equal(planGiant({ b: far.S.b, cpu: true }, 0, far.view), null, 'a step drawn as ever');
  assert.equal(planGiant({ b: 1, S: null }, 0, far.view), null);
  // the worlds' own planRun still ends at a giant
  const steps = [{ b: 1, S: big.S }];
  assert.equal(planRun(steps, big.view), null, 'the worlds\' run takes none');
  // the render scale doesn't change what's sent: the same giant at 2x
  const two = setupAt(jupiterCam, 'jupiter', 2), run2 = planGiant({ b: two.S.b, S: two.S }, 0, two.view);
  assert.ok(run2 && worthSending(run2, COST_GIANT.card));
});

// ── 4. the override, with a stand-in for the card ──
/** Sol's giants in views where they're drawn big enough for the card. */
const GIANT_VIEWS = [['jupiter', jupiterCam], ['saturn', saturnCam], ['jupiter above', VIEWS.jupiter.cam]];
function withRings(rings, f) {
  const saved = Object.fromEntries(['jupiter', 'saturn'].map((id) => [id, scene.byId[id].rings]));
  for (const id of Object.keys(saved)) scene.byId[id].rings = rings;
  try { return f(); } finally { for (const [id, v] of Object.entries(saved)) scene.byId[id].rings = v; }
}
function bothWays(stand, check, rings = true) {
  let runs = 0;
  setGpuWorldsForTest(null);
  try {
    return withRings(rings, () => {
      for (const [name, cam] of GIANT_VIEWS) for (const s of [1, 2]) {
        const sw = new SpaceRenderer();
        sw.render(null, optsOf(cam), s);
        const g = new GraphicsRenderer();
        setGpuGiantForTest(stand(g, () => runs++));
        g.render(null, { ...optsOf(cam), post: POST }, s);
        check(g, sw, `${name} ${s}x`);
      }
      return runs;
    });
  } finally { setGpuGiantForTest(undefined); setGpuWorldsForTest(undefined); }
}
const same = (g, sw, name) => {
  assert.equal(fnv(g.R.bytes), fnv(sw.R.bytes), `${name}: the picture`);
  assert.equal(fnv(new Uint8Array(g.R.depth.buffer)), fnv(new Uint8Array(sw.R.depth.buffer)), `${name}: the depth`);
};
test('a card that fails every giant (lost, an error): the processor draws it the same frame, the picture and depth exactly SOFTWARE\'s, rings or none', () => {
  for (const rings of [true, false]) {
    const runs = bothWays((g, count) => ({ cost: COST_GIANT.always, drawGiant(R, run) { count(); assert.equal(R, g.R); return false; } }), (g, sw, name) => { same(g, sw, name); if (g.stats.gpuGiantRun) { assert.equal(g.stats.gpuGiantRun.ok, false, name); assert.equal(g.stats.gpuGiant != null, true); } }, rings);
    assert.ok(runs >= 5, `giants handed to the card: ${runs} (rings: ${rings})`);
  }
});
test('a card that draws a ringless giant exactly as the processor does: the same picture and depth (the ball its own pass; the processor\'s halo, flashes and glow in it)', () => {
  const runs = bothWays((g, count) => ({ cost: COST_GIANT.always, drawGiant(R, run, o) { count(); g.sphereFill({ ...run.S, ring: null, ringsOnly: false }, o); g.sphereAfter(run.S, o); return true; } }), (g, sw, name) => same(g, sw, name), false);
  assert.ok(runs >= 5, `${runs}`);
});
test('a card that draws the ball and leaves the rings to the processor\'s pass: the rings\' pixels as ever, over the ball (Jupiter\'s faint one, Saturn\'s bright one)', () => {
  let rung = 0;
  setGpuWorldsForTest(null);
  try {
    for (const [name, cam] of GIANT_VIEWS.slice(0, 2)) {
      const sw = new SpaceRenderer();
      sw.render(null, optsOf(cam), 1);
      const g = new GraphicsRenderer(), seen = [];
      setGpuGiantForTest({ cost: COST_GIANT.always, drawGiant(R, run, o) { seen.push(run); g.sphereFill({ ...run.S, ring: null, ringsOnly: false }, o); return true; } });
      g.render(null, { ...optsOf(cam), post: POST }, 1);
      assert.equal(seen.length, 1, name);
      assert.equal(seen[0].ringPass, true);
      // (the ball by the processor's drawers, its rings in a pass of their own: the same depth; the colors within a level or two where a ring lies over the halo)
      assert.equal(fnv(new Uint8Array(g.R.depth.buffer)) === fnv(new Uint8Array(sw.R.depth.buffer)), true, `${name}: the depth`);
      let off = 0, big = 0;
      for (let k = 0; k < sw.R.bytes.length; k++) { const d = Math.abs(sw.R.bytes[k] - g.R.bytes[k]); if (d) off++; if (d > 12) big++; }
      assert.ok(big <= 0.002 * sw.R.bytes.length, `${name}: ${big} bytes more than 12 off (${off} off at all)`);
      rung++;
    }
  } finally { setGpuGiantForTest(undefined); setGpuWorldsForTest(undefined); }
  assert.equal(rung, 2);
});
test('no card (or none chosen), or one the cost keeps off: the giants as SpaceRenderer draws them, and no pass planned', () => {
  setGpuWorldsForTest(null); setGpuGiantForTest(null);
  try {
    const g = new GraphicsRenderer();
    g.render(null, { ...optsOf(jupiterCam), post: POST }, 1);
    assert.equal(g.stats.gpuGiant, null); assert.equal(g.stats.gpuGiantRun, null);
    // a card too dear for it (a fixed cost no giant makes up): planned, not sent
    let calls = 0;
    setGpuGiantForTest({ cost: { fixed: Infinity, perPx: 0, perWork: 0, margin: 1 }, drawGiant() { calls++; return true; } });
    const h = new GraphicsRenderer();
    h.render(null, { ...optsOf(jupiterCam), post: POST }, 1);
    assert.equal(calls, 0); assert.equal(h.stats.gpuGiantRun.sent, false); assert.equal(h.stats.gpuGiant, null);
    const sw = new SpaceRenderer(); sw.render(null, optsOf(jupiterCam), 1);
    same(h, sw, 'kept on the processor');
  } finally { setGpuGiantForTest(undefined); setGpuWorldsForTest(undefined); }
  // the real one, in Node: no card was ever made, so none
  const g = new GraphicsRenderer();
  g.render(null, { ...optsOf(jupiterCam), post: POST }, 1);
  assert.equal(g.stats.gpuGiantRun, null);
});
test('the worlds either side of a giant keep their order: a run before it, the giant its own pass, the rest after', () => {
  // Jupiter, Saturn and the star in one view each way: the stand-in sees only giants; everything else is drawn as ever, so the picture is SOFTWARE's
  const order = [];
  setGpuWorldsForTest({ cost: COST.always, drawRun(R, run, o) { order.push(`run${run.i0}`); return false; } });
  setGpuGiantForTest({ cost: COST_GIANT.always, drawGiant(R, run) { order.push(`giant${run.i}`); return false; } });
  try {
    const cam = offCenter(scene, 'jupiter', 6, 50), sw = new SpaceRenderer(), g = new GraphicsRenderer();
    sw.render(null, optsOf(cam), 1); g.render(null, { ...optsOf(cam), post: POST }, 1);
    same(g, sw, 'jupiter far');
    assert.ok(order.some((x) => x.startsWith('giant')), order.join());
  } finally { setGpuGiantForTest(undefined); setGpuWorldsForTest(undefined); }
});

// ── 5. determinism ──
test('the same frame packs the same: twice, after other frames, and from a fresh renderer; the weather clock\'s own time is all it reads', () => {
  const a = setupAt(jupiterCam, 'jupiter', 1), runA = planGiant({ b: a.S.b, S: a.S }, 0, a.view), A = packGiant(runA, a.view);
  const A2 = packGiant(runA, a.view);
  assert.equal(fnv(new Uint8Array(A.buffer)), fnv(new Uint8Array(A2.buffer)), 'twice');
  // other times in between, then back
  const GF = a.S.flow.GF;
  flowFrame(GF, 1e9, 5e8, 1000); flowFrame(GF, 3, 4, 50);
  const b = setupAt(jupiterCam, 'jupiter', 1), runB = planGiant({ b: b.S.b, S: b.S }, 0, b.view);
  assert.equal(fnv(new Uint8Array(packGiant(runB, b.view).buffer)), fnv(new Uint8Array(A.buffer)), 'after other frames, a fresh renderer');
  // the weather clock moves the block, a place and an hour apart; the field's tables stay
  const c = setupAt(jupiterCam, 'jupiter', 1, 99999), C = packGiant(planGiant({ b: c.S.b, S: c.S }, 0, c.view), c.view);
  assert.notEqual(fnv(new Uint8Array(C.buffer)), fnv(new Uint8Array(A.buffer)), 'another moment: another block');
  assert.equal(packField(c.S.flow.GF), packField(a.S.flow.GF), 'the same field, the same tables');
  // the picture a stand-in card is handed is the same twice over, too
  const hashes = [0, 1].map(() => { let h = 0; setGpuWorldsForTest(null); setGpuGiantForTest({ cost: COST_GIANT.always, drawGiant(R, run, o) { h = fnv(new Uint8Array(packGiant(run, { W: R.w, H: R.h, FOCAL: R.focal, scale: R.w / 320, cam: o.cam }).buffer)); return false; } }); try { new GraphicsRenderer().render(null, { ...optsOf(jupiterCam), post: POST }, 1); } finally { setGpuGiantForTest(undefined); setGpuWorldsForTest(undefined); } return h; });
  assert.equal(hashes[0], hashes[1]); assert.notEqual(hashes[0], 0);
});
test('the giant\'s CPU reference grid (ref: a point every pixel) draws the same face as the 4-pixel grid to within the grid\'s own error, and is the card\'s comparison', () => {
  const r = new GraphicsRenderer(), o = { ...optsOf(jupiterCam), post: { ...POST, gpu: false } };
  setGpuWorldsForTest(null);
  try {
    r.render(null, o, 1);
    const a = r.R.bytes.slice();
    r.giantRef = true; r.render(null, o, 1); r.giantRef = false;
    const b = r.R.bytes.slice();
    let off = 0, big = 0;
    for (let k = 0; k < a.length; k++) { const d = Math.abs(a[k] - b[k]); if (d) off++; if (d > 40) big++; }
    assert.ok(off > 0, 'a different grid: not the same bytes');
    assert.ok(big <= 0.01 * a.length, `${big} bytes over 40 off`);
    // and without it the picture is the one the game has always drawn
    r.render(null, o, 1);
    assert.equal(fnv(r.R.bytes), fnv(a));
  } finally { setGpuWorldsForTest(undefined); }
});
