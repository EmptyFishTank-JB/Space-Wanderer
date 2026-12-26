// The seabed (card only): the terrain continues under the water everywhere (world3d.js bedDepthM / floorAt: shelves, slopes, plains, ridges, trenches from the plates; a deep made floor on a water world; a shelf by
// the coast's distance on a sea with no plates), the near mesh draws it (gpu-ground.js crispVerts / staticTris with `seabed`), relief() still holds the sea flat for the floating and landing rules, and the underwater
// pass (gpu-under.js, gpu-under-glsl.js, gpu-under-draw.js) is planned and built in Node as far as Node can see. The pictures: tools/seabed-shots.mjs, docs/worlds/near/seabed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, atLatLon, v3, relief, wetAt, bedDepthM, floorAt, floorUnder, seaBedAt, abyssM, SEA_H } from '../src/flight/world3d.js';
import { coastFrame, coastToBody, coastPlateau } from '../src/flight/coast.js';
import { groundGrids, groundMemo } from '../src/flight/ground.js';
import { bodyTexture } from '../src/render/celestial.js';
import { crispVerts, staticTris, TRIS } from '../src/flight/gpu-ground.js';
import { gpuSeabedWanted, gpuFillWanted } from '../src/render/gpu/context.js';
import { planUnder, UH, UNDER_FLOATS, waterOf } from '../src/flight/gpu-under.js';
import { UNDER_FS } from '../src/flight/gpu-under-glsl.js';

const earth = () => { const sc = systemScene(MW1_SEED, 'mw1:-1.-7.3.2', data.space, 0); return { sc, body: sc.byId.p4 }; };
const damian = () => { const at = mavisAt(MW1_SEED, data.space), sc = systemScene(MW1_SEED, at.systemId, data.space, 0); return { sc, body: sc.bodies.find((b) => b.b && b.b.authored === 'damian') }; };
const sample = (body, n, f) => { for (let i = 0; i < n; i++) f(atLatLon(body, Math.asin(((i * 0.6180339887) % 1) * 2 - 1), ((i * 0.7548776662) % 1) * Math.PI * 2)); };

test('the sea has a floor under it on a world with plates: below zero where the water is, none on land, and the floor and relief() agree on land and differ only by the water', () => {
  const { body } = earth();
  let wet = 0, dry = 0, shelf = 0, deep = 0, max = 0;
  sample(body, 3000, (n) => {
    const d = bedDepthM(body, n), w = wetAt(body, n);
    if (!w) { dry++; assert.equal(d, null, 'no depth on land'); assert.equal(floorAt(body, n), relief(body, n), 'on land the floor is the ground'); return; }
    wet++;
    assert.ok(d >= 1.5 && d <= 14000, `a depth in range (${d})`);
    assert.equal(relief(body, n), SEA_H, 'relief() still holds the sea flat: the floating and landing rules are as they were');
    assert.ok(Math.abs(floorAt(body, n) + d / 1000) < 1e-12 && floorAt(body, n) < relief(body, n));
    if (d < 200) shelf++;
    if (d > 3000) deep++;
    max = Math.max(max, d);
  });
  assert.ok(wet > 500 && dry > 300);
  assert.ok(shelf > 0, 'a shelf of tens to hundreds of meters');
  assert.ok(deep / wet > 0.3, `abyssal plains of kilometers hold much of the ocean (${deep} of ${wet})`);
  assert.ok(max > 5000, `trenches past five kilometers (${max.toFixed(0)} m)`);
});

test('the floor is the terrain\'s own: bedDepthM is seaBedAt below the water on a world with plates, and a point just off the coast is shallow', () => {
  const { body } = earth();
  sample(body, 400, (n) => { if (wetAt(body, n)) assert.equal(bedDepthM(body, n), Math.max(1.5, Math.min(14000, -seaBedAt(body, n) * 1000))); });
  assert.equal(bedDepthM(body, [1, 0, 0], true) == null, false, 'a known-wet point is not looked up again');
});

