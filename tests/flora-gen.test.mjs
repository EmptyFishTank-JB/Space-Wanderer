// The plants of unified terrain stage 3 (docs/flora/generated.md): the generated trees (flora-gen.js), their pool beside the flora's files, version 4's biomes choosing the kinds and
// densities, the generated trunks, and that versions 1 to 3 and Earth are untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, v3 } from '../src/flight/world3d.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { scatterLayer, latticeOf, instanceAt } from '../src/flight/scatter.js';
import { dirToFace } from '../src/flight/cubesphere.js';
import { planetFlags } from '../src/flight/terrain3.js';
import { GEN_SPECIES, GEN_SLOTS, LOD_TRIS, TILES, STRIDE, buildTree, packTree, genPool, dropGenPools, alienSpecies, genSolid, genHeight, hashStr } from '../src/flight/flora-gen.js';
import { parseFlora, installGen, speciesOf, svRowOf, GEN_FALLBACK } from '../src/flight/flora-assets.js';
import { pickPlant, floraGenOn, biomeAt, isWoody, V4_BIOMES, TREES, variantsOf, floraOf } from '../src/flight/flora-place.js';
import { SOLID } from '../src/flight/flora-collide.js';
import { Flora } from '../src/flight/flora.js';
import { MESH_VS, MESH_FS, IMP_VS, GRASS_VS, GUST_P } from '../src/flight/gpu-flora-glsl.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FJ = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/flora/flora.json'), 'utf8'));
const assets = () => parseFlora(FJ, fs.readFileSync(path.join(ROOT, 'assets/flora/flora.bin')));
const run = (g) => { let r; while (!(r = g.next()).done); return r.value; };
const digest = (u8) => { let h = 2166136261; for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 16777619) >>> 0; return h; };
const scene = (system, body, ver) => { setDefaultVersion(ver); const sc = systemScene(MW1_SEED, system, data.space, 0); advance(sc, 0); setDefaultVersion(null); return sc.byId[body]; };

test('the generator: every species-variant the same tree on every build, three levels within their budgets, its height its parameters\', the flora\'s vertex layout', () => {
  for (const [id, P] of Object.entries(GEN_SPECIES)) for (let v = 0; v < P.variants; v++) {
    const a = packTree(run(buildTree(id, P, v))), b = packTree(run(buildTree(id, P, v)));
    assert.equal(digest(a.vertex), digest(b.vertex), `${id} v${v}: the same vertices`);
    assert.deepEqual([...a.index], [...b.index]);
    const tris = a.lods.map((l) => l.count / 3);
    tris.forEach((t, k) => assert.ok(t <= LOD_TRIS[k] && t >= 4, `${id} v${v} lod${k}: ${t} triangles`));
    assert.ok(tris[0] >= tris[1] && tris[1] >= tris[2], `${id} v${v}: ${tris.join('/')} get lighter`);
    assert.equal(a.vertex.length, a.verts * STRIDE);
    for (const i of a.index) assert.ok(i < a.verts);
    const H = genHeight(P, v);
    assert.ok(Math.abs(a.h - H) < 0.2 * H, `${id} v${v}: ${a.h.toFixed(2)} m against ${H.toFixed(2)}`);
    assert.ok(a.zmin > -0.5 && a.r > 0.2 && a.r < 25);
  }
  // the variants are different trees
  const P = GEN_SPECIES.g_oakish;
  assert.notEqual(digest(packTree(run(buildTree('g_oakish', P, 0))).vertex), digest(packTree(run(buildTree('g_oakish', P, 1))).vertex));
  // the atlas's tiles are the flora file's
  for (const [k, t] of Object.entries(TILES)) assert.deepEqual(t, FJ.atlas.tiles[k], k);
});

test('the wind\'s weights: no sway at the foot, the leaves flutter, the branches their own phases', () => {
  for (const id of ['g_oakish', 'g_emergent', 'g_umbrella', 'g_fir']) {
    const pk = packTree(run(buildTree(id, GEN_SPECIES[id], 0))), dv = new DataView(pk.vertex.buffer), n = pk.lods[0].count ? pk.verts : 0;
    const phases = new Set();
    let leaves = 0, footSway = 0;
    for (let i = 0; i < n; i++) {
      const o = i * STRIDE, z = dv.getFloat32(o + 8, true), mat = dv.getUint8(o + 21), trunk = dv.getUint8(o + 24), leaf = dv.getUint8(o + 26);
      if (z < 0.3 && !(mat & 2)) footSway = Math.max(footSway, trunk);
      if (mat & 2) { leaves++; assert.ok(leaf > 50, `${id}: a leaf flutters`); phases.add(dv.getUint8(o + 27) >> 4); }
    }
    assert.ok(footSway < 3, `${id}: the foot does not sway`);
    assert.ok(leaves > 40, `${id}: ${leaves} leaf vertices`);
    assert.ok(phases.size >= 6, `${id}: ${phases.size} phases among the branches`);
  }
});

