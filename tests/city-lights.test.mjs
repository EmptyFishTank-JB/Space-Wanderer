// City lights from orbit (src/city/lights.js, gpu-lights-draw.js, gpu-lights-glsl.js) and the window impostor (gpu-city-draw.js): where a settled world is lit and how much, by the star, scaled by its people,
// never over open sea, the same every time; and that the far windows' lit share is the near windows' own. (The card's passes are checked by tools/city-shots.mjs: zero readbacks, `syncs []`, the pictures.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene } from '../src/flight/world3d.js';
import { windowShare, nightK, powerOf, reachKm, hazeOf, lightsOf, packSites, portPeople, townPlan, MAX_SITES } from '../src/city/lights.js';
import { worldLights, groundKindOf } from '../src/city/site.js';
import { sunLit } from '../src/city/view.js';
import { planCity, FLAG, STRIDE, KIND } from '../src/city/gen.js';
import { LIGHTS_FS } from '../src/flight/gpu-lights-glsl.js';
import { CITY_FS } from '../src/flight/gpu-city-draw.js';

const at = mavisAt(MW1_SEED, data.space), tam = systemScene(MW1_SEED, at.systemId, data.space, 0), sol = systemScene(MW1_SEED, 'real:sol', data.space, 0);
const pw = tam.byId.pw, earth = sol.byId.earth, luna = sol.byId.luna;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

test('lights only on the night side: none by day, all of them at deep night, fading across the terminator by the star, as the windows do', () => {
  assert.equal(windowShare(0.5), 0); assert.equal(windowShare(0.2), 0); assert.equal(nightK(0.3), 0);
  assert.ok(windowShare(0.1) > 0 && windowShare(0.1) < windowShare(0), 'the late windows first (a quarter of them stay on until the star is 0.2 up)');
  assert.ok(Math.abs(nightK(-0.5) - 1) < 1e-9, 'all of them at deep night');
  let prev = -1;
  for (let s = 0.12; s >= -0.3; s -= 0.01) { const k = nightK(s); assert.ok(k >= prev - 1e-12, `non-decreasing as the star sets (${s})`); prev = k; }
  assert.ok(nightK(0.0) > 0 && nightK(0.0) < 1, 'part-way at the horizon');
  // the shader's rule is the same numbers (the lights' pass and the window impostor)
  for (const src of [LIGHTS_FS, CITY_FS]) { assert.match(src, /0\.10 - /); assert.match(src, /0\.20 - /); assert.match(src, /0\.22/); assert.match(src, /0\.75 \*/); assert.match(src, /0\.25 \*/); }
  // and the ball's own lit side: the dusk ramp ends where the star is up (sine 0.1)
  assert.match(LIGHTS_FS, /float share = 0\.75 \* dusk \+ 0\.25 \* late;/);
});

test('the impostor\'s lit share is the near windows\': the near rule sampled (a quarter late) against windowShare, over the dusk', () => {
  const rnd = (() => { let a = 12345; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })();
  for (const occ of [0.14, 0.5, 0.6]) for (const s of [0.2, 0.1, 0.05, 0, -0.05, -0.12, -0.3, -0.6]) {
    let on = 0; const N = 40000;
    for (let i = 0; i < N; i++) on += sunLit(s, rnd(), occ, rnd() < 0.25) ? 1 : 0; // (view.js: the rule gpu-city-draw.js's near windows follow; 'late' is hl < 0.25)
    assert.ok(Math.abs(on / N - windowShare(s, occ)) < 0.012, `occ ${occ} sin ${s}: near ${on / N} vs impostor ${windowShare(s, occ)}`);
  }
  // the impostor's own cells keep that mean exactly (p * strength = share) at every level of detail
  for (const share of [0.03, 0.2, 0.5, 0.9]) for (const q of [0.4, 0.7, 1]) { const fv = Math.min(1, share / q), p = share / fv; assert.ok(p <= 1 + 1e-9 && Math.abs(p * fv - share) < 1e-12); }
  assert.match(CITY_FS, /p = share \/ max\(fv, 1e-3\)/); assert.match(CITY_FS, /float share = clamp\(occ, 0\.0, 1\.0\) \* \(0\.75 \* dusk \+ 0\.25 \* duskLate\)/);
  // (the same palette: the mean of the pick's weights is the window colors' own: 0.4476 + 0.1857 + 0.1424 + 0.1197 + 0.105 = 1)
  assert.match(CITY_FS, /0\.4476/);
  let w = 0, prev = 0; for (let i = 1; i <= 5; i++) { const x = Math.sqrt(i / 4.99); w += Math.min(1, x) - prev; prev = Math.min(1, x); } assert.ok(Math.abs(w - 1) < 1e-9);
  assert.ok(Math.abs((Math.sqrt(1 / 4.99)) - 0.4476) < 1e-3 && Math.abs((Math.sqrt(2 / 4.99) - Math.sqrt(1 / 4.99)) - 0.1857) < 1e-3);
});

