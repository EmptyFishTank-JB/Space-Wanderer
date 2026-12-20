// The near ground's crisp look (gpu-ground.js crispVerts / ringOf, gpu-ground-glsl.js, the card's own look: color, light and detail per pixel from the world's maps, the coast the contour of the
// real terrain across a cell), as far as Node can see it: the pure parts (the ring's lattice in float64, the vertices' heights, normals and river shares, the sea's real floor at a shore),
// the layout the shaders read, the gate, and that the old look's statics are untouched. The pictures: tools/near-shots.mjs (docs/worlds/near).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { v3, seaBedAt, wetAt } from '../src/flight/world3d.js';
import { groundGrids, groundMemo } from '../src/flight/ground.js';
import { bodyTexture } from '../src/render/celestial.js';
import { gpuCrispWanted } from '../src/render/gpu/context.js';
import { SH, GROUND_FLOATS, TRIS, STAT_TEXELS, MAX_GRIDS, staticTris, packGround, planGround, ringOf, crispVerts } from '../src/flight/gpu-ground.js';
import { GROUND_VS, GROUND_FS, groundFS, groundVS } from '../src/flight/gpu-ground-glsl.js';

import { systemScene, atLatLon } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
/** A generated living world (plates, drainage: its sea has a real floor) and a spot a few km inland of its coast; the grids round it as the game makes them 3 km up. */
function frameOf() {
  const sc = systemScene(MW1_SEED, 'mw1:-1.-7.3.2', data.space, 0), body = sc.byId.p4, tex = bodyTexture(body.b, sc.texSeed);
  const km = (d) => d / body.R, mv = (n, t, d) => v3.norm(v3.add(v3.mul(n, Math.cos(km(d))), v3.mul(t, Math.sin(km(d)))));
  for (let k = 0; k < 360; k++) {
    const n = atLatLon(body, 0.3, (k / 360) * Math.PI * 2);
    if (wetAt(body, n)) continue;
    const east = v3.norm(v3.cross([0, 1, 0], n)), t = v3.norm(v3.cross(n, east));
    for (const tt of [east, t, v3.mul(east, -1), v3.mul(t, -1)]) {
      if (!wetAt(body, mv(n, tt, 12))) continue;
      let lo = 0, hi = 12; for (let q = 0; q < 12; q++) { const m = (lo + hi) / 2; if (wetAt(body, mv(n, tt, m))) hi = m; else lo = m; }
      const spot = mv(n, tt, Math.max(0, lo - 2));
      return { body, tex, grids: groundGrids(body, spot, 3), eyeB: v3.mul(spot, body.R + 3), nearAlt: 3 };
    }
  }
  throw new Error('no coast found');
}
const ROCK_C = [120, 100, 90];

test('a ring\'s lattice cell and offset rebuild its middle to a micrometer in float64, the cell in 0..4095 and the offset in 0..1024 m, the direction a unit vector', () => {
  for (const Pc of [[6371.2345, -12.5, 800.001], [-0.0007, 0.0003, -6371], [3000.5, 3000.25, -4000.125]]) {
    const r = ringOf(Pc);
    for (let z = 0; z < 3; z++) {
      assert.ok(r.K[z] >= 0 && r.K[z] < 4096 && Number.isInteger(r.K[z]));
      assert.ok(r.off[z] >= 0 && r.off[z] < 1024);
      const m = Pc[z] * 1000, k = Math.round((m - r.off[z]) / 1024);
      assert.ok(Math.abs(k * 1024 + r.off[z] - m) < 1e-6);
      assert.equal(((k % 4096) + 4096) % 4096, r.K[z]);
    }
    assert.ok(Math.abs(Math.hypot(...r.dir) - 1) < 1e-12);
    assert.ok(Math.abs(1 / r.invR - Math.hypot(...Pc) * 1000) < 1e-6);
  }
});

test('the crisp statics of a living world\'s coast: heights, smooth unit normals pointing up, river shares in 0..1, a sea vertex at its real floor, and the texels the shader reads', () => {
  const F = frameOf();
  let seas = 0;
  for (const g of F.grids) {
    const M = groundMemo(F.body, g, F.nearAlt), CV = crispVerts(F.body, g, M), n = g.n;
    for (let v = 0; v < n * n; v++) {
      const nx = CV.nv[v * 3], ny = CV.nv[v * 3 + 1], nz = CV.nv[v * 3 + 2];
      assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 1e-5, 'a unit normal');
      assert.ok(nx * g.dir[v * 3] + ny * g.dir[v * 3 + 1] + nz * g.dir[v * 3 + 2] > 0, 'pointing up');
      assert.ok(CV.rs[v] >= 0 && CV.rs[v] <= 1);
      if (M.sea[v]) { seas++; assert.ok(CV.h[v] <= -1.5 + 1e-4, 'under the water'); if (CV.depth) assert.ok(CV.depth[v] >= 1.5 && CV.depth[v] <= 3000); } else assert.ok(Math.abs(CV.h[v] - g.h[v] * 1000) < 1e-3, 'land stands at relief()');
    }
    const S = staticTris(F.body, F.tex, g, F.nearAlt, ROCK_C, true), S0 = staticTris(F.body, F.tex, g, F.nearAlt, ROCK_C, false);
    assert.equal(S.T.length, TRIS * STAT_TEXELS * 4);
    let drawn = 0;
    for (let t = 0; t < TRIS; t++) {
      if (S.skip[t]) { assert.equal(S0.skip[t], 1, 'the same triangles are left to the sea'); continue; }
      drawn++;
      const o = t * STAT_TEXELS * 4;
      for (let k = 9; k < 12; k++) assert.ok(Math.abs(Math.hypot(S.T[o + k * 4], S.T[o + k * 4 + 1], S.T[o + k * 4 + 2]) - 1) < 1e-5);
      // (the first six texels, the corners, the triangle's own normal, are as the old look has them: the face test and the records read them)
      for (let k = 0; k < 5; k++) for (let c = 0; c < 3; c++) if (!CV.depth) assert.ok(Math.abs(S.T[o + k * 4 + c] - S0.T[o + k * 4 + c]) < 1e-3);
    }
    assert.ok(drawn > 0);
    assert.ok(S0.T.every((x, i) => (i / 4 | 0) % STAT_TEXELS < 7 || x === 0), 'the old look leaves the crisp texels empty');
  }
  assert.ok(seas > 0, 'the coast scene has sea in it');
});

