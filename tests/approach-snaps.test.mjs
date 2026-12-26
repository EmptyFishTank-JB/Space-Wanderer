// The approach's texture snapping (docs/approach-snaps): the finder's pure parts (tools/approach-snaps-lib.mjs) and what was fixed in the near ground (gpu-ground.js, gpu-ground-glsl.js),
// as far as Node can see it. The pictures and the before/after numbers: node tools/approach-snaps.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { v3, wetAt, systemScene, atLatLon, relief } from '../src/flight/world3d.js';
import { groundGrids, groundMemo } from '../src/flight/ground.js';
import { bodyTexture } from '../src/render/celestial.js';
import { SH, MAX_GRIDS, planGround, packGround, crispVerts } from '../src/flight/gpu-ground.js';
import { groundFS } from '../src/flight/gpu-ground-glsl.js';
import { MW1_SEED } from '../src/space/world.js';
import { logSchedule, pitchAt, glideBack, flagSteps, discreteChanges, flatten, nameSystems } from '../tools/approach-snaps-lib.mjs';

test('the schedule: n heights from the top to the bottom, each the same ratio lower', () => {
  const a = logSchedule(30000, 0.05, 320);
  assert.equal(a.length, 320);
  assert.ok(Math.abs(a[0] - 30000) < 1e-9 && Math.abs(a[319] - 0.05) < 1e-12);
  const r = a[1] / a[0];
  for (let i = 1; i < a.length; i++) assert.ok(Math.abs(a[i] / a[i - 1] - r) < 1e-9);
});

test('the camera: straight down far out, a few degrees under the horizon at the ground, never steeper on the way down; the glide nil far out and three heights near the ground', () => {
  assert.equal(pitchAt(30000), 1.5);
  assert.ok(pitchAt(0.05) < 0.1);
  let last = Infinity;
  for (const km of logSchedule(30000, 0.05, 200)) { const p = pitchAt(km); assert.ok(p <= last + 1e-12); last = p; }
  assert.equal(glideBack(5000), 0);
  assert.equal(glideBack(2), 6);
});

test('a step far over its neighbors is flagged, in the regions it changed; a smooth ramp and its noise are not', () => {
  const d = [null];
  for (let i = 1; i < 60; i++) d.push(Array.from({ length: 48 }, (_, r) => 1 + 0.02 * i + 0.1 * Math.sin(i * 7 + r)));
  assert.equal(flagSteps(d).length, 0);
  d[30] = d[30].map((v, r) => (r === 5 || r === 6 ? v + 9 : v));
  const f = flagSteps(d);
  assert.equal(f.length, 1);
  assert.equal(f[0].step, 30);
  assert.deepEqual(f[0].regions, [5, 6]);
  assert.ok(f[0].ratio > 5);
});

test('what switched: a read-out that changes at the step and holds either side; not one that drifts every step, nor a timing', () => {
  const reads = [];
  for (let i = 0; i < 10; i++) reads.push(flatten({ gpuGround: i >= 5 ? { ok: true, grids: 8 } : null, terrain: { alt: 300 - i }, gpuSea: { ms: Math.random() }, gpuFrame: { passes: i >= 5 ? 20 : 17 } }));
  const ch = discreteChanges(reads, 5);
  assert.deepEqual(ch.map((c) => c.key).sort(), ['gpuFrame.passes', 'gpuGround', 'gpuGround.grids', 'gpuGround.ok']);
  assert.ok(nameSystems(ch).some((s) => s.startsWith('near-ground rings')));
  assert.equal(discreteChanges(reads, 3).length, 0);
});

/** A generated living world and the grids round a spot over its land, as the game makes them. */
function frameOf(alt = 3) {
  const sc = systemScene(MW1_SEED, 'mw1:-1.-7.3.2', data.space, 0), body = sc.byId.p4, tex = bodyTexture(body.b, sc.texSeed);
  for (let k = 0; k < 360; k++) {
    const n = atLatLon(body, 0.3, (k / 360) * Math.PI * 2);
    if (wetAt(body, n)) continue;
    return { body, tex, grids: groundGrids(body, n, alt), nb: n, eyeB: v3.mul(n, body.R + relief(body, n) + alt), nearAlt: alt };
  }
  throw new Error('no land');
}

test('a stitched ring\'s odd rim vertex on land is handed to the shader at the middle of the two beside it (where it is drawn); h itself stays relief()', () => {
  const F = frameOf();
  let pinned = 0;
  for (const g of F.grids) {
    const M = groundMemo(F.body, g, F.nearAlt), CV = crispVerts(F.body, g, M), n = g.n;
    if (!g.stitched) { assert.equal(CV.hD, CV.h); continue; }
    for (let k = 1; k < n - 1; k += 2) {
      for (const [v, a, b] of [[k, k - 1, k + 1], [k * n, (k - 1) * n, (k + 1) * n]]) {
        if (M.sea[v]) continue;
        assert.ok(Math.abs(CV.hD[v] - (CV.h[a] + CV.h[b]) / 2) < 1e-3);
        assert.equal(CV.hTD[v], CV.hD[v]);
        assert.ok(Math.abs(CV.h[v] - g.h[v] * 1000) < 1e-3);
        pinned++;
      }
    }
  }
  assert.ok(pinned > 10);
});

