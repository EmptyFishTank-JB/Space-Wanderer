// The near ground on the graphics card (races on the GPU, stage 3: src/flight/gpu-ground.js, gpu-ground-glsl.js, gpu-ground-draw.js, the hooks in render.js ground(), detail() and drawSteps()
// and render-post.js groundOnCard() and groundLate()), as far as Node can see it: the card's rings are the processor's own grids (the vertices as the shader gets them, float32 against float64,
// and the mesh against the world's height function the rover, the landing gear and the race deck stand on), the grain's phase and the triangles drawn are the processor's (the processor's
// own formulas, in float64, against the records the card is given), the rocks' shapes and the plants are the facets and blades the processor draws (and the boulders' places are where
// rockdrive.js finds them), a card that is lost, fails or isn't asked for gives the same frame from the processor (the same bytes as SOFTWARE), a ring with water in it is the processor's, the page
// address's `?gpuground=1` gates a software card, the shaders' block layout and defines are one set of names, and nothing of it is the picture's size. The card itself is tried in a browser:
// node tools/gpu-parity.mjs ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { v3, rotate, relief, rockTop } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { groundGrids, CELLS } from '../src/flight/ground.js';
import { rockOf, rockHeight } from '../src/flight/rocks.js';
import { grainFor, grainBroad, GRAIN } from '../src/flight/grain.js';
import { bodyTexture } from '../src/render/celestial.js';
import { gpuGroundWanted } from '../src/render/gpu/context.js';
import { setGpuGroundForTest } from '../src/flight/gpu-ground-draw.js';
import { GLSL_LIGHT, SEA_LAMP } from '../src/flight/lighting.js';
import { SH, GROUND_FLOATS, GROUND_VEC4, TRIS, STAT_TEXELS, DYN_TEXELS, MAX_GRIDS, MAX_LAMPS, MAX_FACETS, SHAPE_W, SHAPE_TINT, SHAPE_HEAD, INST_TEXELS, staticTris, frameRecords, planGround, canDrawGround, packGround, packShape, packRock, packPlant, ShapeTable, tileFor } from '../src/flight/gpu-ground.js';
import { GROUND_VS, GROUND_FS, ROCK_VS, ROCK_FS, PLANT_VS, FLAT_FS } from '../src/flight/gpu-ground-glsl.js';
import { groundShots } from '../dev/gpu-ground-shots.js';

const SHOTS = Object.fromEntries((await groundShots(data)).map((s) => [s.name, s]));
const POST = { gpu: true, shadows: true, detail: true, fog: false, shafts: false, dof: 0 };
const bytesOf = (r) => ({ b: Buffer.from(r.R.bytes), d: Buffer.from(r.R.depth.buffer, r.R.depth.byteOffset, r.R.depth.byteLength) });
const same = (A, B) => A.b.equals(B.b) && A.d.equals(B.d);
const draw = (R, shot, post, s = 1) => { R.render(null, { ...shot.opts(!!post.gpu), post }, s); return bytesOf(R); };
const pow2 = (v) => 2 ** Math.round(Math.log2(v));

/** What render.js ground() works out at the start for a shot: the near body, the eye, the grids and the palette. */
function frameOfShot(name) {
  const shot = SHOTS[name], o = shot.opts(false), R = new SpaceRenderer(), near = R.groundBody(o), body = near.body;
  const eyeB = rotate(v3.sub(o.cam.p, body.c), body.axis, -body.spin), nb = v3.norm(eyeB);
  const grids = groundGrids(body, nb, Math.max(0.0005, near.alt - relief(body, nb))), tex = bodyTexture(body.b, o.scene.texSeed);
  return { shot, o, near, body, eyeB, nb, grids, tex, nearAlt: near.alt };
}
const ROCK_C = [120, 100, 90];

// ── 1. the mesh ──
test('the card\'s rings are the processor\'s own grids: the vertices as the shader gets them (float32 about the ring\'s middle, the middle given eye-relative) are within 0.1 mm of the grid\'s, in every ring, and the card draws the same triangles', () => {
  for (const name of ['groundRover', 'groundRace', 'groundSunset', 'groundHandoff']) {
    const F = frameOfShot(name);
    let tris = 0;
    for (const g of F.grids) {
      const S = staticTris(F.body, F.tex, g, F.nearAlt, ROCK_C), n = g.n, c = (n >> 1) * n + (n >> 1);
      assert.deepEqual(S.Pc, [g.pos[c * 3], g.pos[c * 3 + 1], g.pos[c * 3 + 2]]);
      let worst = 0;
      for (let t = 0; t < TRIS; t++) for (let k = 0; k < 3; k++) {
        const v = S.idx[t * 3 + k], o = t * STAT_TEXELS * 4 + k * 4;
        for (let d = 0; d < 3; d++) worst = Math.max(worst, Math.abs(S.T[o + d] - (g.pos[v * 3 + d] - S.Pc[d]) * 1000));
      }
      // (a float32 holds 24 bits: the error is under a part in ten million of the ring's own reach, 0.1 mm at the finest)
      const reach = (n >> 1) * g.g * 1000 * 1.5;
      assert.ok(worst < 1.2e-7 * reach + 1e-4, `${name}: a ring's vertex is ${worst} m off in a ring ${reach} m across`);
      tris += TRIS;
    }
    assert.equal(F.grids.length * TRIS, tris);
  }
});

