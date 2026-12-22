// The clocks the graphics card is given (src/flight/card-time.js): mission time is about 958,000,000 s, where a float32 steps by 64 s, so every time slot the card reads is reduced
// in float64 first. Checked here: every packed slot resolves 0.05 s, rain and streaks move by what they should in a second, a lightning flash lasts its 0.3 s, and the wraps have no seam.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { basesIn } from '../src/space/ports.js';
import { systemScene, v3, fromBody } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { DETAIL } from '../src/flight/sea-draw.js';
import { SH, SFLAG, SEA_FLOATS, canDrawSea, packSea } from '../src/flight/gpu-sea.js';
import { packCloudBlock } from '../src/flight/gpu-cloud3d.js';
import { lightningAt, stormBlock, STORM_LOOK } from '../src/flight/gpu-storm.js';
import { BLACKWATER } from '../src/flight/coast.js';
import { SMOKE_LIFE } from '../src/flight/gpu-lights-glsl.js';
import { SEA_FS_STORM, SEA_FS_MESH } from '../src/flight/gpu-sea-glsl.js';
import { SEA_FS_CLOUDL } from '../src/flight/gpu-cloud-layers-glsl.js';
import * as CT from '../src/flight/card-time.js';

const START = 958022640, FAR = 2e9;
const F32 = Math.fround;

const ST = (() => {
  const s = fresh('ocean-station-tests');
  for (const c of neighbors(s.space.galaxySeed, s.space.pos, 400, data.space)) { if (basesIn(s.space.galaxySeed, c.id, data.space).some((x) => x.ocean)) return { seed: s.space.galaxySeed, id: c.id }; }
  return null;
})();
/** The ocean station's frame (as tests/gpu-sea.test.mjs has it) at mission time mt. */
function station(mt) {
  const sc = systemScene(ST.seed, ST.id, data.space, mt), base = sc.bases.find((b) => b.ocean), body = sc.byId[base.bodyId];
  sc.mt = mt;
  const P0 = v3.add(body.c, v3.mul(fromBody(body, base.nb), body.R + base.h)), f = fromBody(body, base.f), r = fromBody(body, base.r), u = fromBody(body, base.u);
  const pt = (q) => v3.add(P0, v3.mul(v3.add(v3.add(v3.mul(f, q[0]), v3.mul(r, q[1])), v3.mul(u, q[2])), 0.001));
  const P = pt([-60, 232, 34]), d = v3.norm(v3.sub(pt([-161.2, 161.2, 6]), P));
  const cam = { p: P, ...ortho(d, u) }, R = new SpaceRenderer();
  R.render(null, { scene: sc, sky: null, cam, t: 20, orbits: false }, 1);
  const view = { W: R.R.w, H: R.R.h, FOCAL: R.R.focal, scale: 1 };
  return { F: R.seaPass.F, view, plan: canDrawSea(R.seaPass.F, null, view) };
}
const S = station(START);
/** The sea block at mission time mt (the card's float32), the frame's clock and drift set as sea-draw.js setup sets them. */
function pack(mt) {
  const F = { ...S.F, mt, drift: 0.03 * S.F.U * mt };
  return packSea(F, S.plan, S.view, new Float32Array(SEA_FLOATS));
}
const slot = (B, j) => [0, 1, 2, 3].map((k) => B[j * 4 + k]);

test('every time slot of the sea\'s block resolves 0.05 s at the career\'s start and at 2e9 s, where the raw time does not move at all', () => {
  assert.ok(S.plan.ok, S.plan.reason);
  assert.ok(Math.abs(S.F.drift - 0.03 * S.F.U * START) < 1, 'the frame\'s drift is 0.03 U mt');
  for (const mt of [START, FAR]) {
    assert.equal(F32(mt), F32(mt + 0.5), 'the raw mission time is stuck in a float32');
    const a = pack(mt), b = pack(mt + 0.05);
    for (const [name, k] of [['lace', 0], ['wash', 1], ['surf', 2], ['washPhase', 3]]) assert.notEqual(a[SH.TIME * 4 + k], b[SH.TIME * 4 + k], `${name} at ${mt}`);
    for (const k of [0, 1]) assert.notEqual(a[SH.TIME2 * 4 + k], b[SH.TIME2 * 4 + k], `drift ${k} at ${mt}`);
    for (const k of [0, 1, 2, 3]) assert.notEqual(a[SH.RAIN * 4 + k], b[SH.RAIN * 4 + k], `rain ${k} at ${mt}`);
    assert.notEqual(a[SH.CCOL * 4 + 3], b[SH.CCOL * 4 + 3], `the cloud lightning's clock at ${mt}`);
    // nothing else in the slots that used to carry the raw time
    assert.equal(a[SH.FLG * 4 + 3], 0); assert.equal(a[SH.WIND * 4 + 2], 0);
    for (let j = 0; j < a.length; j++) assert.ok(Math.abs(a[j]) < 1e8, `slot ${j >> 2}.${j & 3} holds a huge number at ${mt}: ${a[j]}`);
  }
});

