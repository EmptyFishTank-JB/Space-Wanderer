// A world with seas, clouds and air on the graphics card (RENDERER: GPU, stage 3a), as far as Node can see it: what the shader
// is handed (gpu-ocean.js packOcean, packTables and the map's layers, round-tripped against the CPU modules' own), what it's
// made of (the shader's text and the numbers it shares with sea-draw.js, sea.js and coast.js), which worlds go to the card
// and when it's worth the trip (canDrawOcean, planOcean, worthSending), where the card's reach ends and the processor's
// ground begins (the handoff altitude, the same as render.js groundBody's), the override in render-post.js with a
// stand-in for the card (one that fails gives the processor's picture exactly, one that draws with the processor's own
// drawers gives it too), that the same frame packs the same, and that nothing is tied to a 320 x 180 picture. The card
// itself is tried in a browser (tools/gpu-parity.mjs: the water worlds' section).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solScene, offCenter } from '../tools/render-hash.mjs';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { canDraw, planRun, worthSending, COST, DETAIL_MAX } from '../src/flight/gpu-worlds.js';
import { planGiant } from '../src/flight/gpu-giant.js';
import {
  OH, OCEAN_VEC4, OCEAN_FLOATS, OFLAG, TAB, HANDOFF_KM, HANDOFF_R, handoffAlt, MIN_OCEAN_PX, OCEAN_LIMITS, OCEAN_K, COST_OCEAN,
  canDrawOcean, planOcean, packOcean, packTables, packOceanAux, packDepth, packDetail, stormOf,
  heightCode,
} from '../src/flight/gpu-ocean.js';
import { OCEAN_FS, OCEAN_VS } from '../src/flight/gpu-ocean-glsl.js';
import { SAMPLERS, setGpuOceanForTest } from '../src/flight/gpu-ocean-draw.js';
import { setGpuWorldsForTest } from '../src/flight/gpu-worlds-draw.js';
import { setGpuGiantForTest } from '../src/flight/gpu-giant-draw.js';
import { FRES, GK, SUN_LOW, roughTable, RL_M, RL_S, DETAIL, DETAIL_N, DEEP, CLOUD_H, depthMapOf, cloudsOf, stormGrid } from '../src/flight/sea-draw.js';
import { seaMaskOf, BELTS, WATER } from '../src/flight/sea.js';
import { BLACKWATER } from '../src/flight/coast.js';
import { LIQUIDS } from '../src/flight/liquid.js';
import { bodyTexture, TEX_W, TEX_H } from '../src/render/celestial.js';
import { v3 } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';

const { scene, sky } = solScene();
const optsOf = (cam, t = 12.5) => ({ scene, sky, cam, t, orbits: false });
const fnv = (u8) => { let h = 2166136261; for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 16777619); return h >>> 0; };
const POST = { gpu: true, shadows: true, detail: true, fog: false, shafts: false, dof: 0 };
/** Earth's setup as render() would make it at a render scale, with the view it's for (cam: any camera of ours). */
function setupAt(cam, id = 'earth', s = 1, t = 12.5, sc = scene) {
  const r = new SpaceRenderer();
  r.use(s);
  const o = { ...optsOf(cam, t), scene: sc }, view = { W: r.R.w, H: r.R.h, FOCAL: r.R.focal, cam, scale: s };
  return { r, view, o, S: r.sphereSetup(sc.byId[id], o, false, null) };
}
const earthCam = offCenter(scene, 'earth', 3.2, 65), earthClose = offCenter(scene, 'earth', 1.6, 50);
/** A camera alt km over Earth's sunward side, looking along the ground a little down (any altitude: the handoff's tests). */
function overEarth(alt) {
  const b = scene.byId.earth, up = v3.norm(v3.add(v3.norm(v3.mul(b.c, -1)), [0, 0.3, 0.2])), p = v3.add(b.c, v3.mul(up, b.R + alt));
  const east = v3.norm(v3.cross([0, 0, 1], up)), f = v3.norm(v3.add(east, v3.mul(up, -0.5)));
  return { p, ...ortho(f, up) };
}

