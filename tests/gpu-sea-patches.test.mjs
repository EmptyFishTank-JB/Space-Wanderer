// Up to four sea patches on the card, and shallows across a patch seam (GPU stage 3b, job 2: src/flight/gpu-sea.js, gpu-sea-glsl.js, gpu-sea-draw.js), as far as Node can see it: the card's near sea
// no longer hands back to the processor where three or four patches' seas meet (a cube's corner), each patch's swell trains and wind grids are summed by sea-field.js's own weights (the block
// holds four patches, the wind grids' texture array a layer for each patch's each grid), the card's height round a cube's corner is the flight's (sea.js seaSample) within a few centimeters
// rms, and the floor's depth is one function of the eye's plane, so a patch seam does not break it. The card itself is tried in a browser: node tools/gpu-parity.mjs coast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { v3, fromBody } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { setGpuSeaForTest } from '../src/flight/gpu-sea-draw.js';
import { MAX_ANCHORS, AN_STRIDE, AN, SH, SEA_FLOATS, BED, canDrawSea, packSea, waveAt, floorAt } from '../src/flight/gpu-sea.js';
import { SEA_VS, SEA_FS_MESH } from '../src/flight/gpu-sea-glsl.js';
import { seaSample, bedAt, anchorsAt, seaMaskOf, wetFrac, texelOf } from '../src/flight/sea.js';
import { shoreRegion } from '../src/flight/shore.js';
import { toBodyDir } from '../src/flight/sea-field.js';
import { coastShots } from '../dev/gpu-coast-shots.js';

const SHOTS = Object.fromEntries((await coastShots(data)).map((s) => [s.name, s]));
const POST = { gpu: true, shadows: true, detail: true, fog: false, shafts: false, dof: 0 };
/** A frame of a shot (optionally with the camera moved to a point above the same world: pos(body) -> world position) drawn on the processor, its sea pass's frame and the card's plan. */
function frame(name, pos = null) {
  const shot = SHOTS[name], o = shot.opts(false), R = new SpaceRenderer();
  if (pos) { const e = o.scene.byId.earth; o.cam = { ...o.cam, p: pos(e) }; }
  R.render(null, { ...o, post: undefined }, 1);
  const view = { W: R.R.w, H: R.R.h, FOCAL: R.R.focal, scale: 1 }, F = R.seaPass.F;
  return { shot, R, F, view, body: F.body, plan: canDrawSea(F, null, view) };
}
const refresh = (S) => { for (const a of S.plan.anchors) for (const c of a.O.cascades) c.surface(S.F.mt, a.O.foamK); return S; };
const rms = (S, B, wind, dist, floor = null, n = 80) => {
  let e2 = 0, p2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = Math.sin(i * 5.1) * dist, dy = Math.cos(i * 2.9) * dist, d = [0, 0, 0];
    toBodyDir(S.plan.A0, S.F.XY0[0] + dx, S.F.XY0[1] + dy, d);
    const ph = seaSample(S.body, d, S.F.mt, {}), g = waveAt(B, dx, dy, 2, wind, 1, floor);
    e2 += (g.h - ph.h) ** 2; p2 += ph.h ** 2;
  }
  return { err: Math.sqrt(e2 / n), size: Math.sqrt(p2 / n) };
};