test('the cloud pass\'s block (a world with no sea), the air\'s, and the city\'s clocks resolve 0.05 s too', () => {
  for (const mt of [START, FAR]) {
    const cloud = (t) => packCloudBlock({ ...S.F, mt: t, body: { atmosphere: 'breathable', b: {} }, tex: null, skyC: [0, 0, 0], skyA: 0, skyK: 0, atmo: 0, beta: 0, sheetK: 0, clouds: false, cf: [0, 0, 1], cr: [1, 0, 0], cu: [0, 1, 0], L: [0, 0, 1], Et: [1, 0, 0], Nt: [0, 1, 0], Ut: [0, 0, 1], Lt: [0, 0, 1], CC: [1, 1, 1], wOrb: 0, curve: 0, H: 100, Rm: 6e6, above: false, limb: null, rimC: null }, S.view, SH, SFLAG, new Float32Array(SEA_FLOATS), 0);
    const a = cloud(mt), b = cloud(mt + 0.05);
    assert.notEqual(a[SH.CCOL * 4 + 3], b[SH.CCOL * 4 + 3]);
    // (session-time clocks: the same reductions, tried at the same sizes)
    for (const [name, fn] of [['tw', (t) => CT.airPhase(t * 0.16)], ['boil', (t) => CT.airPhase(t * 0.02)], ['sign', CT.signClock], ['sway', CT.swayClock], ['smoke', (t) => t % SMOKE_LIFE]]) {
      assert.notEqual(F32(fn(mt)), F32(fn(mt + 0.05)), `${name} at ${mt}`);
    }
    // (the flicker ticks are whole numbers the float holds exactly)
    assert.equal(F32(CT.tickClock(mt, 8)), CT.tickClock(mt, 8));
    assert.equal(CT.tickClock(mt + 1, 8), (CT.tickClock(mt, 8) + 8) % (1 << 24));
  }
});

test('the bolt\'s stroke number goes as a small whole number, one each stroke', () => {
  for (const mt of [START, FAR]) {
    const sb = stormBlock({ ...S.F, mt, stormXY: { x: 0, y: 0, ce: [1, 0], cn: [0, 1] } }, [0, 0]), n = sb.storm3[2];
    assert.ok(Number.isInteger(n) && n >= 0 && n < CT.BOLT_WRAP, `n ${n}`);
    assert.equal(F32(n), n);
    assert.equal(CT.boltStroke(Math.floor(mt / STORM_LOOK.slot) + 1), (CT.boltStroke(Math.floor(mt / STORM_LOOK.slot)) + 1) % CT.BOLT_WRAP);
  }
});

// ───────── twins of the shaders' arithmetic (detailN, fade2G, rainAt, the streaks, the jag, wxFlash), in float64 on the card's float32 numbers ─────────
function detailN(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  let a = x - i, b = y - j;
  a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
  const i0 = i & 255, i1 = (i + 1) & 255, r0 = (j & 255) * 256, r1 = ((j + 1) & 255) * 256;
  const p = DETAIL[r0 + i0] + (DETAIL[r0 + i1] - DETAIL[r0 + i0]) * a, q = DETAIL[r1 + i0] + (DETAIL[r1 + i1] - DETAIL[r1 + i0]) * a;
  return p + (q - p) * b;
}
const fade2G = (x, y, t) => { const fr = t - Math.floor(t), a = detailN(x + Math.floor(t) * 17.3, y), b = detailN(x + Math.floor(t + 1) * 17.3, y); return a + (b - a) * fr * fr * (3 - 2 * fr); };
const DIR = [Math.cos(BLACKWATER.dir), Math.sin(BLACKWATER.dir)];
function rain(B, px, py, z) {
  const d = slot(B, SH.RAIN), qx = (px + DIR[0] * z * STORM_LOOK.drift) / STORM_LOOK.rainCell, qy = (py + DIR[1] * z * STORM_LOOK.drift) / STORM_LOOK.rainCell;
  return 0.62 * detailN(qx + d[0] + 71, qy + d[1] + 9) + 0.38 * detailN(qx * 3.1 + d[2] + 5, qy * 3.1 + d[3] + 40);
}
const POINTS = Array.from({ length: 40 }, (_, i) => [Math.sin(i * 7.7) * 900, Math.cos(i * 3.1) * 700, 100 + i * 9]);

