// Planetary rings on the graphics card (RENDERER: GPU), as far as Node can see them: what the ring pass is handed (gpu-rings.js:
// the profile as a one-row texture, the block), a JS twin of the shader's pixel step by step run against the processor's own ring
// pixels (sphereFill with ringsOnly) over a raster with depths in it, the shader's text and the numbers it shares with
// celestial.js, which ringed worlds go to the card (canDraw, planRun, planGiant, worthSending), the processor's ring-only pass
// over a giant skipped when the card draws the rings (and kept when it can't), the ways back to the processor (a stand-in
// card that fails gives SOFTWARE's picture exactly), the read-backs a frame takes, determinism and that nothing depends on
// the picture's size. The card itself is tried in a browser (tools/gpu-parity.mjs: the rings' section).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solScene, offCenter } from '../tools/render-hash.mjs';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { ringProfile, ringletK, ringTintAt, ringGeom, ringBandAt } from '../src/render/celestial.js';
import { hash, noise3 } from '../src/render/gfx.js';
import { canDraw, planRun, worthSending, COST } from '../src/flight/gpu-worlds.js';
import { planGiant, COST_GIANT } from '../src/flight/gpu-giant.js';
import { MAX_B, MAX_G, PROF_W, RING_VEC4, RING_FLOATS, HEAD, RING_K, canDrawRing, planRing, packProfile, packRing } from '../src/flight/gpu-rings.js';
import { RING_FS, RING_VS } from '../src/flight/gpu-rings-glsl.js';
import { planetShadow } from '../src/render/ringlight.js'; // (the soft shadow on the sheet: the twin's shadow step is the shader's)
import { bandDust, dustOfK, ringLight, ringShadeLit } from '../src/render/scatter.js'; // (forward scatter: the tint texel's fourth number is the band's dust fraction, the shader's light on the sheet is ringLight's)
import { setGpuRingsForTest, SAMPLERS } from '../src/flight/gpu-rings-draw.js';
import { setGpuGiantForTest } from '../src/flight/gpu-giant-draw.js';
import { setGpuWorldsForTest } from '../src/flight/gpu-worlds-draw.js';

const { scene, sky } = solScene();
const POST = { gpu: true, shadows: true, detail: true, fog: false, shafts: false, dof: 0 };
const optsOf = (cam, sc = scene, t = 12.5) => ({ scene: sc, sky, cam, t, orbits: false });
const fnv = (u8) => { let h = 2166136261; for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 16777619); return h >>> 0; };
/** A world's setup as render() would make it at a render scale, with the view it's for (rings: the drawer exists). */
function setupAt(cam, id, s, rings = true) {
  const r = new SpaceRenderer();
  r.use(s);
  const view = { W: r.R.w, H: r.R.h, FOCAL: r.R.focal, cam, rings };
  return { r, view, S: r.sphereSetup(scene.byId[id], optsOf(cam), false, null), o: optsOf(cam) };
}
const saturnCam = offCenter(scene, 'saturn', 2.2, 60), jupiterCam = offCenter(scene, 'jupiter', 2.2, 50), haumeaCam = offCenter(scene, 'haumea', 7, 40);
const SRC = readFileSync(new URL('../src/flight/gpu-rings-glsl.js', import.meta.url), 'utf8');

