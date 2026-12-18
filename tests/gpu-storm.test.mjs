// Blackwater's storm on the graphics card (GPU stage 3b, job 3: src/flight/gpu-storm.js, gpu-sea.js's storm patch, gpu-sea-glsl.js's SEA_FS_STORM, gpu-sea-draw.js's two draws), as far as Node can see it:
// the lightning's schedule is a pure function of the clock, the storm's own sea is a patch of the coast's anchor's plane (its three swell trains and its spectrum, weighted by the storm's reach: the
// card's waves inside the storm are the flight's own, sea.js seaSample), the block carries the storm's numbers, and the shaders hold the towers' march, the rain and the bolt. The card itself is tried in
// a browser: node tools/gpu-parity.mjs storm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { SpaceRenderer } from '../src/flight/render.js';
import { SH, SEA_FLOATS, AN, AN_STRIDE, MAX_ANCHORS, MAX_TRAINS, canDrawSea, packSea, waveAt, stormInReach, stormTrains, stormOnGrid } from '../src/flight/gpu-sea.js';
import { SEA_FS_STORM, SEA_FS_MESH, SEA_VS } from '../src/flight/gpu-sea-glsl.js';
import { lightningAt, strokeShape, stormW, stormWind, stormBlock, STORM_LOOK } from '../src/flight/gpu-storm.js';
import { seaSample } from '../src/flight/sea.js';
import { toBodyDir } from '../src/flight/sea-field.js';
import { BLACKWATER, stormWeight } from '../src/flight/coast.js';
import { coastShots } from '../dev/gpu-coast-shots.js';

const SHOTS = Object.fromEntries((await coastShots(data)).map((s) => [s.name, s]));
function frame(name) {
  const shot = SHOTS[name], R = new SpaceRenderer();
  R.render(null, { ...shot.opts(false), post: undefined }, 1);
  const pass = R.seaPass, view = { W: R.R.w, H: R.R.h, FOCAL: R.R.focal, scale: 1 };
  return { shot, R, F: pass.F, view, plan: canDrawSea(pass.F, null, view), body: pass.F.body };
}

test('the storm shots exist: by day from the air, by day from the water, at night with a stroke ahead of the eye', () => {
  for (const n of ['stormAir', 'stormSea', 'stormNight']) assert.ok(SHOTS[n] && SHOTS[n].kind === 'storm', n);
});

test('the lightning is a function of the clock alone: the same instant is the same stroke, strokes come in slots, a stroke is bright then over', () => {
  const eye = [-5500, 31500];
  for (const t of [0, 3.3, 1000.7, 466522.41]) assert.deepEqual(lightningAt(t, eye), lightningAt(t, eye));
  // the shape: the main stroke, returns, an afterglow; nothing before it, little after a second and a half
  assert.equal(strokeShape(-0.1), 0);
  assert.ok(strokeShape(0) > 0.99 && strokeShape(0.01) > strokeShape(0.1) * 0.9);
  assert.ok(strokeShape(0.13) > strokeShape(0.2), 'a return stroke lifts it again'); // (0.12 s: the first return)
  assert.ok(strokeShape(1.5) < 0.2);
  // over a stretch of the clock: a share of the slots have a stroke (STORM_LOOK.chance), each lit for a short while, brighter than 0.9 only at the stroke's start
  let lit = 0, strikes = new Set(), bright = 0, n = 0;
  for (let t = 0; t < 600; t += 0.05) { const L = lightningAt(t, eye); n++; if (L.k > 0) { lit++; strikes.add(L.n); } if (L.k > 0.9) bright++; assert.ok(L.k >= 0 && L.k <= 1); }
  const slots = 600 / STORM_LOOK.slot;
  assert.ok(strikes.size > slots * 0.4 && strikes.size < slots * 0.95, `${strikes.size} strokes in ${slots.toFixed(0)} slots`);
  assert.ok(lit / n > 0.05 && lit / n < 0.6, `lit ${(100 * lit / n).toFixed(1)}% of the time`); assert.ok(bright / n < 0.08, `bright ${(100 * bright / n).toFixed(1)}%`);
});