test('two frames 1 s apart move the rain downwind by its drift (9 m/s) and the streaks by 0.03 U', () => {
  assert.ok(/detailN\(q\.x \+ d\.x \+ 71\.0, q\.y \+ d\.y \+ 9\.0\)/.test(SEA_FS_STORM) && /q\.x \* 3\.1 \+ d\.z/.test(SEA_FS_STORM), 'the twin below is the shader\'s');
  assert.ok(/alongW \* 0\.035 - uS\[SH_TIME2\]\.x/.test(SEA_FS_MESH), 'the streaks take the drift off the noise');
  const A = pack(START), B = pack(START + 1), v = STORM_LOOK.windDrift;
  let moved = 0, followed = 0;
  for (const [x, y, z] of POINTS) {
    moved = Math.max(moved, Math.abs(rain(B, x, y, z) - rain(A, x, y, z)));
    followed = Math.max(followed, Math.abs(rain(B, x + DIR[0] * v, y + DIR[1] * v, z) - rain(A, x, y, z)));
  }
  assert.ok(moved > 0.005, `the rain moves (${moved})`);
  assert.ok(followed < 0.001, `it moves 9 m downwind (off by ${followed})`);
  const d = 0.03 * S.F.U;
  for (const [j, scale] of [[0, CT.STREAK_SCALE], [1, CT.SPUME_SCALE]]) {
    const off = (C) => C[SH.TIME2 * 4 + j], at = (C, along) => detailN(along * scale - off(C) + 149, 3.7);
    let step = off(B) - off(A); step -= 256 * Math.round(step / 256);
    assert.ok(Math.abs(step - d * scale) < 1e-4, `streak ${j}: ${step} cells a second, expected ${d * scale}`);
    for (let along = -200; along < 200; along += 37) assert.ok(Math.abs(at(B, along + d) - at(A, along)) < 1e-4);
  }
});

test('the foam\'s lace, the shore\'s wash and the surf change in a frame at the career\'s start, as they did with small times', () => {
  const A = pack(START), B = pack(START + 0.5);
  for (const k of [0, 1, 2]) {
    let diff = 0;
    for (let i = 0; i < 40; i++) diff = Math.max(diff, Math.abs(fade2G(i * 1.9, i * 0.7, B[SH.TIME * 4 + k]) - fade2G(i * 1.9, i * 0.7, A[SH.TIME * 4 + k])));
    assert.ok(diff > 0.01, `clock ${k} draws a changed lace (${diff})`);
  }
});

test('the card\'s clouds flash for about 0.3 s, not for 64', () => {
  assert.ok(SEA_FS_CLOUDL.includes(`float P = ${CT.FLASH_WRAP}.0 / floor(${CT.FLASH_WRAP}.0 / (5.0 + 9.0 * fract(q.cbid * 7.31)) + 0.5)`), 'the twin below is the shader\'s');
  const fract = (x) => x - Math.floor(x);
  const flash = (cbid, t) => {
    const P = CT.FLASH_WRAP / Math.floor(CT.FLASH_WRAP / (5 + 9 * fract(cbid * 7.31)) + 0.5), u = ((t + P * fract(cbid * 13.7)) % P + P) % P;
    return Math.exp(-u * 11) + (u >= 0.15 ? 0.7 * Math.exp(-Math.abs(u - 0.2) * 16) : 0);
  };
  const longest = (clock) => {
    let worst = 0, on = 0;
    for (const id of [0.13, 0.47, 0.81]) for (let i = 0; i < 20000; i++) {
      if (flash(id, F32(clock(START + i * 0.01))) > 0.1) { on += 0.01; worst = Math.max(worst, on); } else on = 0;
    }
    return worst;
  };
  const now = longest(CT.flashClock), before = longest((t) => t);
  assert.ok(now > 0.15 && now < 0.45, `a flash lasts ${now} s`);
  assert.ok(before > 30, `the raw time would hold it lit for ${before} s`);
});

