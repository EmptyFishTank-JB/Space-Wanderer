// The drives' trails on the card (src/flight/engine-trail.js, gpu-fx.js ribbons, gpu-fx-glsl.js RIBBON_*): one continuous ribbon at any frame rate and speed, runs not joined across a pause,
// the smoke widening and fading (a contrail in cold air, a short faint haze in vacuum), fixed buffers, the card's caps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRAIL, TrailBank, glowAt, smokeAt, smokeLife, smokeStrength, contrailK, boostOf } from '../src/flight/engine-trail.js';
import { FxList } from '../src/flight/gpu-fx.js';
import { RIBBON_VS, RIBBON_FS } from '../src/flight/gpu-fx-glsl.js';

const cam = [0, 0, 0];
const toEye = (i, p, out, o) => { out[o] = (p[0] - cam[0]) * 1000; out[o + 1] = (p[1] - cam[1]) * 1000; out[o + 2] = (p[2] - cam[2]) * 1000; return true; };
/** Fly one nozzle at speed (m/s) along a gentle curve for secs at fps, boosting; returns the bank, the list and the last head (km). */
function fly(fps, secs = 2, speed = 460, opts = {}) {
  const TB = new TrailBank(), FX = new FxList();
  let t = 0, head = null;
  const dt = 1 / fps;
  for (let i = 0; i <= Math.round(secs * fps); i++) {
    t = i * dt;
    if (opts.pause && t > opts.pause[0] && t < opts.pause[1]) continue;
    const a = t * 0.3; // (a slow turn)
    head = [Math.sin(a) * (speed / 0.3) * 0.001, (1 - Math.cos(a)) * (speed / 0.3) * 0.001, 0];
    TB.feed('ship:0', null, 'w', t, head, [0, 0, 0], 2, opts.heat ?? 1, smokeStrength(1, opts.airK ?? 0), opts.airK ?? 0);
  }
  FX.clear();
  TB.ribbons(t, FX, toEye);
  return { TB, FX, head, t };
}
const span = (A, i) => { const o = i * TRAIL.floats; return { P0: [A[o], A[o + 1], A[o + 2]], P1: [A[o + 4], A[o + 5], A[o + 6]], P2: [A[o + 8], A[o + 9], A[o + 10]], P3: [A[o + 12], A[o + 13], A[o + 14]], aA: A[o + 3], aB: A[o + 15], wA: A[o + 7], wB: A[o + 11] }; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('the boost trail is one continuous ribbon at 10, 30, 60 and 144 fps: spans join end to end with shared neighbors, reach the nozzle, and are never far apart', () => {
  const lens = [];
  for (const fps of [10, 30, 60, 144]) {
    const { FX, head } = fly(fps);
    assert.ok(FX.ngl > 10, `${fps} fps: ${FX.ngl} glow spans`);
    let len = 0;
    for (let i = 0; i + 1 < FX.ngl; i++) {
      const a = span(FX.Rgl, i), b = span(FX.Rgl, i + 1);
      assert.ok(dist(a.P2, b.P1) < 1e-3, `${fps} fps: span ${i} ends where ${i + 1} starts`);
      assert.ok(dist(a.P1, b.P0) < 1e-3 && dist(a.P3, b.P2) < 1e-3, `${fps} fps: the tangents are shared at the joint`);
      assert.ok(Math.abs(a.wB - b.wA) < 1e-4 && Math.abs(a.aB - b.aA) < 1e-4, 'one width and one alpha at a joint');
    }
    for (let i = 0; i < FX.ngl; i++) { const s = span(FX.Rgl, i), d = dist(s.P1, s.P2); len += d; assert.ok(d <= (460 / TRAIL.hz) * 1.05 + 0.5, `${fps} fps: span ${i} is ${d.toFixed(1)} m`); }
    const lastS = span(FX.Rgl, FX.ngl - 1);
    assert.ok(dist(lastS.P2, head.map((x) => x * 1000)) < 1e-3, `${fps} fps: the ribbon reaches this frame's nozzle`);
    assert.ok(lastS.aB > 0.4, 'bright at the nozzle');
    assert.ok(span(FX.Rgl, 0).aA < 0.05, 'faded at its far end');
    lens.push(len);
  }
  // (the same flight leaves the same length of trail at any frame rate: about the glow's life at the speed)
  for (const L of lens) assert.ok(Math.abs(L - lens[0]) < 30 && L > 460 * TRAIL.glow.life * 0.85, `trail lengths ${lens.map((x) => x.toFixed(0)).join(', ')} m`);
});

test('a burn that stops and starts again leaves two runs, not one span across the gap', () => {
  const { FX } = fly(60, 3, 460, { pause: [1.0, 1.5], airK: 1 });
  let longest = 0;
  for (let i = 0; i < FX.nsm; i++) { const s = span(FX.Rsm, i); longest = Math.max(longest, dist(s.P1, s.P2)); }
  assert.ok(longest < 30, `the longest smoke span is ${longest.toFixed(1)} m (the pause covered 230 m)`);
});

test('the smoke: a contrail in cold air lingers and widens; in vacuum it is short and faint; it shows a moment behind the nozzle and fades to nothing', () => {
  assert.ok(smokeLife(1) > 6 * smokeLife(0) && smokeLife(0) < 2, 'air life far longer than vacuum life');
  assert.ok(smokeStrength(1, 0) < 0.35 * smokeStrength(1, 1), 'faint in vacuum');
  for (const airK of [0, 0.5, 1]) {
    let w = 0;
    for (let a = 0; a < smokeLife(airK); a += 0.1) { const s = smokeAt(a, 0.5, 2, airK); assert.ok(s.w >= w - 1e-9, 'it only widens'); w = s.w; }
    assert.equal(smokeAt(0, 0.5, 2, airK).a, 0, 'nothing at the nozzle itself');
    assert.ok(smokeAt(smokeLife(airK), 0.5, 2, airK).a < 1e-9, 'gone at the end of its life');
  }
  assert.ok(smokeAt(10, 0.5, 2, 1).w > 8, `a 10 s contrail is ${smokeAt(10, 0.5, 2, 1).w.toFixed(1)} m wide (half)`);
  assert.ok(glowAt(TRAIL.glow.life, 1, 2).a === 0 && glowAt(0, 1, 2).a > 0.5, 'the glow fades over its life');
});

test('contrails form in cold air: a giant anywhere, a solid world only high up; none in vacuum', () => {
  assert.equal(contrailK(0, 10, 100, false), 0);
  assert.equal(contrailK(1, 200, 100, true), 0, 'above the air');
  assert.ok(contrailK(1, -20, 300, true) > 0.9, 'deep in a giant');
  assert.ok(contrailK(1, 0.05, 100, false) < 0.01, 'a racer on the ground: no contrail');
  assert.ok(contrailK(1, 40, 100, false) > 0.5, 'a ship high in a world\'s air');
});

test('boosting: the pilot\'s word, else a burn past full; the Redline Burn counts', () => {
  assert.equal(boostOf({ boost: true }, 0.5), 1);
  assert.equal(boostOf({ boost: false }, 1.3), 0);
  assert.equal(boostOf({}, 1.0), 0);
  assert.equal(boostOf({}, 1.3), 1);
  assert.equal(boostOf({ redline: 0.6, boost: false }, 1), 1);
});

test('fixed buffers: nothing grows however long it runs; past TRAIL.tracks nozzles the least recently fed track is reused', () => {
  const TB = new TrailBank(), FX = new FxList(), P = TB.P, Rg = FX.Rgl, Rs = FX.Rsm;
  for (let i = 0; i < 3000; i++) {
    const t = i / 60;
    for (let n = 0; n < 40; n++) TB.feed(`npc${n}:0`, null, 'w', t, [t * 0.3 + n, n, 0], [0, 0, 0], 1.5, 1, 0.5, 1);
    TB.prune(t); FX.clear(); TB.ribbons(t, FX, toEye);
    assert.ok(FX.ngl <= TRAIL.ribbons.glow && FX.nsm <= TRAIL.ribbons.smoke);
  }
  assert.equal(TB.P, P); assert.equal(FX.Rgl, Rg); assert.equal(FX.Rsm, Rs);
  assert.ok(TB.idx.size <= TRAIL.tracks);
  assert.ok(FX.nsm === TRAIL.ribbons.smoke && FX.dropped > 0, 'the card\'s cap holds');
  TB.reset(); assert.equal(TB.idx.size, 0);
});

test('a track whose frame is gone is let go; stale tracks are pruned after both lives', () => {
  const TB = new TrailBank(), FX = new FxList();
  TB.feed('a:0', { kind: 'spin', id: 'x' }, 'spin:x', 0, [0, 0, 0], [0, 0, 0], 1, 1, 0.5, 0);
  TB.feed('a:0', { kind: 'spin', id: 'x' }, 'spin:x', 0.1, [0.01, 0, 0], [0, 0, 0], 1, 1, 0.5, 0);
  TB.ribbons(0.1, FX, () => false);
  assert.equal(TB.idx.size, 0);
  TB.feed('b:0', null, 'w', 0, [0, 0, 0], [0, 0, 0], 1, 1, 0.5, 0);
  TB.prune(0.5); assert.equal(TB.idx.size, 1);
  TB.prune(5); assert.equal(TB.idx.size, 0, 'a vacuum trail is gone after its life');
});

test('the particle list: ribbons count in empty and clear; the processor\'s fallback lays them as discs', () => {
  const FX = new FxList();
  assert.ok(FX.empty);
  const o = FX.ribbonSlot(0); FX.Rgl.set([0, 0, 8, 0.5, 0, 0, 10, 1, 0, 0, 12, 1, 0, 0, 14, 0.5, 70, 110, 255, 0, 0, 2, 0.4, 0.3], o);
  assert.ok(!FX.empty);
  FX.begin({ p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] }, 320, 180, 160);
  const laid = []; FX.toBlend({ disc: (...a) => laid.push(a), add() {}, lerp() {} });
  assert.equal(laid.length, 1);
  FX.clear(); assert.ok(FX.empty);
});

