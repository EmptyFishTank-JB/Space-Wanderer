// The rings' rocks, their shapes, materials and the generated rings' structure (docs/ring-rocks/README.md): ring-rock-shapes.js, ring-matter.js, ring-structure.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LOD_N, LOD_OFF, VERTS, SHAPES, KINDS, kindOf, lodVerts, lodTris, lodTri, latticeDir, makeShape, ringRockPool, poolSteps, shapeMesh, shapeRadius, shapeParams } from '../src/flight/ring-rock-shapes.js';
import { MATERIALS, MAT, ringMix, iceOf, rockLook, rockLookInto, pickMaterial, tempOf } from '../src/flight/ring-matter.js';
import { genBands, cardGeom, ringThickKm, GEN_MAX_B, GEN_MAX_G } from '../src/flight/ring-structure.js';
import { MAX_B, MAX_G } from '../src/flight/gpu-rings.js';

test('the pool: 64 shapes of five kinds, made the same every time, a shape at a time behind the loading screen', () => {
  const P = ringRockPool(0);
  assert.equal(P.shapes.length, SHAPES);
  const count = {};
  for (let i = 0; i < SHAPES; i++) count[kindOf(i)] = (count[kindOf(i)] || 0) + 1;
  for (const [k, K] of Object.entries(KINDS)) assert.equal(count[k], K.n, k);
  const again = makeShape(17, 0);
  assert.deepEqual([...again.radii], [...P.shapes[17].radii]);
  assert.deepEqual(again.err, P.shapes[17].err);
  // poolSteps: one shape a step (63 yields, the 64th makes the pool), nothing made twice
  let n = 0;
  for (const _ of poolSteps(5)) n++;
  assert.equal(n, SHAPES - 1);
  assert.equal(ringRockPool(5).shapes.length, SHAPES);
  assert.equal([...poolSteps(5)].length, 0, 'made: no more steps');
});

test('a shape: radii over its reach (the farthest 1), every LOD the same function on a coarser lattice, each knowing how far it strays', () => {
  for (const S of ringRockPool(0).shapes) {
    let mx = 0, mn = 9;
    for (let k = 0; k < lodVerts(LOD_N[0]); k++) { mx = Math.max(mx, S.radii[k]); mn = Math.min(mn, S.radii[k]); }
    assert.ok(Math.abs(mx - 1) < 1e-6, `${S.i}: reach 1 (${mx})`);
    assert.ok(mn > 0.1, `${S.i}: no vertex at the middle (${mn})`);
    assert.equal(S.err[0], 0);
    for (let l = 1; l < LOD_N.length; l++) assert.ok(S.err[l] > 0 && S.err[l] < 1.2, `${S.i}: LOD ${l} err ${S.err[l]}`);
    assert.ok(S.err[3] >= S.err[1], `${S.i}: the coarsest strays most`);
    for (const c of S.cav) assert.ok(c >= 0 && c <= 1);
  }
  assert.equal(VERTS, LOD_OFF[3] + lodVerts(1));
  assert.deepEqual(LOD_N.map(lodTris), [1728, 432, 108, 12]);
  // the triangles' vertices are each LOD's own, each face's cells two triangles
  for (let l = 0; l < LOD_N.length; l++) {
    const N = LOD_N[l];
    for (let t = 0; t < lodTris(N); t++) for (const k of lodTri(N, t)) assert.ok(k >= 0 && k < lodVerts(N));
  }
  // a lattice direction is a unit vector
  const d = latticeDir(12, 200);
  assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-12);
});

test('the kinds look like what they are: a contact binary has a neck, a shard flat faces, an elongated one a long axis, a rubble pile its boulders', () => {
  const P = ringRockPool(0).shapes;
  const along = (S, d) => shapeRadius(S.params, d).r;
  // a binary: long along its lobes' axis, and narrower at the neck (between the lobes, off the axis) than across a lobe
  const bin = P.find((S) => S.kind === 'binary');
  const neck = along(bin, [0, 0.6, 0.8].map((v) => v / 1)), across = along(bin, [0.45, 0.53, 0.72].map((v) => v / Math.hypot(0.45, 0.53, 0.72)));
  assert.ok(along(bin, [1, 0, 0]) + along(bin, [-1, 0, 0]) > 2.2 * along(bin, [0, 1, 0]), 'its lobes in a line');
  assert.ok(neck < across * 1.05, `a waist between the lobes (${neck.toFixed(3)} < ${across.toFixed(3)})`);
  // elongated: its long axis over twice its short ones
  for (const S of P.filter((x) => x.kind === 'elongated')) assert.ok(S.axes[0] > 1.6 * S.axes[1], `elongated ${S.i}`);
  // a shard: planes, so many neighbouring lattice points lie on one plane (the radii's second difference along a row is often near zero)
  const flat = (S) => { let n = 0, tot = 0; const N = LOD_N[0], M = N + 1, V = shapeMesh(S, 0).verts; for (let f = 0; f < 6; f++) for (let j = 0; j <= N; j++) for (let i = 1; i < N; i++) { const k = f * M * M + j * M + i, a = [0, 1, 2].map((c) => V[(k - 1) * 3 + c]), b = [0, 1, 2].map((c) => V[k * 3 + c]), c2 = [0, 1, 2].map((c) => V[(k + 1) * 3 + c]); const dev = Math.hypot(...[0, 1, 2].map((q) => a[q] + c2[q] - 2 * b[q])); tot++; if (dev < 0.004) n++; } return n / tot; };
  const shard = P.filter((x) => x.kind === 'shard'), potato = P.filter((x) => x.kind === 'potato');
  const avg = (L) => L.reduce((s, S) => s + flat(S), 0) / L.length;
  assert.ok(avg(shard) > avg(potato) * 1.3, `shards are flatter-faced (${avg(shard).toFixed(3)} against ${avg(potato).toFixed(3)})`);
  // a rubble pile: its boulders
  const rb = P.find((x) => x.kind === 'rubble');
  assert.ok(shapeParams(rb.i).balls.length >= 7);
});