test('the pool: built a slice at a time to the same result as whole; laid beside the files\' species, a generated species its fallback till then', () => {
  dropGenPools();
  const set = { g_pine: GEN_SPECIES.g_pine, g_candelabra: GEN_SPECIES.g_candelabra };
  let p = null, calls = 0;
  while (!(p = genPool('t:pool', set, 0.5))) calls++;
  assert.ok(calls > 2, `built over ${calls} calls`);
  dropGenPools();
  const whole = genPool('t:pool', set);
  assert.equal(digest(p.pack.vertex), digest(whole.pack.vertex));
  assert.equal(p.sv.length, 5);
  const A = assets(), n0 = A.sv.length;
  assert.equal(speciesOf(A, 'g_pine').id, 'pine', 'not built yet: the fallback');
  for (const [g, f] of Object.entries(GEN_FALLBACK)) assert.ok(A.species.get(f), `${g}'s fallback ${f} is a species`);
  const G = installGen(A, p);
  assert.equal(A.sv.length, n0, 'the files\' rows untouched');
  assert.equal(G.base, n0); assert.equal(G.pack, A.packs.length);
  const sp = speciesOf(A, 'g_pine');
  assert.equal(sp.id, 'g_pine'); assert.equal(sp.variants.length, 3);
  sp.variants.forEach((v, k) => { assert.equal(v.sv, n0 + k); assert.equal(svRowOf(A, v.sv).id, 'g_pine'); assert.equal(v.lods.length, 3); assert.ok(v.lods.every((l) => l.pack === G.pack && l.first + l.count <= G.index.length)); });
  assert.ok(G.sv.length <= GEN_SLOTS);
  // the whole Earth-like set fits the reserved rows
  assert.ok(Object.values(GEN_SPECIES).reduce((s, P) => s + P.variants, 0) <= GEN_SLOTS);
  dropGenPools();
});

test('an alien world grows three generated species of its own, the same for its seed, others for another', () => {
  const a = alienSpecies(1234), b = alienSpecies(1234), c = alienSpecies(98765);
  assert.deepEqual(a, b);
  assert.deepEqual(Object.keys(a), ['ga_0', 'ga_1', 'ga_2']);
  assert.notDeepEqual(a, c);
  for (const P of Object.values(a)) { assert.ok(P.alien && P.family === 'alien'); const pk = packTree(run(buildTree('ga', P, 0, 'alien:1234:ga'))); assert.ok(pk.lods[0].count / 3 <= LOD_TRIS[0]); }
  for (const id of ['ga_0', 'ga_1', 'ga_2']) { assert.ok(TREES.has(id)); assert.equal(variantsOf(id), 2); }
});

test('the generated trunks: trees and tall shrubs solid at their parameters\' sizes, the low tundra scrub passable; the files\' table untouched', () => {
  for (const [id, P] of Object.entries(GEN_SPECIES)) {
    const s = genSolid(id);
    if (id === 'g_tundra') { assert.equal(s, null); continue; }
    assert.ok(s && s.trunk > 0.1 && s.trunk < 2, id);
    assert.equal(s.v.length, P.variants);
    s.v.forEach(([h, r], k) => { assert.ok(Math.abs(h - genHeight(P, k)) < 1e-9); assert.ok(r > 0.2 && r < 25); });
    assert.ok(!SOLID[id], `${id} is not in the files' table`);
  }
});

