// Coasts and rivers on the graphics card (GPU stage 3b, job 1: src/flight/gpu-ground.js, gpu-ground-glsl.js for the ground's wet rings and the card's own water look; gpu-sea.js, gpu-sea-glsl.js,
// gpu-sea-draw.js for the shallows, the shore's wash and the surveyed coast's reef and surf), as far as Node can see it: the ground's wet rings are the processor's own (the shore's water side
// sunk as render.js ground() sinks it, the all-water triangles left to the sea, the same triangles drawn), the corners' water bits are the processor's river and sea vertices, the sea's floor
// source and the open-factor table and the coast's table are handed over, the card's waves over the reef and the shallows are the processor's own function (sea.js seaSample, which the flight,
// the moon pool and the water races stand on), and Blackwater's storm is declined. The card itself is tried in a browser: node tools/gpu-parity.mjs coast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { v3, rotate, relief } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { groundGrids, groundMemo } from '../src/flight/ground.js';
import { bodyTexture } from '../src/render/celestial.js';
import { staticTris, frameRecords, planGround, canDrawGround, STAT_TEXELS, DYN_TEXELS, TRIS } from '../src/flight/gpu-ground.js';
import { GROUND_VS, GROUND_FS, groundFS } from '../src/flight/gpu-ground-glsl.js';
import { setGpuGroundForTest } from '../src/flight/gpu-ground-draw.js';
import { setGpuSeaForTest } from '../src/flight/gpu-sea-draw.js';
import { SH, SEA_FLOATS, BED, KO_N, KO_DEEP, COAST_LAYERS, canDrawSea, packSea, waveAt, koTable, koAt, coastLayers } from '../src/flight/gpu-sea.js';
import { SEA_VS, SEA_FS_MESH } from '../src/flight/gpu-sea-glsl.js';
import { anchorFor, seaSample, bedAt, openFactor, COAST_LAM, coastWavesOf } from '../src/flight/sea.js';
import { toBodyDir } from '../src/flight/sea-field.js';
import { coastFrame, coastToBody } from '../src/flight/coast.js';
import { coastShots } from '../dev/gpu-coast-shots.js';

const SHOTS = Object.fromEntries((await coastShots(data)).map((s) => [s.name, s]));
const POST = { gpu: true, shadows: true, detail: true, fog: false, shafts: false, dof: 0 };
const pow2 = (v) => 2 ** Math.round(Math.log2(v));
const ROCK_C = [120, 100, 90];

/** What render.js ground() works out at the start for a shot (as tests/gpu-ground.test.mjs does). */
function frameOfShot(name) {
  const shot = SHOTS[name], o = shot.opts(false), R = new SpaceRenderer(), near = R.groundBody(o), body = near.body;
  const eyeB = rotate(v3.sub(o.cam.p, body.c), body.axis, -body.spin), nb = v3.norm(eyeB);
  const grids = groundGrids(body, nb, Math.max(0.0005, near.alt - relief(body, nb))), tex = bodyTexture(body.b, o.scene.texSeed);
  return { shot, o, near, body, eyeB, nb, grids, tex, nearAlt: near.alt };
}

test('the scenes: a river lowland and a beach on Earth, Damian\'s reef, the ocean station', () => {
  for (const n of ['coastRivers', 'coastBeach', 'coastReef', 'coastStation']) assert.ok(SHOTS[n], n);
  assert.match(SHOTS.coastRivers.why, /river vertices/);
});