test('a water world\'s floor is deep, made here, scaled to its relief, and Damian\'s reef keeps its own shelf and falls away from its edge to the deep', () => {
  const { body } = damian();
  assert.ok(body && body.type === 'water_world');
  let sum = 0, n = 0, min = 1e9;
  sample(body, 1500, (q) => { const d = bedDepthM(body, q); if (d != null) { sum += d; n++; min = Math.min(min, d); } });
  assert.ok(n > 1400);
  assert.ok(sum / n > 2000 && sum / n < 6000, `a deep ocean (mean ${(sum / n).toFixed(0)} m)`);
  assert.ok(min > 300, `no shoal far from the reef (${min.toFixed(0)} m)`);
  assert.ok(abyssM(body) >= 1500 && abyssM(body) <= 5200);
  assert.ok(coastFrame(body));
  const pl = coastPlateau(body), at = (x) => bedDepthM(body, coastToBody(body, x, 0));
  assert.ok(at(1500) < 60, 'the reef is shallow');
  assert.ok(Math.abs(at(2990) - at(3010)) < 8, 'no step at the reef patch\'s edge');
  assert.ok(Math.abs(at(3010) - pl) < 10 && at(30000) > pl && at(70000) > 1500, 'the shelf drops to the plain by 60 km');
  for (let x = 3000; x < 90000; x += 1500) assert.ok(Math.abs(at(x + 1500) - at(x)) < 900, 'a slope, not a cliff, down the shelf');
  assert.equal(relief(body, coastToBody(body, 60000, 0)), SEA_H);
});

test('floorUnder gives the floor and the water over it under a world point', () => {
  const { sc, body } = earth();
  let done = 0;
  sample(body, 200, (q) => {
    if (!wetAt(body, q) || done) return;
    const p = v3.add(body.c, v3.mul(q, body.R - 0.03)), F = floorUnder(sc, p);
    assert.equal(F.body.id, body.id);
    assert.ok(F.depth > 0 && F.floor < 0 && F.alt > -0.0001, 'the floor under a point in the water is below it');
    done++;
  });
  assert.ok(done);
});

test('the mesh covers the seabed: with it every sea vertex of a ring is at its real floor and the sea\'s own triangles are drawn; without it the all-water triangles are left to the sea as before', () => {
  const { sc, body } = earth(), tex = bodyTexture(body.b, sc.texSeed);
  let spot = null;
  for (let k = 0; k < 360 && !spot; k++) { const n = atLatLon(body, 0.3, (k / 360) * Math.PI * 2); if (!wetAt(body, n)) continue; spot = n; }
  assert.ok(spot);
  const grids = groundGrids(body, spot, 3);
  let skip0 = 0, skip1 = 0, drawnSea = 0;
  for (const g of grids) {
    const M = groundMemo(body, g, 3), B = crispVerts(body, g, M, null, true);
    assert.ok(B.depth, 'a floor for every sea vertex');
    for (let v = 0; v < g.n * g.n; v++) if (M.sea[v]) { assert.ok(B.depth[v] >= 1.5 && B.depth[v] <= 14000); assert.ok(Math.abs(B.h[v] + B.depth[v]) < 1e-3 * Math.max(1, B.depth[v]) + 1e-3); }
    const S0 = staticTris(body, tex, g, 3, [120, 100, 90], true, false), S1 = staticTris(body, tex, g, 3, [120, 100, 90], true, true);
    assert.equal(S1.T.length, TRIS * 17 * 4);
    for (let t = 0; t < TRIS; t++) { skip0 += S0.skip[t]; skip1 += S1.skip[t]; if (S0.skip[t] && !S1.skip[t]) drawnSea++; }
  }
  assert.equal(skip1, 0, 'with the seabed nothing is left out');
  assert.ok(skip0 > 0 && drawnSea === skip0, `the old look left ${skip0} all-water triangles to the sea; the seabed draws them (${drawnSea})`);
});

test('the water world\'s ring gets a floor too (the old shore-only sink never applied to it)', () => {
  const { sc, body } = damian(), tex = bodyTexture(body.b, sc.texSeed);
  const n = atLatLon(body, 0.2, 1.1), grids = groundGrids(body, n, 3), g = grids[0], M = groundMemo(body, g, 3);
  assert.equal(crispVerts(body, g, M, null, false).depth, null, 'without the seabed a water world has no depth array');
  const B = crispVerts(body, g, M, null, true);
  assert.ok(B.depth);
  let seas = 0;
  for (let v = 0; v < g.n * g.n; v++) if (M.sea[v]) { seas++; assert.ok(B.depth[v] > 100, 'a deep floor'); }
  assert.ok(seas > 0);
  assert.equal(staticTris(body, tex, g, 3, [120, 100, 90], true, true).skip.reduce((a, b) => a + b, 0), 0);
});