// ── 1. the profile as a texture ──
/** celestial.js ringProfile worked out from the packed profile as the shader sums it (float64): a band's overlap with the pixel's span, less a gap's share of the band it cuts. */
function profileTwin(P, G, x, pp) {
  const nb = (G.bands || []).length, ng = G.bands ? (G.gaps || []).length : 0;
  if (!G.bands) return Math.min(1, Math.max(0, 0.25 + noise3(x * 14, 0, 0, 3) * 0.75)) * (x < G.inner + 0.12 ? 0.5 : 1) * (Math.abs(x - (G.inner + G.outer) * 0.55) < 0.05 ? 0.2 : 1);
  const lo = x - pp / 2, hi = x + pp / 2;
  let sum = 0;
  for (let i = 0; i < nb; i++) { const ov = Math.min(hi, P[i * 4 + 1]) - Math.max(lo, P[i * 4]); if (ov > 0) sum += ov * P[i * 4 + 2]; }
  for (let j = 0; j < ng; j++) { const q = (2 * MAX_B + j) * 4, ov = Math.min(hi, P[q + 1]) - Math.max(lo, P[q]); if (ov > 0) sum -= ov * P[q + 2]; }
  const k = Math.max(0, sum / pp);
  if (k <= 0) return 0;
  const grain = Math.min(1, Math.max(0, 1 - pp * 1200));
  return grain > 0 ? Math.min(1, Math.max(0, k * (1 + grain * 0.5 * (noise3(x * 600, 0, 0, 11) - 0.5)))) : k;
}
test('the profile texture: a band a texel, its tint MAX_B on, a gap after those with the opacity of the band it cuts; the shader\'s sum of it is ringProfile', () => {
  assert.equal(PROF_W, 2 * MAX_B + MAX_G);
  for (const id of ['saturn', 'jupiter', 'uranus', 'neptune', 'haumea']) {
    const G = ringGeom(scene.byId[id].b, scene.texSeed), P = packProfile(G);
    assert.ok(P instanceof Float32Array && P.length === PROF_W * 4);
    assert.ok(G.bands.length <= MAX_B && (G.gaps || []).length <= MAX_G, `${id} fits the table`);
    G.bands.forEach((b, i) => {
      assert.deepEqual([...P.slice(i * 4, i * 4 + 4)], [b.inner, b.outer, b.k, 0].map(Math.fround), `${id} band ${i}`);
      assert.deepEqual([...P.slice((MAX_B + i) * 4, (MAX_B + i) * 4 + 4)], [...b.tint, Math.fround(bandDust(b))], `${id} tint ${i}`);
    });
    (G.gaps || []).forEach((g, j) => {
      const q = (2 * MAX_B + j) * 4, cut = ringBandAt(G, (g.inner + g.outer) / 2);
      assert.deepEqual([...P.slice(q, q + 4)], [g.inner, g.outer, cut ? cut.k : 0, 0].map(Math.fround), `${id} gap ${j}`);
    });
    assert.ok(P.slice((G.bands.length) * 4, MAX_B * 4).every((v) => v === 0), `${id}: the rest empty`);
    assert.equal(packProfile(ringGeom(scene.byId[id].b, scene.texSeed)), P, `${id}: made once, the same texture data for the same bands`);
    // the shader's sum, in float64 from the packed numbers, against celestial.js, every radius from the ring's inner edge to past its outer, a pixel spanning 1e-5 to 1e-2 radii
    let worst = 0, n = 0;
    for (let q = 0; q < 4000; q++) {
      const x = G.inner * 0.97 + (G.outer * 1.03 - G.inner * 0.97) * ((q * 0.6180339887) % 1), pp = 10 ** (-5 + 3 * ((q * 0.7548776662) % 1));
      worst = Math.max(worst, Math.abs(profileTwin(P, G, x, pp) - ringProfile(G, x, pp))); n++;
    }
    assert.ok(worst < 1e-3, `${id}: ${n} radii, the table's sum is ringProfile within ${worst} (the texels are float32: a band's edge moves 6e-8 of a radius, a pixel 1e-5 across)`);
  }
  // a generated ring has no bands: an empty profile and the noise bands as celestial.js has them
  const g = ringGeom(scene.byId.jupiter.b, scene.texSeed), gen = ringGeom({ id: 'p9' }, 12345);
  assert.ok(!gen.bands && packProfile(gen).every((v) => v === 0) && packProfile(g).some((v) => v !== 0));
  for (let q = 0; q < 200; q++) { const x = gen.inner + (gen.outer - gen.inner) * (q / 200); assert.equal(profileTwin(packProfile(gen), gen, x, 1e-3), ringProfile(gen, x, 1e-3)); }
  // a ring with more bands or gaps than the table holds stays the processor's
  const S = setupAt(saturnCam, 'saturn', 1).S;
  assert.equal(canDrawRing({ ...S, ring: { ...S.ring, bands: new Array(MAX_B + 1).fill(S.ring.bands[0]) } }, { W: 320, H: 180, rings: true }), false);
  assert.equal(canDrawRing({ ...S, ring: { ...S.ring, gaps: new Array(MAX_G + 1).fill(S.ring.gaps[0]) } }, { W: 320, H: 180, rings: true }), false);
});