test('the scenes: a cube\'s corner on Earth\'s open sea and a beach inside a seam\'s blend band', () => {
  assert.ok(SHOTS.coastCorner, 'coastCorner'); assert.ok(SHOTS.coastSeam, 'coastSeam');
  assert.match(SHOTS.coastCorner.why, /3 patches/); assert.match(SHOTS.coastSeam.why, /patches' seas there/);
});

// ── 1. up to four patches ──
test('the block and the grids hold four patches: the layout is a stride a patch, the wind grids a layer each for each patch\'s two, all inside the uniform block\'s guaranteed 16 KB', () => {
  assert.equal(MAX_ANCHORS, 4);
  assert.ok(SEA_FLOATS * 4 <= 16384, `the sea's block is ${SEA_FLOATS * 4} bytes`);
  assert.ok(AN_STRIDE * MAX_ANCHORS < SEA_FLOATS / 4);
  for (const src of [SEA_VS, SEA_FS_MESH]) assert.match(src, /#define MAXA 4\b/);
});

test('three patches meet at a cube\'s corner and the card takes them: canDrawSea is ok (it declined before), the three are the sea field\'s own set with its weights at the grid\'s corners', () => {
  const S = frame('coastCorner');
  assert.ok(S.plan.ok, S.plan.reason); assert.equal(S.plan.anchors.length, 3); assert.equal(S.plan.bed, BED.BEACH, 'Earth\'s sea: the beach profile, deep this far out');
  const d = [0, 0, 0]; toBodyDir(S.plan.A0, S.F.XY0[0], S.F.XY0[1], d);
  const set = anchorsAt(S.body, d, []);
  assert.equal(set.length, 3, 'the eye is in all three patches\' seas'); for (const a of S.plan.anchors) assert.ok(set.some((o) => o.A === a.A), 'a patch of the sea field\'s set');
  // (each patch's weights squared sum to one at every point: the sea's height stays the same through the blend)
  for (const [dx, dy] of [[0, 0], [300, -200], [-400, 450]]) {
    const q = [0, 0, 0]; toBodyDir(S.plan.A0, S.F.XY0[0] + dx, S.F.XY0[1] + dy, q);
    assert.ok(Math.abs(anchorsAt(S.body, q, []).reduce((s, o) => s + o.w * o.w, 0) - 1) < 1e-9);
  }
});

test('four patches meet at the corner of four cells and the card takes them too: a point on Earth\'s open sea where the sea field has four patches', () => {
  const e = SHOTS.coastCorner.scene.byId.earth, M = seaMaskOf(e), N = Math.max(4, Math.round((2 * e.R) / 256));
  let at = null;
  // (the vertices of face z+'s cells, nb = (u, v, 1): open water all round, four distinct patches)
  for (let i = 3; i < N - 3 && !at; i++) for (let j = 3; j < N - 3 && !at; j++) {
    const u = -1 + (2 * i) / N, v = -1 + (2 * j) / N, l = Math.hypot(u, v, 1), nb = [u / l, v / l, 1 / l], [fu, fv] = texelOf(e, nb);
    let wet = true;
    for (let dv = -2; dv <= 2 && wet; dv++) for (let du = -2; du <= 2 && wet; du++) wet = wetFrac(e, fu + du, fv + dv, M) >= 1;
    if (wet && anchorsAt(e, nb, []).length === 4) at = nb;
  }
  assert.ok(at, 'a vertex of four cells in open water');
  const S = refresh(frame('coastCorner', (b) => v3.add(b.c, v3.mul(fromBody(b, at), b.R + 0.02))));
  assert.ok(S.plan.ok, S.plan.reason); assert.equal(S.plan.anchors.length, 4);
  const B = packSea(S.F, S.plan, S.view, new Float64Array(SEA_FLOATS)), wind = S.plan.anchors.map((a) => a.O.cascades);
  const r = rms(S, B, wind, 120);
  assert.ok(r.size > 0.3, `a real sea: ${r.size} m rms`); assert.ok(r.err < 0.05, `four patches against seaSample: ${r.err} m rms over ${r.size}`);
});

// ── 2. the physics agrees ──
test('round a cube\'s corner the card\'s height (the three patches\' trains and wind grids summed in float64 as the shader sums them) is the flight\'s: sea.js seaSample within a few cm rms, from 20 m to 250 m round the eye', () => {
  const S = refresh(frame('coastCorner')), B = packSea(S.F, S.plan, S.view, new Float64Array(SEA_FLOATS)), wind = S.plan.anchors.map((a) => a.O.cascades);
  assert.equal(S.plan.anchors.length, 3);
  for (const dist of [20, 80, 250]) {
    const r = rms(S, B, wind, dist);
    assert.ok(r.size > 0.3, `${dist} m: a real sea (${r.size} m rms)`);
 assert.ok(r.err < 0.07, `${dist} m round the corner: ${r.err} m rms against seaSample over ${r.size}`);
  }
  // (the swell alone, summed by the weights: float64-exact against the sea field's own anchors at each point, up to the weights' bilinear over the grid: a centimeter or three where they are smooth)
  
});

test('each patch\'s weights are in the block: the corner weights of every patch are the sea field\'s own at the grid\'s four corners, and the eye\'s patch is named once', () => {
  const S = frame('coastCorner'), B = packSea(S.F, S.plan, S.view, new Float64Array(SEA_FLOATS));
  S.plan.anchors.forEach((a, k) => {
    const base = SH.AN + k * AN_STRIDE;
    for (let q = 0; q < 4; q++) assert.equal(B[(base + AN.W) * 4 + q], a.w[q]);
    assert.ok(Math.max(...a.w) > 0.1);
  });
  assert.equal(B[SH.GRID2 * 4 + 2], S.plan.anchors.length); assert.equal(S.plan.anchors[B[SH.GRID2 * 4 + 3]].A, S.plan.A0);
});

// ── 3. the floor across a seam ──
test('the shallows across a patch seam: the floor\'s depth is one function of the eye\'s plane (the map\'s texels through it), so at a seam where two patches\' seas blend it is the sea.js floor within a few centimeters, with no step where the weights change', () => {
  const S = frame('coastSeam');
  assert.ok(S.plan.ok, S.plan.reason); assert.ok(S.plan.anchors.length >= 2, `${S.plan.anchors.length} patches`); assert.equal(S.plan.bed, BED.BEACH);
  S.plan.shore = shoreRegion(S.body, S.F.nE); // (the floor's shore is the drawn coast's now: the card's square of distances to it, as the draw makes it)
  let worst = 0, lo = 1e9, hi = -1, prev = null, step = 0;
  for (let i = 0; i < 400; i++) {
    const dx = -600 + (i % 20) * 60, dy = -600 + ((i / 20) | 0) * 60, d = [0, 0, 0];
    toBodyDir(S.plan.A0, S.F.XY0[0] + dx, S.F.XY0[1] + dy, d);
    const ref = -bedAt(S.body, d), card = floorAt(S.F, S.plan, dx, dy);
    worst = Math.max(worst, Math.abs(card - ref) / Math.max(1, ref));
    lo = Math.min(lo, card); hi = Math.max(hi, card);
    if (i % 20 && prev != null && Math.abs(card - prev) > step) step = Math.abs(card - prev);
    prev = card;
  }
  assert.ok(worst < 0.03, `the floor's relative difference from sea.js bedAt: ${worst}`);
  assert.ok(hi - lo > 1, `a real shore's profile under the walk: ${lo.toFixed(1)} to ${hi.toFixed(1)} m`);
  // (the walk crosses where the patches' weights change: the floor does not know of them, and is as smooth as the shore's profile is)
  const ws = new Set();
  for (const dx of [-600, 0, 600]) for (const dy of [-600, 0, 600]) { const d = [0, 0, 0]; toBodyDir(S.plan.A0, S.F.XY0[0] + dx, S.F.XY0[1] + dy, d); anchorsAt(S.body, d, []).forEach((o) => ws.add(o.A)); }
  assert.ok(ws.size >= 2, 'two patches over the walk');
  assert.ok(step < 20, `no step in the floor's walk: ${step} m between texels 60 m apart`);
});

test('the card\'s waves over the seam\'s shallows are the flight\'s: the swell and wind of two patches, cut by the floor\'s depth, against seaSample within a few cm rms', () => {
  const S = refresh(frame('coastSeam')), B = packSea(S.F, S.plan, S.view, new Float64Array(SEA_FLOATS)), wind = S.plan.anchors.map((a) => a.O.cascades);
  const floor = { G: null, order: [], depthOf: (dx, dy) => floorAt(S.F, S.plan, dx, dy) };
  const r = rms(S, B, wind, 250, floor);
 assert.ok(r.err < 0.05, `${r.err} m rms against seaSample over ${r.size} m of sea`);
});

// ── 4. the hooks ──
test('the hook hands the card the corner and the seam, where it used to hand the corner back: the sea is asked of the card with its three (or two) patches, the processor\'s sea pass not run', () => {
  const seas = [];
  setGpuSeaForTest({ drawSea: (R, run) => { seas.push(run); return true; } });
  try {
    for (const [name, n] of [['coastCorner', 3], ['coastSeam', 2]]) {
      seas.length = 0;
      const r = new GraphicsRenderer();
      r.render(null, { ...SHOTS[name].opts(true), post: { ...POST, ground: true, sea: true } }, 1);
      assert.equal(seas.length, 1, `${name}: the sea went to the card`); assert.ok(seas[0].P.ok); assert.ok(seas[0].P.anchors.length >= n, `${name}: ${seas[0].P.anchors.length} patches`);
      assert.equal(r.stats.seaPass, undefined, 'the processor\'s sea pass was not run'); assert.equal(r.stats.gpuSea.ok, true);
    }
  } finally { setGpuSeaForTest(undefined); }
});