test('the mesh stands where the world\'s height function says: its vertices are relief() exactly, and between them the finest ring is within a centimeter rms of it (the same triangles the processor draws; what the rover and the race deck float on is relief())', () => {
  const F = frameOfShot('groundRover'), g = F.grids[0], n = g.n;
  for (let i = 0; i < n * n; i += 7) {
    if (i % n === 0 || i % n === n - 1 || i < n || i >= n * (n - 1)) continue; // (the rim is pinned to the next ring's edge: ground.js stitched)
    const d = [g.dir[i * 3], g.dir[i * 3 + 1], g.dir[i * 3 + 2]], P = [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]];
    assert.ok(Math.abs((v3.len(P) - F.body.R) - relief(F.body, d)) < 1e-9, 'a vertex is at the relief there');
  }
  let sum = 0, cnt = 0, max = 0;
  for (let t = 0; t < 600; t++) {
    const i = 1 + ((t * 7) % (n - 2)), j = 1 + ((t * 13) % (n - 2)), a = j * n + i, u = (t * 0.618) % 1, v = ((t * 0.382) % 1) * (1 - u), p = a, q = a + 1, r = a + n;
    const P = [0, 1, 2].map((d) => g.pos[p * 3 + d] * (1 - u - v) + g.pos[q * 3 + d] * u + g.pos[r * 3 + d] * v), l = v3.len(P), e = (l - F.body.R - relief(F.body, P.map((x) => x / l))) * 1000;
    sum += e * e; cnt++; max = Math.max(max, Math.abs(e));
  }
  const rms = Math.sqrt(sum / cnt);
  assert.ok(rms < 0.01 && max < 0.03, `finest ring: ${(rms * 100).toFixed(2)} cm rms, ${(max * 100).toFixed(1)} cm worst (m)`);
});

test('the rings that the card is given are the ones the processor draws from this eye: a cell of a power of two, each ring twice the one inside, a hole where the finer ring stands, the outer ring\'s edge past the horizon', () => {
  const F = frameOfShot('groundRace'), cells = F.grids.map((g) => g.g);
  for (let k = 1; k < cells.length; k++) assert.ok(Math.abs(cells[k] / cells[k - 1] - 2) < 1e-9);
  assert.equal(F.grids[0].hole, null); assert.deepEqual(F.grids[1].hole.length, 4);
  const plan = planGround({ body: F.body, tex: F.tex, grids: F.grids, eyeB: F.eyeB, nearAlt: F.nearAlt, rockC: ROCK_C, lamps: [] });
  assert.ok(plan.ok, plan.reason); assert.equal(plan.slots.length, F.grids.length);
  assert.ok(F.grids.length <= MAX_GRIDS, 'the block holds the rings of a low eye on a big world');
});

test('a ring with water in it (a coast, a river) is the card\'s now (stage 3b); more lamps than the block holds; dry ground on a world with seas is drawn by the card', () => {
  const c = frameOfShot('groundCoast'), planC = planGround({ body: c.body, tex: c.tex, grids: c.grids, eyeB: c.eyeB, nearAlt: c.nearAlt, rockC: ROCK_C, lamps: [] });
  // (GPU stage 3b: a ring with sea or a river is the card's now: the plan is ok and the wet rings say so; tests/gpu-coast.test.mjs holds the water's own checks)
  assert.equal(planC.ok, true); assert.ok(planC.slots.some((s) => s.S.wet), 'a wet ring');
  const d = frameOfShot('groundPlants');
  assert.ok(d.body.seas, 'Earth has seas');
  const planD = planGround({ body: d.body, tex: d.tex, grids: d.grids, eyeB: d.eyeB, nearAlt: d.nearAlt, rockC: ROCK_C, lamps: [] });
  assert.ok(planD.ok, planD.reason);
  const lamps = Array.from({ length: MAX_LAMPS + 1 }, () => ({ p: [0, 0, 0], d: [0, 0, 1], range: 10, k: 1 }));
  const many = planGround({ body: d.body, tex: d.tex, grids: d.grids, eyeB: d.eyeB, nearAlt: d.nearAlt, rockC: ROCK_C, lamps });
  assert.equal(many.ok, false); assert.match(many.reason, /lamps/);
  assert.equal(MAX_LAMPS, SEA_LAMP.max, 'the same racers\' lamps as the sea\'s');
  assert.equal(canDrawGround({ body: d.body, grids: d.grids, lamps: [] }, planD.slots.map((s) => s.S)).ok, true);
});

