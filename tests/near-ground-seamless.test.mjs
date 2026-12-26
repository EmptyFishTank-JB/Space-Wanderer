// The near ground, seamless (gpu-ground.js crispVerts' morph targets, packGround's MORPH block, packRock's growth, gpu-ground-glsl.js, ?seamless=0): as far as Node can see it. The pictures and the
// pop measurements: tools/near-descent.mjs and tools/near-pops.mjs (docs/worlds/near/seamless).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { v3, wetAt, systemScene, atLatLon, relief } from '../src/flight/world3d.js';
import { groundGrids, groundMemo, CELLS, faceOf, dirOn } from '../src/flight/ground.js';
import { bodyTexture } from '../src/render/celestial.js';
import { gpuSeamlessWanted, gpuCrispWanted } from '../src/render/gpu/context.js';
import { SH, GROUND_FLOATS, STAT_TEXELS, MAX_GRIDS, GN, planGround, packGround, packRock, crispVerts, frameRecords, TRIS, staticTris } from '../src/flight/gpu-ground.js';
import { GROUND_VS, groundFS, groundVS, ROCK_VS, ROCK_FS } from '../src/flight/gpu-ground-glsl.js';
import { MW1_SEED } from '../src/space/world.js';

/** A generated living world and the grids round a spot 3 km up over its coast, as the game makes them. */
function frameOf(alt = 3) {
  const sc = systemScene(MW1_SEED, 'mw1:-1.-7.3.2', data.space, 0), body = sc.byId.p4, tex = bodyTexture(body.b, sc.texSeed);
  for (let k = 0; k < 360; k++) {
    const n = atLatLon(body, 0.3, (k / 360) * Math.PI * 2);
    if (wetAt(body, n)) continue;
    return { body, tex, grids: groundGrids(body, n, alt), nb: n, eyeB: v3.mul(n, body.R + relief(body, n) + alt), nearAlt: alt };
  }
  throw new Error('no land');
}

test('?seamless=0 gives the old look back; the look goes with the crisp one and the card\'s ground', () => {
  const real = { path: 'gpu', softwareGpu: false }, soft = { path: 'gpu', softwareGpu: true };
  assert.equal(gpuSeamlessWanted(real, ''), true);
  assert.equal(gpuSeamlessWanted(real, '?seamless=0'), false);
  assert.equal(gpuSeamlessWanted(real, '?nearlook=0'), false);
  assert.equal(gpuSeamlessWanted(soft, ''), false);
  assert.equal(gpuSeamlessWanted(soft, '?gpuground=1'), true);
  assert.equal(gpuSeamlessWanted({ path: 'cpu' }, '?gpuground=1'), false);
  assert.equal(gpuCrispWanted(real, '?seamless=0'), true);
});

test('a ring\'s morph targets: even vertices stay, odd ones go to the middle of the two even ones a coarser cell\'s edge or diagonal joins (a pinned rim stays)', () => {
  const F = frameOf();
  for (const g of F.grids) {
    const M = groundMemo(F.body, g, F.nearAlt), CV = crispVerts(F.body, g, M), n = g.n, at = (i, j) => CV.h[j * n + i];
    assert.equal(n, GN);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const v = j * n + i, rim = i === 0 || j === 0 || i === n - 1 || j === n - 1;
      if ((i & 1) === 0 && (j & 1) === 0) assert.equal(CV.hT[v], CV.h[v]);
      else if (rim && g.stitched) assert.equal(CV.hT[v], CV.h[v], 'a pinned rim vertex is where it is');
      else {
        const want = (i & 1) && !(j & 1) ? (at(i - 1, j) + at(i + 1, j)) / 2 : !(i & 1) && (j & 1) ? (at(i, j - 1) + at(i, j + 1)) / 2 : (at(i - 1, j - 1) + at(i + 1, j + 1)) / 2;
        assert.ok(Math.abs(CV.hT[v] - want) < 1e-3, `odd vertex ${i},${j}`);
      }
      assert.ok(CV.rT[v] >= 0 && CV.rT[v] <= 1, 'a river share'); if (!(i & 1) && !(j & 1)) assert.equal(CV.rT[v], CV.rs[v]);
      const l = Math.hypot(CV.nT[v * 3], CV.nT[v * 3 + 1], CV.nT[v * 3 + 2]);
      assert.ok(Math.abs(l - 1) < 1e-5, 'a unit normal');
      assert.ok(CV.nT[v * 3] * g.dir[v * 3] + CV.nT[v * 3 + 1] * g.dir[v * 3 + 1] + CV.nT[v * 3 + 2] * g.dir[v * 3 + 2] > 0, 'pointing up');
    }
  }
});

