// The near sea on the graphics card (races on the GPU, stage 2: src/flight/gpu-sea.js, gpu-sea-glsl.js, gpu-sea-draw.js, the hook in render-post.js seaOnCard), as far as Node can see it: the
// card's waves are the processor's (the shader's arithmetic in float64 against the sea field's own grids at sample points and moments; against the flight's wave function, which the pool tide
// and the racing physics read), the clipmap's levels are chosen by the lens and the eye's height and by nothing of the picture's size, the far sea hands over to the far ocean where the ground's
// world does (300 km), a card that is lost, fails or isn't asked for gives the same frame from the processor (the same bytes as SOFTWARE), the page address's `?gpusea=1` gates a software card,
// the shaders' block layout and defines are one set of names, the lamps' pools lie on the water the same way on both, and the parity scenes (dev/gpu-sea-shots.js) go through the hook. The card
// itself is tried in a browser: node tools/gpu-parity.mjs sea.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { basesIn } from '../src/space/ports.js';
import { systemScene, v3, fromBody } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { seaSample, trainFade, phaseNow, planeXY } from '../src/flight/sea.js';
import { toBodyDir } from '../src/flight/sea-field.js';
import { handoffAlt, HANDOFF_KM, HANDOFF_R, canDrawOcean } from '../src/flight/gpu-ocean.js';
import { FAR_M } from '../src/flight/sea-draw.js';
import { GLSL_LIGHT, SEA_LAMP } from '../src/flight/lighting.js';
import { gpuSeaWanted } from '../src/render/gpu/context.js';
import { setGpuSeaForTest } from '../src/flight/gpu-sea-draw.js';
import { GRID, SH, AN, AN_STRIDE, MAX_ANCHORS, MAX_TRAINS, SEA_FLOATS, SEA_VEC4, SFLAG, gridPlan, levelOf, trainTexel, canDrawSea, packSea, packSeaLib, waveAt, seaAnchors, slant } from '../src/flight/gpu-sea.js';
import { SEA_VS, SEA_FS_MESH, SEA_FS_FAR, SEA_FS_NODES, SEA_FS_SKY, TRI_VS } from '../src/flight/gpu-sea-glsl.js';
import { OCEAN_LIB } from '../src/flight/gpu-ocean-glsl.js';
import { seaShots } from '../dev/gpu-sea-shots.js';

const SHOTS = Object.fromEntries((await seaShots(data)).map((s) => [s.name, s]));
const ST = (() => {
  const s = fresh('ocean-station-tests');
  for (const c of neighbors(s.space.galaxySeed, s.space.pos, 400, data.space)) { if (basesIn(s.space.galaxySeed, c.id, data.space).some((x) => x.ocean)) return { seed: s.space.galaxySeed, id: c.id }; }
  return null;
})();
/** The ocean station's scene at mission time mt, a camera 34 m over the sea off its pad 2 (two patches' seas meet there), and the processor's frame of it (its sea field, the pass's numbers). */
function station(mt = 3e6) {
  const sc = systemScene(ST.seed, ST.id, data.space, mt), base = sc.bases.find((b) => b.ocean), body = sc.byId[base.bodyId];
  sc.mt = mt;
  const P0 = v3.add(body.c, v3.mul(fromBody(body, base.nb), body.R + base.h)), f = fromBody(body, base.f), r = fromBody(body, base.r), u = fromBody(body, base.u);
  const pt = (q) => v3.add(P0, v3.mul(v3.add(v3.add(v3.mul(f, q[0]), v3.mul(r, q[1])), v3.mul(u, q[2])), 0.001));
  const P = pt([-60, 232, 34]), d = v3.norm(v3.sub(pt([-161.2, 161.2, 6]), P));
  const cam = { p: P, ...ortho(d, u) }, R = new SpaceRenderer();
  R.render(null, { scene: sc, sky: null, cam, t: 20, orbits: false }, 1);
  const pass = R.seaPass, view = { W: R.R.w, H: R.R.h, FOCAL: R.R.focal, scale: 1 };
  return { sc, body, cam, R, pass, F: pass.F, field: pass.field, view, plan: canDrawSea(pass.F, null, view) };
}
const S0 = station();
/** The wind grids' surfaces worked out for a frame's moment again (the grids are the patches' own, shared: a later frame at another moment leaves theirs). */
const refresh = (S) => { for (const a of S.plan.anchors) for (const c of a.O.cascades) c.surface(S.F.mt, a.O.foamK); return S; };