test('a shore\'s sea floor is the terrain\'s own, not the sea\'s level: seaBedAt is below zero where the water is, null where the world has no plates or no sea', () => {
  const F = frameOf();
  let below = 0, tried = 0;
  for (const g of F.grids) for (let v = 0; v < g.n * g.n; v += 7) {
    const d = [g.dir[v * 3], g.dir[v * 3 + 1], g.dir[v * 3 + 2]];
    if (!wetAt(F.body, d)) continue;
    tried++;
    const b = seaBedAt(F.body, d);
    if (b == null) { assert.equal(F.body.type === 'water_world' || !F.body.seas, true); continue; }
    if (b < 0) below++;
  }
  assert.ok(tried > 0 && below / tried > 0.8, `most sea vertices have a floor below the water (${below} of ${tried})`);
  const sc = systemScene(MW1_SEED, 'mw1:-1.-7.3.2', data.space, 0);
  assert.equal(seaBedAt(sc.byId.p0, v3.norm([1, 0.2, 0.1])), null, 'a rocky world with no sea has no floor to find');
});

test('the block holds each ring\'s noise lattice and the map frame, and the shaders read only names that are defined', () => {
  const F = frameOf();
  const plan = planGround({ body: F.body, tex: F.tex, grids: F.grids, eyeB: F.eyeB, nearAlt: F.nearAlt, rockC: ROCK_C, lamps: [], crisp: true });
  assert.ok(plan.ok);
  const B = packGround({ body: F.body, eyeB: F.eyeB, fB: [0, 0, 1], rB: [1, 0, 0], uB: [0, 1, 0], Lb: [0, 0, 1], landC: [1, 2, 3], hor: 100, rock: [5, 6, 7] }, { W: 320, H: 180, focal: 222, hi: true, fx: 4 }, { slots: plan.slots.map((s, k) => ({ ...s, layer: k })) }, new Float64Array(GROUND_FLOATS));
  const g = (j, k) => B[j * 4 + k];
  assert.equal(SH.N, SH.RING + 4 * MAX_GRIDS); /* (the seamless look's morph row, one more vec4 a ring) */ assert.equal(GROUND_FLOATS, SH.N * 4);
  assert.deepEqual([g(SH.ROCK, 0), g(SH.ROCK, 1), g(SH.ROCK, 2)], [5, 6, 7]);
  assert.equal(g(SH.MAPK, 0), 1); assert.equal(g(SH.VIEW, 3), 4);
  assert.deepEqual([g(SH.BAS1, 0), g(SH.BAS1, 1), g(SH.BAS1, 2)].map((x) => +x.toFixed(9)), F.body.basis[0].map((x) => +x.toFixed(9)));
  plan.slots.forEach(({ S }, k) => {
    const R = ringOf(S.Pc);
    assert.deepEqual([g(SH.RING + k, 0), g(SH.RING + k, 1), g(SH.RING + k, 2), g(SH.RING + k, 3)], [...R.dir, R.invR]);
    assert.deepEqual([g(SH.RING + MAX_GRIDS + k, 0), g(SH.RING + MAX_GRIDS + k, 1), g(SH.RING + MAX_GRIDS + k, 2)], R.K);
    assert.deepEqual([g(SH.RING + 2 * MAX_GRIDS + k, 0), g(SH.RING + 2 * MAX_GRIDS + k, 1), g(SH.RING + 2 * MAX_GRIDS + k, 2)], R.off);
  });
  for (const src of [GROUND_VS, GROUND_FS, groundVS(true), groundFS(true)]) {
    for (const m of src.matchAll(/\b(SH_[A-Z0-9]+|TEX_WF|TEX_HF|HI_WF|HI_HF)\b/g)) assert.ok(src.includes(`#define ${m[0]} `), `${m[0]} is defined`);
  }
  assert.ok(GROUND_FS.includes('crispTint') && groundFS(true).includes('uCloud'));
});

test('the crisp look is asked for where the card draws the ground, and ?nearlook=0 gives the old one back', () => {
  const real = { path: 'gpu', softwareGpu: false }, soft = { path: 'gpu', softwareGpu: true };
  assert.equal(gpuCrispWanted(real, ''), true);
  assert.equal(gpuCrispWanted(real, '?nearlook=0'), false);
  assert.equal(gpuCrispWanted(soft, ''), false);
  assert.equal(gpuCrispWanted(soft, '?gpuground=1'), true);
  assert.equal(gpuCrispWanted(soft, '?gpuground=1&nearlook=0'), false);
  assert.equal(gpuCrispWanted({ path: 'cpu' }, '?gpuground=1'), false);
});