test('the rings nest: at the lattice points a finer ring shares with the next one out, the heights are the same, and the finer ring\'s even vertices\' morph normals are the coarser ring\'s own normals there', () => {
  const F = frameOf(), gs = F.grids;
  let shared = 0, normals = 0;
  for (let k = 0; k + 1 < gs.length; k++) {
    const f = gs[k], c = gs[k + 1], step = f.g / F.body.R, stepC = c.g / F.body.R;
    const Mf = groundMemo(F.body, f, F.nearAlt), Mc = groundMemo(F.body, c, F.nearAlt), CF = crispVerts(F.body, f, Mf), CC = crispVerts(F.body, c, Mc), n = f.n;
    assert.ok(Math.abs(stepC / step - 2) < 1e-9, 'each ring is twice the cell of the one inside');
    for (let j = 0; j < n; j += 2) for (let i = 0; i < n; i += 2) {
      const u = f.cu + (i - CELLS / 2) * step, v = f.cv + (j - CELLS / 2) * step, I = (u - c.cu) / stepC + CELLS / 2, J = (v - c.cv) / stepC + CELLS / 2;
      if (Math.abs(I - Math.round(I)) > 1e-6 || Math.abs(J - Math.round(J)) > 1e-6) assert.fail('the lattices do not line up');
      const II = Math.round(I), JJ = Math.round(J);
      // (on land: a shore's water side is sunk by each ring's own rule, and the normals read the neighbors too)
      const land = (a, b) => a >= 0 && b >= 0 && a < n && b < n && !Mc.sea[b * n + a];
      if (II < 1 || JJ < 1 || II > n - 2 || JJ > n - 2 || Mf.sea[j * n + i] || !land(II, JJ) || !land(II - 1, JJ) || !land(II + 1, JJ) || !land(II, JJ - 1) || !land(II, JJ + 1)) continue;
      if (i < 2 || j < 2 || i > n - 3 || j > n - 3) { if (Mf.sea.some((x, q) => x && Math.abs((q % n) - i) <= 2 && Math.abs(((q / n) | 0) - j) <= 2)) continue; }
      shared++;
      assert.ok(Math.abs(CF.h[j * n + i] - CC.h[JJ * n + II]) < 1e-3, 'the same relief at the same place');
      // (the coarser ring's smooth normal there: its central differences; the finer ring's morph normal is the same differences, two of its own cells either side)
      const a = j * n + i, b = JJ * n + II, dot = CF.nT[a * 3] * CC.nv[b * 3] + CF.nT[a * 3 + 1] * CC.nv[b * 3 + 1] + CF.nT[a * 3 + 2] * CC.nv[b * 3 + 2];
      assert.ok(dot > 0.9999, `normals at ${i},${j}: ${dot}`);
      normals++;
    }
  }
  assert.ok(shared > 40 && normals === shared, `shared lattice points: ${shared}`);
});