test('the fragment\'s depth on the surface: a point of a flat triangle lifted by its sagitta lands on the radius its corners\' heights give (the shader\'s sum, in float64)', () => {
  const F = frameOf(40), plan = planGround({ body: F.body, tex: F.tex, grids: F.grids, eyeB: F.eyeB, nearAlt: F.nearAlt, rockC: [1, 1, 1], lamps: [], crisp: true });
  const c = { body: F.body, eyeB: F.eyeB, fB: [1, 0, 0], rB: [0, 1, 0], uB: [0, 0, 1], Lb: [0, 0, 1], atmo: 0, hor: 1, lamps: [], landC: [1, 1, 1] };
  const B = packGround(c, { W: 320, H: 180, focal: 160 }, { slots: plan.slots.map((s, k) => ({ ...s, layer: k })) });
  const Rm = F.body.R * 1000;
  let worst = 0, n = 0;
  plan.slots.forEach(({ g, S }, k) => {
    const ring = S.ring, hc = B[(SH.RING + 2 * MAX_GRIDS + k) * 4 + 3];
    assert.ok(Math.abs(hc - (1 / ring.invR - Rm)) < 0.05, 'the ring\'s middle\'s height over the sea\'s level');
    const N = g.n, at = (v) => [(g.pos[v * 3] - S.Pc[0]) * 1000, (g.pos[v * 3 + 1] - S.Pc[1]) * 1000, (g.pos[v * 3 + 2] - S.Pc[2]) * 1000], M = groundMemo(F.body, g, F.nearAlt), CV = crispVerts(F.body, g, M);
    for (const [i, j] of [[3, 3], [10, 5], [N - 3, N - 4]]) {
      const a = j * N + i, b = a + 1, d = a + N + 1;
      if (M.sea[a] || M.sea[b] || M.sea[d]) continue;
      for (const [wa, wb] of [[0.33, 0.33], [0.5, 0.25], [0.1, 0.8]]) {
        const wc = 1 - wa - wb, A = at(a), Bp = at(b), C = at(d), y = [0, 1, 2].map((z) => wa * A[z] + wb * Bp[z] + wc * C[z]), hm = wa * CV.hD[a] + wb * CV.hD[b] + wc * CV.hD[d];
        const Rr = 1 / ring.invR, dy = v3.dot(ring.dir, y), nu = 2 * Rr * dy + v3.dot(y, y), dr = nu / (Math.sqrt(Rr * Rr + nu) + Rr), sag = hm - hc - dr;
        assert.ok(sag > -0.01, `a flat triangle lies under its corners' surface (${sag})`);
        const up = v3.norm(v3.add(ring.dir, v3.mul(y, ring.invR))), lifted = v3.add(y, v3.mul(up, sag)), r = v3.len(v3.add(v3.mul(ring.dir, 1 / ring.invR), lifted));
        worst = Math.max(worst, Math.abs(r - (Rm + hm))); n++;
      }
    }
  });
  assert.ok(n > 20);
  assert.ok(worst < 0.05, `the lifted point within 5 cm of the radius its heights give (${worst})`);
});

test('the shader: the grain\'s tiles salted by their scale (not their slot), the depth lifted by the sagitta, a beach only on a triangle that touches the sea', () => {
  const fs = groundFS(false);
  assert.match(fs, /gcell\(loc, K, ax, lo\), 64 \+ lo\)/);
  assert.match(fs, /gcell\(loc, K, ax, lo \+ 1\), 65 \+ lo\)/);
  assert.match(fs, /gcell\(loc, K, ax\.yx, lo \+ 2\), 130 \+ lo\)/);
  assert.match(fs, /gcell\(loc, K, ax\.yx, lo \+ 3\), 131 \+ lo\)/);
  assert.match(fs, /float sag = \(vNH\.w - uG\[SH_RING \+ 2 \* MAXG \+ sl\]\.w\) - drD;/);
  assert.match(fs, /iz \*= tD \/ max\(tD - sag \/ cD, 0\.5 \* tD\);/);
  assert.match(fs, /\* smoothstep\(0\.0, 0\.25, vW\.y\);/);
});

test('the haze takes the point\'s own height (no clamp to the ground under the eye), and a map world\'s ball draws its coast as the mask\'s contour by the pixel\'s footprint', async () => {
  const fs = groundFS(false);
  assert.ok(!fs.includes('min(max(hm, 0.0), uG[SH_AER0].w)'), 'no clamp to the ground under the eye');
  assert.equal(fs.split('hazeFloor(max(hm, 0.0), uG[SH_AER0].z)').length - 1, 2);
  const src = (await import('node:fs')).readFileSync(new URL('../src/flight/gpu-ocean-glsl.js', import.meta.url), 'utf8');
  assert.match(src, /if \(uHiK\.x <= 0\.5 && wf > 0\.0 && wf < 1\.0\) \{ float hw = clamp\(0\.5 \* footM \/ \(TAU \* R \* 1000\.0 \/ TEX_W\), 0\.03, 0\.5\); wf = smoothstep\(0\.5 - hw, 0\.5 \+ hw, wf\); \}/);
  const sea = (await import('node:fs')).readFileSync(new URL('../src/flight/gpu-sea-glsl.js', import.meta.url), 'utf8');
  assert.match(sea, /S\.z - r2c \/ \(Rc \+ sqrt\(max\(Rc \* Rc - r2c, 0\.0\)\)\)/, 'the near sea on the sphere, not the parabola');
});

test('the sphere\'s drop against the parabola the near sea had: 4 m over it at 300 km out, nil near the eye', () => {
  const R = 6371000, drop = (r) => (r * r) / (R + Math.sqrt(R * R - r * r)), para = (r) => (r * r) / (2 * R);
  assert.ok(Math.abs(drop(1000) - para(1000)) < 1e-6);
  assert.ok(drop(300000) - para(300000) > 3.5 && drop(300000) - para(300000) < 4.5);
});