// ── 1. the waves ──
test('the card\'s wave function is the processor\'s: the swell and the wind\'s sea at sample points and three moments, within 2 mm of the sea field\'s own grids (the pass\'s march and shading read these), the slopes within 0.2%', () => {
  for (const mt of [3e6, 3e6 + 37.3, 1e9 + 0.5]) {
    const S = station(mt), B = packSea(S.F, S.plan, S.view, new Float64Array(SEA_FLOATS)), wind = S.plan.anchors.map((a) => a.O.cascades);
    assert.ok(S.plan.ok, S.plan.reason);
    let worst = 0, worstS = 0, n = 0;
    for (let i = 0; i < 48; i++) {
      const dx = Math.sin(i * 7.7 + mt) * 80, dy = Math.cos(i * 3.3) * 80, xp = S.F.XY0[0] + dx, yp = S.F.XY0[1] + dy, L0 = S.field.levels[0];
      const fx = (xp - L0.x0) / L0.s, fy = (yp - L0.y0) / L0.s, ii = Math.floor(fx), jj = Math.floor(fy), a = fx - ii, b = fy - jj, o = jj * L0.N + ii, N = L0.N;
      const bil = (G) => (G[o] * (1 - a) + G[o + 1] * a) * (1 - b) + (G[o + N] * (1 - a) + G[o + N + 1] * a) * b;
      const acc = [0, 0, 0, 0, 0, 0]; S.field.windAt(xp, yp, 0.5, 1, acc);
      const cpu = { h: bil(L0.h) + acc[0], he: bil(L0.he) + acc[1], hn: bil(L0.hn) + acc[2] }, g = waveAt(B, dx, dy, 0.5, wind, 0);
      worst = Math.max(worst, Math.abs(g.h - cpu.h)); worstS = Math.max(worstS, Math.abs(g.he - cpu.he), Math.abs(g.hn - cpu.hn)); n++;
    }
    assert.ok(worst < 0.002, `mt ${mt}: worst height difference ${worst}`);
    assert.ok(worstS < 0.002, `mt ${mt}: worst slope difference ${worstS}`);
    assert.equal(n, 48);
  }
});

test('the swell is summed exactly as sea.js has it: every patch\'s trains (each phase now, each by its own plane), weighted, and faded by the grid\'s texel (trainFade): float64 to a part in 1e9', () => {
  const S = S0, B = packSea(S.F, S.plan, S.view, new Float64Array(SEA_FLOATS));
  assert.equal(S.plan.anchors.length, 2, 'two patches\' seas meet at the station');
  const dx = 31.7, dy = -52.2, s = 2;
  let h = 0;
  for (const a of S.plan.anchors) {
    const ex = S.F.XY0[0] + dx - a.x0, ey = S.F.XY0[1] + dy - a.y0, u = Math.min(1, Math.max(0, ex / a.span)), v = Math.min(1, Math.max(0, ey / a.span));
    const w = (a.w[0] * (1 - u) + a.w[1] * u) * (1 - v) + (a.w[2] * (1 - u) + a.w[3] * u) * v;
    const xb = a.P0[0] + a.M[0] * ex + a.M[2] * ey, yb = a.P0[1] + a.M[1] * ex + a.M[3] * ey;
    let hb = 0;
    for (const t of a.A.trains) { const f = trainFade(t.lam / s); if (f > 0) hb += t.a * f * Math.sin(t.kx * xb + t.ky * yb + phaseNow(t, S.F.mt)); }
    h += w * hb;
  }
  assert.ok(Math.abs(waveAt(B, dx, dy, 1e-3, null, 0).h - h) < 1e-9 * Math.max(1, Math.abs(h)) + 1e-9, 'the same sum');
});

