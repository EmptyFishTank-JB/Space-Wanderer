// The planet generator (terrain version 4, docs/terrain/planet/README.md): which worlds take it, the crust's age in the heights, the climate (the rain belts, rain shadows, the lapse rate, the
// distance from the sea), the biomes, the deserts and rivers it drives, the snow line's code on the map, the saves, and the card's twin on its plates. The GLSL itself: tools/terrain-gpu-check.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, terrainOf } from '../src/flight/world3d.js';
import { mavisAt } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';
import * as V from '../src/flight/terrain-version.js';
import { pgEligible, planetOn } from '../src/flight/planet-gen.js';
import { terrainUnit, crustAt, terrainFor, OCEAN_MYR } from '../src/flight/terrain.js';
import { climateOf, climateGen, tempAt, climAt, biomeOf, BIOMES, aridOf, runoffOf, LAPSE } from '../src/flight/planet-climate.js';
import { heightSmooth3, dryOf, planetFlags, climateFor } from '../src/flight/terrain3.js';
import { terrainParams } from '../src/flight/gpu-terrain.js';
import { terrainAtRef3 } from '../src/flight/gpu-terrain-ref.js';
import { makeRivers, nodeOf } from '../src/flight/rivers.js';
import { snowCode, snowDT, snowLineM } from '../src/flight/gpu-terrain-light.js';
import { bodyTexture } from '../src/render/celestial.js';
import { makeCraft, placeOnGround } from '../src/flight/craft.js';

const scene = (sys, v) => { V.setDefaultVersion(v); try { return systemScene(MW1_SEED, sys, data.space, 0); } finally { V.setDefaultVersion(null); } };
const GEN = 'mw1:0.-6.-2.3', TAMSIN = mavisAt(MW1_SEED, data.space).systemId;
const g3 = scene(GEN, 3).byId.p2, g4 = scene(GEN, 4).byId.p2, t3 = scene(TAMSIN, 3).byId.pw, t4 = scene(TAMSIN, 4).byId.pw;
const fib = (N) => Array.from({ length: N }, (_, i) => { const z = 1 - (2 * i + 1) / N, a = i * 2.399963, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; });

test('version 4 is asked for with the unified surface only; it is pinnable; a craft on it keeps it', () => {
  assert.equal(V.defaultVersion('?terrain=unified&terrainv=4'), 4);
  assert.equal(V.defaultVersion('?terrainv=4'), 1);
  assert.equal(V.defaultVersion('?terrain=unified&terrainv=3'), 3);
  V.setDefaultVersion(4);
  try {
    const s = fresh('v4save'), sc = systemScene(MW1_SEED, GEN, data.space, 0), b = sc.byId.p2;
    assert.equal(b.terrainVersion, 4);
    const ship = makeCraft('ship', [0, 0, 0]);
    placeOnGround(sc, ship, b.id, v3.norm([1, 2, 0.5]), [0, 0, 1]);
    const session = { scene: sc, ship, systemId: GEN, space: s.space };
    assert.deepEqual(V.packPins(session), { pins: { [`${GEN}:p2`]: 4 } });
    V.setDefaultVersion(3);
    V.applyPins(session, { pins: { [`${GEN}:p2`]: 4 } });
    assert.equal(b.terrainVersion, 4, 'the craft stands on the ground it was saved on');
    assert.ok(planetOn(b));
  } finally { V.setDefaultVersion(null); }
});

test('which worlds take it: generated plate worlds; authored ones only if their record opts in; a record may opt out', () => {
  assert.ok(pgEligible(g4.b) && planetOn(g4) && !planetOn(g3));
  assert.ok(!pgEligible(t4.b) && !planetOn(t4), 'Tamsin keeps its look');
  assert.ok(pgEligible({ ...t4.b, landforms: { ...(t4.b.landforms || {}), planet: true } }), 'an authored plate world may opt in');
  assert.ok(!pgEligible({ ...g4.b, landforms: { planet: false } }), 'a generated world may opt out');
  assert.ok(!pgEligible({ ...g4.b, radiusKm: 900 }) && !pgEligible({ ...g4.b, type: 'gas_giant' }) && !pgEligible({ ...g4.b, look: 'x' }));
  // (Tamsin on version 4 stands on version 3's own plates, the same object, so every height is version 3's)
  assert.equal(terrainOf(t4), terrainOf(t3));
  assert.ok(!terrainOf(t4).pg && terrainOf(g4).pg && !terrainOf(g3).pg);
  for (const n of fib(40)) assert.equal(heightSmooth3(t4, n, 4000)[0], heightSmooth3(t3, n, 4000)[0]);
});