test('the ribbon shader: the camera from uniforms (nothing 320 x 180), real clip coordinates cut at the near plane, the spline and the narrowest width', () => {
  for (const u of ['uView', 'uF', 'uR', 'uU']) assert.ok(RIBBON_VS.includes(u));
  assert.ok(!/\b(320|180)\b/.test(RIBBON_VS + RIBBON_FS));
  assert.ok(RIBBON_VS.includes('2.0 * a5.z - v.z, v.z)'), 'w = z, z clipped at zMin');
  assert.ok(RIBBON_VS.includes('vec3 cr(float t)') && RIBBON_VS.includes('minW'));
  assert.ok(RIBBON_FS.includes('uSunV') && RIBBON_FS.includes('uPs') && RIBBON_FS.includes('uAmb'), 'the smoke is lit, not glowing');
});

test('nozzles that touch are one trail: a 4 x 3 bank is one cluster, nozzles apart stay apart', async () => {
  const { clusterExhausts } = await import('../src/flight/engine-trail.js');
  const ex = [];
  for (const side of [-1, 1]) for (const y of [8.8, 11.6, 14.4, 17.2]) for (const z of [4.2, 1.3, -1.6]) ex.push({ p: [-66.8, side * y, z], d: [-1, 0, 0], r: 0.96 });
  ex.push({ p: [-66.8, -2.6, -0.1], d: [-1, 0, 0], r: 1.6 }, { p: [-66.8, 2.6, -0.1], d: [-1, 0, 0], r: 1.6 });
  const C = clusterExhausts(ex);
  assert.deepEqual(C.map((c) => c.n).sort((a, b) => a - b), [1, 1, 12, 12], 'the survey ship: two banks, two big nozzles');
  const bank = C.find((c) => c.n === 12);
  assert.ok(Math.abs(Math.abs(bank.p[1]) - 13) < 1e-9 && bank.r > 3 && bank.r < 6 && Math.abs(bank.rm - 0.96) < 1e-9);
  assert.equal(clusterExhausts(ex), C, 'kept by the array');
  assert.equal(clusterExhausts([{ p: [-20, -4.5, 0], d: [-1, 0, 0], r: 1.76 }, { p: [-20, 4.5, 0], d: [-1, 0, 0], r: 1.76 }]).length, 2, 'the Kestrel\'s two');
});