test('version 4: the climate\'s biomes choose the kinds and densities: closed forest, open savanna in stands, low tundra scrub, a bare desert with a succulent here and there', () => {
  const body = scene('mw1:0.-6.-2.3', 'p2', 4);
  assert.equal(body.terrainVersion, 4);
  assert.ok(floraGenOn(body));
  const layer = scatterLayer('plant'), { K } = latticeOf(body, layer), by = {};
  for (let i = 0; i < 2500; i++) {
    const z = 1 - (2 * i + 1) / 2500, a = i * 2.399963, r = Math.sqrt(1 - z * z), n = [r * Math.cos(a), r * Math.sin(a), z];
    const pf = planetFlags(body, n);
    if (!pf || pf.ocean <= 0) continue;
    const name = V4_BIOMES[pf.biome].name, st = (by[name] ??= { cells: 0, woody: 0, trees: 0, plants: 0, ids: {} });
    if (st.cells >= 1600) continue;
    const { f, u, v } = dirToFace(n), ci = Math.floor(((u + 1) / 2) * K), cj = Math.floor(((v + 1) / 2) * K);
    for (let j = 0; j < 20; j++) for (let k = 0; k < 20; k++) {
      const it = instanceAt(body, layer, f, ci + k, cj + j);
      st.cells++;
      if (!it) continue;
      const bi = biomeAt(body, it.dir, Math.hypot(...it.G) - body.R);
      if (!bi || bi.v4 !== pf.biome || bi.name === 'coast') continue; // (only the plants standing in the biome itself)
      const pk = pickPlant(body, it);
      if (!pk) continue;
      st.plants++; st.ids[pk.id] = (st.ids[pk.id] || 0) + 1;
      if (isWoody(pk.id)) st.woody++;
      if (pk.tree) st.trees++;
    }
  }
  const dens = (b) => by[b].plants / by[b].cells, treeD = (b) => by[b].trees / by[b].cells;
  for (const b of ['temperate forest', 'savanna', 'desert', 'tundra', 'boreal forest']) assert.ok(by[b] && by[b].cells >= 400, `${b} sampled`);
  assert.ok(treeD('temperate forest') > 3 * treeD('savanna'), `trees: forest ${treeD('temperate forest').toFixed(3)} a cell, savanna ${treeD('savanna').toFixed(3)}`);
  assert.ok(treeD('savanna') > 0.005, 'the savanna has its stands of trees');
  assert.ok(dens('desert') < 0.4 * dens('temperate forest'), `the desert is bare: ${dens('desert').toFixed(2)} against ${dens('temperate forest').toFixed(2)}`);
  const succ = ['g_candelabra', 'g_ocotillo', 'saguaro', 'barrel', 'agave'].reduce((s, id) => s + (by.desert.ids[id] || 0), 0);
  assert.ok(succ > 0, 'succulents in the desert');
  assert.ok((by.tundra.ids.g_tundra || 0) > 0 && treeD('tundra') < 0.01, 'tundra: low scrub, no trees');
  assert.ok((by['boreal forest'].ids.g_fir || 0) > (by['boreal forest'].ids.g_oakish || 0), 'boreal: conifers');
  assert.ok(Object.keys(by['temperate forest'].ids).some((id) => /^g_(oakish|mapleish)$/.test(id)), 'temperate: the generated broadleaves');
});

test('version 4\'s woody plants clump: the stands are denser than the ground between them (savanna)', () => {
  const body = scene('mw1:0.-6.-2.3', 'p2', 4), layer = scatterLayer('plant'), { K } = latticeOf(body, layer);
  // a savanna spot, its plants in 8 x 8 blocks of cells: the woody plants' count a block varies far more than an even sprinkling would
  let n0 = null;
  for (let i = 0; i < 3000 && !n0; i++) { const z = 1 - (2 * i + 1) / 3000, a = i * 2.399963, r = Math.sqrt(1 - z * z), n = [r * Math.cos(a), r * Math.sin(a), z], pf = planetFlags(body, n); if (pf && pf.ocean > 30 && pf.biome === 10) n0 = n; }
  assert.ok(n0, 'a savanna');
  const { f, u, v } = dirToFace(n0), ci = Math.floor(((u + 1) / 2) * K), cj = Math.floor(((v + 1) / 2) * K), counts = [];
  for (let bj = 0; bj < 8; bj++) for (let bi = 0; bi < 8; bi++) {
    let c = 0;
    for (let j = 0; j < 8; j++) for (let k = 0; k < 8; k++) { const it = instanceAt(body, layer, f, ci + bi * 8 + k, cj + bj * 8 + j); const pk = it && pickPlant(body, it); if (pk && isWoody(pk.id)) c++; }
    counts.push(c);
  }
  const m = counts.reduce((s, c) => s + c, 0) / counts.length, vr = counts.reduce((s, c) => s + (c - m) ** 2, 0) / counts.length;
  assert.ok(m > 0.3, `${m.toFixed(2)} woody plants a block`);
  assert.ok(vr > 1.8 * m, `clumped: variance ${vr.toFixed(2)} against a mean of ${m.toFixed(2)} (an even sprinkling: about the mean)`);
});

