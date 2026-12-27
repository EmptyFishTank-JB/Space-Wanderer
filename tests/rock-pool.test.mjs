// Unified terrain stage 3's rocks (docs/terrain/rocks/README.md): the pool (rock-pool.js: 64 + 32 shapes a world on the cube-face lattice, LODs that know their error), the instances (scatter.js:
// a shape, a size, a turn, the lean, sunk in; dense where the ground says), what the card is sent and in what order (gpu-rock-pool.js), and the card's sums (gpu-rock-pool-glsl.js) as JS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import * as P from '../src/flight/rock-pool.js';
import * as G from '../src/flight/gpu-rock-pool.js';
import * as S from '../src/flight/scatter.js';
import * as C from '../src/flight/cubesphere.js';
import { POOL_VS } from '../src/flight/gpu-rock-pool-glsl.js';
import { MW1_SEED } from '../src/space/world.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { planetFlags } from '../src/flight/terrain3.js';
import { systemScene, v3, solid, relief, boulderTop, rockTop, atLatLon } from '../src/flight/world3d.js';

const scene = () => { const s = fresh('rockpool'); return systemScene(s.space.galaxySeed, s.space.systemId, data.space, 0); };
const rocky = (sc, v = 2) => { const b = sc.bodies.find((x) => solid(x) && x.relief > 0 && x.b.type === 'rocky'); b.terrainVersion = v; return b; };
const km = (b, a, c) => Math.acos(Math.min(1, v3.dot(a, c))) * b.R;
const census = (b, id, d, reachM) => {
  const L = S.scatterLayer(id), { K } = S.latticeOf(b, L), out = [];
  C.cellsNear(d, b.R * 1000, K, reachM, (f, x, y) => { const at = S.placeAt(b, L, f, x, y); if (at && km(b, at, d) * 1000 <= reachM) { const it = S.instanceAt(b, L, f, x, y); if (it) out.push(it); } });
  return out;
};

test('the pool: 64 base shapes and 32 of the world\'s look, the same every time, each of every kind', () => {
  const a = P.poolOf({ seed: 77, b: { type: 'icy' } }), b = P.poolOf({ seed: 77, b: { type: 'icy' } }), c = P.poolOf({ seed: 78, b: { type: 'rocky' }, atmosphere: null });
  assert.equal(a.shapes.length, P.POOL_N); assert.equal(P.POOL_N, 96);
  assert.equal(a.look, 'ice'); assert.equal(c.look, 'regolith');
  for (let i = 0; i < P.POOL_N; i++) assert.deepEqual([...a.shapes[i].radii], [...b.shapes[i].radii]);
  for (let i = 0; i < P.POOL_BASE; i++) assert.equal(a.shapes[i], c.shapes[i], 'the base is shared');
  assert.notDeepEqual([...a.shapes[70].radii], [...c.shapes[70].radii], 'a world\'s own are its own');
  for (const k of Object.keys(P.KINDS)) assert.ok(a.byKind[k].length >= 4, k);
  const kinds = new Set(a.shapes.map((S2) => `${S2.kind}:${(S2.zMax - S2.zMin).toFixed(2)}`));
  assert.ok(kinds.size > 80, 'no two alike');
});

test('the LODs: 300, 108, 48 and 12 triangles, the middle one under half the finest, their error grows', () => {
  assert.deepEqual(P.LOD_N.map((N) => P.lodTris(N)), [300, 108, 48, 12]);
  assert.ok(P.lodTris(P.LOD_N[1]) / P.lodTris(P.LOD_N[0]) > 0.3 && P.lodTris(P.LOD_N[1]) / P.lodTris(P.LOD_N[0]) < 0.45, 'the middle LOD is about 40% of the finest');
  for (const S2 of P.basePool()) {
    assert.equal(S2.err[0], 0);
    assert.ok(S2.err[1] > 0 && S2.err[1] < S2.err[3] && S2.err[3] < 1.2, `${S2.kind} ${S2.err.map((e) => e.toFixed(3))}`);
    // a closed lump: every finest vertex is out from the middle
    for (let k = 0; k < P.lodVerts(5); k++) assert.ok(S2.radii[k] > 0.05);
  }
});

test('the lattice: faces meet (an edge\'s vertex is one point from either face), the triangles close the lump', () => {
  const S2 = P.basePool()[20], V = P.shapeVerts(S2, 0), seen = new Map();
  for (const v of V) { const k = v.map((x) => x.toFixed(9)).join(); seen.set(k, (seen.get(k) || 0) + 1); }
  // every vertex on a cube edge is shared by two faces, a corner by three: (N+1)^2 x 6 = 216 with 6 x 4 x 5 - ... repeats
  assert.equal(seen.size, 6 * 5 * 5 + 2, 'a closed cube-sphere of 5 cells an edge: 152 distinct vertices');
  // Euler: V - E + F = 2 for the distinct mesh
  assert.equal(P.lodTris(5), 2 * (seen.size - 2));
});