test('the underwater plan: nothing above the sea, a block of unit axes below it, the star in the horizontal frame and the water\'s optics by world', () => {
  const { body } = earth();
  const up = v3.norm([0.3, 0.5, 0.8]), f = v3.norm(v3.cross(up, [1, 0, 0])), r = v3.cross(f, up), u = v3.cross(r, f);
  const c = (h) => ({ body, eyeB: v3.mul(up, body.R + h / 1000), fB: f, rB: r, uB: u, Lb: v3.norm([0.2, 0.9, 0.1]), skyC: [90, 130, 200], atmo: 0.6, t: 12 });
  assert.equal(planUnder(c(5), { W: 960, H: 540, focal: 600 }), null, 'an eye above the sea: nothing drawn');
  assert.ok(planUnder(c(-0.01), { W: 960, H: 540, focal: 600 }).straddle, 'a hand under: the frame split at the waterline'); // (changed: the underwater view now splits the frame where the surface crosses the lens's dome, tests/underwater-view.test.mjs)
  const out = new Float32Array(UNDER_FLOATS), P = planUnder(c(-35), { W: 960, H: 540, focal: 600 }, out);
  assert.ok(P && Math.abs(P.depth - 35) < 1e-6);
  const at = (j) => [out[j * 4], out[j * 4 + 1], out[j * 4 + 2]];
  for (const j of [UH.UP, UH.EA, UH.NO]) assert.ok(Math.abs(Math.hypot(...at(j)) - 1) < 1e-5, 'unit axes in the camera\'s frame');
  assert.ok(Math.abs(v3.dot(at(UH.EA), at(UH.NO))) < 1e-5 && Math.abs(v3.dot(at(UH.UP), at(UH.EA))) < 1e-5);
  assert.equal(out[UH.VIEW * 4 + 2], 600);
  assert.ok(out[UH.EYE * 4] < 0 && out[UH.EYE * 4 + 1] === body.R * 1000);
  const sun = at(UH.SUN);
  assert.ok(Math.abs(Math.hypot(...sun) - 1) < 1e-5, 'the star as a unit vector in the (east, north, up) frame');
  const w = waterOf(body), ww = waterOf({ type: 'water_world' });
  assert.ok(w.kc[0] > w.kc[1] && w.kc[1] > w.kc[2], 'red goes first');
  assert.ok(ww.kd[2] < w.kd[0] && ww.scatter[2] > 100);
});

test('the underwater shader names only what it defines, reads the frame by its depth, and brings nothing back (no readback anywhere in the pass)', () => {
  const used = new Set([...UNDER_FS.matchAll(/UH_([A-Z]+)/g)].map((m) => m[1]));
  for (const k of used) assert.ok(k in UH, `UH_${k} is in the layout`);
  assert.ok(/uBaseZ/.test(UNDER_FS) && /zDecode/.test(UNDER_FS) && /zEncode/.test(UNDER_FS));
  assert.ok(/Snell|1\.333/.test(UNDER_FS) && /caustic/.test(UNDER_FS), 'the window and the shafts');
  for (const f of ['src/flight/gpu-under-draw.js', 'src/flight/gpu-under-glsl.js', 'src/flight/gpu-under.js']) {
    const src = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.ok(!/readPixels|getBufferSubData|getSyncParameter|toCpu/.test(src.replace(/\/\/.*$/gm, '')), `${f}: no readback`);
  }
});

test('the gates: ?seabed=0 and ?nearfill=0 give the old look back, and neither is asked of a processor frame', () => {
  const card = { path: 'gpu', softwareGpu: false };
  assert.equal(gpuSeabedWanted(card, ''), true);
  assert.equal(gpuSeabedWanted(card, '?seabed=0'), false);
  assert.equal(gpuSeabedWanted(card, '?nearlook=0'), false, 'the old per-triangle look has no seabed');
  assert.equal(gpuFillWanted(card, ''), true);
  assert.equal(gpuFillWanted(card, '?nearfill=0'), false);
  assert.equal(gpuSeabedWanted({ path: 'cpu' }, ''), false);
});

test('the dev way under the water: ?subcam=<m> and __pilot.devSubCam put the free camera under the sea, and nothing in the game is changed by it (no vehicle)', () => {
  const p = ['pilot.js', 'pilot/freecam.js'].map((f) => fs.readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'); // (the pilot.js split: devSubCam moved to src/ui/pilot/freecam.js)
  assert.ok(/\[\?&\]subcam=/.test(p) && /devSubCam: \(d, p\) => devSubCam\(d, p\)/.test(p));
  assert.ok(/if \(!g \|\| !g\.body\.seas\) return 'no sea here'/.test(p), 'only over a world with seas');
  assert.ok(/subcamAsk != null && session && walk\.view/.test(p), 'once, on a flight\'s first frame');
});