test('the same plates, the crust\'s age in the heights: young sea floor shallow, old deep; continents keep their share', () => {
  const P3 = terrainOf(g3), P4 = terrainOf(g4);
  assert.deepEqual(P4.plates.map((p) => [p.c, p.cont]), P3.plates.map((p) => [p.c, p.cont]));
  let young = 0, ny = 0, old = 0, no = 0, land3 = 0, land4 = 0, cont = 0;
  for (const n of fib(3000)) {
    const c = crustAt(P4, n), u = terrainUnit(P4, n, false);
    assert.ok(Number.isFinite(c.ageMyr) && c.ageMyr >= 0);
    if (u > 0) land4++; if (terrainUnit(P3, n, false) > 0) land3++;
    if (c.cont) { cont++; continue; }
    if (c.ageMyr < 30) { young += c.base; ny++; } else if (c.ageMyr > 120) { old += c.base; no++; }
  }
  assert.ok(ny > 30 && no > 30, `${ny} ${no}`);
  assert.ok(young / ny - old / no > 0.12, `young floor ${young / ny} old ${old / no}`);
  assert.ok(Math.abs(land4 - land3) / 3000 < 0.04, `land ${land3} -> ${land4}`);
  assert.ok(crustAt(P3, [1, 0, 0]) === null, 'not the generator\'s plates');
  assert.ok(OCEAN_MYR === 180);
});

test('the climate: wet under the rising air, dry under the subtropical highs, a rain shadow, the lapse rate, the sea\'s distance; made once, the same again', () => {
  const P = terrainOf(g4), C = climateOf(P, g4.b), W = C.W, H = C.H;
  assert.ok(C && C.W === 192 && C.H === 96);
  let eq = 0, neq = 0, sub = 0, nsub = 0, wind = 0, nwind = 0, lee = 0, nlee = 0;
  for (let j = 0; j < H; j++) {
    const lat = ((j + 0.5) / H - 0.5) * 180, dir = C.wu[j] >= 0 ? 1 : -1;
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      if (C.sea[k]) { if (Math.abs(lat) < 8) { eq += C.rain[k]; neq++; } else if (Math.abs(lat) > 20 && Math.abs(lat) < 30) { sub += C.rain[k]; nsub++; } continue; } // (the circulation's own belts, over the sea where no range stirs them)
      const up = j * W + (i - dir + W) % W, up2 = j * W + (i - 2 * dir + 2 * W) % W; // (the cells the wind came from)
      if (C.sea[up] || Math.abs(lat) > 65 || Math.abs(C.wu[j]) < 0.3) continue;
      const rise = (C.h[k] - Math.max(0, C.h[up])) * C.relKm;
      if (rise > 0.5) { wind += C.rain[k]; nwind++; } else if (rise < -0.5 && !C.sea[up2]) { lee += C.rain[k]; nlee++; }
    }
  }
  assert.ok(eq / neq > 3 * (sub / nsub), `equator ${eq / neq} subtropics ${sub / nsub}`);
  assert.ok(nwind > 10 && nlee > 10 && wind / nwind > 1.5 * (lee / nlee), `windward ${wind / nwind} (${nwind}) lee ${lee / nlee} (${nlee})`);
  const n = [0.3, 0.5, 0.81].map((v, i, a) => v / Math.hypot(...a));
  assert.ok(Math.abs(tempAt(C, n, 0) - tempAt(C, n, 3) - 3 * LAPSE) < 1e-9);
  // (a land cell beside the sea is near it; the farthest land is far)
  let coast = 0, far = 0;
  for (let k = 0; k < W * H; k++) if (!C.sea[k]) { const j = (k / W) | 0, i = k % W; if (C.sea[j * W + (i + 1) % W]) coast = Math.max(coast, C.ocean[k]); far = Math.max(far, C.ocean[k]); }
  assert.ok(coast < 2.5 * (2 * Math.PI * C.R) / W && far > 800, `coast ${coast} far ${far}`);
  // (made again from nothing, in slices: the same numbers)
  const keep = P.clim; P.clim = null;
  const g = climateGen(P, g4.b); let r, slices = 0, worst = 0, t = performance.now();
  while (!(r = g.next()).done) { const now = performance.now(); worst = Math.max(worst, now - t); t = now; slices++; }
  assert.ok(slices > 100, `${slices} slices`);
  assert.deepEqual(Array.from(P.clim.rain.slice(0, 2000)), Array.from(keep.rain.slice(0, 2000)));
  assert.deepEqual(Array.from(P.clim.tSea.slice(5000, 7000)), Array.from(keep.tSea.slice(5000, 7000)));
  assert.ok(P.clim.ms < 3000, `the climate took ${P.clim.ms} ms`);
  assert.ok(climAt(C, [0, 1, 0]).tSea < climAt(C, [1, 0, 0]).tSea, 'colder at the pole');
});