test('the card\'s sums are lodTri\'s: the triangle\'s corners from the vertex index alone', () => {
  // (POOL_VS: per = 2N^2, f = t / per, rr = t - f per, cell = rr / 2, ci = cell % N, cj = cell / N, a = f (N+1)^2 + cj (N+1) + ci, then a, a+1, a+M+1 or a, a+M+1, a+M)
  assert.match(POOL_VS, /int kb = \(rr & 1\) == 1 \? a \+ M \+ 1 : a \+ 1, kc = \(rr & 1\) == 1 \? a \+ M : a \+ M \+ 1;/);
  for (const N of P.LOD_N) for (let t = 0; t < P.lodTris(N); t++) {
    const per = 2 * N * N, f = Math.floor(t / per), rr = t - f * per, cell = rr >> 1, ci = cell - Math.floor(cell / N) * N, cj = Math.floor(cell / N), M = N + 1, a = f * M * M + cj * M + ci;
    assert.deepEqual([a, rr & 1 ? a + M + 1 : a + 1, rr & 1 ? a + M : a + M + 1], P.lodTri(N, t));
  }
  // the warp: the card's normalize(n + s tan(u pi/4) + t tan(v pi/4)) is faceDir
  const d = P.latticeDir(3, 2, 4, 5), [n, s, t] = C.FACES[3], a = Math.tan((-1 + 0.8) * Math.PI / 4), c = Math.tan((-1 + 1.6) * Math.PI / 4), w = v3.norm([n[0] + s[0] * a + t[0] * c, n[1] + s[1] * a + t[1] * c, n[2] + s[2] * a + t[2] * c]);
  assert.ok(Math.hypot(d[0] - w[0], d[1] - w[1], d[2] - w[2]) < 1e-15);
});

test('the LOD rule: drawn alone only under half a pixel of error, a dithered band before it, the render scale counts', () => {
  const err = [0, 0.15, 0.3, 0.55];
  assert.deepEqual(P.lodPlan(err, 2, 5, 270), { lod: 0 });
  for (let dist = 1; dist < 6000; dist *= 1.07) {
    for (const focal of [277, 554]) {
      const p = P.lodPlan(err, 2, dist, focal), px = (k) => (err[k] * 2 * focal) / dist;
      if (p.other == null) assert.ok(p.lod === 0 || px(p.lod) <= 0.35 + 1e-9, `alone at ${px(p.lod).toFixed(2)} px`);
      else { assert.equal(p.other, p.lod + 1); assert.ok(px(p.other) < 0.5 && px(p.other) > 0.35 - 1e-9); assert.ok(p.t >= 0 && p.t <= 1); }
    }
  }
  // twice the render scale: each switch twice as far
  const at = (focal) => { for (let d = 1; ; d *= 1.01) if (P.lodPlan(err, 2, d, focal).lod >= 1) return d; };
  assert.ok(Math.abs(at(554) / at(277) - 2) < 0.05);
  // the band's share is continuous: no step in what shows as the eye backs off
  let last = null;
  for (let d = 300; d < 600; d += 0.5) { const p = P.lodPlan(err, 2, d, 277), sh = p.other == null ? p.lod : p.lod + (1 - p.t); if (last != null) assert.ok(Math.abs(sh - last) < 0.06, `${d}`); last = sh; }
});

test('the card\'s runs: one a LOD, sorted, a crossfading rock in two with opposite shares', () => {
  const pool = P.poolOf({ seed: 5, b: { type: 'rocky' } }), rk = new S.PoolRock(pool, 'boulder', 0.2, 0.5, 0.5, 0.5), it = { east: [1, 0, 0], north: [0, 1, 0], nn: [0, 0, 1], h1: 0.3 };
  const rocks = [];
  for (let d = 2; d < 4000; d *= 1.05) rocks.push({ rel: [d, 0, 0], it, rk, c0: [100, 90, 80], sc: 1 });
  const plan = G.planPool(rocks, 277, pool);
  assert.deepEqual(plan.runs.map((r) => r.lod), [0, 1, 2, 3]);
  let n = 0;
  for (const r of plan.runs) { assert.equal(r.first, n); n += r.count; }
  assert.equal(plan.rows.length, rocks.length + plan.fading);
  const fades = new Map();
  for (const row of plan.rows) if (row.fade) fades.set(row.r, (fades.get(row.r) || 0) + row.fade);
  for (const v of fades.values()) assert.ok(Math.abs(v) < 1e-12, 'the two shares are +t and -t');
  const out = new Float32Array(plan.rows.length * G.POOL_INST * 4);
  plan.rows.forEach((row, k) => G.packPoolRock(row, out, k));
  assert.equal(out[3], rk.idx); assert.ok(Math.abs(out[7] - rk.s0) < 1e-5); assert.ok(Math.abs(out[19] - rk.lift) < 1e-5);
  const T = G.packPoolTable(pool);
  assert.equal(T.length, G.POOL_ROWS * G.POOL_W * 4);
  assert.ok(Math.abs(T[G.POOL_W * 4 * 7 + 5] - pool.shapes[7].radii[5]) < 1e-6);
});