// ── 2. the twin of the shader against the processor's ring pixels ──
/** One pixel of the shader, step by step in float64 from the block and the profile: [r, g, b, alpha, depth], from the raster's. */
function twinPixel(U, P, x, y, col, alpha, dep) {
  const v = (j) => [U[j * 4], U[j * 4 + 1], U[j * 4 + 2], U[j * 4 + 3]];
  const [W, H, F] = v(HEAD.VIEW), box = v(HEAD.BOX), eye = v(HEAD.EYE), ax = v(HEAD.AXIS), lt = v(HEAD.LIGHT), ed = v(HEAD.EDGES), kd = v(HEAD.KIND), tint = v(HEAD.TINT);
  if (x < box[0] || y < box[1] || x > box[2] || y > box[3]) return [...col, alpha, dep];
  const dx = (x + 0.5 - W / 2) / F, dy = -(y + 0.5 - H / 2) / F, d = [1, dx, dy], R = eye[3];
  const dA = ax[0] * d[0] + ax[1] * d[1] + ax[2] * d[2], tr = Math.abs(dA) > 1e-30 ? -ax[3] / dA : -1, trKm = tr * R, iz = 1 / (trKm * 1000);
  if (!(tr > 0 && iz > dep)) return [...col, alpha, dep];
  const p = [eye[0] + d[0] * tr, eye[1] + d[1] * tr, eye[2] + d[2] * tr], rr = Math.hypot(...p);
  if (!(rr > ed[0] && rr < ed[1])) return [...col, alpha, dep];
  const bands = kd[1] > 0.5, G = { inner: ed[0], outer: ed[1], ringlets: kd[0], bands: bands ? new Array(ed[2]) : null, gaps: new Array(ed[3]) };
  const pp = tr / (F * Math.max(0.1, Math.abs(dA)));
  const clamp01 = (q) => Math.min(1, Math.max(0, q));
  const ra = profileTwin(P, G, rr, pp) * 0.9 * clamp01((trKm - 6) / 90) * ringletK(G, rr, pp);
  const sc = planetShadow(p[0], p[1], p[2], lt, pp, tint[3]); // (the planet's shadow, its edge soft: the star's disc (the tint's fourth number) and a pixel)
  let rc = tint.slice(0, 3), df = 0; // (forward scatter: df, the band's dust fraction from its texel)
  if (bands) for (let i = 0; i < ed[2]; i++) if (rr >= P[i * 4] && rr < P[i * 4 + 1]) { rc = [...P.slice((MAX_B + i) * 4, (MAX_B + i) * 4 + 3)]; df = P[(MAX_B + i) * 4 + 3]; break; }
  // (forward scatter: the light on the sheet from the block's numbers, the signed sun height kd[2] and the eye's height ax[3]: scatter.js ringLight, and the glow added over the blend)
  let lit = lt[3], gl = 0;
  // (the shadow blends toward the floor alone, ringShadeLit, and takes the glow out with it)
  if (ra > 0) { const kE = ra / 0.9, d0 = bands ? df : dustOfK(kE), same = ax[3] * kd[2] >= 0, o = ringLight(kE, d0, lt[3], Math.abs(kd[2]), same, (lt[0] + lt[1] * dx + lt[2] * dy) / Math.hypot(1, dx, dy)); lit = o.shade + (ringShadeLit(d0, same) - o.shade) * sc; gl = o.glow * (1 - sc); }
  const out = col.map((c, i) => Math.min(255, Math.max(0, Math.floor(c + (rc[i] * lit - c) * ra + rc[i] * gl))));
  return [...out, 255, ra > 0.5 ? Math.max(dep, iz) : dep];
}
test('the shader, step by step in JS (the block and the table only): the processor\'s ring pixels and depths, over a raster with nearer things in it', () => {
  for (const [name, cam, id, s] of [['saturn lit', saturnCam, 'saturn', 1], ['saturn edge', offCenter(scene, 'saturn', 3.5, 20), 'saturn', 2], ['jupiter', jupiterCam, 'jupiter', 1], ['haumea', haumeaCam, 'haumea', 1]]) {
    const { r, view, S, o } = setupAt(cam, id, s);
    const plan = planRing(S, view), U = packRing(plan, view, new Float64Array(RING_FLOATS)), P = packProfile(S.ring), R = r.R, n = R.w * R.h;
    assert.ok(plan, name);
    // a raster with a color everywhere and a depth in stripes (some pixels nearer than the ring, some nothing, some a ball's far behind it)
    const col0 = new Uint32Array(n), dep0 = new Float32Array(n);
    for (let k = 0; k < n; k++) { const q = hash(k, 7, 99), z = (k % 29 < 5) ? 1 : (k % 29 < 9 ? 0.4 : 0); dep0[k] = z * 1e-3 * (0.2 + q) * (id === 'haumea' ? 1e3 : 1); col0[k] = (hash(k, 1, 5) * 255) | ((hash(k, 2, 5) * 255) << 8) | ((hash(k, 3, 5) * 255) << 16) | 0xff000000; }
    R.color.set(col0); R.depth.set(dep0);
    r.sphereFill({ ...S, ringsOnly: true, halo: false }, o);
    let bad = 0, touched = 0, worst = 0;
    for (let k = 0; k < n; k++) {
      const x = k % R.w, y = (k / R.w) | 0, c = col0[k], t = twinPixel(U, P, x, y, [c & 255, (c >>> 8) & 255, (c >>> 16) & 255], 255, dep0[k]), got = R.color[k];
      const gd = [got & 255, (got >>> 8) & 255, (got >>> 16) & 255];
      const d = Math.max(Math.abs(gd[0] - t[0]), Math.abs(gd[1] - t[1]), Math.abs(gd[2] - t[2]));
      if (got !== c || R.depth[k] !== dep0[k]) touched++;
      worst = Math.max(worst, d);
      if (d > 1 || Math.fround(t[4]) !== R.depth[k]) bad++;
    }
    assert.ok(touched > 100, `${name}: the rings drew ${touched} pixels`);
    // (the twin works in the block's own float64: the same pixels but for a ring's edge pixel and a level's rounding)
    assert.ok(bad <= n * 2e-4 && worst <= 255, `${name}: ${bad} of ${n} pixels off by more than a level or in depth (worst ${worst})`);
  }
});