// ── 2. the grain's phase and the light ──
test('the grain is laid where the processor lays it: for points over a hundred triangles of each ring, the card\'s texel (the record\'s phase and the offsets, taken the way the shader takes them) is the processor\'s (render.js ground(), Raster.tri), for both grains', () => {
  const F = frameOfShot('groundRace'), { body } = F, Rm = body.R * 1000, grids = F.grids;
  const Tmax = pow2(grids[grids.length - 1].g * 4000), u0 = Math.floor((grids[0].cu * Rm) / Tmax) * Tmax, w0 = Math.floor((grids[0].cv * Rm) / Tmax) * Tmax, FOCAL = 222;
  let checked = 0, bad = 0, badB = 0;
  const grain = grainFor(body.b.type), broad = grainBroad(body.b.type);
  for (const g of grids) {
    const S = staticTris(body, F.tex, g, F.nearAlt, ROCK_C), n = g.n, vx = new Float64Array(n * n * 3);
    for (let i = 0; i < n * n; i++) for (let d = 0; d < 3; d++) vx[i * 3 + d] = (g.pos[i * 3 + d] - F.eyeB[d]) * 1000;
    const ringTile = pow2(g.g * 4000), out = new Float32Array(TRIS * DYN_TEXELS * 4), drawn = frameRecords(body, g, S, vx, { focal: FOCAL }, { Rm, u0, w0 }, ringTile, out, 0);
    assert.ok(drawn > 0 && drawn <= TRIS);
    const step = g.g / body.R, half = CELLS / 2;
    for (let t = 0; t < TRIS; t += 5) {
      if (out[t * 12 + 8] < 0.5) continue;
      const p = S.idx[t * 3], q = S.idx[t * 3 + 1], s = S.idx[t * 3 + 2], tf = S.tf[t];
      // the processor's, as render.js lays it (the tile by the nearest corner, the corners' texels by the grid's coordinates, the cell's turn)
      const dm = Math.min(Math.hypot(vx[p * 3], vx[p * 3 + 1], vx[p * 3 + 2]), Math.hypot(vx[q * 3], vx[q * 3 + 1], vx[q * 3 + 2]), Math.hypot(vx[s * 3], vx[s * 3 + 1], vx[s * 3 + 2]));
      const tile = Math.max(0.5, Math.min(ringTile, pow2((2 * GRAIN * Math.max(0.5, dm)) / FOCAL)));
      assert.equal(tile, tileFor(dm, FOCAL, ringTile));
      const uvAt = (i) => {
        let u = ((g.cu + ((i % n) - half) * step) * Rm - u0) / tile * GRAIN, v = ((g.cv + (((i / n) | 0) - half) * step) * Rm - w0) / tile * GRAIN;
        if (tf.sw) { const x = u; u = v; v = x; }
        if (tf.fu) u = -u;
        if (tf.fv) v = -v;
        return [u + tf.ou, v + tf.ov];
      };
      const A = uvAt(p), B = uvAt(q), C = uvAt(s), m = tf.m;
      for (const [w1, w2] of [[0.2, 0.3], [0.5, 0.1], [0.1, 0.7]]) {
        const tu = A[0] + w1 * (B[0] - A[0]) + w2 * (C[0] - A[0]), tv = A[1] + w1 * (B[1] - A[1]) + w2 * (C[1] - A[1]);
        // Raster.tri: the whole part toward zero, wrapped; the second grain's by the matrix (the offsets lifted clear of zero)
        let ix = tu | 0, iy = tv | 0; ix %= 64; if (ix < 0) ix += 64; iy %= 64; if (iy < 0) iy += 64;
        const ref1 = grain.data[iy * 64 + ix];
        const c2 = (((m[0] * tu + m[1] * tv + m[4] + (1 << 22)) | 0) & 63), r2 = (((m[2] * tu + m[3] * tv + m[5] + (1 << 22)) | 0) & 63), ref2 = (ref1 * broad.data[(r2 << 6) + c2]) >> 7;
        // the card's: the record's phase plus the offsets, the next texel up where the triangle lies at negative texels (the shader)
        const o = t * 12, du = w1 * out[o + 4] + w2 * out[o + 6], dv = w1 * out[o + 5] + w2 * out[o + 7];
        const negU = out[o + 10] > 0.5, negV = out[o + 11] > 0.5, gu = out[o] + du, gv = out[o + 1] + dv;
        const cx = (negU ? Math.ceil(gu) : Math.floor(gu)) & 63, cy = (negV ? Math.ceil(gv) : Math.floor(gv)) & 63;
        const card1 = grain.data[cy * 64 + cx];
        const su = out[o + 2] + m[0] * du + m[1] * dv, sv = out[o + 3] + m[2] * du + m[3] * dv, card2 = (card1 * broad.data[((Math.floor(sv) & 63) << 6) + (Math.floor(su) & 63)]) >> 7;
        checked++; if (card1 !== ref1) bad++; if (card2 !== ref2) badB++;
      }
    }
  }
  assert.ok(checked > 400);
  assert.ok(bad / checked < 0.01, `first grain: ${bad} of ${checked} texels differ`);
  assert.ok(badB / checked < 0.02, `second grain: ${badB} of ${checked} texels differ`);
});

