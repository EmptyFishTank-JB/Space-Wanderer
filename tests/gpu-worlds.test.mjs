// The worlds on the graphics card (RENDERER: GPU), as far as Node can see them: which stretch of the worlds a run takes
// (src/flight/gpu-worlds.js planRun, canDraw), what the shader is handed (packRun) and what it's made of (the hit, the
// hash and the noise, mirrored in JS; the shader's own text), the star's depth for the glare (starIz), and the worlds'
// override (render-post.js) with a stand-in for the card: one that fails gives the processor's picture exactly, one
// that draws its run with the processor's own drawers gives it too, in the same order. The card itself is tried in a
// browser (tools/gpu-parity.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { solScene, views, above, offCenter } from '../tools/render-hash.mjs';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { MAX_E, ENTRY, MIN_PX, RUN_FLOATS, KIND, FLAG, COST, canDraw, planRun, packRun, starIz, discWork, worthSending } from '../src/flight/gpu-worlds.js';
import { WORLDS_FS, WORLDS_VS, hashBits, hashTwin, noise3oTwin } from '../src/flight/gpu-worlds-glsl.js';
import { SAMPLERS, setGpuWorldsForTest } from '../src/flight/gpu-worlds-draw.js';
import { hash, noise3 } from '../src/render/gfx.js';

const { scene, sky } = solScene();
const VIEWS = Object.fromEntries(views(scene).map((v) => [v.name, v]));
const optsOf = (cam, t = 12.5) => ({ scene, sky, cam, t, orbits: false });
const fnv = (u8) => { let h = 2166136261; for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 16777619); return h >>> 0; };
/** A world's setup as render() would make it at a render scale, and the view it's for. */
function setupAt(cam, id, s, t = 12.5) {
  const r = new SpaceRenderer();
  r.use(s);
  const view = { W: r.R.w, H: r.R.h, FOCAL: r.R.focal, cam };
  return { r, view, S: r.sphereSetup(scene.byId[id], optsOf(cam, t), false, null), o: optsOf(cam, t) };
}

// ── 1. planRun ──
const V = { W: 320, H: 180, FOCAL: 220.76 };
const disc = (id, box, more = {}) => ({ kind: 'disc', b: { id, b: { color: '#ffd080' } }, star: false, detail: true, meshed: false, ringsOnly: false, ring: null, flow: null, rad: 1000, hgt: 1e6, x0: box[0], y0: box[1], x1: box[2], y1: box[3], cz: 1e6, centered: true, prad: 20, sx: (box[0] + box[2]) / 2, sy: (box[1] + box[3]) / 2, ...more });
const starDisc = (box, more) => disc('star', box, { star: true, detail: false, prad: 30, ...more });
const speck = (id, x, y, star = false) => ({ kind: 'speck', b: { id, b: { color: '#ffffff' } }, x, y, iz: 1e-9, star, c: [200, 190, 180], a: 0.5, sx: x + 0.5, sy: y + 0.5, pr: 0.4 });
const BIG = [40, 20, 200, 160];