test('instances: the same rock every visit, its size, turn, lean and sinking its own; felt where drawn', () => {
  const sc = scene(), b = rocky(sc), d = atLatLon(b, 0.25, 0.9);
  const a = census(b, 'boulder', d, 600), again = (b._scatter = null, census(b, 'boulder', d, 600));
  assert.ok(a.length > 20, `${a.length} boulders`);
  assert.deepEqual(a.map((x) => x.id), again.map((x) => x.id));
  assert.deepEqual(a.map((x) => x.rock), again.map((x) => x.rock));
  const yaws = new Set(a.map((x) => x.rock.yaw.toFixed(2))), sizes = new Set(a.map((x) => x.rock.s0.toFixed(1))), shapes = new Set(a.map((x) => x.rock.idx));
  assert.ok(yaws.size > a.length * 0.8 && sizes.size > 8 && shapes.size > 10, `${yaws.size} turns, ${sizes.size} sizes, ${shapes.size} shapes`);
  for (const it of a) { assert.ok(it.rock instanceof S.PoolRock); assert.ok(it.rock.bury >= 0.1 && it.rock.bury <= 0.35); assert.ok(it.rock.peak > 0); }
  // felt at the crown of each (the line down onto its top)
  let felt = 0;
  for (const it of a) { const cr = S.crownOf(it.rock), q = v3.norm(v3.add(it.G, v3.mul(v3.add(v3.add(v3.mul(it.east, cr[0]), v3.mul(it.north, cr[1])), v3.mul(it.nn, cr[2])), 0.001))); if (boulderTop(b, q) * 1000 > it.rock.peak * 0.5) felt++; }
  assert.ok(felt > a.length * 0.8, `${felt} of ${a.length} felt at their crowns`);
  // the touch reads the pool's finest LOD through the instance's own frame: the same as its placed vertices
  const it = a[0], V = it.rock.verts, U = it.rock.unit;
  assert.equal(V.length, U.length);
  const k = 40, x = (U[k][0] * it.rock.cy - U[k][1] * it.rock.sy) * it.rock.s0;
  assert.ok(Math.abs(V[k][0] - x) < 1e-12);
});

test('density: clustered, more on rough and high ground; outcrops only on steep ground; pebbles are not felt', () => {
  const sc = scene(), b = rocky(sc);
  const counts = [];
  for (let k = 0; k < 24; k++) counts.push(census(b, 'stone', atLatLon(b, 0.3 + k * 0.004, 1.3), 60).length);
  const mean = counts.reduce((x, y) => x + y, 0) / counts.length, sd = Math.sqrt(counts.reduce((x, y) => x + (y - mean) ** 2, 0) / counts.length);
  assert.ok(sd > mean * 0.25, `clustered: ${mean.toFixed(1)} +- ${sd.toFixed(1)} stones a patch`);
  const steep = { ...b, relief: b.relief * 8, _terr: undefined, _scatter: null };
  const out = census(steep, 'outcrop', atLatLon(steep, 0.3, 1.3), 4000);
  assert.ok(out.length > 0, 'outcrops where it is steep');
  for (const it of out) assert.ok(it.slope >= (18 * Math.PI) / 180 - 1e-9 && it.slope <= (65 * Math.PI) / 180 + 1e-9);
  assert.equal(S.scatterLayer('pebble').collide, false);
  const peb = census(b, 'pebble', atLatLon(b, 0.3, 1.3), 15);
  assert.ok(peb.length > 3 && peb.every((it) => it.rock.s0 <= 0.16 + 1e-9));
  assert.ok(rockTop(b, atLatLon(b, 0.3, 1.3)) >= 0);
});

test('version 4: the climate thins the rocks under forest and thickens them on bare ground', () => {
  setDefaultVersion(4); const sc = systemScene(MW1_SEED, 'mw1:0.-6.-2.3', data.space, 0); setDefaultVersion(null);
  const b = sc.byId.p2, by = {};
  assert.equal(b.terrainVersion, 4);
  for (let i = 0; i < 500; i++) {
    const y = 1 - (2 * (i + 0.5)) / 500, r = Math.sqrt(1 - y * y), a = 2.39996 * i, d = [Math.cos(a) * r, y, Math.sin(a) * r], h = relief(b, d);
    if (h <= 0) continue;
    const pf = planetFlags(b, d, h);
    (by[pf.biome] ??= []).push(S.rockLocal(b, S.scatterLayer('boulder'), d, { slope: 0.2 }, h));
  }
  const mean = (ids) => { const v = ids.flatMap((k) => by[k] || []); return v.reduce((x, y2) => x + y2, 0) / v.length; };
  const forest = mean([2, 6, 7, 11, 12]), bare = mean([1, 3, 9]);
  assert.ok(bare > forest * 2, `bare ground ${bare.toFixed(2)}, forest ${forest.toFixed(2)}`);
});