test('the triangles drawn are the processor\'s: out of the finer ring\'s hole, facing the eye (its own test, in float64), the same count as the processor draws a frame', () => {
  for (const name of ['groundRace', 'groundRover', 'groundNight']) {
    const F = frameOfShot(name), q = new SpaceRenderer(); q.render(null, { ...F.shot.opts(false), post: undefined }, 1);
    const Rm = F.body.R * 1000, Tmax = pow2(F.grids[F.grids.length - 1].g * 4000), u0 = Math.floor((F.grids[0].cu * Rm) / Tmax) * Tmax, w0 = Math.floor((F.grids[0].cv * Rm) / Tmax) * Tmax;
    let total = 0;
    for (const g of F.grids) {
      const S = staticTris(F.body, F.tex, g, F.nearAlt, ROCK_C), n = g.n, vx = new Float64Array(n * n * 3);
      for (let i = 0; i < n * n; i++) for (let d = 0; d < 3; d++) vx[i * 3 + d] = (g.pos[i * 3 + d] - F.eyeB[d]) * 1000;
      total += frameRecords(F.body, g, S, vx, { focal: q.R.focal }, { Rm, u0, w0 }, pow2(g.g * 4000), new Float32Array(TRIS * DYN_TEXELS * 4), 0);
    }
    assert.equal(total, q.stats.groundTris, `${name}: the card's triangles against the processor's`);
  }
});

test('the light is the processor\'s: the shader\'s per-triangle terms are the lighting.js functions\' GLSL twins (sunSoft, the lamps\' cone and range) with the processor\'s own constants, and the haze toward the star is the air\'s lobe', () => {
  for (const fn of ['lsSunSoft', 'lsCone', 'lsRange', 'fsFwd']) assert.ok(GROUND_VS.includes(fn) || GLSL_LIGHT.includes(fn), fn);
  assert.ok(GROUND_VS.includes('lsSunSoft((lam * 1.2 - 0.09) / 1.05)'), 'render.js ground(): sunSoft((lam * 1.2 - 0.09) / 1.05)');
  assert.ok(GROUND_VS.includes('0.06 + lsSunSoft'), 'the starlight floor');
  assert.ok(GROUND_VS.includes('lsCone(dot(v, b.xyz) / dl, 0.3125, 0.9375)') && GROUND_VS.includes('+ 0.3, 0.0, 1.0)'), 'the lamps\' cone and face');
  assert.ok(GROUND_VS.includes('1.6') && GROUND_VS.includes('1.2'), 'the haze\'s power and reach');
  assert.ok(ROCK_VS.includes('0.18 + 0.95 * lsSunSoft((lam * 1.2 - 0.09) / 1.05) + 0.1 *') && ROCK_VS.includes('* 0.35'), 'detail(): a rock facet\'s light and dust');
  assert.ok(PLANT_VS.includes('0.12 + 0.95 * lam'), 'detail(): a plant face\'s light');
  assert.ok(GROUND_FS.includes('>> 7') && GROUND_FS.includes('/ 128.0'), 'Raster.tri: the second grain\'s (a * b) >> 7 and the tint over 128');
});

// ── 3. the rocks and the plants ──
test('a rock\'s facets are the ones the processor draws and the wheels stand on: the shader\'s corner indices (feet, shoulders, crown) and tint rows are the processor\'s for every N, near and far', () => {
  // (the shader's facet f of N: near: k = f / 3, t = f % 3 -> (k, k1, N + k1), (k, N + k1, N + k), (N + k, N + k1, top); far: (f, f + 1, top); tints: near f, far 3N + f)
  const facet = (N, f, near) => {
    const top = 2 * N;
    if (near) { const k = Math.floor(f / 3), t = f % 3, k1 = (k + 1) % N; return t === 0 ? [k, k1, N + k1] : t === 1 ? [k, N + k1, N + k] : [N + k, N + k1, top]; }
    return [f, (f + 1) % N, top];
  };
  let seen = new Set();
  for (let i = 0; i < 60; i++) for (const kind of ['boulder', 'stone']) {
    const rk = rockOf(kind, i, i * 3 + 1, 77), N = rk.N;
    seen.add(N);
    assert.ok(rk.hi.length <= MAX_FACETS && rk.verts.length === 2 * N + 1 && rk.tint.length === rk.hi.length + rk.lo.length);
    rk.hi.forEach((tri, f) => assert.deepEqual(facet(N, f, true), tri));
    rk.lo.forEach((tri, f) => assert.deepEqual(facet(N, f, false), tri));
    const row = packShape(rk, new Float32Array(SHAPE_W * 4));
    assert.equal(row[SHAPE_HEAD * 4], N); assert.ok(Math.abs(row[SHAPE_HEAD * 4 + 1] - rk.peak) < 1e-5);
    rk.verts.forEach((v, k) => v.forEach((x, d) => assert.ok(Math.abs(row[k * 4 + d] - x) < 1e-5)));
    rk.tint.forEach((t, k) => t.forEach((x, d) => assert.ok(Math.abs(row[(SHAPE_TINT + k) * 4 + d] - x) < 1e-6)));
  }
  assert.ok([5, 6, 7, 8].every((n) => seen.has(n)), 'every N a boulder has');
  assert.equal(SHAPE_TINT + 4 * 8, 49, 'the table\'s row holds a boulder\'s 17 corners and 32 tints before the header'); assert.equal(SHAPE_HEAD, 49);
});