test('planRun: the stretch before the run, the run, the rest; what rides along, what ends it', () => {
  const steps = [{ b: 1, cpu: true }, { b: 2, S: speck('s', 10, 10, true) }, { b: 3, S: disc('a', BIG) }, { b: 4, S: null }, { b: 5, S: speck('p', 50, 50) }, { b: 6, S: disc('b', [100, 60, 300, 170]) }, { b: 7, cpu: true }, { b: 8, S: disc('c', BIG) }];
  const run = planRun(steps, V);
  assert.equal(run.i0, 2, 'the first disc it can draw');
  assert.equal(run.i1, 6, 'up to the world drawn as ever');
  assert.deepEqual(run.entries.map((e) => [e.kind, e.S.b.id]), [[KIND.DISC_PLANET, 'a'], [KIND.SPECK, 'p'], [KIND.DISC_PLANET, 'b']], 'a speck within it, a world with nothing to draw riding along');
  assert.deepEqual(run.box, [40, 20, 300, 170], 'its box all of theirs');
  assert.equal(run.steps, steps);
  // each of these ends it, at that step
  for (const [what, S] of [['a world drawn as ever', null], ['a star too small for a disc', speck('st', 5, 5, true)], ['a giant', disc('j', BIG, { flow: new Float32Array(4), detail: false })], ['a ringed world', disc('r', BIG, { ring: { inner: 1.2, outer: 2 } })], ['the ground\'s world', disc('g', BIG, { meshed: true })], ['rings alone', disc('ro', BIG, { ringsOnly: true })]]) {
    const st = [{ b: 1, S: disc('a', BIG) }, S ? { b: 2, S } : { b: 2, cpu: true }, { b: 3, S: disc('c', BIG) }];
    const r = planRun(st, V);
    assert.deepEqual([r.i0, r.i1, r.entries.length], [0, 1, 1], what);
  }
  assert.equal(planRun([{ b: 1, cpu: true }, { b: 2, S: speck('p', 3, 3) }, { b: 3, S: null }], V), null, 'nothing it can draw: no run');
});

test('planRun: at most 16 entries (a star and its corona two); a box under 4096 px is no run', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ b: i, S: disc(`w${i}`, BIG) }));
  const r = planRun(many, V);
  assert.equal(MAX_E, 16);
  assert.deepEqual([r.i0, r.i1, r.entries.length], [0, 16, 16], '17 stop at 16');
  const st = [...many.slice(0, 15), { b: 'star', S: starDisc(BIG) }, ...many.slice(15)];
  const r2 = planRun(st, V);
  assert.deepEqual([r2.i1, r2.entries.length], [15, 15], "a star whose corona won't fit waits for the processor");
  // the box: 63×64 is 4032 px, under; 64×64 is 4096
  assert.equal(MIN_PX, 4096);
  assert.equal(planRun([{ b: 1, S: disc('a', [0, 0, 62, 63]) }], V), null);
  assert.deepEqual(planRun([{ b: 1, S: disc('a', [0, 0, 63, 63]) }], V).box, [0, 0, 63, 63]);
  // a box partly off the screen is cut to it
  assert.deepEqual(planRun([{ b: 1, S: disc('a', [0, 0, 400, 100]) }], V).box, [0, 0, 319, 100]);
});

test("planRun: a star's corona (render.js sphereAfter's cloud) after its disc, and the star kept for the glare", () => {
  const S = starDisc(BIG, { prad: 30, sx: 120.4, sy: 90.6 });
  const r = planRun([{ b: 1, S }, { b: 2, S: disc('p', BIG) }], V);
  assert.deepEqual(r.entries.map((e) => e.kind), [KIND.DISC_STAR, KIND.GLOW, KIND.DISC_PLANET]);
  const g = r.entries[1];
  assert.deepEqual([g.x, g.y, g.rad, g.a, g.solidK], [120.4, 90.6, Math.min(400, 30 * 2.4 + 10), 0.55, 0]);
  assert.deepEqual(g.c, [255, 208, 128]);
  assert.deepEqual(g.box, [38, 8, 203, 173], "cloud()'s box: 82 px round its middle");
  assert.deepEqual(r.stars, [S]);
  // close up (its radius on screen Infinity): the picture's width
  assert.equal(planRun([{ b: 1, S: starDisc([0, 0, 319, 179], { prad: Infinity }) }], V).entries[1].rad, Math.min(400, 320 * 2.4 + 10));
  // none behind the eye's plane, nor where its middle isn't ahead
  for (const more of [{ cz: -5 }, { centered: false }]) {
    const q = planRun([{ b: 1, S: starDisc(BIG, more) }], V);
    assert.deepEqual([q.entries.length, q.stars.length], [1, 0], JSON.stringify(more));
  }
});