test('the wraps have no seam: each clock carries on the same across its own period', () => {
  const near = (period, f) => { const at = Math.ceil(START * 1 / period) * period; return [at - 1e-4, at + 1e-4].map(f); };
  const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) < tol, `${what}: ${a} then ${b}`);
  // foam, wash, surf: a whole FOAM_WRAP of the effect's clock
  for (const r of Object.values(CT.FOAM_RATE)) {
    const [a, b] = near(CT.FOAM_WRAP / r, (t) => CT.foamClock(t, r));
    assert.ok(a > CT.FOAM_WRAP - 1 && b < 1, `rate ${r} wrapped: ${a}, ${b}`);
    for (let i = 0; i < 20; i++) close(fade2G(i * 2.3, i * 0.9, a), fade2G(i * 2.3, i * 0.9, b), 0.001, 'lace');
  }
  close(Math.sin(1 - CT.washPhase(START - 1e-4)), Math.sin(1 - CT.washPhase(START + 1e-4)), 1e-3, 'the wash\'s swing');
  // rain: an offset wraps at 256 cells (the table's own period), whenever that happens
  let t = START, prev = CT.rainOffsets(t);
  for (let i = 0; i < 4; i++) {
    let cur = prev, k = 0;
    while (!cur.some((v, j) => Math.abs(v - prev[j]) > 128)) { t += 1; cur = CT.rainOffsets(t); if (++k > 60000) assert.fail('no wrap'); }
    const a = CT.rainOffsets(t - 1), b = CT.rainOffsets(t);
    for (let p = 0; p < 10; p++) close(detailN(p * 3.1 + a[0], p * 1.7 + a[1]), detailN(p * 3.1 + b[0] + Math.cos(BLACKWATER.dir) * 9 / 360, p * 1.7 + b[1] + Math.sin(BLACKWATER.dir) * 9 / 360), 0.001, 'rain');
    prev = cur;
  }
  // the streaks' offset: the same noise either side of the table's edge
  close(detailN(5 - CT.driftOffset(256 / CT.STREAK_SCALE - 0.001, CT.STREAK_SCALE), 3), detailN(5 - CT.driftOffset(256 / CT.STREAK_SCALE + 0.001, CT.STREAK_SCALE), 3), 0.001, 'streaks');
  // the bolt: stroke n and n + BOLT_WRAP draw the same jag
  const jag = (z, n) => (detailN(z / 120 + n * 3.7, n * 1.3 + 0.5) - 0.5) * 260 + (detailN(z / 33 + n * 7.1, n * 2.9 + 3.5) - 0.5) * 70;
  for (let n = 3; n < 2560; n += 271) for (const z of [20, 210, 430]) close(jag(z, n), jag(z, n + CT.BOLT_WRAP), 0.01, 'jag');
  // the air's noise: 32-cell tiles, so a whole AIR_WRAP of drift (and of the 0.6 and 2.2 times it) is the same
  for (const k of [1, 0.6, 2.2]) assert.ok(Math.abs((CT.AIR_WRAP * k) % 32) < 1e-9 || Math.abs(((CT.AIR_WRAP * k) % 32) - 32) < 1e-9, `air ${k}`);
  // the city's: the blink and the sway the same across the wrap
  const blink = (t) => Math.sin(2 * Math.PI * 0.7 * CT.signClock(t));
  close(blink(1000 - 1e-4), blink(1000 + 1e-4), 1e-3, 'sign');
  close(Math.sin(2.1 * CT.swayClock(20 * Math.PI - 1e-5)), Math.sin(2.1 * CT.swayClock(20 * Math.PI + 1e-5)), 1e-3, 'sway');
  close(Math.sin(5.3 * CT.swayClock(20 * Math.PI - 1e-5)), Math.sin(5.3 * CT.swayClock(20 * Math.PI + 1e-5)), 1e-3, 'sway 2');
});

test('the lightning\'s schedule itself stays short in float64 at the career\'s start', () => {
  let worst = 0, on = 0;
  for (let i = 0; i < 60000; i++) { if (lightningAt(START + i * 0.01).k > 0.2) { on += 0.01; worst = Math.max(worst, on); } else on = 0; }
  assert.ok(worst > 0.05 && worst < 1.2, `${worst}`);
});