test('materials: water ice bright and bluish, dirty ice, silicate gray-brown, carbonaceous dark, iron-nickel a metal; a ring\'s mix from how cold its world is', () => {
  const lum = (m) => (m.c[0] + m.c[1] + m.c[2]) / 3;
  assert.equal(MATERIALS.length, 5);
  assert.ok(lum(MATERIALS[MAT.ice]) > lum(MATERIALS[MAT.dirty]) && lum(MATERIALS[MAT.dirty]) > lum(MATERIALS[MAT.silicate]) && lum(MATERIALS[MAT.silicate]) > lum(MATERIALS[MAT.carbon]));
  assert.ok(lum(MATERIALS[MAT.carbon]) > 0.25 * lum(MATERIALS[MAT.ice]), 'pressed into the pixels: carbon is a third of ice, not a twelfth');
  assert.ok(MATERIALS[MAT.ice].c[2] > MATERIALS[MAT.ice].c[0], 'ice bluish');
  assert.equal(MATERIALS[MAT.metal].metal, 1);
  const ring = (tempK, tint) => ({ body: { b: { tempK } }, tint });
  const cold = ringMix(ring(70, [210, 215, 225])), warm = ringMix(ring(400, [180, 165, 140]));
  for (const m of [cold, warm]) assert.ok(Math.abs(m.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.ok(iceOf(cold) > 0.7, `a cold giant's rings are mostly ice (${iceOf(cold).toFixed(2)})`);
  assert.ok(iceOf(warm) < 0.1, `a warm one's are rock (${iceOf(warm).toFixed(2)})`);
  const belt = ringMix({ cluster: true, tint: [128, 112, 96] }), iceBelt = ringMix({ cluster: true, tint: [176, 190, 208] });
  assert.ok(belt[MAT.silicate] > 0.4 && belt[MAT.carbon] > 0.3 && belt[MAT.metal] > 0.03 && belt[MAT.ice] === 0, 'the main belt: S, C and M types');
  assert.ok(iceOf(iceBelt) > 0.3, 'an icy belt');
  assert.equal(pickMaterial([0, 0, 1, 0, 0], 0.5), MAT.silicate);
  assert.equal(tempOf({ b: { tempK: 99 } }), 99);
  // the in-place look is the same as the made one
  const out = new Float64Array(5);
  for (let h = 1; h < 50; h++) { const L = rockLook(cold, [200, 190, 180], h * 7919, 0.5); rockLookInto(out, 0, cold, [200, 190, 180], h * 7919, 0.5); assert.equal(out[0], L.mat); for (let c = 0; c < 3; c++) assert.ok(Math.abs(out[1 + c] - L.c[c]) < 1e-12); assert.ok(Math.abs(out[4] - L.frost) < 1e-12); }
});

test('a generated ring\'s structure: bands and gaps in Sol\'s form, within its edges, in the card\'s table, the same every time; a made ring is Saturn-like', () => {
  let fam = { saturn: 0, uranus: 0 };
  for (let s = 0; s < 60; s++) {
    const G = { inner: 1.3 + (s % 5) * 0.02, outer: 2.2 + (s % 7) * 0.05, flat: 0.2 + s * 0.003, tilt: (s % 3) * 0.1, tint: [200, 185 + (s % 4), 160] };
    const T = genBands(G);
    fam[T.family]++;
    assert.ok(T.bands.length > 3 && T.bands.length <= GEN_MAX_B && T.gaps.length <= GEN_MAX_G && GEN_MAX_B <= MAX_B && GEN_MAX_G <= MAX_G);
    for (const b of T.bands) { assert.ok(b.inner >= G.inner - 1e-9 && b.outer <= G.outer + 1e-9 && b.outer > b.inner); assert.ok(b.k > 0 && b.k < 1 && b.rock >= 0 && b.rock <= b.k && b.dustFrac >= 0 && b.tint.length === 3); }
    for (let i = 1; i < T.bands.length; i++) assert.ok(T.bands[i].inner >= T.bands[i - 1].outer - 1e-9, 'bands do not overlap');
    for (const g of T.gaps) assert.ok(g.outer > g.inner && g.inner >= G.inner && g.outer <= G.outer);
    assert.equal(genBands({ ...G }), T, 'made once a geometry');
    const C = cardGeom(G);
    assert.ok(C.made && C.bands === T.bands);
    const th = ringThickKm({ geom: G });
    assert.ok(th >= 0.03 && th <= 1.0, `thickness ${th}`);
  }
  assert.ok(fam.saturn > fam.uranus && fam.uranus > 0, `both families (${JSON.stringify(fam)})`);
  // a world made by hand with its own rings: Saturn-like (broad bands, Mavis 1102's 2,023 ringlets on them)
  for (let s = 0; s < 20; s++) assert.equal(genBands({ inner: 1.3, outer: 2.7, flat: 0.32, tilt: 0.14, ringlets: 2023, tint: [198, 190, 206 - s], authored: true }).family, 'saturn');
  // Sol's real rings are their own; their thickness tens of meters
  const sat = { bands: [{ inner: 1.2, outer: 1.5, k: 0.5 }], gaps: [] };
  assert.equal(cardGeom(sat), sat);
  assert.equal(ringThickKm({ geom: sat }), 0.08);
  assert.equal(ringThickKm({ cluster: true, thick: 7, geom: {} }), 7);
});