// ── the route: a run sent to the card only where it's worth the trip ──
/** The run render-post.js would plan for a view at a scale (its view), and the pixels its worlds really covered. */
function runAt(cam, s) {
  const g = new GraphicsRenderer();
  let got = null;
  setGpuWorldsForTest({ cost: COST.always, drawRun(R, run, o) { const before = R.depth.slice(); g.drawSteps(run.steps, run.i0, run.i1, o, null, null); let hit = 0; for (let k = 0; k < R.depth.length; k++) if (R.depth[k] !== before[k]) hit++; got = { run, hit, view: { W: R.w, H: R.h, FOCAL: R.focal } }; return true; } });
  try { g.render(null, { ...optsOf(cam), post: POST }, s); } finally { setGpuWorldsForTest(undefined); }
  return got;
}
test("discWork: a world's pixels as the processor covers them (a grid of rays), dearer with its detail; planRun's work and cpu", () => {
  for (const [name, cam, s] of [['Venus from 13,600 km', above(scene, 'venus', 13600), 1], ['Venus from 13,600 km', above(scene, 'venus', 13600), 2], ['marsOffCenter', VIEWS.marsOffCenter.cam, 2], ['venusFar', VIEWS.venusFar.cam, 1], ['Mercury at 250 km', above(scene, 'mercury', 250), 1]]) { // (a world with seas, Earth, is the processor's: canDraw)
    const { run, hit, view } = runAt(cam, s), S = run.entries[0].S;
    assert.equal(run.entries.length, 1, `${name} ${s}x: one world`);
    const covered = discWork({ ...S, detail: false }, view);
    assert.ok(Math.abs(covered / hit - 1) < 0.1, `${name} ${s}x: ${Math.round(covered)} estimated against ${hit} covered`);
    assert.ok(run.work >= covered && run.work === discWork(S, view), `${name} ${s}x: its work, its detail's too`);
    assert.ok(run.cpu > run.work && run.cpu <= run.work + 0.05 * run.px, `${name} ${s}x: cpu ${Math.round(run.cpu)}, and a little a pixel of its box`);
    if (name === 'Mercury at 250 km') assert.ok(run.work > covered * 1.6, `${name}: its detail's octaves (${Math.round(run.work)} against ${Math.round(covered)})`);
  }
  // a star's pixels dearer than a world's (its granules); nothing where no ray of its box meets it
  const sun = setupAt(VIEWS.starMercury.cam, 'star', 3);
  assert.equal(sun.S.kind, 'disc');
  const own = discWork(sun.S, sun.view), plain = discWork({ ...sun.S, star: false, detail: false }, sun.view);
  assert.ok(plain > 0 && Math.abs(own / plain - 1.7) < 1e-9, `the star's ${own} against ${plain} for a plain world`);
  assert.equal(discWork({ ...sun.S, ocf: -sun.S.ocf }, sun.view), 0, 'behind the eye: nothing covered');
});

test('worthSending: on a software card a world small at 1x stays the processor\'s; at 2x it goes; a real card takes either; always is always', () => {
  const far1 = runAt(above(scene, 'venus', 13600), 1).run, far2 = runAt(above(scene, 'venus', 13600), 2).run, near1 = runAt(above(scene, 'mercury', 250), 1).run;
  assert.equal(worthSending(far1, COST.software), false, 'Venus from 13,600 km at 1x: about as quick on SwiftShader, kept');
  assert.equal(worthSending(far2, COST.software), true, 'at 2x: sent');
  assert.equal(worthSending(near1, COST.software), true, 'Mercury filling the screen at 1x: sent');
  for (const r of [far1, far2, near1]) { assert.equal(worthSending(r, COST.card), true); assert.equal(worthSending(r, COST.always), true); assert.equal(worthSending(r), true); }
  // a run of a few thousand pixels: never worth a software card's trip
  const small = { px: MIN_PX, work: MIN_PX * 0.7, cpu: MIN_PX * 0.75 };
  assert.equal(worthSending(small, COST.software), false);
  assert.equal(worthSending(small, COST.always), true);
});