test('where a stroke falls: in the storm, some near the eye where the eye is under it, none near an eye that is far outside', () => {
  const inside = [-5500, 31500], outside = [-4000, -30000];
  let near = 0, total = 0;
  for (let s = 0; s < 4000; s++) {
    const L = lightningAt(s * STORM_LOOK.slot + 0.4, inside);
    if (L.k <= 0) continue;
    total++; assert.ok(stormW(L.x, L.y) > 0.05 || Math.hypot(L.x - inside[0], L.y - inside[1]) <= STORM_LOOK.nearMax * 1.01, 'in the storm or near the eye');
    if (Math.hypot(L.x - inside[0], L.y - inside[1]) <= STORM_LOOK.nearMax * 1.01) near++;
  }
  assert.ok(total > 1000 && near / total > 0.3 && near / total < 0.65, `${near} of ${total} near the eye`);
  for (let s = 0; s < 500; s++) { const L = lightningAt(s * STORM_LOOK.slot + 0.4, outside); if (L.k > 0) assert.ok(stormW(L.x, L.y) > 0, 'an eye outside the storm sees strokes in it only'); }
  assert.equal(stormW(BLACKWATER.x, BLACKWATER.y), 1); assert.equal(stormW(BLACKWATER.x + BLACKWATER.ax, BLACKWATER.y), 0);
  for (const [x, y] of [[0, 0], [-4000, 30000], [10000, 50000], [-30000, 42000]]) assert.ok(Math.abs(stormW(x, y) - stormWeight(x, y)) < 1e-12, 'the processor\'s own weight');
});

test('the wind the storm sets at a pixel: the open sea\'s at weight 0, Blackwater\'s 28 m/s at 1, the streaks and the spume rising with it', () => {
  const a = stormWind(8, 0), b = stormWind(8, 1), m = stormWind(8, 0.5);
  assert.equal(a.U, 8); assert.equal(b.U, BLACKWATER.U); assert.ok(m.U > 8 && m.U < 28);
  assert.ok(b.streak === 1 && b.spume === 1 && a.spume === 0 && a.streak > 0 && a.streak < 1);
  assert.ok(m.spume > 0 && m.spume < 1);
});

test('Blackwater is the card\'s now: the patch of the coast\'s anchor carries its own sea (a patch of its own on the same plane: its three swell trains and its spectrum), the eye\'s patch is the open one, the plan is ok', () => {
  for (const name of ['stormAir', 'stormSea', 'stormNight']) {
    const S = frame(name), P = S.plan;
    assert.ok(P.ok, `${name}: ${P.reason}`);
    const storm = P.anchors.filter((a) => a.storm), plain = P.anchors.filter((a) => !a.storm);
    assert.equal(storm.length, 1, `${name}: the storm's patch`); assert.ok(plain.some((a) => a.A === P.A0), 'the eye\'s own patch stays');
    assert.ok(P.anchors.length <= MAX_ANCHORS);
    const s = storm[0];
    assert.equal(s.A, P.A0, 'the coast\'s own anchor'); assert.deepEqual(s.w, plain.find((a) => a.A === P.A0).w, 'the same weights at the grid\'s corners');
    assert.notEqual(s.O, plain.find((a) => a.A === P.A0).O, 'its own spectrum'); assert.equal(s.O.cascades.length, 2);
    assert.equal(s.trains.length, 3); assert.ok(s.trains[0].lam >= s.trains[1].lam && s.trains[1].lam >= s.trains[2].lam, 'longest first, as sea-draw.js farS has them');
    assert.equal(stormTrains(P.A0), s.trains);
    assert.ok(stormInReach(s, S.F.XY0));
  }
});

test('the storm is not drawn where it is not in reach: the ocean station and the reef\'s coast have no storm patch (and the reef frames are as they were)', () => {
  const R = new SpaceRenderer(), shot = SHOTS.coastStation;
  R.render(null, { ...shot.opts(false), post: undefined }, 1);
  const P = canDrawSea(R.seaPass.F, null, { W: R.R.w, H: R.R.h, FOCAL: R.R.focal, scale: 1 });
  assert.ok(P.ok && P.anchors.every((a) => !a.storm));
  const reef = frame('coastReef');
  assert.ok(reef.plan.ok, reef.plan.reason);
  // (the reef's eye is 160 m off the coast's middle, the storm's nearest edge 12 km up: its far trains reach there: a storm patch, with a weight of nothing at the eye's own place until the far sea)
  assert.equal(stormWeight(reef.F.XY0[0], reef.F.XY0[1]), 0);
  // (its far trains are in the far sea's reach, so its swell's trains are a patch; its reach is not on the grids, so its spectrum is not worked out or sent: trains only, S.z 2)
  const sp = reef.plan.anchors.find((a) => a.storm), Br = packSea(reef.F, reef.plan, reef.view, new Float64Array(SEA_FLOATS));
  assert.ok(sp && !sp.windOn); assert.equal(Br[(SH.AN + reef.plan.anchors.indexOf(sp) * AN_STRIDE + AN.S) * 4 + 2], 2);
  assert.ok(stormOnGrid({ ...sp, P0: [-4000, 20000], M: [1, 0, 0, 1], span: 1000 }) && !stormOnGrid({ ...sp, P0: [0, 0], M: [1, 0, 0, 1], span: 1000 }));
});