test('the biomes from the temperature and rain: Whittaker\'s chart', () => {
  const name = (T, P) => BIOMES[biomeOf(T, P)].name;
  assert.equal(name(27, 3200), 'tropical rainforest');
  assert.equal(name(26, 1700), 'tropical seasonal forest');
  assert.equal(name(25, 900), 'savanna');
  assert.equal(name(26, 80), 'desert');
  assert.equal(name(10, 900), 'temperate forest');
  assert.equal(name(10, 2600), 'temperate rainforest');
  assert.equal(name(10, 250), 'grassland');
  assert.equal(name(0, 500), 'boreal forest');
  assert.equal(name(-6, 300), 'tundra');
  assert.equal(name(-15, 300), 'ice');
  assert.equal(name(2, 40), 'cold desert');
  assert.ok(aridOf(25, 50) > 0.95 && aridOf(10, 1500) < 0.05);
  assert.ok(runoffOf(25, 100) < 0.2 && runoffOf(26, 3000) > 3 && Math.abs(runoffOf(12, 1100) - 1) < 0.35);
  // (the world's own: a living world's land holds several biomes, none of them all of it)
  const C = climateFor(g4), seen = new Set();
  for (const n of fib(800)) { const f = planetFlags(g4, n); if (f && !C.sea[0] !== undefined) seen.add(f.biome); }
  assert.ok(seen.size >= 6, `${seen.size} biomes`);
});

test('the deserts lie where the climate is dry; the rivers carry the climate\'s runoff', () => {
  const regs = dryOf(g4).list;
  assert.ok(regs.length > 5, `${regs.length} dry regions`);
  for (const g of regs) assert.ok(planetFlags(g4, g.n).arid >= 0.59, `${g.kind} at arid ${planetFlags(g4, g.n).arid}`);
  // (a made-up world: a slope down to a sea; the east half rains four times the west's. The flow at the sea is each cell's area times its rain, summed)
  const ground = (rain) => (n) => ({ h: 2000 * n[2] + 300 * n[0], wet: n[2] < -0.2, arid: 0, ...(rain ? { rain: n[0] > 0 ? 2 : 0.5 } : {}) });
  const rv0 = makeRivers({ Rm: 3e6, seed: 7, kind: 'wet', dens: 0.2, sea: true, ground: ground(false) }), rv1 = makeRivers({ Rm: 3e6, seed: 7, kind: 'wet', dens: 0.2, sea: true, ground: ground(true) });
  nodeOf(rv0, 0, 0, 0, 0); nodeOf(rv1, 0, 0, 0, 0);
  const T0 = rv0.net0, T1 = rv1.net0;
  let out1 = 0, want = 0;
  for (let i = 0; i < T1.N; i++) {
    if (T1.wet[i]) continue;
    const area = T0.A[i] - (() => { let s = 0; for (let q = 0; q < T0.N; q++) if (T0.down[q] === i && !T0.wet[q]) s += T0.A[q]; return s; })();
    want += area * (T1.dirs[i][0] > 0 ? 2 : 0.5);
    if (T1.down[i] >= 0 && T1.wet[T1.down[i]]) out1 += T1.A[i];
  }
  assert.ok(Math.abs(out1 / want - 1) < 1e-6, `${out1} ${want}`);
});

test('the map: the biomes painted, the snow line\'s code in its alpha; version 3\'s map has none', () => {
  V.setDefaultVersion(4);
  let t4m;
  try { t4m = bodyTexture(g4.b, g4.texSeed); } finally { V.setDefaultVersion(null); }
  const t3m = bodyTexture(g3.b, g3.texSeed);
  assert.ok(t4m !== t3m && t4m.snowA && !t3m.snowA && t4m.clim.pg);
  let diff = 0; for (let k = 0; k < t3m.data.length; k += 7) diff += Math.abs(t4m.data[k] - t3m.data[k]);
  assert.ok(diff > 0);
  for (const dT of [-12, -3.25, 0, 4.5, 20]) assert.ok(Math.abs(snowDT(snowCode(dT)) - dT) <= 0.125);
  assert.ok(snowLineM(15, 0.5, 3) - snowLineM(15, 0.5) > 400, 'a warmer place: a higher snow line');
});

test('the card\'s twin on the planet generator\'s plates agrees with the height function', () => {
  const P = terrainParams(g4);
  assert.ok(P.v3 && P.grid && P.grid === terrainOf(g4).grid);
  let worst = 0;
  for (const n of fib(24)) for (const sM of [40, 2000]) { const a = heightSmooth3(g4, n, sM)[0], b = terrainAtRef3(P, n, sM).hKm; worst = Math.max(worst, Math.abs(a - b)); }
  assert.ok(worst < 1e-9, `${worst} km`);
  assert.ok(terrainFor(g4.b, g4.texSeed, true) === terrainOf(g4));
});