test('a run not worth the trip is drawn by the processor, as SOFTWARE draws it, and said so', () => {
  let calls = 0;
  setGpuWorldsForTest({ cost: { fixed: Infinity, perPx: 0, perWork: 0, margin: 1 }, drawRun() { calls++; return true; } });
  try {
    for (const v of [VIEWS.venusFar, VIEWS.marsPhobos]) { // (Earth, a world with seas, the processor's: canDraw)
      const sw = new SpaceRenderer(), g = new GraphicsRenderer();
      sw.render(null, optsOf(v.cam), 2);
      g.render(null, { ...optsOf(v.cam), post: POST }, 2);
      assert.equal(fnv(g.R.bytes), fnv(sw.R.bytes), v.name);
      assert.equal(fnv(new Uint8Array(g.R.depth.buffer)), fnv(new Uint8Array(sw.R.depth.buffer)), v.name);
      assert.deepEqual(g.starAt, sw.starAt);
      assert.equal(g.stats.gpuWorlds, null);
      assert.ok(g.stats.gpuRun && g.stats.gpuRun.sent === false && g.stats.gpuRun.ok === false && g.stats.gpuRun.n >= 1, JSON.stringify(g.stats.gpuRun));
    }
  } finally { setGpuWorldsForTest(undefined); }
  assert.equal(calls, 0, 'the card never handed it');
});

// ── 2. canDraw ──
test('canDraw on Sol: Earth, Mars and the star at 2x; not Jupiter, Saturn or a world too near for its detail', () => {
  const can = (cam, id, s = 2) => { const { S, view } = setupAt(cam, id, s); return canDraw(S, view); };
  assert.equal(can(VIEWS.earthFar.cam, 'earth'), false, 'a world with seas: its water and clouds the processor\'s (sea-draw.js seaFar)');
  assert.equal(can(VIEWS.marsPhobos.cam, 'mars'), true);
  assert.equal(can(VIEWS.marsPhobos.cam, 'star'), true, 'the star, a disc from Mars at 2x');
  assert.equal(setupAt(VIEWS.marsPhobos.cam, 'star', 1).S.kind, 'speck', '(a speck at 1x: the processor\'s)');
  assert.equal(can(VIEWS.jupiter.cam, 'jupiter'), false, 'a giant');
  assert.equal(can(VIEWS.saturnTitan.cam, 'saturn'), false, 'a ringed giant');
  assert.equal(can(above(scene, 'mercury', 250), 'mercury', 3), true, 'Mercury at 250 km, even at 3x');
  // a world without relief (never a mesh) 5 km over: its detail would want octaves finer than the card's float32 holds
  const { S, view } = setupAt(above(scene, 'mercury', 5), 'mercury', 1);
  assert.equal(S.kind, 'disc');
  assert.equal(canDraw(S, view), false);
  assert.equal(canDraw(null, view), false);
});