test('render.js plumes on the card: the burns\' discs are the processor\'s, the trail is ribbons; the processor draws what it always did', async () => {
  const { SpaceRenderer } = await import('../src/flight/render.js');
  const { BlendList } = await import('../src/render/gpu/compose-gl.js');
  const { W, H } = await import('../src/render/gfx.js');
  const { FOCAL } = await import('../src/render/celestial.js');
  const cam = { p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] };
  const stub = () => ({ color: new Uint32Array(W * H), depth: new Float32Array(W * H), w: W, h: H });
  const m = { mesh: 'skiff', p: [0, 0, 0.03], f: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0], burnK: 1, id: 'a' };
  const run = (extra, old) => { SpaceRenderer.oldTrails = old; try { const R = new SpaceRenderer(); Object.assign(R, { R: stub(), ...extra }); for (const t of [3, 3.05, 3.1, 3.15]) R.plumes({ cam, t, models: [m] }); return R; } finally { SpaceRenderer.oldTrails = false; } };
  const A = run({ BL: new BlendList() }, false), A0 = run({ BL: new BlendList() }, true);
  assert.equal(A.BL.nd, A0.BL.nd, 'the processor\'s own: the switch changes nothing there');
  for (let i = 0; i < A.BL.nd * 8; i++) assert.equal(A.BL.discs[i], A0.BL.discs[i]);
  const L = new FxList(); L.begin(cam, W, H, FOCAL);
  const B = run({ FX: L, BL: null }, false);
  assert.ok(L.nsm > 0 && L.ngl === 0, `the trail as smoke spans (${L.nsm}), no glow without a boost`);
  const Bd = new BlendList(), onlyDiscs = new FxList(); onlyDiscs.begin(cam, W, H, FOCAL);
  onlyDiscs.D = L.D; onlyDiscs.nd = L.nd; onlyDiscs.toBlend(Bd);
  assert.ok(Bd.nd > 10 && Bd.nd < A.BL.nd, `the plume's discs (${Bd.nd}) without the old puffs (${A.BL.nd} with them)`);
  assert.ok(B.trails && B.trails.idx.size === 2, 'one trail each of the skiff\'s two nozzles');
  const m2 = { ...m, boost: true }, L2 = new FxList(); L2.begin(cam, W, H, FOCAL);
  SpaceRenderer.oldTrails = false; const R2 = new SpaceRenderer(); Object.assign(R2, { R: stub(), FX: L2, BL: null });
  for (const t of [3, 3.05, 3.1, 3.15]) { L2.clear(); R2.plumes({ cam, t, models: [m2] }); }
  assert.ok(L2.ngl > 0, 'boosting: the glow');
});