test('the far level is a box a block, flagged merged, and keeps the tall towers; the near level is whole', () => {
  const PADS = [{ x: -180, y: 330, r: 90 }, { x: -180, y: 110, r: 90 }, { x: -180, y: -110, r: 90 }, { x: -180, y: -330, r: 90 }];
  const plan = planCity({ pop: 3_800_000, economy: 0.92, seed: 'city-a', peoples: [] }, { pads: PADS });
  let n0 = 0, n1 = 0, merged = 0, tall = 0;
  for (const t of plan.tiles) {
    n0 += t.n0; n1 += t.n1;
    for (let i = t.o1; i < t.o1 + t.n1; i++) { const k = i * STRIDE; if (plan.inst[k + 8] !== KIND.building) continue; if (plan.inst[k + 11] & FLAG.merged) merged++; if (plan.inst[k + 6] > 120) tall++; }
  }
  assert.ok(n1 < n0 * 0.6 && n1 > n0 * 0.15, `far ${n1} vs near ${n0}`);
  assert.ok(merged > 100, `${merged} merged blocks`);
  assert.ok(tall > 0);
});

test('lights sit where the city is: Port Merrow\'s site is at the port, its own geometry flagged, the numbers are its people\'s', () => {
  const L = worldLights(pw, tam.bases), base = tam.bases.find((b) => b.city), s = L.sites.find((x) => x.kind === 'city');
  assert.ok(s, 'Port Merrow is a site');
  assert.ok(dot(s.dir, base.nb) > 1 - 1e-12, 'at the port\'s own place');
  assert.equal(s.geom, 1); assert.equal(s.pop, base.city.pop);
  assert.ok(Math.abs(s.reachKm - reachKm(base.city.pop, base.city.economy)) < 1e-9 && s.reachKm > 3.1, 'its reach is its city\'s radius, widened for its suburbs');
  assert.equal(L.sites[0], s, 'the biggest and brightest of the world\'s');
  assert.ok(s.haze > 0.5, 'a haze dome over it');
  assert.ok(L.towns >= 30 && L.sites.length <= MAX_SITES, `${L.towns} towns`);
  assert.ok(L.sites.filter((x) => x.link).length > L.sites.length * 0.6, 'most are on a highway');
});

test('the lights scale with the people and the economy (and a bigger city reaches farther and smogs more)', () => {
  let p = 0; for (const pop of [1e3, 1e4, 1e5, 1e6, 4e6, 1e8]) { const k = powerOf(pop, 0.5); assert.ok(k >= p, `${pop}`); p = k; }
  assert.ok(powerOf(1e6, 0.9) > powerOf(1e6, 0.2)); assert.ok(powerOf(1e8, 1) <= 1 && powerOf(10, 0) >= 0.08);
  assert.ok(reachKm(4e6, 0.9) > reachKm(2e4, 0.4)); assert.ok(hazeOf(4e6) > hazeOf(3e5) && hazeOf(5e4) === 0);
  const L = worldLights(pw, tam.bases);
  for (const x of L.sites) assert.ok(Math.abs(x.power - powerOf(x.pop, x.economy) * (x.kind === 'rig' ? 0.6 : 1)) < 1e-9, `${x.name}'s power is its people's and its wealth's`);
  for (let i = 1; i < L.sites.length; i++) assert.ok(L.sites[i].power <= L.sites[i - 1].power + 1e-12, 'sorted by power');
  // a generated settlement with no city: its lights from its own people (Sol's Moon base: small; domed: no haze, no air)
  const lL = worldLights(luna, sol.bases), b = lL.sites[0], P = portPeople(sol.bases.find((x) => x.bodyId === 'luna'));
  assert.equal(lL.sites.length, 1); assert.ok(b.power < 0.5 && b.haze === 0 && Math.abs(b.power - powerOf(P.pop, P.economy)) < 1e-9);
});

