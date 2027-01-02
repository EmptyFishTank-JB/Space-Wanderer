// The clouds' fullness (src/flight/weather.js, wx-ground.js, gpu-cloud-wx-glsl.js, gpu-cloud-layers-glsl.js): the ground under the weather on every world, the cumulus base and the stratus's flat top,
// the winds at real speeds with no daily jump, the near-eye murk, the pooled fog, the congestus, the fade of what is drawn after the clouds. The card's rules are built from the same numbers (checked here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data } from './helpers.mjs';
import { WX, cuBaseOf, lclOf, stratusTopOf, cloudTurns, cloudOffOf, weatherClock, congestusShare, fogPoolOf, fogCover, poolRun } from '../src/flight/weather.js';
import { WXG, coarseGround, NearGround, latticeOf, originOf, smoothTile } from '../src/flight/wx-ground.js';
import { WX_LIB, WXG_TEX } from '../src/flight/gpu-cloud-wx-glsl.js';
import { SEA_FS_CLOUDL, SEA_FS_CLOUDF, SEA_FS_VEIL } from '../src/flight/gpu-cloud-layers-glsl.js'; // (SEA_FS_CLOUDF: the fogs' own pass, docs/engine/d3d-shaders.md)
import { SH } from '../src/flight/gpu-sea.js';
import { TAB } from '../src/flight/gpu-ocean.js';
import { systemScene, relief, atLatLon, advance } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';

const sol = systemScene(MW1_SEED, 'real:sol', data.space, 958022640), earth = sol.byId.earth, mars = sol.byId.mars;
const tamsin = systemScene(MW1_SEED, mavisAt(MW1_SEED, data.space).systemId, data.space, 958022640).byId.pw;
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the clouds drift at a real wind, the same through a day\'s spin wrap, deterministic from the clock', () => {
  const R = earth.R * 1000, P = earth.period;
  const speed = ((cloudTurns(earth, 1000) - cloudTurns(earth, 0)) * 2 * Math.PI * R) / 1000;
  assert.ok(speed >= 10 && speed <= 30, `${speed} m/s at the surface level`);
  assert.ok(speed * WX.drift.high > speed * 1.5, 'faster aloft');
  // across many spin wraps the offset moves by the same small step each second: no jump where the spin wraps
  for (let k = 1; k < 5; k++) {
    const t = k * P, a = cloudOffOf(earth, t - 1), b = cloudOffOf(earth, t + 1);
    let d = b - a; d -= Math.round(d / 384) * 384;
    assert.ok(Math.abs(d) < 0.001, `${d} texels in 2 s at day ${k}`);
  }
  assert.ok(cloudOffOf(earth, 958022640) >= 0 && cloudOffOf(earth, 958022640) < 384);
  const spun = { ...earth, spin: earth.spin + 2 };
  assert.equal(cloudOffOf(spun, 958022640), cloudOffOf(earth, 958022640), 'not from the spin');
  const w = weatherClock(earth, 958022640);
  assert.ok(w >= 0 && w < WX.wind.evolveWrap);
  for (const m of [1, 2, 0.7, 1.4, 1.6]) assert.ok(Math.abs((m * WX.wind.evolveWrap) % 2560) < 1e-6 || Math.abs(((m * WX.wind.evolveWrap) % 2560) - 2560) < 1e-6, `the wrap is whole noise tables at rate ${m}`);
});

test('the cumulus base: 0.6 to 1.5 km up in fair weather, lower only on a truly humid coast, higher over deserts and plateaus', () => {
  for (const hum of [0.5, 0.6, 0.7, 0.8]) { const b = cuBaseOf(hum, 0.8); assert.ok(b >= 600 && b <= 1500, `${hum}: ${b}`); }
  assert.ok(cuBaseOf(0.95, 0, 0, 0, 0.3) < 600, 'a humid coast');
  assert.equal(cuBaseOf(0.95, 0, 0, 0, 0), WX.lcl.floor, 'inland, never under the floor');
  assert.equal(cuBaseOf(0.95, 0, 0, 0, 0.3) >= WX.lcl.coast, true);
  assert.ok(cuBaseOf(0.1, 0.8) > 2000, 'a desert');
  assert.ok(cuBaseOf(0.6, 0.8, 0, 3000) > cuBaseOf(0.6, 0.8, 0, 100) + 300, 'a plateau');
  assert.ok(lclOf(0.95) < lclOf(0.5));
  assert.ok(WX_LIB.includes(`mix(${WX.lcl.floor}.0, ${WX.lcl.coast}.0, smoothstep(0.75, 0.9, hum) * smoothstep(0.08, 0.3, seaW))`), 'the card\'s the same');
});