test('the same spot has the same plant: picks are the cell\'s own, from a fresh scene too', () => {
  const pick = () => { const body = scene('mw1:0.-6.-2.3', 'p2', 4), layer = scatterLayer('plant'), out = []; for (let k = 0; k < 400; k++) { const it = instanceAt(body, layer, 2, 9000 + k * 3, 12000 + k); const pk = it && pickPlant(body, it); out.push(pk ? `${pk.id}:${pk.v}:${pk.s.toFixed(4)}` : '-'); } return out.join(','); };
  assert.equal(pick(), pick());
});

test('versions 1 to 3 and Earth are untouched; ?floragen=0 brings version 4\'s old plants back', () => {
  const b3 = scene('mw1:0.-6.-2.3', 'p2', 3), b4 = scene('mw1:0.-6.-2.3', 'p2', 4), e4 = scene('real:sol', 'earth', 4), b1 = scene('mw1:0.-6.-2.3', 'p2', 1);
  assert.equal(floraGenOn(b3), false); assert.equal(floraGenOn(b1), false);
  assert.equal(floraGenOn(e4), false, 'Earth (a Sol world, no planet generator) keeps its map\'s plants');
  // ?floragen=0 on version 4: the picks are version 3's rule (biomeAt's generated-world climate), no generated species
  const layer = scatterLayer('plant'), was = globalThis.__floraGen;
  try {
    globalThis.__floraGen = false;
    assert.equal(floraGenOn(b4), false);
    const ids = new Set();
    for (let k = 0; k < 3000; k++) { const it = instanceAt(b4, layer, 1, 15000 + (k % 60) * 2, 15000 + Math.floor(k / 60) * 2); if (!it) continue; it._fl = undefined; const pk = pickPlant(b4, it); if (pk) ids.add(pk.id); }
    assert.ok(![...ids].some((id) => /^ga?_/.test(id)), `no generated species: ${[...ids].join(',')}`);
  } finally { globalThis.__floraGen = was; }
  // the shaders' new parts are off where uVary.x is 0: version 1 to 3's uniforms say so
  const F = new Flora(assets());
  assert.equal(F.uniformsOf(b3, v3.mul([1, 0, 0], b3.R), 10).vary[0], 0);
  const U4 = F.uniformsOf(b4, v3.mul([1, 0, 0], b4.R), 10);
  assert.equal(U4.vary[0], 1);
  assert.ok(U4.vary.slice(1).every((x) => x >= 0 && x < GUST_P), 'the gust field\'s offset wrapped (float32-safe)');
  void floraOf; void hashStr;
});

test('the shaders: each plant\'s own shape on mesh and impostor alike, the gust field shared by trees and grass, all behind uVary', () => {
  for (const src of [MESH_VS, IMP_VS]) { assert.ok(/Vary vy = varyOf\(iA\.z, iA\.x\)/.test(src)); assert.ok(/vy\.sq/.test(src) && /vy\.lean/.test(src)); }
  for (const src of [MESH_VS, GRASS_VS]) assert.ok(/gustAt\(/.test(src));
  assert.ok(/if \(uVary\.x < 0\.5\) return wave;/.test(MESH_VS), 'versions 1 to 3: the old gust wave alone');
  assert.ok(/bool on = uVary\.x > 0\.5;/.test(MESH_VS));
  assert.ok(/uVary\.x > 0\.5\) alb \*=/.test(MESH_FS));
});

test('an alien living world under the planet generator grows its own three generated species; on version 3 the alien families as before', () => {
  const ids = (ver) => {
    const body = scene('mw1:10.-2.-8.2', 'p3', ver), layer = scatterLayer('plant'), out = new Set();
    for (let k = 0; k < 4000; k++) { const it = instanceAt(body, layer, 3, 20000 + (k % 80) * 2, 20000 + Math.floor(k / 80) * 2); const pk = it && pickPlant(body, it); if (pk) out.add(pk.id); }
    return { body, out };
  };
  const a = ids(4), b = ids(3);
  assert.equal(floraOf(a.body).family, 'alien');
  assert.ok(floraGenOn(a.body), 'version 4: the generated flora');
  assert.ok(['ga_0', 'ga_1', 'ga_2'].some((id) => a.out.has(id)), `version 4: ${[...a.out].join(',')}`);
  assert.ok(![...a.out].some((id) => ['lantern', 'fan_tree', 'spiral', 'cap'].includes(id)), 'the alien families\' place taken');
  assert.equal(floraGenOn(b.body), false);
  assert.ok(![...b.out].some((id) => /^ga?_/.test(id)) && [...b.out].some((id) => ['lantern', 'fan_tree', 'spiral', 'cap'].includes(id)), `version 3: ${[...b.out].join(',')}`);
});