test('the block\'s MORPH rows: the eye\'s place in each ring\'s cells (within one cell of the middle), the finest ring\'s height in its cells, the others\' none, the cell in meters; the flag is the card\'s bit 16', () => {
  const F = frameOf(2.5), plan = planGround({ body: F.body, tex: F.tex, grids: F.grids, eyeB: F.eyeB, nearAlt: F.nearAlt, rockC: [100, 100, 100], lamps: [], crisp: true });
  assert.ok(plan.ok);
  const out = packGround({ body: F.body, eyeB: F.eyeB, overG: 2.5, fB: [0, 0, 1], rB: [1, 0, 0], uB: [0, 1, 0], Lb: [0, 0, 1], landC: [0, 0, 0], lamps: [] }, { W: 320, H: 180, focal: 160, fx: 4 | 16 }, { slots: plan.slots.map((s, k) => ({ ...s, layer: k })) });
  assert.equal(out.length, GROUND_FLOATS);
  assert.equal(out[SH.VIEW * 4 + 3] & 16, 16);
  plan.slots.forEach((s, k) => {
    const o = (SH.MORPH + k) * 4, g = s.g;
    assert.ok(Math.abs(out[o]) <= 1.0001 && Math.abs(out[o + 1]) <= 1.0001, `the eye is within a cell of ring ${k}'s middle: ${out[o]}, ${out[o + 1]}`);
    if (k === 0) { assert.ok(out[o + 2] > 0); assert.ok(Math.abs(out[o + 2] - 2.5 / g.g) < 1e-3, 'cells high'); } else assert.equal(out[o + 2], -1);
    assert.ok(Math.abs(out[o + 3] - g.g * 1000) < 1e-3);
  });
  // (the finest ring held at the cap, 4 km a cell, is never swapped: no height morph)
  const hi = frameOf(120), p2 = planGround({ body: hi.body, tex: hi.tex, grids: hi.grids, eyeB: hi.eyeB, nearAlt: hi.nearAlt, rockC: [1, 1, 1], lamps: [], crisp: true });
  const o2 = packGround({ body: hi.body, eyeB: hi.eyeB, overG: 120, fB: [0, 0, 1], rB: [1, 0, 0], uB: [0, 1, 0], Lb: [0, 0, 1], landC: [0, 0, 0], lamps: [] }, { W: 320, H: 180, focal: 160, fx: 20 }, { slots: p2.slots.map((s, k) => ({ ...s, layer: k })) });
  assert.equal(p2.slots[0].g.g, 4);
  assert.equal(o2[(SH.MORPH) * 4 + 2], -1);
});

test('the static texels carry the targets and where each corner is in its ring (decoded as the shader decodes them)', () => {
  const F = frameOf(), g = F.grids[1], M = groundMemo(F.body, g, F.nearAlt), S = staticTris(F.body, F.tex, g, F.nearAlt, [100, 100, 100], true), CV = crispVerts(F.body, g, M);
  let seen = 0;
  for (let t = 0; t < TRIS; t++) {
    if (S.skip[t]) continue;
    const o = t * STAT_TEXELS * 4;
    for (let c = 0; c < 3; c++) {
      const w = S.idx[t * 3 + c], lat = S.T[o + (13 + c) * 4 + 3], j = Math.floor(lat / GN), i = lat - j * GN;
      assert.equal(lat, w);
      assert.equal(j * GN + i, w);
      assert.equal(S.T[o + 12 * 4 + c], CV.hTD[w]); // (hTD: the targets as handed to the shader, a stitched rim's land at its pinned middle (approach snaps); hT elsewhere)
      assert.ok(Math.abs(S.T[o + (13 + c) * 4] - CV.nT[w * 3]) < 1e-6);
      seen++;
    }
  }
  assert.ok(seen > 100);
});

test('the frame\'s culling lets a triangle through a margin past edge-on in the seamless look (the rings morph), and is the processor\'s test in the old one', () => {
  const F = frameOf(0.4), plan = planGround({ body: F.body, tex: F.tex, grids: F.grids, eyeB: F.eyeB, nearAlt: F.nearAlt, rockC: [1, 1, 1], lamps: [], crisp: true }), s = plan.slots[0];
  const rec = new Float32Array(TRIS * 3 * 4), origin = { Rm: F.body.R * 1000, u0: 0, w0: 0 };
  const a = frameRecords(F.body, s.g, s.S, s.vx, { focal: 160 }, origin, s.ringTile, rec, 0), b = frameRecords(F.body, s.g, s.S, s.vx, { focal: 160, seam: true }, origin, s.ringTile, rec, 0);
  assert.ok(b >= a && b > 0, `${a} then ${b}`);
});