test('stratus has a flat top over the sea level: the same over hills and valleys, higher only with the region\'s own level', () => {
  assert.equal(stratusTopOf(0.5, 0), stratusTopOf(0.5, -50), 'over the sea it is over the sea level');
  assert.ok(stratusTopOf(0.9, 0) < stratusTopOf(0.3, 0));
  assert.ok(stratusTopOf(0.6, 1000) - stratusTopOf(0.6, 0) === 1000);
  assert.ok(stratusTopOf(0.95, 0, 1) <= WX.st.fogTop + 1);
  assert.ok(/h - \(w\.stTop - th\)|x = \(h - zb\) \/ max\(w\.stTop - zb, 1\.0\)/.test(WX_LIB));
  assert.ok(/w\.stTop = max\(0\.0, zt\)/.test(WX_LIB), 'from the coarse level, not the ground under the sample');
});

test('every world has a ground under its weather: Earth, with no climate map, is not at sea level everywhere', () => {
  assert.equal(earth.relief > 0, true);
  const C = coarseGround(earth);
  assert.equal(C.length, WXG.GW * WXG.GH * 4);
  let high = 0; for (let k = 0; k < C.length; k += 4) if (C[k] > 300) high++;
  assert.ok(high > 100, `${high} coarse cells over 300 m`);
  const i = 30, j = 40, at = atLatLon(earth, ((j + 0.5) / WXG.GH - 0.5) * Math.PI, ((i + 0.5) / WXG.GW) * 2 * Math.PI);
  assert.ok(Math.abs(C[(j * WXG.GW + i) * 4] - relief(earth, at) * 1000) < 0.5);
  assert.ok(coarseGround(tamsin).some((v) => v > 500));
});

test('the near tile: several km of smoothing, a floor under the ground, deterministic however you come to a place, made over frames', () => {
  let clock = 0;
  const now = () => (clock += 0.2);
  const run = (g, lat, lon) => { let t; for (let n = 0; n < 4000; n++) { t = g.update(earth, lat, lon, 1000, now); if (t && !g.job) break; } return t; };
  const a = run(new NearGround(), 0.5, 1.0);
  const g = new NearGround(); run(g, 0.5, 1.07); const b = run(g, 0.5, 1.0);
  const { d } = latticeOf(earth), { N } = WXG;
  let same = 0, n = 0;
  for (let j = 4; j < N - 4; j++) for (let i = 4; i < N - 4; i++) {
    const bi = a.i0 + i - b.i0, bj = a.j0 + j - b.j0;
    if (bi < 4 || bi >= N - 4 || bj < 4 || bj >= N - 4) continue;
    n++; if (Math.abs(a.data[(j * N + i) * 4] - b.data[(bj * N + bi) * 4]) < 0.01) same++;
  }
  assert.ok(n > 1000 && same === n, `${same}/${n}`);
  for (let k = 0; k < N * N; k++) assert.ok(a.data[k * 4 + 1] <= a.data[k * 4] + 0.5, 'the floor is under the ground');
  const o = originOf(earth, 0.5, 1.0);
  assert.ok(Math.abs((o.i0 + N / 2) * d - 1.0) < 8 * d && WXG.STEP <= 6 && WXG.STEP >= 2);
  // a little budget a frame: a later tile is not made at once
  const h = new NearGround(); run(h, 0.2, 0.2); let t = 0; const slow = () => (t += 10);
  h.update(earth, 0.2, 0.3, 1000, slow);
  assert.ok(h.job, 'still being made');
  assert.equal(new NearGround().update(earth, 0, 0, 900000, now), null, 'none from orbit');
  const flat = new Float32Array((N + 2 * WXG.MARGIN) ** 2).fill(7);
  assert.ok(smoothTile(flat).every((v, k) => (k % 4 < 2 ? Math.abs(v - 7) < 1e-4 : v === 0)));
});