// ── 3. packRun ──
/** A camera's axes made square again (the views looking straight down make theirs from an up along the view: f·r 6e-6). */
function squared(c) {
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  const f = norm(c.f), r = norm(c.r.map((v, i) => v - f[i] * dot(f, c.r))), u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { p: c.p, f, r, u };
}
test('packRun: its size, each disc in its own radius and the eye\'s axes, the clouds\' turn and the time split', () => {
  assert.equal(RUN_FLOATS, (1 + 16 * 12) * 4);
  for (const [cam, id, s, t] of [[squared(VIEWS.earthFar.cam), 'earth', 1, 12.5], [offCenter(scene, 'earth', 1.6, 50), 'earth', 2, 98765.4321], [VIEWS.marsPhobos.cam, 'star', 2, 123456.789], [squared(above(scene, 'mercury', 250)), 'mercury', 3, 7]]) {
    const { S, view } = setupAt(cam, id, s, t);
    const run = { entries: [{ kind: S.star ? KIND.DISC_STAR : KIND.DISC_PLANET, S, box: [S.x0, S.y0, S.x1, S.y1] }] };
    assert.equal(packRun(run, view).length, RUN_FLOATS);
    const P = packRun(run, view, [5], new Float64Array(RUN_FLOATS)), e = (j, c) => P[4 + j * 4 + c];
    assert.deepEqual([...P.subarray(0, 4)], [view.W, view.H, view.FOCAL, 1]);
    assert.deepEqual([e(0, 0), e(0, 2), e(0, 3)], [S.star ? KIND.DISC_STAR : KIND.DISC_PLANET, 5, S.seedD]);
    assert.deepEqual([e(1, 0), e(1, 1), e(1, 2), e(1, 3)], [S.x0, S.y0, S.x1, S.y1]);
    const oc2 = e(2, 0) ** 2 + e(2, 1) ** 2 + e(2, 2) ** 2;
    assert.ok(Math.abs(oc2 - (1 + e(2, 3))) < 1e-9 * oc2, `${id}: |oc|² = 1 + c2/R² (${oc2})`);
    const T = [3, 4, 5].map((j) => [e(j, 0), e(j, 1), e(j, 2)]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) assert.ok(Math.abs(dot(T[i], T[j]) - (i === j ? 1 : 0)) < 1e-6, `${id}: its axes orthonormal in the eye's (${i}, ${j})`);
    assert.equal(e(7, 0), S.rad);
    assert.ok(e(7, 1) >= 0 && e(7, 1) < 384, `the clouds' turn ${e(7, 1)}`);
    assert.equal(e(7, 2), S.prad === Infinity ? 1e9 : S.prad);
    const ttI = S.star ? e(8, 3) : Math.floor(S.tt);
    assert.ok(Number.isInteger(ttI) && e(7, 3) >= 0 && e(7, 3) < 1, `the time: ${ttI} + ${e(7, 3)}`);
    assert.ok(Math.abs(ttI + e(7, 3) - t * 0.04) < 1e-9);
    if (!S.star) {
      assert.equal(e(0, 1) & FLAG.DETAIL, FLAG.DETAIL);
      assert.deepEqual([e(8, 0), e(8, 1), e(8, 2), e(8, 3)], [...S.CC, S.atmo]);
      assert.ok(Math.abs(e(9, 3) - S.aD / S.rad) < 1e-12);
    }
  }
  // Earth's: clouds, air and its halo (it's not the air you're in), and a limb's color
  const { S } = setupAt(VIEWS.earthFar.cam, 'earth', 1), f = packRun({ entries: [{ kind: KIND.DISC_PLANET, S, box: [0, 0, 1, 1] }] }, { W: 320, H: 180, FOCAL: 220.76, cam: VIEWS.earthFar.cam })[5];
  assert.equal(f & (FLAG.CLOUDS | FLAG.ATMO | FLAG.HALO | FLAG.DETAIL), FLAG.CLOUDS | FLAG.ATMO | FLAG.HALO | FLAG.DETAIL);
  // a corona and a speck
  const g = packRun({ entries: [{ kind: KIND.GLOW, S: null, x: 10.5, y: 20.25, rad: 30, c: [1, 2, 3], a: 0.55, solidK: 0, box: [0, 0, 40, 50] }, { kind: KIND.SPECK, S: speck('p', 7, 8), box: [7, 8, 7, 8] }] }, V, [], new Float64Array(RUN_FLOATS));
  assert.deepEqual([...g.subarray(4, 4 + 16)], [KIND.GLOW, 0, 0, 0, 0, 0, 40, 50, 10.5, 20.25, 30, 0.55, 1, 2, 3, 0]);
  const k = 4 + ENTRY * 4;
  assert.deepEqual([...g.subarray(k, k + 16)], [KIND.SPECK, 0, 0, 0, 7, 8, 7, 8, 7, 8, 1e-9, 0.5, 200, 190, 180, 0]);
});