// ── 1. the ground's wet rings ──
test('a ring with a river or the sea in it is on the card: the plan is ok, the wet rings say so, and the triangles drawn are the processor\'s own count (the all-water ones left to the sea)', () => {
  for (const name of ['coastRivers', 'coastBeach']) {
    const F = frameOfShot(name), q = new SpaceRenderer(); q.render(null, { ...F.shot.opts(false), post: undefined }, 1);
    const plan = planGround({ body: F.body, tex: F.tex, grids: F.grids, eyeB: F.eyeB, nearAlt: F.nearAlt, rockC: ROCK_C, lamps: [] });
    assert.ok(plan.ok, `${name}: ${plan.reason}`);
    assert.ok(plan.slots.some((s) => s.S.wet), `${name}: a wet ring`);
    assert.equal(canDrawGround({ body: F.body, grids: F.grids, lamps: [] }, plan.slots.map((s) => s.S)).ok, true);
    const Rm = F.body.R * 1000, Tmax = pow2(F.grids[F.grids.length - 1].g * 4000), u0 = Math.floor((F.grids[0].cu * Rm) / Tmax) * Tmax, w0 = Math.floor((F.grids[0].cv * Rm) / Tmax) * Tmax;
    let total = 0, sea = 0, river = 0;
    for (const s of plan.slots) {
      const g = s.g;
      total += frameRecords(F.body, g, s.S, s.vx, { focal: q.R.focal }, { Rm, u0, w0 }, pow2(g.g * 4000), new Float32Array(TRIS * DYN_TEXELS * 4), 0);
      sea += s.S.seaTris; river += s.S.riverTris;
    }
    assert.equal(total, q.stats.groundTris, `${name}: the card's triangles against the processor's`);
    if (name === 'coastRivers') assert.ok(river > 0 && sea === 0, `${name}: rivers (${river}) and no sea (${sea})`); else assert.ok(sea > 0, `${name}: shore triangles (${sea})`);
  }
});

test('the shore is sunk as the processor sinks it: a water-side corner lies under the land by as much as the dry side stands (6 m at the least), the all-water triangle is left out, and the corners carry their water bits', () => {
  const F = frameOfShot('coastBeach');
  let checked = 0, skipped = 0;
  for (const g of F.grids) {
    const M = groundMemo(F.body, g, F.nearAlt), S = staticTris(F.body, F.tex, g, F.nearAlt, ROCK_C), n = g.n;
    for (let t = 0; t < TRIS; t++) {
      const [p, q, s] = [S.idx[t * 3], S.idx[t * 3 + 1], S.idx[t * 3 + 2]];
      if (S.skip[t]) { skipped++; assert.ok(M.sea[p] && M.sea[q] && M.sea[s], 'only an all-sea triangle is left out'); continue; }
      const bits = S.T[(t * STAT_TEXELS + 2) * 4 + 3];
      assert.equal(bits, (M.river[p] ? 1 : 0) | (M.river[q] ? 2 : 0) | (M.river[s] ? 4 : 0) | (M.sea[p] ? 8 : 0) | (M.sea[q] ? 16 : 0) | (M.sea[s] ? 32 : 0));
      if (!(M.sea[p] || M.sea[q] || M.sea[s]) || checked > 40) continue;
      const sink = Math.max(6, (Math.max(M.sea[p] ? 0 : g.h[p], M.sea[q] ? 0 : g.h[q], M.sea[s] ? 0 : g.h[s]) || 0) * 1000);
      for (const [k, w] of [[0, p], [1, q], [2, s]]) {
        if (!M.sea[w]) { assert.equal(S.disp[t * 9 + k * 3], 0); continue; }
        // (the corner in the static table, meters from the ring's middle, is the relief's point less the sink along the vertex's up)
        const c = (n >> 1) * n + (n >> 1), o = (t * STAT_TEXELS + k) * 4;
        for (let d = 0; d < 3; d++) {
          const want = (g.pos[w * 3 + d] - g.pos[c * 3 + d]) * 1000 - g.dir[w * 3 + d] * sink;
          assert.ok(Math.abs(S.T[o + d] - want) < 0.05, `corner ${k} axis ${d}: ${S.T[o + d]} against ${want}`);
        }
      }
      checked++;
    }
  }
  assert.ok(checked > 10 && skipped > 0, `the shore's triangles ${checked}, the all-water ones left out ${skipped}`);
});