test('the slots and the texels: the weather\'s ground under the light\'s tables, the block\'s new slots distinct', () => {
  assert.equal(WXG_TEX.y, TAB.H);
  assert.ok(WXG_TEX.nearX >= WXG.GW && WXG_TEX.nearX + WXG.N <= TAB.W && WXG_TEX.rows >= Math.max(WXG.GH, WXG.N));
  assert.equal(new Set([SH.CLV, SH.CLV2, SH.CLV3, SH.CLV4, SH.CLV5, SH.CLV6, SH.CLV7]).size, 7);
  assert.ok(/uS\[SH_CLV5\]/.test(WX_LIB) && /uS\[SH_CLV7\]\.w/.test(WX_LIB) && /texelFetch\(uTab/.test(WX_LIB));
  const d = read('src/flight/gpu-sea-draw.js');
  assert.equal((d.match(/this\.weatherSlots\((F|Fc), OO\);/g) || []).length, 3, 'the sea, the clouds alone and the ground\'s shade');
  assert.ok(!/readPixels/.test(read('src/flight/gpu-ocean-draw.js').split('weatherGround(body')[1].split('drawOcean')[0]), 'no readback');
});

test('near the eye a cloud is a real cloud: visibility about 130 m (a cumulonimbus 80 m), only within a few hundred meters, with wisps; a grayer light inside', () => {
  assert.equal(WX.near.vis, 130); assert.equal(WX.near.visCb, 80); assert.ok(WX.near.to <= 1000);
  assert.ok(SEA_FS_CLOUDL.includes(`WN_SIG = 3.9 / ${WX.near.vis}.0, WN_SIGCB = 3.9 / ${WX.near.visCb}.0`));
  assert.ok(/smoothstep\(WN_FROM, WN_TO, tj\)/.test(SEA_FS_CLOUDL) && /pd \/ 26\.0/.test(SEA_FS_CLOUDL) && /murk/.test(SEA_FS_CLOUDL));
  assert.ok(!/WN_SIG/.test(WX_LIB), 'the far looks and the ground\'s shade do not change');
  assert.ok(/min\(t \+ jit \* dsLast, max\(t, segEnd - 0\.5\)\)/.test(SEA_FS_CLOUDL), 'no sample past what hides it');
});

test('rain and thin cloud do not eat the step budget', () => {
  assert.ok(/if \(tj > WN_TO && d\.x \* ds < 0\.05\) ds = max\(ds, min\(0\.05 \/ d\.x, \(segEnd - t\) \/ float\(max\(1, steps \+ steps \/ 2 - nf\)\)\)\)/.test(SEA_FS_CLOUDL));
});

test('big cumulus: a congestus grid of 7-8 km cells, tops to 4-5 km, in clusters where the air is unstable and humid', () => {
  assert.ok(WX.cg.cell >= 7 && WX.cg.cell <= 8);
  const top = (cg, k) => 1200 + WX.cg.base + WX.cg.more * cg * k;
  assert.ok(top(1, 1.25) >= 4000 && top(1, 1.25) <= 5500);
  assert.ok(congestusShare(0.8, 0.8, 0.8) > 0.3);
  assert.equal(congestusShare(0.2, 0.8, 0.8), 0);
  assert.equal(congestusShare(0.8, 0.2, 0.8), 0);
  assert.equal(congestusShare(0.8, 0.8, 0.1), 0, 'gaps between the clusters');
  assert.ok(/933/.test(WX_LIB) && /q\.cg/.test(WX_LIB));
});

test('the pooled fog: the integral is the layer\'s own, its knob per world, on clear nights and at dawn', () => {
  for (const [h0, h1, zF, fall] of [[0, 500, 200, 60], [400, 100, 200, 100], [50, 60, 55, 20], [300, 300, 200, 50]]) {
    let s = 0; const n = 4000;
    for (let i = 0; i < n; i++) s += Math.max(0, Math.min(1, (zF - (h0 + (h1 - h0) * (i + 0.5) / n)) / fall + 0.5));
    assert.ok(Math.abs(s / n - poolRun(h0, h1, zF, fall)) < 0.01, `${h0}..${h1}`);
  }
  assert.ok(fogPoolOf(earth) && fogPoolOf(tamsin));
  assert.equal(fogPoolOf(mars), null);
  assert.equal(fogPoolOf({ ...earth, weather: { fogPool: false } }), null);
  assert.equal(fogPoolOf({ R: 1000, b: { atmosphere: 'thin', weather: { fogPool: { depth: 400 } } } }).depth, 400, 'a world\'s own (W3)');
  assert.ok(fogCover(0.85, 0.05, 0.2, 0.1) > 0.8, 'a clear dawn');
  assert.equal(fogCover(0.85, 0.6, 0.2, 0.1), 0, 'burnt off at noon');
  assert.equal(fogCover(0.85, 0.05, 0.9, 0.1), 0, 'not under a system');
  assert.ok(/wxPool\(o, v,/.test(SEA_FS_CLOUDF) && /smoothstep\(0\.14, 0\.42, lamG\)/.test(SEA_FS_CLOUDF)); // (the fogs are a pass of their own before the march now: docs/engine/d3d-shaders.md)
});

test('what is drawn after the clouds fades into them: after the city, by the march\'s own targets, your craft kept', () => {
  const r = read('src/flight/render.js');
  assert.ok(r.indexOf('this.cloudFadeOnCard(o)') > r.indexOf('this.cityOnCard(o, near)'));
  assert.ok(/S\.ownReach/.test(read('src/flight/render-post.js')));
  assert.ok(/zb <= surf \* 1\.02\) discard/.test(SEA_FS_VEIL) && /min\(k, 0\.7\)/.test(SEA_FS_VEIL));
  assert.ok(/tHalfC >= 2000\.0 \? vl \/ tHalfC : 0\.0/.test(SEA_FS_CLOUDL), 'a near cloud writes no depth');
});

test('a world\'s advance keeps its clouds where the clock says', () => {
  const sc = systemScene(MW1_SEED, 'real:sol', data.space, 958022640);
  advance(sc, 958022640 + 86400);
  assert.equal(cloudOffOf(sc.byId.earth, sc.mt), cloudOffOf(earth, 958022640 + 86400));
});