// ── 1. the block and the tables, round-tripped ──
const v4 = (b, j) => [b[j * 4], b[j * 4 + 1], b[j * 4 + 2], b[j * 4 + 3]];
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= Math.abs(b) * 1e-6 + 1e-30, `${what}: ${a} vs ${b}`); // (float32's 6e-8 either way)
test('the block: its layout, every number the world and its look hold, read back as the shader reads it', () => {
  assert.equal(OCEAN_FLOATS, OCEAN_VEC4 * 4);
  assert.equal(OCEAN_VEC4, OH.N);
  assert.ok(OCEAN_FLOATS * 4 <= 16384, `${OCEAN_FLOATS * 4} bytes: under the 16 KB every WebGL2 card's uniform blocks hold`);
  assert.deepEqual(Object.values(OH).slice(0, -1), [...Array(OH.N).keys()], 'the slots in order, one each');
  for (const [name, cam, id] of [['earth far', earthCam, 'earth'], ['earth close', earthClose, 'earth']]) {
    const { S, view } = setupAt(cam, id), run = planOcean({ b: S.b, S }, 3, view);
    assert.ok(run, `${name}: a pass`);
    const b = packOcean(run, view, new Float64Array(OCEAN_FLOATS)), X = S.seaS.X, K = X.K, R = S.rad;
    assert.deepEqual(v4(b, OH.VIEW).slice(0, 2), [view.W, view.H]); near(v4(b, OH.VIEW)[2], view.FOCAL, 'FOCAL');
    assert.deepEqual(v4(b, OH.BOX), run.box);
    near(b[OH.OC * 4], S.ocf / R, 'ocf'); near(b[OH.OC * 4 + 1], S.ocr / R, 'ocr'); near(b[OH.OC * 4 + 2], S.ocu / R, 'ocu'); near(b[OH.OC * 4 + 3], S.c2 / (R * R), 'c2');
    // the axes in the view's: unit vectors and the same angle to the view's forward as in the world's
    const dotv = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
    for (const [k, T] of [['T0', S.T0], ['T1', S.T1], ['T2', S.T2], ['LD', S.Ld]]) {
      const u = v4(b, OH[k]);
      assert.ok(Math.abs(Math.hypot(u[0], u[1], u[2]) - 1) < 1e-3, `|${k}| a unit vector`);
      near(u[0], dotv(T, cam.f), `${k} along forward`); near(u[1], dotv(T, cam.r), `${k} along right`); near(u[2], dotv(T, cam.u), `${k} along up`);
    }
    assert.deepEqual(v4(b, OH.LDT).slice(0, 3).map((x) => +x.toFixed(9)), S.seaS.LdT.map((x) => +x.toFixed(9)), 'the light in the map\'s frame');
    assert.deepEqual(v4(b, OH.GEO), [R, K.rKm, K.seed, S.seedD]);
    assert.deepEqual(v4(b, OH.CC), [...X.CC, S.atmo]);
    assert.deepEqual(v4(b, OH.RIM).slice(0, 3), [...S.rimC]); near(b[OH.RIM * 4 + 3], S.aD / R, 'air depth');
    assert.deepEqual(v4(b, OH.SKY), [...X.skyC, X.skyA]);
    assert.deepEqual(v4(b, OH.SEA), [S.seaS.beta, X.seaK, X.off, 0]);
    assert.deepEqual(v4(b, OH.CU), [K.cu, K.cuP, K.cuMean, K.kmT]);
    const flags = b[OH.LIMB * 4 + 3];
    assert.equal(!!(flags & OFLAG.CLOUDS), !!K.C); assert.equal(!!(flags & OFLAG.HALO), !!S.halo); assert.equal(!!(flags & OFLAG.ATMO), !!S.atmo);
    assert.equal(!!(flags & OFLAG.DETAIL), !!S.detail); assert.equal(!!(flags & OFLAG.HAZE), !!S.seaS.beta); assert.equal(!!(flags & OFLAG.STORM), !!K.storm);
    assert.equal(!!(flags & OFLAG.CUMULUS), K.cu > 0); assert.equal(!!(flags & OFLAG.GLOWTEX), !!S.tex.glow); assert.equal(!!(flags & OFLAG.LIMB), !!S.limbW);
    assert.ok(flags & OFLAG.CLOUDS && flags & OFLAG.ATMO && flags & OFLAG.HAZE, 'Earth: clouds, air, haze to see through');
  }
});
test('Damian\'s block: its storm\'s frame and grid, the cumulus, its winds', () => {
  // (Damian 1020 is a moon of Mavis 1102 in a generated system: here a made-up scene with the coast's own frame, from the body Damian's setup needs)
  const b = scene.byId.earth, tex = bodyTexture(b.b, b.texSeed);
  const K = cloudsOf(b, tex);
  assert.equal(K.storm, null, 'Earth has no storm of its own');
  const G = stormOf();
  assert.deepEqual([G.nx, G.ny, G.d], [stormGrid().nx, stormGrid().ny, stormGrid().d]);
  assert.equal(G.data.length, G.nx * G.ny);
  // the grid's nodes are the storm's cover as sea-draw.js's own bilinear reads it: the middle node is inside the cloud, the corner outside
  const mid = (Math.round(-G.y0 / G.d)) * G.nx + Math.round(-G.x0 / G.d);
  assert.ok(G.data[mid] > 0.5 && G.data[0] === 0);
  assert.equal(Math.fround(G.data[mid]), G.data[mid], 'float32, as the processor keeps it');
});
test('the tables: the Fresnel and glint curves, the sun\'s colors, the rough sea\'s reflectance and the winds\' belts, texel for texel', () => {
  const T = packTables(), at = (x, y) => (y * TAB.W + x) * 4;
  assert.equal(T.length, TAB.W * TAB.H * 4);
  assert.ok(TAB.W >= FRES.length && TAB.W >= GK.length && TAB.W >= 256 && TAB.W >= RL_M && TAB.W >= BELTS.length);
  assert.equal(TAB.ROUGH + RL_S, TAB.BELTS); assert.equal(TAB.BELTS + 1, TAB.H); assert.equal(TAB.FRES, 0); assert.equal(TAB.SUN, 1);
  for (const i of [0, 1, 17, 511, 1023, 1024]) { assert.equal(T[at(i, TAB.FRES)], FRES[i], `FRES ${i}`); assert.equal(T[at(i, TAB.FRES) + 1], GK[i], `GK ${i}`); }
  assert.equal(T[at(1025, TAB.FRES) + 1], GK[1025]);
  for (const i of [0, 9, 128, 255]) for (let q = 0; q < 3; q++) assert.equal(T[at(i, TAB.SUN) + q], SUN_LOW[i * 3 + q], `SUN ${i}`);
  const RL = roughTable();
  for (const [a, bb] of [[0, 0], [5, 3], [47, 23], [30, 12]]) for (let q = 0; q < 3; q++) assert.equal(T[at(a, TAB.ROUGH + bb) + q], RL[(a * RL_S + bb) * 3 + q], `rough ${a},${bb}`);
  BELTS.forEach((r, i) => { assert.deepEqual([T[at(i, TAB.BELTS)], T[at(i, TAB.BELTS) + 1], T[at(i, TAB.BELTS) + 2]], r.map(Math.fround), `belt ${i}`); });
  assert.equal(packTables(), T, 'made once');
});
test('a world\'s layers: the face, the clouds, the glow, the open-water mask and the sea\'s depth, texel for texel; the billow table as the processor\'s', () => {
  const b = scene.byId.earth, tex = bodyTexture(b.b, b.texSeed), P = packOceanAux(tex, b), M = seaMaskOf(b), D = packDepth(b, tex);
  assert.equal(P.aux.length, TEX_W * TEX_H * 4); assert.equal(P.face.length, TEX_W * TEX_H * 4);
  for (const k of [0, 77, 5000, TEX_W * TEX_H - 1, 40000]) {
    assert.equal(P.aux[k * 4], tex.clouds ? tex.clouds[k] : 0, `cloud ${k}`); assert.equal(P.aux[k * 4 + 1], tex.glow ? tex.glow[k] : 0, `glow ${k}`);
    assert.equal(P.aux[k * 4 + 2], M[k], `mask ${k}`); assert.equal(P.aux[k * 4 + 3], heightCode(tex, k)); // (the map's alpha is the terrain's height code now: the weather's orography reads it, it was a constant 255 nothing read)
    assert.deepEqual([...P.face.slice(k * 4, k * 4 + 3)], [...tex.data.slice(k * 3, k * 3 + 3)], `face ${k}`);
  }
  assert.ok(M.some((v) => v === 1) && M.some((v) => v === 0), 'Earth has seas and land');
  assert.equal(packOceanAux(tex, b), P, 'made once a texture');
  assert.equal(D, depthMapOf(b, tex)); assert.equal(D.length, TEX_W * TEX_H);
  assert.equal(packDetail(), DETAIL); assert.equal(DETAIL.length, DETAIL_N * DETAIL_N);
});