test('the shaders carry the water: the rings read the corners\' bits and the card\'s own look lays a river\'s water and the shore\'s wet sand per pixel; the sea\'s shaders hold the coast\'s table, the shore\'s mask and the open-factor table', () => {
  assert.match(GROUND_VS, /wb = int\(s2\.w/); assert.match(GROUND_VS, /vW = vec2/);
  for (const fs of [GROUND_FS, groundFS(true)]) { assert.match(fs, /smoothstep\(0\.4, 0\.6, wr\)/); assert.match(fs, /wet sand|the shore's sand/); }
  for (const src of [SEA_VS, SEA_FS_MESH]) { assert.match(src, /uniform highp sampler2DArray uCoast/); assert.match(src, /uniform highp sampler2D uShore/); assert.match(src, /float koOf/); assert.match(src, /float sBedAt/); }
  // (the mask's bytes are 0 and 1, read normalized as 1 / 255: a test against 0.5 read every texel as dry land, the whole shore as no depth: the first picture of the beach said so)
  assert.match(SEA_FS_MESH, /uShore, ivec2\(i, j\), 0\)\.r > 0\.002/);
  assert.match(SEA_FS_MESH, /waterBody\(depthM/); assert.match(SEA_FS_MESH, /shoreF = \(1\.0 - smv/);
});

// ── 2. the sea: the floor, the shallows' cut, the reef ──
function reef() {
  const shot = SHOTS.coastReef, R = new SpaceRenderer();
  R.render(null, { ...shot.opts(false), post: undefined }, 1);
  const pass = R.seaPass, view = { W: R.R.w, H: R.R.h, FOCAL: R.R.focal, scale: 1 };
  return { R, pass, F: pass.F, view, plan: canDrawSea(pass.F, null, view), body: pass.F.body };
}
const REEF = reef();

test('Damian\'s coast is the card\'s: the plan carries the coast\'s grid (its reef\'s floor and surf, a table for each long train it turns), the map\'s depth for the floor outside it, and the open factor by depth', () => {
  const P = REEF.plan;
  assert.ok(P.ok, P.reason); assert.equal(P.bed, BED.MAP); assert.ok(P.coast && P.coast.n === 401 && P.coast.s === 8 && P.coast.x0 === -1600);
  const turned = P.coast.C.filter(Boolean).length;
  assert.equal(turned, 3, 'the three long trains');
  const cl = coastLayers(P.coast, P.A0.trains);
  assert.equal(cl.order.length, turned); assert.ok(COAST_LAYERS >= 1 + turned, 'the table\'s layers hold them');
  const B = packSea(REEF.F, P, REEF.view, new Float64Array(SEA_FLOATS));
  assert.deepEqual([B[SH.COAST * 4], B[SH.COAST * 4 + 1], B[SH.COAST * 4 + 2], B[SH.COAST * 4 + 3]], [BED.MAP, -1600, 8, 401]);
  // the trains' layers, in the order the block holds the trains (longest first): a layer each for the turned ones, 0 for the rest
  const T = P.A0.farT, layers = T.map((t, i) => B[SH.CI * 4 + i]);
  assert.ok(layers.filter((x) => x > 0).length === turned && layers.every((x) => x === 0 || (x >= 1 && x < COAST_LAYERS)), layers.join());
  T.forEach((t, i) => assert.equal(layers[i] > 0, t.lam >= COAST_LAM, `train ${i}: ${t.lam} m`));
  // the open factor by depth: the processor's openFactor at the table's own depths, and 1 from 15 m down
  const ko = [...Array(KO_N)].map((_, i) => B[SH.KO * 4 + i]);
  for (const i of [0, 5, 20, 40, 63]) assert.ok(Math.abs(ko[i] - openFactor(REEF.body, P.A0, (i / (KO_N - 1)) * KO_DEEP)) < 1e-6);
  assert.equal(ko[0], 0); assert.equal(ko[KO_N - 1], 1); assert.equal(koAt(koTable(REEF.body, P.A0), 20), 1);
  assert.ok(Math.abs(koAt(koTable(REEF.body, P.A0), 3.3) - openFactor(REEF.body, P.A0, 3.3)) < 0.01, 'between the table\'s samples');
});

test('the card\'s waves over the reef are the flight\'s own: the swell turned by the coast\'s table and the shallows\' cut, with the wind\'s grids, against sea.js seaSample (what the flight, the moon pool and the water racing stand on)', () => {
  const S = REEF, P = S.plan, A0 = P.A0, G = P.coast;
  for (const a of P.anchors) for (const c of a.O.cascades) c.surface(S.F.mt, a.O.foamK);
  const B = packSea(S.F, P, S.view, new Float64Array(SEA_FLOATS)), wind = P.anchors.map((a) => a.O.cascades), order = coastLayers(G, A0.trains).order;
  const depthOf = (dx, dy) => { const d = [0, 0, 0]; toBodyDir(A0, S.F.XY0[0] + dx, S.F.XY0[1] + dy, d); return -bedAt(S.body, d); };
  const floor = { G, order, depthOf };
  let e2 = 0, p2 = 0, n = 0, worst = 0, onGrid = 0, deepest = 0, shallowest = 1e9;
  for (let i = 0; i < 80; i++) {
    const dx = Math.sin(i * 5.1) * 150 + 90, dy = Math.cos(i * 2.9) * 150 + 40, d = [0, 0, 0];
    toBodyDir(A0, S.F.XY0[0] + dx, S.F.XY0[1] + dy, d);
    const ph = seaSample(S.body, d, S.F.mt, {}), g = waveAt(B, dx, dy, 2, wind, 1, floor), dep = depthOf(dx, dy);
    e2 += (g.h - ph.h) ** 2; p2 += ph.h ** 2; n++; worst = Math.max(worst, Math.abs(g.h - ph.h));
    onGrid += Math.abs(S.F.XY0[0] + dx) < 1600 && Math.abs(S.F.XY0[1] + dy) < 1600 ? 1 : 0; deepest = Math.max(deepest, dep); shallowest = Math.min(shallowest, dep);
  }
  const err = Math.sqrt(e2 / n), size = Math.sqrt(p2 / n);
  assert.equal(onGrid, 80, 'all on the coast\'s grid'); assert.ok(shallowest < 12 && deepest > 15, `shallow to deep: ${shallowest.toFixed(1)} to ${deepest.toFixed(1)} m`);
  assert.ok(size > 0.3, `a real swell over the reef: ${size} m rms`);
  assert.ok(err < 0.1, `against seaSample: ${err} m rms (worst ${worst}) over ${size} m of sea`);
  // (without the floor the card's waves would be the open sea's: the reef's turning and the cut are what the table adds)
  let e0 = 0;
  for (let i = 0; i < 80; i++) { const dx = Math.sin(i * 5.1) * 150 + 90, dy = Math.cos(i * 2.9) * 150 + 40, d = [0, 0, 0]; toBodyDir(A0, S.F.XY0[0] + dx, S.F.XY0[1] + dy, d); e0 += (waveAt(B, dx, dy, 2, wind, 1).h - seaSample(S.body, d, S.F.mt, {}).h) ** 2; }
  assert.ok(Math.sqrt(e0 / 80) > err * 1.3, `the open sea's waves are further off (${Math.sqrt(e0 / 80)} against ${err})`);
});

test('the reef\'s swell is the table\'s: inside the coast\'s grid a long train\'s height and phase come from its C, S and K, outside it the plain train, and the short trains are cut by the depth', () => {
  const G = coastWavesOf(REEF.body, REEF.plan.A0), A0 = REEF.plan.A0;
  assert.equal(G.C.length, A0.trains.length);
  A0.trains.forEach((t, i) => assert.equal(!!G.C[i], t.lam >= COAST_LAM, `train ${i}`));
  // the open factor is 0 at no depth and 1 from 15 m (no train over a dry bar); between, shoaling lifts it a little over 1 before the depth cuts it (a wave stands taller as it shoals)
  assert.equal(openFactor(REEF.body, A0, 0), 0); assert.equal(openFactor(REEF.body, A0, 15), 1);
  for (let d = 0.5; d < 15; d += 0.5) { const k = openFactor(REEF.body, A0, d); assert.ok(k >= 0 && k <= 1.5, `${d} m: ${k}`); }
});

test('the beach\'s floor is the shore\'s profile and the open sea has none: Earth\'s coast takes the beach profile by the map\'s distance to land, Damian\'s its map, a water world\'s ocean is 4 km', () => {
  const q = new SpaceRenderer(); q.render(null, { ...SHOTS.coastBeach.opts(false), post: undefined }, 1);
  const view = { W: q.R.w, H: q.R.h, FOCAL: q.R.focal, scale: 1 }, P = canDrawSea(q.seaPass.F, null, view);
  assert.ok(P.ok, P.reason); assert.equal(P.bed, BED.BEACH); assert.ok(!P.coast);
  const st = new SpaceRenderer(); st.render(null, { ...SHOTS.coastStation.opts(false), post: undefined }, 1);
  const PS = canDrawSea(st.seaPass.F, null, { W: st.R.w, H: st.R.h, FOCAL: st.R.focal, scale: 1 });
  assert.ok(PS.ok, PS.reason); assert.equal(PS.bed, BED.OCEAN); assert.equal(PS.ko, null, 'open water: no depth cut');
});

// (GPU stage 3b, job 3: Blackwater's storm is the card's now, so the frame in its middle is NOT declined any more; this test's second half, the reef's own frame, is as it was. The storm's own checks: tests/gpu-storm.test.mjs.)
test('Blackwater\'s storm is the card\'s since stage 3b, job 3: a coast frame in its middle is drawn (it was declined), with the storm\'s patch in; the reef\'s own, far from it, is drawn without one', () => {
  const shot = SHOTS.coastReef, o = shot.opts(false), body = REEF.body, F = coastFrame(body);
  const run = (x, y) => {
    const dir = coastToBody(body, x, y), up = v3.norm(rotate(dir, body.axis, body.spin)), p = v3.add(body.c, v3.mul(up, body.R + 0.03)), R = new SpaceRenderer();
    const east = v3.norm(v3.cross(up, [0, 0, 1])), fwd = v3.norm(v3.cross(east, up)); void fwd;
    const d = v3.norm(v3.add(v3.mul(east, 0.9), v3.mul(up, -0.05)));
    R.render(null, { ...o, cam: { p, ...{ f: d, r: v3.norm(v3.cross(d, up)), u: v3.norm(v3.cross(v3.norm(v3.cross(d, up)), d)) } }, post: undefined }, 1);
    return canDrawSea(R.seaPass.F, null, { W: R.R.w, H: R.R.h, FOCAL: R.R.focal, scale: 1 });
  };
  void F;
  const bw = run(-4000, 42000), reefAgain = run(0, 0);
  assert.equal(bw.ok, true, bw.reason); assert.ok(bw.anchors.some((a) => a.storm), 'the storm\'s patch'); // (job 3: was `ok false`, reason /Blackwater/)
  assert.equal(reefAgain.ok, true, reefAgain.reason);
});

// ── 3. the hooks ──
test('the hooks hand the card the ground with its water and the sea with its coast, leaving the processor\'s mesh, its sea pass and its sunk shore out of it', () => {
  const grounds = [], seas = [];
  setGpuGroundForTest({ drawGround: (R, run) => { grounds.push(run); return true; }, last: { tris: 1 } });
  setGpuSeaForTest({ drawSea: (R, run) => { seas.push(run); return true; } });
  try {
    for (const name of ['coastRivers', 'coastBeach']) {
      grounds.length = 0; seas.length = 0;
      const r = new GraphicsRenderer();
      r.render(null, { ...SHOTS[name].opts(true), post: { ...POST, ground: true, sea: true } }, 1);
      assert.equal(grounds.length, 1, `${name}: the ground was asked of the card`); assert.ok(grounds[0].plan.ok && grounds[0].plan.slots.some((s) => s.S.wet), `${name}: with its water`);
      assert.equal(r.stats.gpuGround.ok, true);
      assert.equal(seas.length, 1, `${name}: the sea too`); assert.ok(seas[0].P.ok); assert.equal(r.stats.seaPass, undefined, 'the processor\'s sea pass was not run');
    }
    grounds.length = 0; seas.length = 0;
    const r = new GraphicsRenderer();
    r.render(null, { ...SHOTS.coastReef.opts(true), post: { ...POST, ground: true, sea: true } }, 1);
    assert.equal(seas.length, 1); assert.ok(seas[0].P.coast, 'the reef\'s grid'); assert.equal(r.stats.gpuSea.ok, true);
  } finally { setGpuGroundForTest(undefined); setGpuSeaForTest(undefined); }
});