test("the shader's numbers are gpu-worlds.js's: entries, their size, the kinds and the flags", () => {
  const consts = Object.fromEntries([...WORLDS_FS.matchAll(/const int (\w+) = (\d+);/g)].map((m) => [m[1], +m[2]]));
  assert.equal(consts.MAX_E, MAX_E);
  assert.equal(consts.ENTRY, ENTRY);
  for (const [k, v] of Object.entries(KIND)) assert.equal(consts[k], v, k);
  for (const [k, v] of Object.entries(FLAG)) assert.equal(consts[k], v, k);
  assert.equal(consts.TEX_WI, 384); assert.equal(consts.TEX_HI, 192);
});

// ── 4. the hit ──
const f32 = Math.fround;
/** The shader's hit, float32 at every step (Math.fround), over a disc's box: 1 where its ray meets the ball in front. */
function hits32(P, view, box) {
  const { W, H } = view, F = f32(P[2]), e = (j, c) => f32(P[4 + j * 4 + c]);
  const oc = [e(2, 0), e(2, 1), e(2, 2)], c2 = e(2, 3), R = e(7, 0), out = new Map();
  for (let y = box[1]; y <= box[3]; y++) for (let x = box[0]; x <= box[2]; x++) {
    const dx = f32(f32(f32(x + 0.5) - f32(W / 2)) / F), dy = f32(-f32(f32(f32(y + 0.5) - f32(H / 2)) / F));
    const d = [1, dx, dy], a = f32(f32(1 + f32(dx * dx)) + f32(dy * dy));
    const bq = f32(f32(f32(oc[0] * d[0]) + f32(oc[1] * d[1])) + f32(oc[2] * d[2]));
    const cx = [f32(f32(oc[1] * d[2]) - f32(oc[2] * d[1])), f32(f32(oc[2] * d[0]) - f32(oc[0] * d[2])), f32(f32(oc[0] * d[1]) - f32(oc[1] * d[0]))];
    const disc = f32(a - f32(f32(f32(cx[0] * cx[0]) + f32(cx[1] * cx[1])) + f32(cx[2] * cx[2])));
    let hit = 0;
    if (disc >= 0) { const t = f32(c2 / f32(f32(-bq) + f32(Math.sqrt(disc)))); if (t > 0 && f32(1 / f32(f32(t * R) * 1000)) > 0) hit = 1; }
    out.set(y * W + x, hit);
  }
  return out;
}
test("the shader's hit (float32, the cross form, the near root's steady form) covers what sphereFill does: not a pixel different", () => {
  const shots = [['Venus far', VIEWS.venusFar.cam, 'venus'], ['Venus close, off center', offCenter(scene, 'venus', 1.6, 50), 'venus'], ['Mars from Phobos', VIEWS.marsPhobos.cam, 'mars'], ['Mars off center', VIEWS.marsOffCenter.cam, 'mars'], ['Mercury at 250 km', above(scene, 'mercury', 250), 'mercury']]; // (Earth's seas: the processor's)
  let px = 0;
  for (const [name, cam, id] of shots) for (const s of [1, 2]) {
    const { r, S, view, o } = setupAt(cam, id, s);
    assert.ok(canDraw(S, view), `${name} ${s}x: the card's`);
    r.R.depth.fill(0);
    r.sphereFill(S, o);
    const P = packRun({ entries: [{ kind: KIND.DISC_PLANET, S, box: [S.x0, S.y0, S.x1, S.y1] }] }, view);
    let diff = 0, cover = 0;
    for (const [k, h] of hits32(P, view, [S.x0, S.y0, S.x1, S.y1])) { const c = r.R.depth[k] > 0 ? 1 : 0; cover += c; if (c !== h) diff++; }
    assert.equal(diff, 0, `${name} ${s}x: ${diff} pixels covered one way and not the other`);
    assert.ok(cover > 500, `${name} ${s}x: ${cover} covered`);
    px += cover;
  }
  assert.ok(px > 200000);
});