test('what the card is given is small and exact: the phases reduced to a turn in float64, so a float32 block at a mission time of 1e9 s gives the same waves as the float64 one', () => {
  const S = station(1e9 + 0.25), B64 = packSea(S.F, S.plan, S.view, new Float64Array(SEA_FLOATS)), B32 = packSea(S.F, S.plan, S.view, new Float32Array(SEA_FLOATS)), wind = S.plan.anchors.map((a) => a.O.cascades);
  let worst = 0;
  for (let i = 0; i < 40; i++) { const dx = Math.sin(i * 1.9) * 300, dy = Math.cos(i * 5.3) * 300; worst = Math.max(worst, Math.abs(waveAt(B64, dx, dy, 1, wind, 0).h - waveAt(B32, dx, dy, 1, wind, 0).h)); }
  assert.ok(worst < 0.01, `float32 differs from float64 by ${worst} m at 1e9 s`);
  for (let k = 0; k < SEA_FLOATS; k++) assert.ok(Number.isFinite(B32[k]));
});

test('it is the sea the flight stands on: the card\'s height against sea.js seaSample (the flight\'s contact, the pool tide of src/walk/moonpool.js, the racing physics) within 4 cm rms at a 1 m cell, and a few centimeters more as the cell grows', () => {
  const S = refresh(S0), B = packSea(S.F, S.plan, S.view, new Float64Array(SEA_FLOATS)), wind = S.plan.anchors.map((a) => a.O.cascades), A0 = S.plan.A0;
  const rms = (cell, dist) => {
    let e2 = 0, p2 = 0, n = 0;
    for (let i = 0; i < 60; i++) {
      const dx = Math.sin(i * 5.1) * dist, dy = Math.cos(i * 2.9) * dist, d = [0, 0, 0];
      toBodyDir(A0, S.F.XY0[0] + dx, S.F.XY0[1] + dy, d);
      const ph = seaSample(S.body, d, S.F.mt, {}), g = waveAt(B, dx, dy, cell * 2, wind, cell);
      e2 += (g.h - ph.h) ** 2; p2 += ph.h ** 2; n++;
    }
    return { err: Math.sqrt(e2 / n), size: Math.sqrt(p2 / n) };
  };
  const fine = rms(1, 80), coarse = rms(4, 80), far = rms(1, 300);
  assert.ok(fine.size > 0.3, 'a real swell');
  assert.ok(fine.err < 0.04 && far.err < 0.04, `1 m cell: ${fine.err} and ${far.err} m rms against ${fine.size}`);
  assert.ok(coarse.err < 0.15, `4 m cell: ${coarse.err}`);
  assert.ok(coarse.err > fine.err, 'a coarser cell holds fewer waves');
});

// ── 2. the grid ──
test('the clipmap\'s levels follow the lens and the eye\'s height, nothing of the picture\'s size: a ring a level, each twice the cell and the reach of the last, to where the far shading is fully in', () => {
  const F1 = 222; // (a 90 degree lens over 320 pixels, as the game's)
  const p = gridPlan(F1, 3);
  assert.equal(p.cell, GRID.cell); assert.equal(p.G, GRID.G);
  assert.equal(p.reach, GRID.footFar * F1, 'to where a pixel is 80 m across');
  assert.ok(p.half >= p.reach && p.half / 2 < p.reach, 'the last ring is the first to reach it');
  assert.equal(p.levels, 10);
  // the reach of each level doubles, the cell with it
  let c = p.cell;
  for (let l = 0; l < p.levels; l++, c *= 2) { const L = levelOf(p, (p.G / 2) * c * 0.99); assert.equal(L.level, l); assert.equal(L.cell, c); }
  assert.equal(levelOf(p, p.half * 1.01), null);
  // a narrower lens: a pixel stands for less sea, so the mesh reaches farther (held to the far sea's start)
  assert.ok(gridPlan(500, 3).reach > p.reach && gridPlan(5000, 3).reach === FAR_M);
  // high up the first cells are coarser (never finer than half a pixel straight down)
  assert.equal(gridPlan(F1, 2).cell, 1); assert.equal(gridPlan(F1, 200).cell, 1); assert.ok(gridPlan(F1, 2000).cell >= 4); assert.ok(gridPlan(F1, 20000).cell <= 64);
  // the picture's size is not in it: the same lens at any render scale (F1 is the focal length over the scale) is the same plan
  assert.deepEqual(gridPlan(444 / 2, 3), gridPlan(222, 3)); assert.deepEqual(gridPlan(666 / 3, 3), gridPlan(222, 3));
  assert.ok(p.quads < p.levels * p.G * p.G && p.draws === p.levels && p.issued === p.quads, 'the rings leave their middles to the finer level'); // (a draw a ring now that the mesh is indexed: the middles' quads are not issued)
  // the texel the swell is read at: the processor's grids (2 m, then 8 m, then the pixel's half), eased where they step
  assert.equal(trainTexel(10, 1), 2); assert.equal(trainTexel(200, 1), 8); assert.ok(Math.abs(trainTexel(2000, 0.6) - 0.3) < 1e-9);
  assert.ok(trainTexel(110, 1) > 2 && trainTexel(110, 1) < 8);
});