test('the rocks and plants the card is handed are the processor\'s detail(): the same cells, the same seeds, the same shapes; each rock stands where rockdrive.js finds it (the crown is what the wheels meet)', () => {
  const F = frameOfShot('groundRover'), body = F.body, r = new SpaceRenderer();
  const sink = { rocks: [], plants: [] };
  const eyeB = F.eyeB, Lb = rotate(v3.norm(v3.mul(body.c, -1)), body.axis, -body.spin), overG = Math.max(0, F.near.alt - relief(body, F.nb));
  r.detail(body, eyeB, Lb, { land: [160, 90, 60], dark: [90, 50, 40] }, F.o, overG, F.tex, { sink });
  const cpu = new SpaceRenderer(); cpu.render(null, { ...F.shot.opts(false) }, 1);
  assert.ok(sink.rocks.length > 100, `${sink.rocks.length} rocks`);
  assert.equal(r.stats.detail, sink.rocks.length + sink.plants.length, 'every thing found is noted, none drawn');
  // (the processor's own count of things drawn: the same cells; the palette doesn't change which)
  assert.equal(cpu.stats.detail, sink.rocks.length + sink.plants.length);
  // the places: a boulder alone in its neighborhood stands on the relief at its place, and the rock height the wheels find over it is its own facets' (rockTop = rockHeight over the cell's own place)
  let checked = 0;
  for (const a of sink.rocks) {
    if (a.it.rock !== a.rk || a.key.startsWith('stone')) continue;
    if (sink.rocks.some((b) => b !== a && v3.len(v3.sub(b.rel, a.rel)) < 40)) continue;
    const top = rockTop(body, a.it.nn) * 1000, mine = rockHeight(a.rk, 0, 0);
    assert.ok(Math.abs(top - mine) < 0.02, `a boulder's crown over its place: the wheels find ${top.toFixed(3)} m, the card draws ${mine.toFixed(3)} m`);
    // (its place: the ground there is the relief, the instance's offset from the eye is that point's)
    const g = v3.mul(a.it.nn, body.R + relief(body, a.it.nn)), rel = v3.mul(v3.sub(g, F.eyeB), 1000);
    assert.ok(v3.len(v3.sub(rel, a.rel)) < 1e-6);
    checked++;
  }
  assert.ok(checked >= 3, `${checked} isolated boulders checked`);
  // the instance table: place, slot, axes, near flag, tile, offsets, colors
  const out = new Float32Array(INST_TEXELS * 4), a = sink.rocks[0];
  packRock(a, 7, out, 0);
  assert.equal(out[3], 7); assert.equal(out[7], a.sc === undefined ? (a.near ? 1 : 0) : Math.round(a.sc * 255) * 256 + (a.near ? Math.max(1, Math.round(a.w * 255)) : 0)); /* (the seamless look's: a rock carries its growth and its near shape's weight in the flag: tests/near-ground-seamless.test.mjs) */ assert.ok(Math.abs(out[11] - a.tile) < 1e-6 && Math.abs(out[15] - a.it.h2 * 64) < 1e-4 && Math.abs(out[19] - a.it.h1 * 64) < 1e-4);
  assert.ok([0, 1, 2].every((d) => Math.abs(out[d] - a.rel[d]) < 1e-3 && Math.abs(out[4 + d] - a.it.east[d]) < 1e-6 && Math.abs(out[16 + d] - a.c0[d]) < 1e-4));
});

test('the shape table gives a rock a row once and the least recently drawn one up when it is full; plants are written whole', () => {
  const T = new ShapeTable(4);
  T.begin();
  const a = T.slot('a'), b = T.slot('b'), c = T.slot('c'), d = T.slot('d');
  assert.deepEqual([a, b, c, d].map((x) => x.slot), [0, 1, 2, 3]); assert.ok([a, b, c, d].every((x) => x.fresh));
  assert.equal(T.slot('a').fresh, false);
  assert.equal(T.slot('e').slot, -1, 'every row used this frame: none to give');
  T.begin(); T.slot('a'); T.slot('c');
  const e = T.slot('e'); assert.equal(e.fresh, true); assert.ok([1, 3].includes(e.slot), 'a row not drawn this frame');
  assert.equal(T.map.has(T.keys[e.slot]), true);
  const out = new Float32Array(INST_TEXELS * 4);
  packPlant({ rel: [1, 2, 3], s0: 2.5, east: [1, 0, 0], tree: true, north: [0, 1, 0], a: 1.2, nn: [0, 0, 1], c: [38, 84, 36] }, out, 0);
  assert.deepEqual([...out], [1, 2, 3, 2.5, 1, 0, 0, 1, 0, 1, 0, 1.2000000476837158, 0, 0, 1, 0, 38, 84, 36, 0]);
});