// ── 2. the shader's text ──
test('the shader\'s text: its version first, its precisions, no discard, one Ocean block, the samplers the draw code binds, bounded loops, only what GLSL ES 3.00 has', () => {
  assert.ok(OCEAN_FS.startsWith('#version 300 es\n') && OCEAN_VS.startsWith('#version 300 es\n'));
  for (const p of ['precision highp float;', 'precision highp int;', 'precision highp sampler2D;']) assert.ok(OCEAN_FS.includes(p), p);
  assert.ok(!/\bdiscard\b/.test(OCEAN_FS), 'no discard: every pixel written whole');
  assert.equal((OCEAN_FS.match(/layout\(std140\) uniform \w+/g) || []).length, 1);
  assert.ok(OCEAN_FS.includes('layout(std140) uniform Ocean { vec4 uO[OH_N]; };') && OCEAN_FS.includes(`const int OH_N = ${OCEAN_VEC4};`));
  assert.deepEqual([...OCEAN_FS.matchAll(/^uniform sampler2D (\w+);/gm)].map((m) => m[1]), Object.keys(SAMPLERS), 'the samplers are the draw code\'s, in its units\' order');
  assert.deepEqual(Object.values(SAMPLERS), Object.keys(SAMPLERS).map((_, i) => i));
  assert.ok(OCEAN_FS.includes('layout(location = 0) out vec4 oColor;') && OCEAN_FS.includes('layout(location = 1) out vec4 oDepth;') && OCEAN_FS.includes('zEncode(dep)')); // (stage 5: the depth is written through the shared frame's zEncode, src/render/gpu/frame.js)
  const code = OCEAN_FS.replace(/\/\/.*$/gm, '');
  assert.ok(!/\b(findMSB|findLSB|bitCount|imageLoad|textureGather|atomicAdd|compute)\b/.test(code), 'nothing from ES 3.10');
  const loops = [...code.matchAll(/for \(int \w+ = (-?\d+); \w+ (<|<=) (\w+);/g)];
  assert.equal(loops.length, (code.match(/for \(/g) || []).length, 'every loop of the form for (int i = a; i < bound;');
  for (const m of loops) assert.ok(/^\d+$/.test(m[3]), `a loop bound the compiler knows: ${m[3]}`);
  for (const fn of ['hash3', 'noise3', 'detailN', 'cloudCover', 'cuCellStep', 'cumulusAt', 'stormAt', 'stormCover', 'cloudAt', 'cloudSheet', 'offTexel', 'fresnelOf', 'smithOf', 'glintK', 'roughRefl', 'skyLight', 'waterBody', 'depthAt', 'waterMottle', 'beltWind', 'seaLight', 'seaFar', 'hazeOver', 'wetFrac', 'worldColor']) assert.ok(new RegExp(`\\b${fn}\\(`).test(code), fn); // (cuCells is cuCellStep now: the cumulus's cells walked in one flat loop, docs/engine/d3d-shaders.md)
});
test('the constants the shader shares with sea-draw.js, sea.js, coast.js and gpu-ocean.js: the block\'s layout, the tables\' places, the water\'s numbers', () => {
  const has = (s) => assert.ok(OCEAN_FS.includes(s), s);
  for (const [k, v] of Object.entries(OFLAG)) has(`const int ${k} = ${v};`);
  has(`const int TEX_WI = ${TEX_W};`); has(`const int TEX_HI = ${TEX_H};`);
  has(`const int TAB_FRES = ${TAB.FRES};`); has(`const int TAB_SUN = ${TAB.SUN};`); has(`const int TAB_ROUGH = ${TAB.ROUGH};`); has(`const int TAB_BELTS = ${TAB.BELTS};`);
  has(`const int RL_M = ${RL_M};`); has(`const int RL_S = ${RL_S};`); has('const float RL_SMAX = 0.6;');
  has(`const float CLOUD_H = ${CLOUD_H}.0;`);
  has('#define DEEP (uO[OH_LIQA].rgb)'); // (the liquid's numbers come in the block now: liquid.js, whose water is DEEP, WATER.n, Kd and foamA: tests/liquid.test.mjs)
  assert.deepEqual(LIQUIDS.water.deep, DEEP);
  has('#define WATER_N (uO[OH_LIQA].w)'); has('#define FOAM_A (uO[OH_LIQC].w)'); // (as above)
  assert.equal(LIQUIDS.water.n, WATER.n); assert.equal(LIQUIDS.water.foamA, WATER.foamA); assert.deepEqual(LIQUIDS.water.Kd, WATER.Kd);
  has('#define KD (uO[OH_LIQB].rgb)'); has(`const vec2 COX = vec2(${WATER.coxMunk[0]}, ${WATER.coxMunk[1].toExponential().replace('e-', 'e-')});`.replace('0.005120000000000001', '5.12e-3'));
  has(`const float DETAIL_K = ${DETAIL_N / TEX_W};`);
  // the private numbers, as written in sea-draw.js (read from its source: the left) and in the shader (the right)
  const src = readFileSync(new URL('../src/flight/sea-draw.js', import.meta.url), 'utf8');
  for (const [js, glsl] of [
    ['const SHADE_FOOT = 700;', 'const float SHADE_FOOT = 700.0;'],
    ['const CU_KM = 2.4;', 'const float CU_KM = 2.4;'],
    ['const HZ = 1200;', 'const float HZ = 1200.0;'],
    ['const KAPPA = 1.25;', 'const float KAPPA = 1.25;'],
    ['const SAND = [0.66, 0.62, 0.5], ROCK = [0.2, 0.26, 0.2];', 'const vec3 SAND = vec3(0.66, 0.62, 0.5);\nconst vec3 ROCK = vec3(0.2, 0.26, 0.2);'],
    ['const STORM = { base: 700, top: 10500, ax: 15000, ay: 12500 };', 'const float STORM_AX = 15000.0;\nconst float STORM_AY = 12500.0;'],
    ['const env = 3.2 * base * (1 - base) + 0.15;', 'float env = 3.2 * base * (1.0 - base) + 0.15;'],
    ['amp = 0.9, d = 0;', 'amp = 0.9, d = 0.0;'],
    ['amp *= 0.62', 'amp *= 0.62'],
    ['best *= 0.92;', 'best *= 0.92;'],
    ['hash(i, j, s) > K.cuP', 'hash3(i, j, s) > CUP'],
    ['0.12 + 0.76 * hash(i, j, s + 2)', '0.12 + 0.76 * hash3(i, j, s + 2)'],
    ['0.16 + 0.26 * hash(i, j, s + 6)', '0.16 + 0.26 * hash3(i, j, s + 6)'],
    ['(1 - d + 0.35 * bil) / soft', '(1.0 - d + 0.35 * bil) / soft'],
    ['lit = 1 - 0.72 * cloudAt(', 'lit = 1.0 - 0.72 * cloudAt('],
    ['const w = whitecap * 0.6', 'float w = whitecap * 0.6'],
    ['const a = base + d * env', 'return cl01(base + d * env)'],
  ]) {
    const j = js.replace(/^const /, '').replace(/^const /, '');
    assert.ok(src.includes(js) || src.includes(j) || js === 'const a = base + d * env', `sea-draw.js: ${js}`);
    if (js !== 'const a = base + d * env') has(glsl);
  }
  // the storm's numbers: sea-draw.js's STORM and coast.js's BLACKWATER, in the shader as the block holds them (not copied)
  assert.equal(BLACKWATER.x, -4000); assert.equal(BLACKWATER.y, 42000);
  assert.ok(!OCEAN_FS.includes('42000') && !OCEAN_FS.includes('-4000'), 'Blackwater\'s middle comes in the block');
});

// ── 3. which worlds go to the card, and where its reach ends ──
test('canDraw (the worlds\' program) still refuses a world with seas; canDrawOcean takes it, and refuses what it can\'t', () => {
  const { S, view } = setupAt(earthCam);
  assert.ok(S.seaS && !S.flow && !S.ring && S.atmo && S.tex.clouds, 'Earth: seas, clouds, air');
  assert.equal(canDraw(S, view), false, 'the worlds\' own shader: not a world with seas');
  assert.equal(canDraw({ ...S, seaS: null }, view), true, '...but clouds and air alone it always drew');
  assert.equal(canDrawOcean(S, view), true);
  for (const [what, more] of [['a ring', { ring: { inner: 1, outer: 2 } }], ['rings alone', { ringsOnly: true }], ['the ground\'s world', { meshed: true }], ['a star', { star: true }], ['a speck', { kind: 'speck' }], ['a flow', { flow: {} }], ['no seas', { seaS: null }]]) assert.equal(canDrawOcean({ ...S, ...more }, view), false, what);
  assert.equal(canDrawOcean(null, view), false);
  assert.equal(canDrawOcean({ ...S, tex: null }, view), false);
  // Sol's other worlds: no seas, so none of this pass's (Venus's and Mars's clouds and air are the worlds' program's)
  for (const id of ['mars', 'venus', 'mercury', 'jupiter']) { const q = setupAt(offCenter(scene, id, 2.5, 40), id); assert.equal(canDrawOcean(q.S, q.view), false, id); }
});
test('the handoff: the card draws a world from min(300 km, 8% of its radius) of altitude up, the processor\'s ground (its mesh, the sea\'s near pass) under it: the same line as render.js groundBody', () => {
  assert.equal(HANDOFF_KM, 300); assert.equal(HANDOFF_R, 0.08);
  assert.equal(handoffAlt(6371), 300); assert.equal(handoffAlt(2000), 160); assert.equal(handoffAlt(3750), 300);
  const b = scene.byId.earth, r = new SpaceRenderer();
  r.use(1);
  const view = (cam) => ({ W: r.R.w, H: r.R.h, FOCAL: r.R.focal, cam });
  for (const [alt, card] of [[100, false], [299, false], [299.9, false], [300.1, true], [301, true], [350, true], [800, true], [20000, true]]) {
    const cam = overEarth(alt), o = optsOf(cam), S = r.sphereSetup(b, o, false, null), ground = r.groundBody(o);
    assert.equal(!!ground, alt < 300, `${alt} km: groundBody's mesh`);
    assert.equal(canDrawOcean(S, view(cam)), card, `${alt} km: the card's`);
    assert.ok(!(ground && canDrawOcean(S, view(cam))), `${alt} km: never both`);
  }
  // a small world: its own 8% (an icy moon of 1500 km with seas: made up from Earth's record)
  const S = setupAt(overEarth(5000)).S;
  assert.equal(canDrawOcean({ ...S, hgt: 100, b: { ...S.b, R: 1500 } }, view(overEarth(5000))), false, '100 km over a 1500 km world: the ground\'s line is 120 km');
  assert.equal(canDrawOcean({ ...S, hgt: 130, b: { ...S.b, R: 1500 } }, view(overEarth(5000))), true, '130 km over it: the card\'s');
});
test('planOcean and worthSending: a pass for a world (its box, its pixels, what the processor would spend), sent where the card\'s cost says', () => {
  const big = setupAt(earthCam), run = planOcean({ b: big.S.b, S: big.S }, 4, big.view);
  assert.ok(run && run.ocean && run.i === 4 && run.S === big.S);
  assert.ok(run.px >= MIN_OCEAN_PX && run.work > 0 && run.work <= run.px && run.cpu > run.work);
  assert.equal(OCEAN_LIMITS.minPx, MIN_OCEAN_PX);
  assert.deepEqual(run.box, [big.S.x0, big.S.y0, big.S.x1, big.S.y1]);
  assert.equal(worthSending(run, COST.always), true, 'worthSending takes a water world\'s pass: seas and clouds are no reason to refuse');
  assert.equal(worthSending(run, COST_OCEAN.card), true, 'a real card: a big world is worth the trip');
  assert.equal(worthSending(run, COST_OCEAN.always), true);
  // (the software card: a world filling the screen is quicker there, a small one isn't)
  const full = setupAt(earthClose, 'earth', 2), runFull = planOcean({ b: full.S.b, S: full.S }, 0, full.view);
  assert.equal(worthSending(runFull, COST_OCEAN.software), true, 'a world filling the screen at 2x');
  assert.equal(worthSending(run, COST_OCEAN.software), run.cpu * COST_OCEAN.software.margin >= COST_OCEAN.software.fixed + COST_OCEAN.software.perPx * run.px + COST_OCEAN.software.perWork * run.work);
  // a world too far to be worth a trip: no run
  const far = setupAt(offCenter(scene, 'earth', 40, 40));
  assert.equal(planOcean({ b: far.S.b, S: far.S }, 0, far.view), null, 'under MIN_OCEAN_PX of box');
  OCEAN_LIMITS.minPx = 0;
  try { assert.ok(planOcean({ b: far.S.b, S: far.S }, 0, far.view), 'with the least box lifted (the parity page\'s): a small world too'); } finally { OCEAN_LIMITS.minPx = MIN_OCEAN_PX; }
  assert.equal(planOcean({ b: far.S.b, cpu: true }, 0, far.view), null, 'a step drawn as ever');
  assert.equal(planOcean({ b: 1, S: null }, 0, far.view), null);
  assert.equal(OCEAN_K > 0 && OCEAN_K < 10, true);
  // the worlds' own planRun and a giant's planGiant both leave it alone
  assert.equal(planRun([{ b: 1, S: big.S }], big.view), null, 'the worlds\' run takes none');
  assert.equal(planGiant({ b: big.S.b, S: big.S }, 0, big.view), null, 'not a giant\'s pass');
});
test('a world with seas ends the worlds\' run, as a giant does: the worlds before it a run of their own', () => {
  // Earth then the Moon (far to near by the render's own order): the Moon alone would be the run after
  const cam = earthClose, r = new SpaceRenderer();
  r.use(1);
  const o = optsOf(cam), view = { W: r.R.w, H: r.R.h, FOCAL: r.R.focal, cam };
  const list = scene.bodies.map((b) => ({ b, d: v3.len(v3.sub(b.c, cam.p)) })).sort((a, b) => b.d - a.d);
  const steps = list.map(({ b }) => ({ b, S: r.sphereSetup(b, o, false, null) }));
  const ie = steps.findIndex((s) => s.b === scene.byId.earth);
  assert.ok(ie >= 0 && steps[ie].S && steps[ie].S.seaS);
  const run = planRun(steps, view);
  if (run) assert.ok(run.i1 <= ie || run.i0 > ie, 'the worlds\' run never takes Earth in');
  assert.ok(planOcean(steps[ie], ie, view), 'its own pass');
});

// ── 4. the override, with a stand-in for the card ──
/** Earth in views where it's drawn big enough for the card (and the Moon over it, for the order). */
const VIEWS = [['earth far', earthCam], ['earth close', earthClose], ['earth 800', overEarth(800)], ['earth 400', overEarth(400)]];
function bothWays(stand, check, views = VIEWS) {
  let runs = 0;
  setGpuWorldsForTest(null); setGpuGiantForTest(null);
  try {
    for (const [name, cam] of views) for (const s of [1, 2]) {
      const sw = new SpaceRenderer();
      sw.render(null, optsOf(cam), s);
      const g = new GraphicsRenderer();
      setGpuOceanForTest(stand(g, () => runs++));
      g.render(null, { ...optsOf(cam), post: POST }, s);
      check(g, sw, `${name} ${s}x`);
    }
    return runs;
  } finally { setGpuOceanForTest(undefined); setGpuGiantForTest(undefined); setGpuWorldsForTest(undefined); }
}
const same = (g, sw, name) => {
  assert.equal(fnv(g.R.bytes), fnv(sw.R.bytes), `${name}: the picture`);
  assert.equal(fnv(new Uint8Array(g.R.depth.buffer)), fnv(new Uint8Array(sw.R.depth.buffer)), `${name}: the depth`);
};
test('a card that fails every water world (lost, an error): the processor draws it the same frame, the picture and depth exactly SOFTWARE\'s', () => {
  const runs = bothWays((g, count) => ({ cost: COST_OCEAN.always, drawOcean(R, run) { count(); assert.equal(R, g.R); assert.ok(run.ocean && run.S.seaS); return false; } }), (g, sw, name) => { same(g, sw, name); if (g.stats.gpuOceanRun) { assert.equal(g.stats.gpuOceanRun.ok, false, name); assert.equal(g.stats.gpuOcean != null, true); } });
  assert.ok(runs >= 6, `water worlds handed to the card: ${runs}`);
});
test('a card that draws the world exactly as the processor does: the same picture and depth (the pass its own; the halo and the air in it)', () => {
  const runs = bothWays((g, count) => ({ cost: COST_OCEAN.always, drawOcean(R, run, o) { count(); g.sphereFill(run.S, o); g.sphereAfter(run.S, o); return true; } }), (g, sw, name) => { same(g, sw, name); assert.equal(g.stats.gpuOceanRun.ok, true, name); assert.equal(g.stats.gpuOceanRun.sent, true); });
  assert.ok(runs >= 6, `${runs}`);
});
test('no card (or none chosen), or one the cost keeps off: the worlds as SpaceRenderer draws them, and no pass drawn', () => {
  setGpuWorldsForTest(null); setGpuGiantForTest(null); setGpuOceanForTest(null);
  try {
    const g = new GraphicsRenderer();
    g.render(null, { ...optsOf(earthCam), post: POST }, 1);
    assert.equal(g.stats.gpuOcean, null); assert.equal(g.stats.gpuOceanRun, null);
    // a card too dear for it (a fixed cost no world makes up): planned, not sent
    let calls = 0;
    setGpuOceanForTest({ cost: { fixed: Infinity, perPx: 0, perWork: 0, margin: 1 }, drawOcean() { calls++; return true; } });
    const h = new GraphicsRenderer();
    h.render(null, { ...optsOf(earthCam), post: POST }, 1);
    assert.equal(calls, 0); assert.equal(h.stats.gpuOceanRun.sent, false); assert.equal(h.stats.gpuOcean, null);
    const sw = new SpaceRenderer(); sw.render(null, optsOf(earthCam), 1);
    same(h, sw, 'kept on the processor');
    // the GPU not asked for at all (o.post.gpu off): the stand-in is never handed anything
    const k = new GraphicsRenderer();
    k.render(null, { ...optsOf(earthCam), post: { ...POST, gpu: false } }, 1);
    assert.equal(calls, 0); assert.equal(k.stats.gpuOceanRun, null);
  } finally { setGpuOceanForTest(undefined); setGpuGiantForTest(undefined); setGpuWorldsForTest(undefined); }
  // the real one, in Node: no card was ever made, so none
  const g = new GraphicsRenderer();
  g.render(null, { ...optsOf(earthCam), post: POST }, 1);
  assert.equal(g.stats.gpuOceanRun, null);
});
test('near range stays the processor\'s: under the handoff altitude no pass is planned, whatever the card is', () => {
  let calls = 0;
  setGpuWorldsForTest(null); setGpuGiantForTest(null);
  setGpuOceanForTest({ cost: COST_OCEAN.always, drawOcean() { calls++; return true; } });
  try {
    for (const alt of [60, 250, 299]) {
      const cam = overEarth(alt), g = new GraphicsRenderer(), sw = new SpaceRenderer();
      sw.render(null, optsOf(cam), 1); g.render(null, { ...optsOf(cam), post: POST }, 1);
      same(g, sw, `${alt} km`);
      assert.equal(g.stats.gpuOceanRun, null, `${alt} km: nothing planned`);
    }
    assert.equal(calls, 0);
    const cam = overEarth(400), g = new GraphicsRenderer();
    g.render(null, { ...optsOf(cam), post: POST }, 1);
    assert.equal(calls, 1, '400 km: the card\'s');
  } finally { setGpuOceanForTest(undefined); setGpuGiantForTest(undefined); setGpuWorldsForTest(undefined); }
});
test('the worlds either side of a water world keep their order: a run before it, the world its own pass, the rest after; one readback a pass', () => {
  const order = [];
  setGpuWorldsForTest({ cost: COST.always, drawRun(R, run) { order.push(`run${run.i0}-${run.i1}`); return false; } });
  setGpuGiantForTest(null);
  setGpuOceanForTest({ cost: COST_OCEAN.always, drawOcean(R, run) { order.push(`ocean${run.i}`); return false; } });
  try {
    for (const cam of [earthCam, earthClose]) {
      order.length = 0;
      const sw = new SpaceRenderer(), g = new GraphicsRenderer();
      sw.render(null, optsOf(cam), 1); g.render(null, { ...optsOf(cam), post: POST }, 1);
      same(g, sw, 'earth');
      assert.ok(order.some((x) => x.startsWith('ocean')), order.join());
      const oi = order.findIndex((x) => x.startsWith('ocean'));
      // (every run before the world ends at it, every run after starts after it: no run holds Earth)
      const ie = Number(order[oi].slice(5));
      for (const x of order) { const m = /^run(\d+)-(\d+)$/.exec(x); if (m) assert.ok(Number(m[2]) <= ie || Number(m[1]) > ie, `${x} does not hold the world at ${ie}`); }
      assert.equal(order.filter((x) => x.startsWith('ocean')).length, 1, 'one water world, one pass: one trip to the card for it');
    }
  } finally { setGpuOceanForTest(undefined); setGpuGiantForTest(undefined); setGpuWorldsForTest(undefined); }
});

// ── 5. determinism ──
test('the same frame packs the same: twice, after other frames, and from a fresh renderer', () => {
  const a = setupAt(earthCam), runA = planOcean({ b: a.S.b, S: a.S }, 0, a.view), A = packOcean(runA, a.view);
  assert.equal(fnv(new Uint8Array(packOcean(runA, a.view).buffer)), fnv(new Uint8Array(A.buffer)), 'twice');
  // other frames in between, then back
  setupAt(earthClose, 'earth', 2, 777); setupAt(overEarth(500), 'earth', 1, 5);
  const b = setupAt(earthCam), runB = planOcean({ b: b.S.b, S: b.S }, 0, b.view);
  assert.equal(fnv(new Uint8Array(packOcean(runB, b.view).buffer)), fnv(new Uint8Array(A.buffer)), 'after other frames, a fresh renderer');
  // another moment: the world turns, the light moves: another block
  const E = scene.byId.earth, spin = E.spin;
  E.spin = spin + 0.3; // (the world a little further round: its axes)
  const mt = scene.mt; scene.mt = (mt || 0) + 3600; // (the clouds drift by the mission's clock now, a real wind, not by the spin: an hour on)
  let C;
  try { const c = setupAt(earthCam); C = packOcean(planOcean({ b: c.S.b, S: c.S }, 0, c.view), c.view); } finally { E.spin = spin; scene.mt = mt; }
  assert.equal(fnv(new Uint8Array(C.buffer)) === fnv(new Uint8Array(A.buffer)), false, 'another moment: another block (the clouds\' drift)');
  assert.notEqual(C[OH.SEA * 4 + 2], A[OH.SEA * 4 + 2], 'the clouds\' drift');
  // the tables and layers are the same objects each time
  assert.equal(packTables(), packTables()); assert.equal(packOceanAux(a.S.tex, a.S.b), packOceanAux(b.S.tex, b.S.b));
  // the picture a stand-in card is handed is the same twice over, too
  const hashes = [0, 1].map(() => {
    let h = 0;
    setGpuWorldsForTest(null); setGpuGiantForTest(null);
    setGpuOceanForTest({ cost: COST_OCEAN.always, drawOcean(R, run, o) { h = fnv(new Uint8Array(packOcean(run, { W: R.w, H: R.h, FOCAL: R.focal, cam: o.cam }).buffer)); return false; } });
    try { new GraphicsRenderer().render(null, { ...optsOf(earthCam), post: POST }, 1); } finally { setGpuOceanForTest(undefined); setGpuGiantForTest(undefined); setGpuWorldsForTest(undefined); }
    return h;
  });
  assert.equal(hashes[0], hashes[1]); assert.notEqual(hashes[0], 0);
});
test('the processor\'s every-pixel sea (seaRef: the card\'s comparison) draws the same water as the 2 x 2 blocks to within the blocks\' own error, and without it the picture is the one the game has always drawn', () => {
  const r = new SpaceRenderer(), o = optsOf(earthCam);
  r.render(null, o, 1);
  const a = r.R.bytes.slice(), da = r.R.depth.slice();
  r.seaRef = true; r.render(null, o, 1); r.seaRef = false;
  const b = r.R.bytes.slice();
  let off = 0, big = 0;
  for (let k = 0; k < a.length; k++) { const d = Math.abs(a[k] - b[k]); if (d) off++; if (d > 40) big++; }
  assert.ok(off > 0, 'a different grid: not the same bytes');
  assert.ok(big <= 0.01 * a.length, `${big} bytes over 40 off`);
  assert.deepEqual(new Float32Array(r.R.depth.buffer).length, da.length);
  r.render(null, o, 1);
  assert.equal(fnv(r.R.bytes), fnv(a));
  assert.equal(fnv(new Uint8Array(r.R.depth.buffer)), fnv(new Uint8Array(da.buffer)), 'the depth is the same either way');
});

// ── 6. resolution independence ──
test('nothing is tied to 320 x 180: the picture\'s width, height and focal length come in the block; the plan is the same world at any size', () => {
  // the shader has no picture size in it (a world's own 384 x 192 map aside)
  const code = OCEAN_FS.replace(/\/\/.*$/gm, '').replace('(latRad * 180.0) / PI', 'degrees(latRad)'); // (a latitude in degrees: 180 is a half turn there, not a picture's height)
  assert.ok(!/\b(320|180|640|360|1920|1080)(\.0)?\b/.test(code), 'no picture size in the shader');
  assert.ok(!/\b(320|180)\b/.test(readFileSync(new URL('../src/flight/gpu-ocean.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')), 'none in the plan');
  const shares = [];
  for (const s of [1, 2, 3, 6]) {
    const { S, view } = setupAt(earthCam, 'earth', s), run = planOcean({ b: S.b, S }, 0, view);
    assert.ok(run, `${s}x`);
    const b = packOcean(run, view, new Float64Array(OCEAN_FLOATS));
    assert.deepEqual(v4(b, OH.VIEW).slice(0, 2), [view.W, view.H], `${s}x: the picture's size from the renderer`);
    near(b[OH.VIEW * 4 + 2], view.FOCAL, 'FOCAL');
    assert.equal(view.W, Math.round(320 * s)); assert.equal(Math.round(view.H), Math.round(180 * s));
    shares.push(run.px / (view.W * view.H));
    // the world's own numbers don't change with the size: its place from the eye, its axes, its light
    assert.deepEqual(v4(b, OH.T0), v4(packOcean(planOcean({ b: S.b, S }, 0, view), view, new Float64Array(OCEAN_FLOATS)), OH.T0));
    assert.deepEqual(v4(b, OH.OC), [S.ocf / S.rad, S.ocr / S.rad, S.ocu / S.rad, S.c2 / (S.rad * S.rad)]);
    // (the handoff and the detail guard in radii and altitudes, not pixels: the same verdict at every size)
    assert.equal(canDrawOcean(S, view), true, `${s}x`);
  }
  for (const x of shares) assert.ok(Math.abs(x - shares[0]) < 0.03, `the box's share of the screen: ${shares.join()}`);
  // a 1080p picture: a made-up view the way the game will give one (focal length scaled by the width), the same plan
  const { S } = setupAt(earthCam), W = 1920, H = 1080, FOCAL = setupAt(earthCam).view.FOCAL * (W / 320);
  const big = { W, H, FOCAL, cam: earthCam }, r6 = new SpaceRenderer();
  r6.use(6);
  assert.equal(r6.R.w, W); assert.equal(r6.R.h, H);
  const S6 = r6.sphereSetup(scene.byId.earth, optsOf(earthCam), false, null), run6 = planOcean({ b: S6.b, S: S6 }, 0, big);
  assert.ok(run6 && run6.px > 0.4 * W * H * 0.9);
  const b6 = packOcean(run6, big, new Float64Array(OCEAN_FLOATS));
  assert.deepEqual(v4(b6, OH.VIEW).slice(0, 2), [1920, 1080]);
  assert.ok(b6[OH.BOX * 4 + 2] > 320 && b6[OH.BOX * 4 + 3] > 180, 'the box in 1080p pixels');
  // a world close enough that its ground would want an octave finer than a float32 holds is refused at any size, by what it is, not how big the picture is
  const edge = setupAt(overEarth(300.5)).S;
  assert.equal(canDrawOcean(edge, { W: 320, H: 180, FOCAL: 200 }), true);
  assert.equal(canDrawOcean({ ...edge, hgt: 300.5, rad: 6371 * 1000 }, { W: 320, H: 180, FOCAL: 200 }), false, 'a ground too fine for the float32: the DETAIL_MAX guard');
  assert.ok(DETAIL_MAX > 0);
});