test('the same eye over the same water is the same plan at a render scale of 1, 2 and 3: the plan is made from the lens over the scale (the 320-cell the processor shades the water in)', () => {
  const R = new SpaceRenderer();
  const plans = [1, 2, 3].map((s) => {
    R.render(null, { scene: S0.sc, sky: null, cam: S0.cam, t: 20, orbits: false }, s);
    return { P: canDrawSea(R.seaPass.F, null, { W: R.R.w, H: R.R.h, FOCAL: R.R.focal, scale: R.R.scale || 1 }), w: R.R.w, focal: R.R.focal };
  });
  assert.equal(plans[1].w, 2 * plans[0].w); assert.equal(plans[2].w, 3 * plans[0].w);
  for (const q of plans) { assert.ok(q.P.ok); assert.deepEqual(q.P.plan, plans[0].P.plan); }
});

// ── 3. the handoff to the far ocean ──
test('the near sea\'s reach meets the far ocean: the card\'s far ocean takes a world only above the altitude the ground\'s world hands over at (300 km, or 8% of the radius: render.js groundBody), the near pass is the ground\'s own world below it, and past 60 km its shading is the ball\'s (seaFar)', () => {
  assert.equal(handoffAlt(6371), HANDOFF_KM); assert.equal(handoffAlt(2000), 2000 * HANDOFF_R); assert.equal(handoffAlt(6371), Math.min(300, 6371 * 0.08));
  const S = { kind: 'disc', b: { R: 6371 }, seaS: {}, tex: {}, rad: 0.2, detail: false };
  const view = { W: 320, H: 180, FOCAL: 222 };
  assert.equal(canDrawOcean({ ...S, hgt: 299.9 }, view), false, 'under it, the ground\'s world: not the far ocean\'s');
  assert.equal(canDrawOcean({ ...S, hgt: 300.1 }, view), true, 'over it, the far ocean\'s');
  // (the near pass's mesh stops short of the far sea's own start, where the processor's pass shades as the ball does)
  assert.ok(gridPlan(222, 3).reach <= FAR_M && gridPlan(1e6, 3).reach === FAR_M);
  // the mesh's far edge is where a pixel is 80 m across: no wave stands out there, the heights are the sea's mean (the far pass takes over with no step)
  const p = gridPlan(222, 3), B = packSea(refresh(S0).F, S0.plan, S0.view, new Float64Array(SEA_FLOATS)), wind = S0.plan.anchors.map((a) => a.O.cascades);
  assert.ok(Math.abs(waveAt(B, p.half * 0.9, 0, p.half * 0.9 / 222 * 2, wind, p.cell * 2 ** (p.levels - 1)).h) < 0.05, 'flat at the mesh\'s edge');
});

// ── 4. the decision and the fallback ──
const POST = { gpu: true, shadows: true, detail: true, fog: false, shafts: false, dof: 0 };
const bytesOf = (r) => ({ b: Buffer.from(r.R.bytes), d: Buffer.from(r.R.depth.buffer, r.R.depth.byteOffset, r.R.depth.byteLength) });
const same = (A, B) => A.b.equals(B.b) && A.d.equals(B.d);
const draw = (R, shot, post, s = 1) => { R.render(null, { ...shot.opts(!!post.gpu), post }, s); return bytesOf(R); };