test('a rock\'s instance carries its growth and its near shape\'s weight in one number, and the old encoding is kept where neither is given', () => {
  const it = { east: [1, 0, 0], north: [0, 1, 0], nn: [0, 0, 1], h1: 0.5, h2: 0.25 }, out = new Float32Array(20);
  packRock({ rel: [1, 2, 3], it, near: true, tile: 1, c0: [1, 1, 1] }, 7, out, 0);
  assert.equal(out[7], 1);
  packRock({ rel: [1, 2, 3], it, near: false, tile: 1, c0: [1, 1, 1] }, 7, out, 0);
  assert.equal(out[7], 0);
  packRock({ rel: [1, 2, 3], it, near: true, sc: 1, w: 1, tile: 1, c0: [1, 1, 1] }, 7, out, 0);
  assert.equal(out[7], 255 * 256 + 255);
  packRock({ rel: [1, 2, 3], it, near: true, sc: 0.5, w: 0.25, tile: 1, c0: [1, 1, 1] }, 7, out, 0);
  assert.equal(Math.floor(out[7] / 256), 128); assert.equal(out[7] % 256, 64);
  packRock({ rel: [1, 2, 3], it, near: false, sc: 1, w: 0, tile: 1, c0: [1, 1, 1] }, 7, out, 0);
  assert.equal(Math.floor(out[7] / 256), 255); assert.equal(out[7] % 256, 0);
  assert.ok(out[7] >= 2, 'never read as the old flag');
});

test('the shaders: the morph, the no-repeat grain, the map\'s shift, the bump and the scales below 16 m are the seamless look\'s alone; the rocks grow and morph', () => {
  const VS = groundVS(false), FS = groundFS(false), FSx = groundFS(true);
  for (const src of [VS]) {
    assert.ok(src.includes('(int(uG[SH_VIEW].w + 0.5) & 16) != 0'), 'the morph is by the flag');
    assert.ok(src.includes('smoothstep(4.5, 7.0, dC)') && src.includes('smoothstep(11.8, 23.6, mo.z)'), 'the ranges: nested, and the grids\' own swap heights');
    assert.ok(src.includes('SH_MORPH + slot'));
  }
  assert.equal(groundVS(false), GROUND_VS);
  for (const src of [FS, FSx]) {
    assert.ok(src.includes('bool seam = (fl & 16) != 0;'));
    assert.ok(src.includes('float grainTiled(') && src.includes('if (seam) {'), 'the grain is laid in tiles of random offset, blended');
    assert.ok(src.includes('inversesqrt(dot(w, w))'), 'the blend keeps the grain\'s variance');
    assert.ok(src.includes('lnoise(loc, K, -2)') && src.includes('dFdx(hb)'), 'the 25 cm octave and the bump');
    assert.ok(src.includes('wp = vec2('), 'the map\'s lookup shifted');
  }
  assert.ok(ROCK_VS.includes('wk') && ROCK_VS.includes('sk'));
  assert.ok(ROCK_FS.includes('mix(128.0, dd, vMode)'));
  // (the old look's lines are all still there, taken when the flag is off)
  assert.ok(FS.includes('g0 = float(texelFetch(uGrain, gcell(loc, K, ax, lo) & 63, 0).r)'));
});

test('everything a frame reads is wired: the flag, the plan, the render pass', () => {
  const pilot = ['pilot.js', 'pilot/view.js'].map((f) => fs.readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'), post = fs.readFileSync(new URL('../src/flight/render-post.js', import.meta.url), 'utf8'), draw = fs.readFileSync(new URL('../src/flight/gpu-ground-draw.js', import.meta.url), 'utf8'), rend = fs.readFileSync(new URL('../src/flight/render.js', import.meta.url), 'utf8'); // (the pilot.js split: the code this reads is in src/ui/pilot/view.js too)
  assert.ok(pilot.includes('seamless: gpuSeamlessWanted(gfxLive.renderer)'));
  assert.ok(post.includes('seamless: !!(o.post.crisp && o.post.seamless)'));
  assert.ok(draw.includes('if (run.seamless) flags |= 16'));
  assert.ok(rend.includes('o.post && o.post.seamless'));
  assert.ok(MAX_GRIDS >= 1 && faceOf && dirOn);
});
