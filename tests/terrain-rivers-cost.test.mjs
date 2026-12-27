// What the rivers (terrain version 3 stage 5, docs/terrain/stage5 "Settling") cost the processor: a lone point of fresh ground makes a few hundred of the network's nodes, not thousands (cellRecs
// passes by the nodes that reach nowhere near its cell, and the lists stay the same); a view's patch selection and river lists settle with thousands of nodes, not hundreds of thousands (the patches'
// middles at their own scale); the weather's ground map makes level 0 alone; Titan's methane-river view (whose page crashed on a real card) settles within the same budgets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { heightSmooth3, riversOf, impactsOf, finestSpacingM } from '../src/flight/terrain3.js';
import { makeRivers, nodeOf, riversAt, riverList, MAX_RIV } from '../src/flight/rivers.js';
import { impactList } from '../src/flight/impacts.js';
import { selectPatches, capFresh, patchOffsets, edgeM, N } from '../src/flight/gpu-terrain.js';
import { patchRho } from '../src/flight/gpu-terrain-draw.js';
import { boundKm } from '../src/flight/geology.js';
import { maxLevel } from '../src/flight/cubesphere.js';
import { coarseGround } from '../src/flight/wx-ground.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';

const sol = getSystem(MW1_SEED, 'real:sol', data.space);
/** A fresh scene of the Sun's system on terrain version 3 (each test its own: the networks are made as they are asked). */
function sol3() { setDefaultVersion(3); const sc = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt); setDefaultVersion(null); advance(sc, sol.startMt); return sc; }
const VIEWS = JSON.parse(readFileSync(new URL('../docs/terrain/stage5/views.json', import.meta.url), 'utf8')).views;
function rng(seed) { let q = seed; return () => ((q = (q * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); }
function sphere(rnd) { const z = 2 * rnd() - 1, t = 2 * Math.PI * rnd(), r = Math.sqrt(1 - z * z); return [r * Math.cos(t), r * Math.sin(t), z]; }

/** A view's frames as the card makes them (gpu-terrain-draw.js draw: the selection, so many new patches a frame, each one's river list) until nothing waits: what each frame made. */
function settle(body, v) {
  setDefaultVersion(3);
  const rv = riversOf(body), Rm = body.R * 1000, E = boundKm(body) * 1000, eye = v.p.map((x) => x * 1000), f = v.f, u = v.u, r = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
  const focal = 320 / Math.tan(1.25 / 2), ready = new Set(), key = (p) => `${p.f}:${p.L}:${p.ix}:${p.iy}`, frames = [];
  for (let fr = 0; fr < 200; fr++) {
    const n0 = rv.stats.nodes;
    const sel = selectPatches({ Rm, E, eye, f, r, u, focal, W: 640, H: 360, maxL: maxLevel(Rm), heightM: (d, sM) => heightSmooth3(body, d, sM ?? finestSpacingM(body))[0] * 1000, tag: `${body.id}:cost`, slope: { split: 0.3, cull: 0.3, own: true } });
    const n1 = rv.stats.nodes, c = capFresh(sel.list, (p) => ready.has(key(p)), 32);
    let worst = 0, longest = 0;
    for (const p of c.make) {
      const off = patchOffsets(Rm, p.f, p.L, p.ix, p.iy), sM = edgeM(Rm, p.L) / N, rho = patchRho(off), a = rv.stats.nodes;
      impactList(impactsOf(body), off.c, rho, sM, []);
      longest = Math.max(longest, riverList(rv, off.c, rho, sM, []).length);
      worst = Math.max(worst, rv.stats.nodes - a);
      ready.add(key(p));
    }
    frames.push({ sel: n1 - n0, lists: rv.stats.nodes - n1, worst, longest });
    if (!c.make.length && !c.pending) break;
  }
  setDefaultVersion(null);
  return frames;
}

test('a lone point of fresh ground makes hundreds of the network\'s nodes, not thousands (Earth: about 500 a land point; 2300 before)', () => {
  const earth = sol3().byId.earth, rv = riversOf(earth), rnd = rng(7);
  nodeOf(rv, 0, 0, 0, 0);
  let land = 0;
  const n0 = rv.stats.nodes, t0 = performance.now();
  while (land < 16) { if (heightSmooth3(earth, sphere(rnd))[0] > 0.001) land++; }
  const per = (rv.stats.nodes - n0) / land, ms = (performance.now() - t0) / land;
  assert.ok(per < 1200, `${per.toFixed(0)} nodes a point`);
  assert.ok(ms < 400, `${ms.toFixed(0)} ms a point`); // (about 25 here, 100 before: a loose bound, for a loaded machine)
});

test('cellRecs passes by only nodes that cannot reach its cell: the same records at every point and in every patch list as when it makes every node', () => {
  const sc = sol3();
  for (const id of ['earth', 'titan', 'mars']) {
    const rv = riversOf(sc.byId[id]);
    const o = { Rm: rv.Rm, seed: rv.seed, kind: rv.kind, dens: rv.dens, sea: rv.sea, ground: rv.ground, fanK: rv.fanK, deltaK: rv.deltaK, canyonK: rv.canyonK };
    const all = makeRivers({ ...o, canyons: rv.canyons.map((C) => ({ ...C })), prune: false }), some = makeRivers({ ...o, canyons: rv.canyons.map((C) => ({ ...C })) });
    all.levels.length = some.levels.length = rv.levels.length;
    const rnd = rng(11), ids = (l) => l.map((R) => `${R.id}:${R.z0}:${R.z1}:${R.cw}:${R.reach}:${R.a.join()}:${R.b.join()}`).join(' ');
    let n = 0;
    for (let i = 0; i < 12; i++) {
      const d = sphere(rnd);
      for (const sM of [1.5, 40, 600]) {
        assert.equal(ids(riversAt(some, d, sM, [])), ids(riversAt(all, d, sM, [])), `${id} at ${d.map((x) => x.toFixed(4))}, ${sM} m`);
        const mid = d.map((x) => x * rv.Rm);
        assert.equal(ids(riverList(some, mid, 50 * sM, sM, [])), ids(riverList(all, mid, 50 * sM, sM, [])), `${id}'s patch list at ${d.map((x) => x.toFixed(4))}, ${sM} m`);
        n++;
      }
    }
    assert.ok(some.stats.nodes < 0.75 * all.stats.nodes, `${id}: ${some.stats.nodes} nodes against ${all.stats.nodes}`);
  }
});

test('Earth\'s valley view settles with thousands of the network\'s nodes, none of its patches\' river lists making more than a few thousand (190,000 in the first frame before)', () => {
  const earth = sol3().byId.earth, rv = riversOf(earth), v = VIEWS.find((q) => q.world === 'earth' && q.name === 'valley');
  nodeOf(rv, 0, 0, 0, 0);
  const t0 = performance.now(), frames = settle(earth, v), ms = performance.now() - t0, made = frames.reduce((s, q) => s + q.sel + q.lists, 0);
  assert.ok(frames.length < 40, `${frames.length} frames`);
  assert.ok(made < 30000, `${made} nodes`);
  assert.ok(Math.max(...frames.map((q) => q.sel)) < 15000, 'the selection');
  assert.ok(Math.max(...frames.map((q) => q.worst)) < 4000, 'a patch\'s list');
  assert.ok(ms < 30000, `${ms.toFixed(0)} ms`);
});

test('the weather\'s ground map of a world with rivers asks level 0 alone (wx-ground.js at its own scale: Earth 134 s and Titan 324 s before, every one of Titan\'s 8192 points land)', () => {
  const sc = sol3();
  for (const id of ['earth', 'titan']) {
    const body = sc.byId[id], rv = riversOf(body);
    nodeOf(rv, 0, 0, 0, 0);
    const n0 = rv.stats.nodes, t0 = performance.now(), map = coarseGround(body), ms = performance.now() - t0;
    for (const key of rv.memo.keys()) assert.equal(key % 8, 0, `${id}: a finer level's node`);
    assert.ok(map.some((h) => h > 300), `${id}: its high ground`);
    assert.ok(rv.stats.nodes - n0 <= rv.net0.N, `${id}: ${rv.stats.nodes - n0} nodes`);
    assert.ok(ms < 20000, `${id}: ${ms.toFixed(0)} ms`);
  }
});

test('Titan\'s methane-river view settles within the same budgets, its lists within the card\'s table', () => {
  const titan = sol3().byId.titan, rv = riversOf(titan), v = VIEWS.find((q) => q.world === 'titan' && q.name === 'methane-river');
  nodeOf(rv, 0, 0, 0, 0);
  const frames = settle(titan, v), made = frames.reduce((s, q) => s + q.sel + q.lists, 0);
  assert.ok(frames.length < 40, `${frames.length} frames`);
  assert.ok(made < 30000, `${made} nodes`);
  assert.ok(Math.max(...frames.map((q) => q.worst)) < 4000, 'a patch\'s list');
  assert.ok(Math.max(...frames.map((q) => q.longest)) <= MAX_RIV);
});