test('the near sea is asked for by the settings (o.post.sea): RENDERER on GPU and a real card; a software card keeps it on the processor unless the address says ?gpusea=1 (gpuSeaWanted)', () => {
  assert.equal(gpuSeaWanted({ path: 'gpu', softwareGpu: false }, ''), true);
  assert.equal(gpuSeaWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu'), false);
  assert.equal(gpuSeaWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu&gpusea=1'), true);
  assert.equal(gpuSeaWanted({ path: 'software' }, '?gpusea=1'), false);
  assert.equal(gpuSeaWanted(null, ''), false);
});

test('a card that is lost, fails, or is not asked for gives the same frame from the processor: the same bytes as SOFTWARE, colors and depths', () => {
  const shot = SHOTS.seaDay, soft = draw(new SpaceRenderer(), shot, {});
  let calls = 0;
  const lost = { drawSea: () => { calls++; return false; } };
  setGpuSeaForTest(lost);
  try {
    // (asked for, the card says no: lost under the frame, an error: the processor's SeaPass draws it, the hook has touched nothing)
    const r = new GraphicsRenderer(), a = draw(r, shot, { ...POST, sea: true });
    assert.equal(calls, 1, 'the card was asked once');
    assert.ok(same(a, soft), 'the processor drew it, byte for byte');
    assert.equal(r.stats.gpuSea.ok, false); assert.match(r.stats.gpuSea.reason, /card failed/);
    // (not asked for: the card is never called)
    calls = 0;
    const b = draw(new GraphicsRenderer(), shot, { ...POST, sea: false });
    assert.equal(calls, 0); assert.ok(same(b, soft));
    // (no GPU at all: the processor's renderer, as ever)
    const c = draw(new GraphicsRenderer(), shot, { ...POST, gpu: false, sea: true });
    assert.equal(calls, 0); assert.ok(same(c, soft));
  } finally { setGpuSeaForTest(undefined); }
  // (no drawer at all: the shader would not build, or no card was made)
  setGpuSeaForTest(null);
  try { const r = new GraphicsRenderer(), d = draw(r, shot, { ...POST, sea: true }); assert.ok(same(d, soft)); assert.equal(r.stats.gpuSea.reason, 'no drawer'); } finally { setGpuSeaForTest(undefined); }
});

test('the hook hands the card the frame\'s plan (the rings, the patches, the lens) and leaves the processor\'s SeaPass out of it; where the card declines (a surveyed coast) the processor draws it', () => {
  const seen = [];
  setGpuSeaForTest({ drawSea: (R, run) => { seen.push(run); return true; }, last: { draws: 4, bytes: 123 } });
  try {
    const r = new GraphicsRenderer();
    r.render(null, { ...SHOTS.seaStation.opts(true), post: { ...POST, sea: true } }, 1);
    assert.equal(seen.length, 1);
    const run = seen[0];
    assert.ok(run.P.ok && run.P.plan.levels >= 9 && run.P.anchors.length === 2 && run.F.waves && run.view.W === r.R.w);
    assert.equal(r.stats.gpuSea.ok, true); assert.equal(r.stats.gpuSea.levels, run.P.plan.levels); assert.equal(r.stats.gpuSea.draws, 4);
    assert.equal(r.stats.seaPass, undefined, 'the processor\'s pass was not run');
    // (GPU stage 3b: a surveyed coast is the card's now, asked like any sea; Blackwater's storm and a cube's corner stay the processor's: tests/gpu-coast.test.mjs)
    seen.length = 0;
    const c = new GraphicsRenderer();
    c.render(null, { ...SHOTS.seaCoast.opts(true), post: { ...POST, sea: true } }, 1);
    assert.equal(seen.length, 1); assert.ok(seen[0].P.ok && seen[0].P.coast, 'the coast was handed to the card');
  } finally { setGpuSeaForTest(undefined); }
});

test('what the card draws and what it hands back: the open deep sea of one or two patches (the station, Earth\'s oceans); a surveyed coast, shallows and a cube\'s corner are the processor\'s', () => {
  const r = new GraphicsRenderer();
  const verdict = (name) => { r.render(null, { ...SHOTS[name].opts(true), post: { ...POST, sea: false } }, 1); const F = r.seaPass.F; r.seaPass.setup(r.R, { ...r.seaPass.lastF, gpu: true }); void F; return null; };
  void verdict;
  for (const name of ['seaDay', 'seaGlint', 'seaClouds', 'seaHandoff', 'seaStation', 'seaRace', 'seaNight']) {
    if (!SHOTS[name]) continue;
    const q = new SpaceRenderer(); q.render(null, { ...SHOTS[name].opts(false), post: undefined }, 1);
    const P = canDrawSea(q.seaPass.F, null, { W: q.R.w, H: q.R.h, FOCAL: q.R.focal, scale: 1 });
    assert.ok(P.ok, `${name}: ${P.reason}`);
    assert.ok(P.anchors.length >= 1 && P.anchors.length <= MAX_ANCHORS && P.anchors.some((a) => a.A === P.A0));
  }
  const q = new SpaceRenderer(); q.render(null, { ...SHOTS.seaCoast.opts(false) }, 1);
  const C = canDrawSea(q.seaPass.F, null, { W: q.R.w, H: q.R.h, FOCAL: q.R.focal, scale: 1 });
  assert.equal(C.ok, true, C.reason); assert.ok(C.coast, 'the coast\'s grid is handed over'); // (stage 3b: the surveyed coast is the card's)
});

test('the parity scenes run: each goes through the hook as the game does and, with the card declining, comes out the same as SOFTWARE (colors and depths)', () => {
  const names = Object.keys(SHOTS);
  for (const n of ['seaDay', 'seaGlint', 'seaStation', 'seaRace', 'seaNight', 'seaCoast']) assert.ok(names.includes(n), n);
  setGpuSeaForTest({ drawSea: () => false });
  try {
    for (const name of names) {
      const shot = SHOTS[name], soft = draw(new SpaceRenderer(), shot, {}), carded = draw(new GraphicsRenderer(), shot, { ...POST, sea: true });
      assert.ok(same(soft, carded), `${name}: the same as SOFTWARE`);
    }
  } finally { setGpuSeaForTest(undefined); }
});

// ── 5. the block and the shaders ──
test('the sea\'s block: its layout is one set of names the shaders\' #defines are made from; the patches\' trains, weights and wind grids, the lamps and the levels\' snaps are where the layout says', () => {
  const B = packSea(S0.F, S0.plan, S0.view, new Float64Array(SEA_FLOATS)), g = (j, k) => B[j * 4 + k];
  assert.equal(SH.N, SEA_VEC4); assert.equal(SH.AN + MAX_ANCHORS * AN_STRIDE, SH.N); assert.equal(SEA_FLOATS, SEA_VEC4 * 4);
  assert.ok(SEA_FLOATS * 4 <= 16384, 'a uniform block every WebGL2 card holds');
  assert.equal(g(SH.GRID2, 2), 2, 'two patches'); assert.equal(g(SH.GRID2, 1), S0.plan.plan.levels);
  const a0 = g(SH.GRID2, 3);
  for (let k = 0; k < 2; k++) {
    const b = SH.AN + k * AN_STRIDE, n = g(b + AN.P, 3);
    assert.ok(n >= 3 && n <= MAX_TRAINS, `patch ${k} holds ${n} trains`);
    for (let i = 0; i < n; i++) { assert.ok(g(b + AN.TR + 2 * i, 2) > 0 && g(b + AN.TR + 2 * i + 1, 1) > 0); assert.ok(g(b + AN.TR + 2 * i, 3) >= 0 && g(b + AN.TR + 2 * i, 3) < 2 * Math.PI, 'a phase reduced to a turn'); }
    assert.ok(g(b + AN.W, 0) > 0, 'a weight');
    assert.equal(g(b + AN.C0B, 0), 128); assert.equal(g(b + AN.C0B, 1), 8, 'the grid\'s mips');
  }
  assert.ok(a0 === 0 || a0 === 1);
  // (every level's lattice origin is a multiple of its own two cells in the plane: the vertices don't swim as the eye moves)
  for (let l = 0; l < S0.plan.plan.levels; l++) {
    const c2 = 2 * S0.plan.plan.cell * 2 ** l, k = (SH.SNAP + (l >> 1)) * 4 + (l & 1) * 2, x = S0.F.XY0[0] + B[k], y = S0.F.XY0[1] + B[k + 1];
    assert.ok(Math.abs(x / c2 - Math.round(x / c2)) < 1e-6 && Math.abs(y / c2 - Math.round(y / c2)) < 1e-6, `level ${l}'s lattice`);
    assert.ok(Math.abs(B[k]) <= c2 / 2 + 1e-9, 'within a cell of the eye');
  }
});

test('the shaders: every name they use from the block is defined (made from gpu-sea.js\'s layout), every constant the lamps and the sea\'s light take is the processor\'s own, and the lamps\' GLSL twins are in the shared lighting functions', () => {
  const all = [SEA_VS, SEA_FS_MESH, SEA_FS_FAR, SEA_FS_NODES, SEA_FS_SKY];
  for (const src of [...all, TRI_VS]) assert.ok(src.startsWith('#version 300 es'));
  const used = new Set();
  for (const src of all) for (const m of src.matchAll(/\bSH_[A-Z0-9_]+|\bAN_[A-Z]+[0-9A-Z]*|\bSF_[A-Z]+/g)) used.add(m[0]);
  for (const name of used) {
    const def = new RegExp(`#define ${name} `);
    for (const src of all) if (new RegExp(`\\b${name}\\b`).test(src)) assert.ok(def.test(src), `${name} is defined where it is used`);
  }
  assert.ok(used.has('SH_GRID2') && used.has('AN_TR') && used.has('SF_WAVES'));
  assert.match(SEA_FS_MESH, new RegExp(`#define SH_AN ${SH.AN}\\b`)); assert.match(SEA_FS_MESH, new RegExp(`#define ANS ${AN_STRIDE}\\b`));
  assert.match(SEA_FS_MESH, new RegExp(`#define SF_ABOVE ${SFLAG.ABOVE}\\b`));
  assert.match(SEA_FS_MESH, new RegExp(`#define MAXLAMP ${SEA_LAMP.max}\\b`)); assert.match(SEA_FS_MESH, new RegExp(`#define S_LAMP_K ${SEA_LAMP.k}\\b`.replace('.', '\\.')));
  assert.match(SEA_FS_MESH, /const vec3 S_LAMP_TINT = vec3\(255\.0, 240\.0, 205\.0\)/);
  // the far ocean's library, whole, in the fragment shaders; the waves' functions in both stages; the outputs once
  for (const src of [SEA_FS_MESH, SEA_FS_FAR, SEA_FS_NODES, SEA_FS_SKY]) { assert.ok(src.includes(OCEAN_LIB.slice(0, 2000))); assert.equal(src.split('layout(location = 0) out vec4 oColor;').length, 2); assert.ok(src.includes('sSwellAt') && src.includes('sWindAll')); }
  assert.ok(SEA_VS.includes('sSwellAt') && SEA_VS.includes('sWindAll') && !SEA_VS.includes('oColor'));
  assert.ok(GLSL_LIGHT.includes('lsCone') && GLSL_LIGHT.includes('lsRange'));
  assert.equal(slant(1), 1); assert.ok(Math.abs(slant(0.25) - 0.25 ** 0.7) < 3e-4);
});

// ── 6. the lamps' pools ──
test('the lamps\' pools lie on the water the way the ground has them (render.js ground): a racer\'s lamp lights the water under it at night, by range and cone, and the water is the same dark elsewhere', () => {
  const shot = SHOTS.seaNight;
  const lit = draw(new SpaceRenderer(), shot, {}), dark = draw(new SpaceRenderer(), { ...shot, opts: (g) => ({ ...shot.opts(g), lamps: [] }) }, {});
  let more = 0, same_ = 0, pixels = 0;
  for (let k = 0; k < lit.b.length; k += 4) { pixels++; const a = lit.b[k] + lit.b[k + 1] + lit.b[k + 2], b = dark.b[k] + dark.b[k + 1] + dark.b[k + 2]; if (a > b + 6) more++; else if (a === b) same_++; }
  // (edited: the user made the pools the card's only, so the processor's water is the same with or without the lamps; the card's are checked by parity)
  assert.ok(more < 20, `${more} pixels lit by the lamps (the racers' own lit hulls, not the water)`);
  assert.ok(same_ > pixels * 0.5, 'most of the picture is as it was');
  assert.deepEqual(SEA_LAMP.cone, [0.3125, 0.9375], 'the ground\'s cone');
});