test('the block: the patch\'s plane\'s point, its flags, its trains moved onto the eye\'s plane, the storm\'s middle, the flash; every number finite, the block under a uniform block\'s limit', () => {
  const S = frame('stormNight'), P = S.plan, B = packSea(S.F, P, S.view, new Float64Array(SEA_FLOATS));
  assert.ok(SEA_FLOATS * 4 <= 16384 && AN_STRIDE * MAX_ANCHORS < SEA_FLOATS / 4);
  const g = (j, k) => B[j * 4 + k], base = (k) => SH.AN + k * AN_STRIDE;
  const ki = P.anchors.findIndex((a) => a.storm), pi = P.anchors.findIndex((a) => a.A === P.A0 && !a.storm);
  assert.ok(ki >= 0 && pi >= 0 && ki !== pi);
  assert.equal(g(base(ki) + AN.S, 2), 1); assert.equal(g(base(ki) + AN.S, 3), 1, 'the eye\'s own anchor\'s storm: its trains reach past the grids');
  assert.equal(g(base(pi) + AN.S, 2), 0); assert.equal(g(base(pi) + AN.S, 3), 0);
  assert.equal(g(base(ki) + AN.P, 3), 3, 'three trains'); assert.ok(g(base(pi) + AN.P, 3) >= 1);
  // the point of the patch's plane under the eye (the same plane here): the eye's own place, in meters
  assert.ok(Math.abs(g(base(ki) + AN.S, 0) - S.F.XY0[0]) < 1e-3 && Math.abs(g(base(ki) + AN.S, 1) - S.F.XY0[1]) < 1e-3);
  for (let i = 0; i < 3; i++) { const t = base(ki) + AN.TR + 2 * i; assert.ok(g(t, 2) > 0 && g(t + 1, 1) > 0 && g(t, 3) >= 0 && g(t, 3) < 2 * Math.PI); if (i) assert.ok(g(t + 1, 1) <= g(t - 1, 1)); }
  // the storm's numbers: its middle ahead (north of the eye, 16.5 km), the flash from the stroke at this clock
  const sb = stormBlock(S.F, S.F.XY0);
  assert.ok(sb && Math.abs(sb.storm[1] - 16500) < 5);
  for (const [j, v] of [[SH.STORM, sb.storm], [SH.STORM2, sb.storm2], [SH.STORM3, sb.storm3]]) for (let q = 0; q < 4; q++) assert.equal(g(j, q), v[q]);
  assert.ok(g(SH.STORM2, 2) > 0.5, `the stroke is on at this instant: ${g(SH.STORM2, 2)}`);
  assert.ok(Math.hypot(g(SH.STORM3, 0), g(SH.STORM3, 1)) > 1000 && Math.hypot(g(SH.STORM3, 0), g(SH.STORM3, 1)) < 8000, 'the bolt\'s foot within a few km of the eye');
  for (let k = 0; k < SEA_FLOATS; k++) assert.ok(Number.isFinite(B[k]), `block ${k}`);
  // in 32 bits as the card holds it
  const B32 = packSea(S.F, P, S.view, new Float32Array(SEA_FLOATS));
  for (let k = 0; k < SEA_FLOATS; k++) assert.ok(Number.isFinite(B32[k]));
});