// ── 4. the decision and the fallback ──
test('the near ground is asked for by the settings (o.post.ground): RENDERER on GPU and a real card; a software card keeps it on the processor unless the address says ?gpuground=1 (gpuGroundWanted)', () => {
  assert.equal(gpuGroundWanted({ path: 'gpu', softwareGpu: false }, ''), true);
  assert.equal(gpuGroundWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu'), false);
  assert.equal(gpuGroundWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu&gpuground=1'), true);
  assert.equal(gpuGroundWanted({ path: 'software' }, '?gpuground=1'), false);
  assert.equal(gpuGroundWanted(null, ''), false);
});

test('a card that is lost, fails, has no drawer or is not asked for gives the same frame from the processor: the same bytes as SOFTWARE, colors and depths, in every scene', () => {
  for (const name of Object.keys(SHOTS)) {
    const shot = SHOTS[name], soft = draw(new SpaceRenderer(), shot, {});
    let calls = 0;
    setGpuGroundForTest({ drawGround: () => { calls++; return false; } });
    try {
      // (asked for, the card says no: lost under the frame, an error: the processor draws it, the hook has touched nothing)
      const r = new GraphicsRenderer(), a = draw(r, shot, { ...POST, ground: true });
      assert.ok(same(a, soft), `${name}: the processor drew it, byte for byte`);
      // (stage 3b: the coast is asked of the card like any other ground)
      if (false) { /* the coast's old case */ } else { assert.equal(calls, 1, `${name}: the card was asked once`); assert.equal(r.stats.gpuGround.ok, false); assert.match(r.stats.gpuGround.reason, /card failed/); }
      // (not asked for: the card is never called)
      calls = 0;
      assert.ok(same(draw(new GraphicsRenderer(), shot, { ...POST, ground: false }), soft)); assert.equal(calls, 0);
      // (no GPU at all: the processor's renderer, as ever)
      assert.ok(same(draw(new GraphicsRenderer(), shot, { ...POST, gpu: false, ground: true }), soft)); assert.equal(calls, 0);
    } finally { setGpuGroundForTest(undefined); }
    // (no drawer at all: the shader would not build, or no card was made)
    setGpuGroundForTest(null);
    try { const r = new GraphicsRenderer(); assert.ok(same(draw(r, shot, { ...POST, ground: true }), soft), `${name}: no drawer`); assert.equal(r.stats.gpuGround.reason, 'no drawer'); } finally { setGpuGroundForTest(undefined); }
  }
});

test('the hook hands the card the frame\'s plan (the rings, the rocks and plants, the lens, the lamps) and leaves the processor\'s mesh and detail out of it, the herds aside; a stats record says what it drew', () => {
  const seen = [];
  setGpuGroundForTest({ drawGround: (R, run) => { seen.push(run); return true; }, last: { draws: 3, bytes: 1234, grids: 15, tris: 3429, rocks: 3, plants: 4 } });
  try {
    const r = new GraphicsRenderer();
    r.render(null, { ...SHOTS.groundPlants.opts(true), post: { ...POST, ground: true } }, 1);
    assert.equal(seen.length, 1);
    const run = seen[0];
    assert.ok(run.plan.ok && run.plan.slots.length >= 12 && run.view.W === r.R.w && run.view.focal === r.R.focal && run.sink.rocks.length > 50 && run.sink.plants.length > 500);
    assert.equal(run.c.lamps.length, 0); assert.ok(run.c.landC && run.origin.Rm > 0);
    assert.equal(r.stats.gpuGround.ok, true); assert.equal(r.stats.gpuGround.draws, 3); assert.equal(r.stats.groundTris, 3429);
    // (the mesh was not drawn by the processor: the raster holds the sky alone where the ground is; the herds are the processor's own)
    const soft = new SpaceRenderer(); soft.render(null, { ...SHOTS.groundPlants.opts(false) }, 1);
    assert.equal(soft.stats.detail, r.stats.detail, 'every thing is accounted for: the rocks and plants noted for the card, the herds drawn by the processor');
    // (the near ground and a lamp: the racer's lamps reach the card in the eye's meters)
    seen.length = 0;
    r.render(null, { ...SHOTS.groundNight.opts(true), post: { ...POST, ground: true } }, 1);
    assert.equal(seen[0].c.lamps.length, 2); assert.ok(seen[0].c.lamps.every((l) => l.p.every(Number.isFinite) && l.range > 0));
  } finally { setGpuGroundForTest(undefined); }
});

test('the parity scenes run: each goes through the hook as the game does, asks the card for its ground (a coast: not) and every one has its own kind of ground to show', () => {
  const names = Object.keys(SHOTS);
  for (const n of ['groundRace', 'groundSunset', 'groundPlants', 'groundDomes', 'groundRover', 'groundNight', 'groundHandoff', 'groundCoast']) assert.ok(names.includes(n), n);
  const seen = {};
  setGpuGroundForTest({ drawGround: (R, run) => { seen.run = run; return false; } });
  try {
    for (const n of names) {
      seen.run = null;
      const r = new GraphicsRenderer(); r.render(null, { ...SHOTS[n].opts(true), post: { ...POST, ground: true } }, 1);
      assert.ok(seen.run && seen.run.plan.ok, n); // (stage 3b: the coast too)
      if (n === 'groundHandoff') assert.equal(seen.run.sink.rocks.length + seen.run.sink.plants.length, 0, 'too high for the rocks');
    }
  } finally { setGpuGroundForTest(undefined); }
});

test('one GPU frame, the ground drawn after the world\'s ball: the order is kept as the processor has it unless the card will draw the ground in the one frame (groundLate), when the ball is drawn first (it sits behind the mesh everywhere)', () => {
  const order = [];
  class Spy extends GraphicsRenderer {
    sphereFill(S, o) { order.push('ball'); return super.sphereFill(S, o); }
    ground(near, o, air) { order.push('ground'); return super.ground(near, o, air); }
  }
  setGpuGroundForTest({ drawGround: () => false });
  try {
    // (no frame: the order is the processor's, ground then ball)
    new Spy().render(null, { ...SHOTS.groundRover.opts(true), post: { ...POST, ground: true } }, 1);
    const at = order.indexOf('ground'); assert.ok(at >= 0 && order[at + 1] === 'ball', 'the ground, then the ground\'s world\'s ball');
    // (the plan is made early, once: asked, the order is changed only where the card can draw the ground, and only in the one frame)
    const r = new GraphicsRenderer();
    for (const [name, late] of [['groundRover', true], ['groundRace', true], ['groundPlants', true], ['groundCoast', true], ['groundHandoff', true]]) {
      const o = { ...SHOTS[name].opts(true), post: { ...POST, ground: true } }, near = new SpaceRenderer().groundBody(o);
      r.F = null; assert.equal(r.groundLate(near, o, null), false, `${name}: no frame, not late`);
      r.F = {}; r.o = o; assert.equal(r.groundLate(near, o, null), late, `${name}: late ${late}`);
      assert.equal(!!r.gplan, late);
      r.F = null; r.gplan = null;
    }
    r.F = {}; const o2 = { ...SHOTS.groundRover.opts(true), post: { ...POST, ground: false } };
    assert.equal(r.groundLate(new SpaceRenderer().groundBody(o2), o2, null), false, 'not asked for: not late'); r.F = null;
    // (late: the ball first, the ground after it)
    order.length = 0;
    class Late extends Spy { groundLate() { return true; } }
    new Late().render(null, { ...SHOTS.groundRover.opts(true), post: { ...POST, ground: true } }, 1);
    const g = order.indexOf('ground'), balls = order.slice(0, g).length;
    assert.ok(g > 0 && balls > 0 && order.lastIndexOf('ball') < g, 'the ground drawn after the ground\'s own world\'s ball, the last of them');
  } finally { setGpuGroundForTest(undefined); }
});

// ── 5. nothing is the picture's size ──
test('the rings, their tables and the plan are the same at a render scale of 1, 2 and 3: what changes with the lens is the grain\'s tile (the processor chooses it by the focal length, two pixels to a texel), and nothing is 320 x 180', () => {
  const F = frameOfShot('groundRace'), plan1 = planGround({ body: F.body, tex: F.tex, grids: F.grids, eyeB: F.eyeB, nearAlt: F.nearAlt, rockC: ROCK_C, lamps: [] }), plan2 = planGround({ body: F.body, tex: F.tex, grids: F.grids, eyeB: F.eyeB, nearAlt: F.nearAlt, rockC: ROCK_C, lamps: [] });
  assert.equal(plan1.slots.length, plan2.slots.length); plan1.slots.forEach((s, k) => assert.equal(s.S, plan2.slots[k].S, 'the static tables are made once and kept with the grid'));
  assert.equal(tileFor(100, 222, 1e6) * 2, tileFor(100, 111, 1e6));
  assert.equal(tileFor(100, 444, 1e6) * 2, tileFor(100, 222, 1e6));
  for (const src of [GROUND_VS, GROUND_FS, ROCK_VS, ROCK_FS, PLANT_VS, FLAT_FS]) assert.ok(!/\b(320|180)\b/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'no 320 or 180 in a shader');
  // (the same ground at two scales: the same triangles drawn, the grain finer by the focal length)
  const a = new SpaceRenderer(), b = new SpaceRenderer(); a.render(null, { ...SHOTS.groundRover.opts(false) }, 1); b.render(null, { ...SHOTS.groundRover.opts(false) }, 2);
  assert.equal(a.stats.groundTris, b.stats.groundTris);
});

// ── 6. the block and the shaders ──
test('the block: its layout is one set of names the shaders\' #defines are made from; the lamps, the rings\' middles and the light are where the layout says; the rocks\' and plants\' tables are five texels an instance', () => {
  const F = frameOfShot('groundNight'), body = F.body, c = { body, eyeB: F.eyeB, fB: [0, 0, 1], rB: [1, 0, 0], uB: [0, 1, 0], Lb: [0.6, 0, 0.8], atmo: 0.5, hazeC: [100, 120, 150], dust: 1, hor: 77, air: null, lamps: [{ p: [1, 2, 3], d: [0, 0, 1], range: 40, k: 0.9 }], landC: [100, 90, 80] };
  const plan = planGround({ body, tex: F.tex, grids: F.grids, eyeB: F.eyeB, nearAlt: F.nearAlt, rockC: ROCK_C, lamps: c.lamps });
  const B = packGround(c, { W: 320, H: 180, focal: 222 }, { slots: plan.slots.map((s, k) => ({ ...s, layer: k })) }, new Float64Array(GROUND_FLOATS)), g = (j, k) => B[j * 4 + k];
  assert.equal(SH.N, GROUND_VEC4); assert.equal(SH.GRIDS + MAX_GRIDS + 2 * MAX_LAMPS + 4 * MAX_GRIDS, SH.N); /* (+ 4 * MAX_GRIDS: the crisp look's three vec4s a ring, after the lamps, and the seamless look's morph row) */ assert.equal(GROUND_FLOATS, GROUND_VEC4 * 4);
  assert.deepEqual([g(SH.VIEW, 0), g(SH.VIEW, 1), g(SH.VIEW, 2)], [320, 180, 222]);
  assert.deepEqual([g(SH.LB, 0), g(SH.LB, 1), g(SH.LB, 2), g(SH.LB, 3)], [0.6, 0, 0.8, 0.5]);
  assert.equal(g(SH.NL, 0), 1); assert.deepEqual([g(SH.LAMPS, 0), g(SH.LAMPS, 3), g(SH.LAMPS + 1, 2), g(SH.LAMPS + 1, 3)], [1, 40, 1, 0.9]);
  // (the haze's strength with no air round the eye: atmo x 0.8 x 0.4; its color half)
  assert.ok(Math.abs(g(SH.HZ, 1) - 0.5 * 0.8 * 0.4) < 1e-12 && g(SH.HZ, 3) === 1 && g(SH.HZ, 0) === 77);
  assert.deepEqual([g(SH.HZC, 0), g(SH.HZC, 1), g(SH.HZC, 2)], [50, 60, 75]);
  // (a ring's middle, eye-relative, in meters, and its layer)
  plan.slots.forEach((s, k) => { for (let d = 0; d < 3; d++) assert.ok(Math.abs(g(SH.GRIDS + k, d) - (s.S.Pc[d] - F.eyeB[d]) * 1000) < 1e-9); assert.equal(g(SH.GRIDS + k, 3), k); });
  for (const src of [GROUND_VS, GROUND_FS, ROCK_VS, ROCK_FS, PLANT_VS, FLAT_FS]) {
    assert.ok(src.startsWith('#version 300 es'));
    for (const m of src.matchAll(/\bSH_[A-Z0-9]+\b/g)) assert.ok(src.includes(`#define ${m[0]} `), `${m[0]} is defined`);
  }
  assert.ok(GROUND_VS.includes(`#define SH_GRIDS ${SH.GRIDS}`) && GROUND_VS.includes(`#define GR_N ${GROUND_VEC4}`) && GROUND_VS.includes(`#define TRIS ${TRIS}`));
  assert.equal(STAT_TEXELS, 17); /* (the crisp look adds texels 7 to 11: heights, river shares, smooth normals; the seamless look 12 to 16: the morph's targets and places) */ assert.equal(DYN_TEXELS, 3); assert.equal(INST_TEXELS, 5);
  assert.ok(MAX_GRIDS * TRIS <= 8192, 'the records fit the smallest texture a card must have');
});

test('the frame\'s records are three texels a triangle and the grain\'s phase is held small: every phase is under 64 texels, the offsets of a triangle\'s corners under a few hundred, so a float32 carries them exactly enough', () => {
  const F = frameOfShot('groundRace'), Rm = F.body.R * 1000, Tmax = pow2(F.grids[F.grids.length - 1].g * 4000), u0 = Math.floor((F.grids[0].cu * Rm) / Tmax) * Tmax, w0 = Math.floor((F.grids[0].cv * Rm) / Tmax) * Tmax;
  let worstOff = 0;
  for (const g of F.grids) {
    const S = staticTris(F.body, F.tex, g, F.nearAlt, ROCK_C), n = g.n, vx = new Float64Array(n * n * 3);
    for (let i = 0; i < n * n; i++) for (let d = 0; d < 3; d++) vx[i * 3 + d] = (g.pos[i * 3 + d] - F.eyeB[d]) * 1000;
    const out = new Float32Array(TRIS * DYN_TEXELS * 4);
    frameRecords(F.body, g, S, vx, { focal: 222 }, { Rm, u0, w0 }, pow2(g.g * 4000), out, 0);
    for (let t = 0; t < TRIS; t++) {
      if (out[t * 12 + 8] < 0.5) continue;
      for (let k = 0; k < 4; k++) assert.ok(out[t * 12 + k] >= 0 && out[t * 12 + k] < 64.0001, 'a phase is held to a tile');
      for (let k = 4; k < 8; k++) worstOff = Math.max(worstOff, Math.abs(out[t * 12 + k]));
    }
  }
  assert.ok(worstOff < 400, `the corners' offsets: ${worstOff.toFixed(0)} texels at the most`);
});