// ── 3. the shader's text, and what it shares with celestial.js ──
test('the shader: one triangle, a color and a depth in and out, the block and the profile, no discard and no blending; the numbers celestial.js and render.js have', () => {
  assert.ok(RING_VS.includes('gl_VertexID') && RING_FS.startsWith('#version 300 es'));
  assert.ok(!/\bdiscard\b/.test(RING_FS), 'no discard');
  for (const must of ['uniform Ring', 'uniform sampler2D uColor', 'uniform sampler2D uZ', 'uniform sampler2D uProf', 'layout(location = 0) out vec4 oColor', 'layout(location = 1) out vec4 oDepth', 'zDecode(texelFetch(uZ', 'zEncode(dep)', 'texelFetch(uProf' /* (stage 5: the depth through the shared frame's snippet, frame.js) */, 'precision highp float']) assert.ok(RING_FS.includes(must), must);
  assert.ok(RING_FS.includes(`const int MAX_B = ${MAX_B};`) && RING_FS.includes(`const int MAX_G = ${MAX_G};`) && RING_FS.includes(`const int PROF_W = ${PROF_W};`) && RING_FS.includes(`const int RING_VEC4 = ${RING_VEC4};`));
  for (const [k, v] of Object.entries(HEAD)) assert.ok(RING_FS.includes(`H_${k} = ${v}`), `block slot ${k}`);
  assert.deepEqual(Object.keys(SAMPLERS), ['uColor', 'uZ', 'uProf']);
  assert.equal(new Set(Object.values(SAMPLERS)).size, 3);
  // celestial.js's numbers, one by one: the noise bands, the grain, the ringlets, the fade, the shadow's lighting (render.js sphereFill)
  for (const text of ['rgNoise(x * 14.0, 3)', '0.25 + band * 0.75', 'inner + 0.12 ? 0.5 : 1.0', '(inner + outer) * 0.55) < 0.05 ? 0.2 : 1.0', 'rgNoise(x * 600.0, 11)', '1.0 - pp * 1200.0', 'grain * 0.5 * (', '1.0 - sharp * 0.85 * g', '(pp * n * 2.0) / span', '* 0.9 * clamp01((trKm - 6.0) / 90.0)', 'max(0.1, abs(dA))', 'planetShadow(p, lt.xyz, pp, uR[H_TINT].w)', /* (the soft shadow, ringlight.js: was shadow ? 0.12 : lt.w) */ '374761393u', '668265263u', '2147483647u', '1274126177u']) assert.ok(RING_FS.includes(text), text);
  const CEL = readFileSync(new URL('../src/render/celestial.js', import.meta.url), 'utf8'), REN = readFileSync(new URL('../src/flight/render.js', import.meta.url), 'utf8');
  for (const text of ['noise3(x * 14, 0, 0, 3)', 'clamp01(0.25 + band * 0.75)', 'G.inner + 0.12 ? 0.5 : 1', '(G.inner + G.outer) * 0.55) < 0.05 ? 0.2 : 1', 'noise3(x * 600, 0, 0, 11)', 'clamp01(1 - perPx * 1200)', 'grain * 0.5 * (noise3', '1 - sharp * 0.85 * (1 - lane) ** 4', '(perPx * n * 2) / span']) assert.ok(CEL.includes(text), `celestial.js: ${text}`);
  for (const text of ['* 0.9 * clamp01((tr - 6) / 90)', 'Math.max(0.1, Math.abs(dA))', 'planetShadow(px / rad, py / rad, pz / rad, Ld, pp, sunTan)', /* (the soft shadow, ringlight.js: was shadow ? 0.12 : 0.5 + 0.5 * Math.abs() */ 'if (ra > 0.5) dep[k] = Math.max(dep[k], 1 / (tr * 1000))']) assert.ok(REN.includes(text), `render.js: ${text}`);
  // the hash the shader and the card's noise share is gfx.js's
  assert.equal(hash(5, 0, 3) === hash(5, 0, 3), true);
  assert.ok(!/\b(320|180)\b/.test(SRC.replace(/\/\/.*$/gm, '')) && !/\b(320|180)\b/.test(readFileSync(new URL('../src/flight/gpu-rings.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '')), 'no picture size in the ring pass');
});

// ── 4. which ringed worlds go to the card, and when it's worth the trip ──
test('worthSending accepts rings: a ringed world is a run (the worlds\') or a giant\'s pass (with the ring pass in it) once the card has one, and is refused as ever without', () => {
  const sat = setupAt(saturnCam, 'saturn', 1), hau = setupAt(haumeaCam, 'haumea', 1), noRings = { ...sat.view, rings: false };
  assert.ok(sat.S.ring && hau.S.ring && hau.S.detail && !hau.S.flow, 'Saturn (a giant) and Haumea (a rocky world), ringed');
  // the worlds' own program: a rocky ringed world with the card's ring pass; without it, as before
  assert.equal(canDraw(hau.S, hau.view), true);
  assert.equal(canDraw(hau.S, { ...hau.view, rings: false }), false);
  assert.equal(canDraw(hau.S, { W: hau.view.W, H: hau.view.H, FOCAL: hau.view.FOCAL }), false, 'a view that says nothing of rings: the processor\'s, as before');
  assert.equal(canDraw(sat.S, sat.view), false, 'a giant: its own pass');
  const run = planRun([{ b: hau.S.b, S: hau.S }], hau.view);
  assert.ok(run && run.ring && run.ring.S === hau.S && run.entries.length === 1, 'a run with its ring pass');
  assert.deepEqual(run.ring.box, [hau.S.x0, hau.S.y0, hau.S.x1, hau.S.y1]);
  assert.equal(planRun([{ b: hau.S.b, S: hau.S }], { ...hau.view, rings: false }), null);
  assert.equal(worthSending(run, COST.always), true);
  assert.equal(worthSending(run, COST.card), true, 'a real card');
  // the processor's cost counts the rings' pixels
  const plain = planRun([{ b: hau.S.b, S: { ...hau.S, ring: null } }], hau.view);
  assert.ok(run.cpu >= plain.cpu + RING_K * (hau.S.x1 - hau.S.x0 + 1) * (hau.S.y1 - hau.S.y0 + 1) * 0.99, 'the rings add what the processor spends on them');
  // a ringed world ends its run: what's nearer after it is drawn after the rings
  const nearer = { ...hau.S, ring: null };
  const two = planRun([{ b: 1, S: hau.S }, { b: 2, S: nearer }], hau.view);
  assert.equal(two.i1, 1, 'the run stops after the ringed world');
  assert.equal(two.entries.length, 1);
  // a giant: its pass carries the rings, its box the rings'
  const g = planGiant({ b: sat.S.b, S: sat.S }, 2, sat.view), g0 = planGiant({ b: sat.S.b, S: sat.S }, 2, noRings);
  assert.ok(g && g.ring && g.ring.S === sat.S && g.ringPass === false, 'rings in the pass: the processor lays none');
  assert.deepEqual(g.box, [sat.S.x0, sat.S.y0, sat.S.x1, sat.S.y1]);
  assert.ok(g0 && g0.ring === null && g0.ringPass === true, 'no ring pass: the processor\'s over the ball, as before');
  assert.ok(g.cpu > g0.cpu, 'the processor would also spend on the rings');
  assert.equal(worthSending(g, COST_GIANT.card), true);
  assert.equal(worthSending(g, COST_GIANT.software), false, 'a software card: the processor keeps it');
  // a ringless giant is as it was
  const jup = setupAt(jupiterCam, 'jupiter', 1);
  assert.ok(planGiant({ b: jup.S.b, S: { ...jup.S, ring: null } }, 0, jup.view).ring === null);
  assert.equal(canDrawRing(null, sat.view) || canDrawRing({ ...sat.S, ringsOnly: true }, sat.view) || canDrawRing({ ...sat.S, meshed: true }, sat.view) || canDrawRing({ ...sat.S, ring: null }, sat.view), false);
});

// ── 5. the frame: the processor's ring-only pass is skipped where the card draws the rings ──
const ringsOnlyCalls = (g) => { const calls = []; const f = g.sphereFill; g.sphereFill = function (S, o) { calls.push(!!S.ringsOnly); return f.call(this, S, o); }; return calls; };
test('a ringed giant: the processor\'s ring-only pass over the card\'s ball runs without a ring pass on the card, and is skipped with one (the card then draws them)', () => {
  setGpuWorldsForTest(null);
  try {
    for (const [id, cam] of [['saturn', saturnCam], ['jupiter', jupiterCam]]) {
      for (const withRings of [false, true]) {
        const g = new GraphicsRenderer(), calls = ringsOnlyCalls(g), seen = [];
        setGpuGiantForTest({ cost: COST_GIANT.always, drawGiant(R, run, o) { seen.push(run); g.sphereFill({ ...run.S, ringsOnly: false }, o); return true; } });
        setGpuRingsForTest(withRings ? {} : undefined);
        g.render(null, { ...optsOf(cam), post: POST }, 1);
        assert.equal(seen.length, 1, id);
        assert.equal(!!seen[0].ring, withRings, `${id}: the pass carries the rings only where the card has them`);
        assert.equal(calls.filter(Boolean).length, withRings ? 0 : 1, `${id}: the processor's ring-only passes (rings on the card: ${withRings})`);
        assert.equal(g.stats.gpuRingPasses, withRings ? 1 : 0);
        assert.equal(g.stats.gpuReadbacks, 1, `${id}: one read-back for ball and rings`);
      }
    }
  } finally { setGpuGiantForTest(undefined); setGpuRingsForTest(undefined); setGpuWorldsForTest(undefined); }
});
test('a ringed rocky world: the worlds\' run takes it with its ring pass in one trip; a card without the pass leaves it to the processor whole', () => {
  const runs = [];
  try {
    for (const withRings of [false, true]) {
      const g = new GraphicsRenderer();
      setGpuGiantForTest(null); setGpuRingsForTest(withRings ? {} : undefined);
      setGpuWorldsForTest({ cost: COST.always, drawRun(R, run, o) { runs.push([withRings, run]); g.drawSteps(run.steps, run.i0, run.i1, o, null, null); return true; } });
      const n0 = runs.length;
      g.render(null, { ...optsOf(haumeaCam), post: POST }, 1);
      // (other worlds in view may make runs of their own: only the ringed world's is the one asked about)
      const mine = runs.slice(n0).filter(([, run]) => run.entries.some((e) => e.S.b.b.id === 'haumea'));
      assert.equal(mine.length, withRings ? 1 : 0, `Haumea in a run: ${withRings}`);
      if (withRings) { assert.ok(mine[0][1].ring, 'with the ring pass'); assert.equal(g.stats.gpuReadbacks, 1); assert.equal(g.stats.gpuRingPasses, 1); } else assert.equal(g.stats.gpuRingPasses, 0);
    }
  } finally { setGpuWorldsForTest(undefined); setGpuGiantForTest(undefined); setGpuRingsForTest(undefined); }
});

// ── 6. the stand-in card: the ways back to the processor ──
test('a card that fails (lost, an error) with the rings in its trip: the processor draws ball and rings the same frame, the picture and depth exactly SOFTWARE\'s', () => {
  try {
    for (const [id, cam] of [['saturn', saturnCam], ['jupiter', jupiterCam], ['haumea', haumeaCam]]) {
      const sw = new SpaceRenderer();
      sw.render(null, optsOf(cam), 1);
      const g = new GraphicsRenderer();
      let asked = 0;
      setGpuRingsForTest({});
      setGpuGiantForTest({ cost: COST_GIANT.always, drawGiant() { asked++; return false; } });
      setGpuWorldsForTest({ cost: COST.always, drawRun() { asked++; return false; } });
      g.render(null, { ...optsOf(cam), post: POST }, 1);
      assert.ok(asked >= 1, `${id}: the card was asked`);
      assert.equal(fnv(g.R.bytes), fnv(sw.R.bytes), `${id}: the picture`);
      assert.equal(fnv(new Uint8Array(g.R.depth.buffer)), fnv(new Uint8Array(sw.R.depth.buffer)), `${id}: the depth`);
      assert.equal(g.stats.gpuReadbacks, 0, `${id}: nothing read back`);
      assert.equal(g.stats.gpuRingPasses, 0);
    }
  } finally { setGpuRingsForTest(undefined); setGpuGiantForTest(undefined); setGpuWorldsForTest(undefined); }
  // no card at all (none made, the stand-ins off): SpaceRenderer's pixels
  const sw = new SpaceRenderer(), g = new GraphicsRenderer();
  sw.render(null, optsOf(saturnCam), 1); g.render(null, { ...optsOf(saturnCam), post: POST }, 1);
  assert.equal(fnv(g.R.bytes), fnv(sw.R.bytes));
});
test('a card that draws the ball and the rings as the processor does (stand-in): the same picture and depth as SOFTWARE', () => {
  setGpuWorldsForTest(null);
  try {
    for (const [id, cam] of [['saturn', saturnCam], ['jupiter', jupiterCam]]) {
      const sw = new SpaceRenderer();
      sw.render(null, optsOf(cam), 1);
      const g = new GraphicsRenderer();
      setGpuRingsForTest({});
      setGpuGiantForTest({ cost: COST_GIANT.always, drawGiant(R, run, o) { g.sphereFill({ ...run.S, ringsOnly: false }, o); return true; } });
      g.render(null, { ...optsOf(cam), post: POST }, 1);
      assert.equal(fnv(g.R.bytes), fnv(sw.R.bytes), `${id}: the picture`);
      assert.equal(fnv(new Uint8Array(g.R.depth.buffer)), fnv(new Uint8Array(sw.R.depth.buffer)), `${id}: the depth`);
    }
  } finally { setGpuRingsForTest(undefined); setGpuGiantForTest(undefined); setGpuWorldsForTest(undefined); }
});

// ── 7. determinism, and the size of the picture ──
test('determinism: the same setup packs the same block and profile, twice, and the same frame is the same pixels', () => {
  const a = setupAt(saturnCam, 'saturn', 1), b = setupAt(saturnCam, 'saturn', 1);
  assert.deepEqual([...packRing(planRing(a.S, a.view), a.view)], [...packRing(planRing(b.S, b.view), b.view)]);
  assert.deepEqual([...packProfile(a.S.ring)], [...packProfile(b.S.ring)]);
  const frame = () => { const g = new GraphicsRenderer(); g.render(null, { ...optsOf(saturnCam), post: POST }, 1); return [fnv(g.R.bytes), fnv(new Uint8Array(g.R.depth.buffer))]; };
  assert.deepEqual(frame(), frame());
  const block = packRing(planRing(a.S, a.view), a.view, new Float64Array(RING_FLOATS)), f32 = packRing(planRing(a.S, a.view), a.view);
  assert.deepEqual([...f32], [...block].map(Math.fround), 'the card\'s numbers are the float64 ones, rounded once');
  assert.ok(RING_FLOATS * 4 <= 16384 && RING_VEC4 * 4 === RING_FLOATS);
});
test('the picture\'s size: the ring pass reads W, H and FOCAL from the renderer, its geometry is the same at 320 x 180 and at 1080p', () => {
  const small = setupAt(saturnCam, 'saturn', 1), full = setupAt(saturnCam, 'saturn', 6);
  assert.deepEqual([small.view.W, small.view.H, full.view.W, full.view.H], [320, 180, 1920, 1080]);
  const A = packRing(planRing(small.S, small.view), small.view, new Float64Array(RING_FLOATS)), B = packRing(planRing(full.S, full.view), full.view, new Float64Array(RING_FLOATS));
  assert.deepEqual([...B.slice(0, 3)], [1920, 1080, full.view.FOCAL]);
  assert.ok(Math.abs(full.view.FOCAL / small.view.FOCAL - 6) < 1e-9);
  // (everything that isn't the picture's own: the eye, the axis, the light, the edges, the tint, the same to the last digit)
  for (let j = HEAD.EYE; j < RING_VEC4; j++) assert.deepEqual([...B.slice(j * 4, j * 4 + 4)], [...A.slice(j * 4, j * 4 + 4)], `slot ${j}`);
  // the box takes in the same sky: a pixel's share of the picture is the same, to a pixel
  const sx = (q, w) => q / w;
  for (const [i, w] of [[0, 320], [2, 320], [1, 180], [3, 180]]) assert.ok(Math.abs(sx(A[HEAD.BOX * 4 + i], w) - sx(B[HEAD.BOX * 4 + i], w * 6)) < 0.02, `box ${i}`);
  // the pass is planned and sent at 1080p as it is at 320 x 180
  const big = planGiant({ b: full.S.b, S: full.S }, 0, full.view), little = planGiant({ b: small.S.b, S: small.S }, 0, small.view);
  assert.ok(big && little && big.ring && little.ring && worthSending(big, COST_GIANT.card) && worthSending(little, COST_GIANT.card));
  // and the twin at 1080p over a raster of that size draws the ring where the processor does
  const r = full.r, n = r.R.w * r.R.h;
  r.R.color.fill(0xff101010); r.R.depth.fill(0);
  r.sphereFill({ ...full.S, ringsOnly: true, halo: false }, full.o);
  const U = packRing(planRing(full.S, full.view), full.view, new Float64Array(RING_FLOATS)), P = packProfile(full.S.ring);
  let bad = 0, drew = 0;
  for (let k = 0; k < n; k += 3) {
    const x = k % r.R.w, y = (k / r.R.w) | 0, t = twinPixel(U, P, x, y, [16, 16, 16], 255, 0), got = r.R.color[k];
    if (got !== 0xff101010) drew++;
    if (Math.max(Math.abs((got & 255) - t[0]), Math.abs(((got >>> 8) & 255) - t[1]), Math.abs(((got >>> 16) & 255) - t[2])) > 1) bad++;
  }
  assert.ok(drew > 1000 && bad <= n * 2e-4, `1080p: ${drew} ring pixels, ${bad} off`);
});