// ── 5. the hash and the noise ──
test("the shader's hash is gfx.js's bit for bit (negatives too), and its noise with the lattice moved is noise3 moved", () => {
  for (let i = 0; i < 20000; i++) {
    const x = (((i * 2654435761) | 0) % 200001), y = ((i * 7919) % 100003) - 50000, s = (i % 1979) - 900;
    assert.equal(hashBits(x, y, s) / 4294967296, hash(x, y, s), `hash(${x}, ${y}, ${s})`);
    assert.ok(Math.abs(hashTwin(x, y, s) - hash(x, y, s)) <= 2 ** -24);
  }
  for (let i = 0; i < 3000; i++) {
    const p = [hash(i, 1, 7) * 200 - 100, hash(i, 2, 7) * 200 - 100, hash(i, 3, 7) * 200 - 100];
    const lat = [Math.floor(hash(i, 4, 7) * 2e5) - 1e5, Math.floor(hash(i, 5, 7) * 2e5) - 1e5, Math.floor(hash(i, 6, 7) * 2e4) - 1e4], s = i % 30;
    const a = noise3oTwin(p, lat, s), b = noise3(p[0] + lat[0], p[1] + lat[1], p[2] + lat[2], s);
    assert.ok(Math.abs(a - b) < 1e-6, `noise3o ${p} + ${lat}: ${a} against ${b}`);
  }
  // and the star's time, split as packRun splits it: the same granules as the processor's
  for (const t of [0, 12.5, 98765.4321, 3.6e6]) {
    const tt = t * 0.04, ttI = Math.floor(tt), ttF = tt - ttI, bx = 0.3, by = -0.7, bz = 0.2, F = 16;
    assert.ok(Math.abs(noise3oTwin([bx * F + ttF, by * F, bz * F], [ttI, 0, 0], 9) - noise3(bx * F + tt, by * F, bz * F, 9)) < 1e-6, `t ${t}`);
    assert.ok(Math.abs(noise3oTwin([bx * F * 0.23 - ttF, by * F * 0.23, bz * F * 0.23], [-ttI, 0, 0], 12) - noise3(bx * F * 0.23 - tt, by * F * 0.23, bz * F * 0.23, 12)) < 1e-6);
  }
});

// ── 6. starIz ──
test("starIz: the depth sphereFill writes at the star's middle pixel, to a float32's rounding", () => {
  let n = 0;
  for (const [cam, s] of [[VIEWS.marsPhobos.cam, 2], [VIEWS.starMercury.cam, 1], [VIEWS.starMercury.cam, 2], [VIEWS.starMercury.cam, 3]]) {
    const { r, S, view, o } = setupAt(cam, 'star', s);
    assert.equal(S.kind, 'disc');
    r.R.depth.fill(0);
    r.sphereFill(S, o);
    const k = Math.floor(S.sy) * view.W + Math.floor(S.sx), iz = starIz(S, view);
    assert.ok(iz > 0);
    assert.equal(Math.fround(iz), r.R.depth[k], `${s}x`);
    n++;
  }
  assert.equal(starIz({ ...setupAt(VIEWS.starMercury.cam, 'star', 1).S, sx: -3 }, { W: 320, H: 180, FOCAL: 220.76 }), 0, 'off the screen: 0');
  assert.equal(n, 4);
});

// ── 7, 8. the override, with a stand-in card ──
const POST = { gpu: true, shadows: true, detail: true, fog: false, shafts: false, dof: 0 };
function bothWays(stand, check) {
  let runs = 0;
  try {
    for (const v of Object.values(VIEWS)) for (const s of [1, 2]) {
      const sw = new SpaceRenderer();
      sw.render(null, optsOf(v.cam), s);
      const g = new GraphicsRenderer();
      setGpuWorldsForTest(stand(g, () => runs++));
      g.render(null, { ...optsOf(v.cam), post: POST }, s);
      assert.equal(fnv(g.R.bytes), fnv(sw.R.bytes), `${v.name} ${s}x: the picture`);
      assert.equal(fnv(new Uint8Array(g.R.depth.buffer)), fnv(new Uint8Array(sw.R.depth.buffer)), `${v.name} ${s}x: the depth`);
      check(g, sw, `${v.name} ${s}x`);
    }
  } finally { setGpuWorldsForTest(undefined); }
  return runs;
}
test('a card that fails every run: the processor draws it the same frame, the same picture as SOFTWARE on every view', () => {
  const runs = bothWays((g, count) => ({ drawRun() { count(); return false; } }), (g, sw, name) => {
    assert.deepEqual(g.starAt, sw.starAt, `${name}: the glare`);
    if (g.stats.gpuRun) assert.equal(g.stats.gpuRun.ok, false);
  });
  assert.ok(runs >= 8, `runs handed to the card: ${runs}`); // (Earth's views, a world with seas, are the processor's)
});