test('the card\'s waves in the storm are the flight\'s own: the open swell, Blackwater\'s three trains and its 28 m/s sea, weighted by its reach, against sea.js seaSample (what the flight, the pool and the races stand on)', () => {
  const S = frame('stormSea'), P = S.plan, A0 = P.A0;
  for (const a of P.anchors) for (const c of a.O.cascades) c.surface(S.F.mt, a.O.foamK);
  const B = packSea(S.F, P, S.view, new Float64Array(SEA_FLOATS)), wind = P.anchors.map((a) => a.O.cascades);
  let e2 = 0, p2 = 0, n = 0, worst = 0, wmax = 0, wmin = 1, stormOnly = 0;
  for (let i = 0; i < 120; i++) {
    const dx = Math.sin(i * 5.1) * 3000 + 1200, dy = Math.cos(i * 2.9) * 3000 + 2500, d = [0, 0, 0];
    toBodyDir(A0, S.F.XY0[0] + dx, S.F.XY0[1] + dy, d);
    const w = stormWeight(S.F.XY0[0] + dx, S.F.XY0[1] + dy);
    wmax = Math.max(wmax, w); wmin = Math.min(wmin, w);
    const ph = seaSample(S.body, d, S.F.mt, {}), g = waveAt(B, dx, dy, 2, wind, 1);
    e2 += (g.h - ph.h) ** 2; p2 += ph.h ** 2; n++; worst = Math.max(worst, Math.abs(g.h - ph.h));
  }
  // (points 3 km round the eye, 4 to 9 km into the storm's southern part: the weights run from a little to most of it)
  assert.ok(wmax > 0.15 && wmin < wmax, `weights ${wmin.toFixed(2)}..${wmax.toFixed(2)}`);
  const err = Math.sqrt(e2 / n), size = Math.sqrt(p2 / n);
  assert.ok(size > 0.8, `a big sea: ${size.toFixed(2)} m rms`);
  assert.ok(err < 0.35 * size, `against seaSample: ${err.toFixed(2)} m rms (worst ${worst.toFixed(2)}) over ${size.toFixed(2)} m of sea`);
  void stormOnly;
  // without Blackwater's patch the card's sea is the open one: further from the flight's
  const P2 = { ...P, anchors: P.anchors.filter((a) => !a.storm) }, B2 = packSea(S.F, P2, S.view, new Float64Array(SEA_FLOATS)), wind2 = P2.anchors.map((a) => a.O.cascades);
  let e0 = 0;
  for (let i = 0; i < 120; i++) { const dx = Math.sin(i * 5.1) * 3000 + 1200, dy = Math.cos(i * 2.9) * 3000 + 2500, d = [0, 0, 0]; toBodyDir(A0, S.F.XY0[0] + dx, S.F.XY0[1] + dy, d); e0 += (waveAt(B2, dx, dy, 2, wind2).h - seaSample(S.body, d, S.F.mt, {}).h) ** 2; }
  assert.ok(Math.sqrt(e0 / 120) > err * 1.25, `the open sea alone is further off (${Math.sqrt(e0 / 120).toFixed(2)} against ${err.toFixed(2)})`);
});

test('the shaders carry the storm: the sea\'s patches weigh by Blackwater\'s reach, the pixel reads its wind from it and a stroke lights the water; the storm\'s pass marches the towers, the rain and the bolt, in two draws', () => {
  for (const src of [SEA_VS, SEA_FS_MESH, SEA_FS_STORM]) { assert.match(src, /float stormWG\(vec2 xy\)/); assert.match(src, /float anStorm\(int k, vec2 d\)/); assert.match(src, new RegExp(`#define AN_S ${AN.S}\\b`)); }
  assert.match(SEA_FS_MESH, /gStorm = anStorm\(ks, d\)/); assert.match(SEA_FS_MESH, /U = mix\(U, STORM_U, gStorm\)/); assert.match(SEA_FS_MESH, /uS\[SH_STORM2\]\.z/);
  assert.match(SEA_FS_STORM, /uniform int uMode/); assert.match(SEA_FS_STORM, /float rainAt\(/); assert.match(SEA_FS_STORM, /float boltJag\(/); assert.match(SEA_FS_STORM, /float twTop\(/); assert.match(SEA_FS_STORM, /if \(uMode == 1\)/);
  assert.match(SEA_FS_STORM, /gl_FragDepth = iz \/ \(1\.0 \+ iz\)/); assert.match(SEA_FS_STORM, /STORM_DIR/);
  assert.match(SEA_FS_STORM, /const float TW_BASE = 700\.0, TW_TOP = 10500\.0/);
  assert.equal(MAX_TRAINS, 16);
});