test('no lights over open sea, ice or the odd desert: every site and every highway\'s samples are on dry land (a rig at sea is the one exception)', () => {
  for (const [body, sc] of [[pw, tam], [earth, sol]]) {
    const L = worldLights(body, sc.bases), g = groundKindOf(body);
    let sea = 0; for (const s of L.sites) { if (s.kind === 'rig') continue; const k = g(s.dir); assert.ok(k === 'land' || k === 'desert', `${body.id} ${s.name} on ${k}`); if (k === 'sea') sea++; }
    assert.equal(sea, 0);
    let deserts = 0; for (const s of L.sites) if (g(s.dir) === 'desert') deserts++;
    assert.ok(deserts <= Math.max(2, L.sites.length * 0.08), `${deserts} desert towns`);
    for (const s of L.sites) if (s.link) for (let q = 1; q < 7; q++) { const t = q / 7, m = [0, 1, 2].map((i) => s.dir[i] * (1 - t) + s.link[i] * t), l = Math.hypot(...m), k = g(m.map((v) => v / l)); assert.ok(k !== 'sea' && k !== 'ice', `${body.id} highway of ${s.name} crosses ${k}`); }
    for (const s of L.sites) { const lat = Math.asin(dot(s.dir, body.basis[2])); assert.ok(Math.abs(lat) < 1.26, 'none at the poles'); }
  }
  // the ocean station's lights are the one at sea: a rig, with no highway
  const rigs = worldLights(tam.byId.p1, tam.bases).sites;
  assert.ok(rigs.every((s) => s.kind === 'rig' && !s.link), 'a water world has its rig and nothing else');
});

test('Earth, a real world, is lit too (a seeded scatter over its land: more towns than Tamsin, nothing on the sea)', () => {
  const E = worldLights(earth, sol.bases), T = worldLights(pw, tam.bases);
  assert.ok(E.sites.length > T.sites.length && E.sites.length >= 100, `${E.sites.length}`);
  assert.equal(E.people.pop, 8.2e9);
  assert.ok(E.sites.every((s) => s.kind !== 'city'), 'no generated city yet: towns by their sizes');
  assert.ok(E.sites.some((s) => s.link) && E.haze.length > 0);
  // northern and southern belts both have people, the equator's belt fewer than the temperate ones
  const lat = (s) => Math.abs(Math.asin(dot(s.dir, earth.basis[2])));
  assert.ok(E.sites.filter((s) => lat(s) > 0.3 && lat(s) < 1.1).length > E.sites.filter((s) => lat(s) < 0.3).length);
});

test('determinism: the same world gives the same lights, bit for bit; the block packs as the shader reads it; a town can be planned on demand', () => {
  const g = groundKindOf(pw), bases = tam.bases.filter((b) => b.bodyId === pw.id);
  const a = lightsOf(pw, bases, g, { relief: () => 0 }), b = lightsOf(pw, bases, g, { relief: () => 0 });
  assert.deepEqual(a.sites.map((s) => [s.dir, s.power, s.link, s.seed]), b.sites.map((s) => [s.dir, s.power, s.link, s.seed]));
  const o1 = new Float32Array(MAX_SITES * 16), o2 = new Float32Array(MAX_SITES * 16);
  assert.equal(packSites(a, pw.R, o1), packSites(b, pw.R, o2)); assert.deepEqual(o1, o2);
  const s = a.sites[3];
  assert.ok(Math.abs(o1[48 + 3] - s.reachKm / pw.R) < 1e-7 && o1[48 + 4] === Math.fround(s.power) && Math.hypot(o1[48], o1[49], o1[50]) > 0.999 && Math.hypot(o1[60], o1[61], o1[62]) > 0.999);
  const p1 = townPlan(a.sites[5]), p2 = townPlan(b.sites[5]);
  assert.deepEqual(p1, p2);
  const c1 = planCity(p1, {}), c2 = planCity(p2, {});
  assert.deepEqual(c1.inst, c2.inst); assert.ok(c1.buildings > 20);
  // the lights' shader and the card's block agree on the size of the list
  assert.match(LIGHTS_FS, new RegExp(`const int MAXS = ${MAX_SITES};`));
});