test('a card that draws exactly as the processor does: the same picture and depth, in the same order; the glare the same', () => {
  let stars = 0;
  const runs = bothWays((g, count) => ({ drawRun(R, run, o) { count(); assert.equal(R, g.R); g.drawSteps(run.steps, run.i0, run.i1, o, null, null); return true; } }), (g, sw, name) => {
    assert.deepEqual(g.starAt, sw.starAt, `${name}: the glare's place and depth`);
    if (sw.starAt && sw.starAt.k >= 0 && g.stats.gpuRun && g.stats.gpuRun.ok) stars++;
  });
  assert.ok(runs >= 8); // (Earth's views, a world with seas, are the processor's)
  assert.ok(stars >= 1, 'a star drawn in a run (Mars from Phobos at 2x)');
});

test('no card (or none chosen): the worlds as SpaceRenderer draws them, and no run planned', () => {
  setGpuWorldsForTest(null);
  try {
    const g = new GraphicsRenderer();
    g.render(null, { ...optsOf(VIEWS.earthFar.cam), post: POST }, 1);
    assert.equal(g.stats.gpuWorlds, null);
  } finally { setGpuWorldsForTest(undefined); }
  // the real one, in Node: no card was ever made, so none
  const g = new GraphicsRenderer();
  g.render(null, { ...optsOf(VIEWS.earthFar.cam), post: POST }, 1);
  assert.equal(g.stats.gpuRun, null);
  assert.ok(Object.prototype.hasOwnProperty.call(GraphicsRenderer.prototype, 'worlds'), 'the override is the graphics renderer\'s own');
});

// ── 9. the shader's text ──
test("the shader's text: its version first, its precisions, no discard, one Run block, the four samplers the draw code binds", () => {
  for (const src of [WORLDS_VS, WORLDS_FS]) assert.ok(src.startsWith('#version 300 es\n'), 'version first');
  for (const p of ['float', 'int', 'sampler2D', 'sampler2DArray']) assert.match(WORLDS_FS, new RegExp(`^precision highp ${p};$`, 'm'), p);
  assert.doesNotMatch(WORLDS_FS, /\bdiscard\b/);
  assert.equal([...WORLDS_FS.matchAll(/uniform\s+Run\s*\{/g)].length, 1);
  assert.match(WORLDS_FS, /layout\(std140\) uniform Run \{ vec4 uView; vec4 uE\[MAX_E \* ENTRY\]; \};/);
  const samplers = [...WORLDS_FS.matchAll(/^uniform\s+(?:highp\s+)?(sampler\w+)\s+(\w+);/gm)].map((m) => m[2]).sort();
  assert.deepEqual(samplers, Object.keys(SAMPLERS).sort());
  assert.deepEqual(Object.values(SAMPLERS).sort(), [0, 1, 2, 3, 4], 'a unit each'); // (4: uHi, the fine map of a plate world's ball: world-prep round)
  assert.equal([...WORLDS_FS.matchAll(/^uniform\s/gm)].length, 6, 'no loose uniforms but the samplers and uStar'); // (5: with uHi; 6: with uStar, the float frame's star factors (docs/float-frame/README.md phases 2 to 4), set each draw, 1, 1 on a byte frame)
  assert.match(WORLDS_FS, /layout\(location = 0\) out vec4 oColor;/);
  assert.match(WORLDS_FS, /layout\(location = 1\) out vec4 oDepth;/);
});
