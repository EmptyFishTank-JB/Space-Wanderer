// The Beetle's drive-out profile (docs/perf/drive-profile/README.md): the section timer the tool cuts a frame with (processor and card times by part, no readback), the tool's sorting of a
// profile into parts, and the processor cuts it led to, each the same picture as before: the volume's cloud shade from a lattice kept between frames (within a level of the direct sums), a near
// ring's frame records kept for the triangles whose tile and facing are unchanged (the same records as a fresh ring's), the grids asked twice a frame made once and their pinned rims kept, the
// near rings made ahead of the eye (the very grids and statics the frame takes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSectionTimer, summarize } from '../src/bench/section-timer.js';
import { partOfFrame, rankProfile, PART_METHODS } from '../tools/drive-profile-parts.mjs';
import { cloudShadeField, CloudShadeCache, CLOUD_NODES, CLOUD_NODES_H, STAR_TURN } from '../src/flight/gpu-clouds.js';
import { climateOf } from '../src/flight/gpu-cloud3d.js';
import { cloudOffOf } from '../src/flight/weather.js';
import { staticTris, staticTrisGen, staticsAhead, staticsOf, planGround, frameRecords, TRIS, DYN_TEXELS } from '../src/flight/gpu-ground.js';
import { groundGrids, groundGridsAhead, finestKey } from '../src/flight/ground.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { bodyTexture, FOCAL as F0 } from '../src/render/celestial.js';
import { rotate, relief, v3 } from '../src/flight/world3d.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { groundShots, groundPoint, lookFrom } from '../dev/gpu-ground-shots.js';
import { data } from './helpers.mjs';

// ───────── the section timer ─────────
/** A stand-in for a WebGL2 context with the timer query extension: each query's result is the "card time" queued into it (gl.work(ms) between begin and end), ready after `lag` polls. */
function fakeGl(lag = 1) {
  const qs = [];
  let open = null, polls = 0, disjoint = false;
  const ext = { TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb };
  return {
    QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2, qs,
    getExtension: (n) => (n === 'EXT_disjoint_timer_query_webgl2' ? ext : null),
    createQuery: () => ({ ns: 0, at: -1, deleted: false }),
    beginQuery: (t, q) => { assert.equal(open, null, 'one query open at a time'); open = q; },
    endQuery: () => { assert.ok(open, 'a query to end'); open.at = polls; qs.push(open); open = null; },
    deleteQuery: (q) => { q.deleted = true; },
    getParameter: (p) => (p === ext.GPU_DISJOINT_EXT ? disjoint : null),
    getQueryParameter: (q, p) => (p === 1 ? q.at >= 0 && polls - q.at >= lag : q.ns),
    work: (ms) => { if (open) open.ns += ms * 1e6; },
    tick: () => { polls++; },
    setDisjoint: (v) => { disjoint = v; },
    get open() { return open; },
  };
}

test('the section timer gives each moment of a frame to the innermost part open, its card time likewise by queries laid end to end, and the frame\'s queries add up to it', () => {
  let t = 0;
  const gl = fakeGl(1), T = createSectionTimer({ gl, now: () => t });
  assert.ok(T.available);
  T.beginFrame('f1');
  t += 1; gl.work(0.5); // other
  T.enter('ground'); t += 2; gl.work(1);
  T.enter('records'); t += 3; gl.work(2); T.leave();
  t += 1; gl.work(0.25); T.leave(); // ground again
  T.enter('feed', true); t += 1; T.enter('ground'); t += 4; gl.work(3); T.leave(); T.leave(); // (the feed takes in what it calls)
  t += 0.5;
  const r = T.endFrame();
  assert.equal(gl.open, null, 'no query left open');
  assert.deepEqual(r.cpu, { other: 1.5, ground: 3, records: 3, feed: 5 });
  assert.equal(r.total, 12.5);
  assert.deepEqual(r.calls, { ground: 1, records: 1, feed: 1 }, 'the ground inside the feed is the feed\'s');
  assert.deepEqual(T.poll(), [], 'not ready yet: nothing waits');
  gl.tick();
  const [c] = T.poll();
  assert.equal(c.tag, 'f1');
  assert.deepEqual(c.card, { other: 0.5, ground: 1.25, records: 2, feed: 3 });
  assert.equal(c.total, 6.75);
  assert.ok(gl.qs.every((q) => q.deleted), 'every query let go once read');
});

test('a card without the extension gives processor times only; a disjoint event drops the frames waiting; wrap() puts a part round a method and undoes', () => {
  let t = 0;
  const T = createSectionTimer({ gl: { getExtension: () => null }, now: () => t });
  assert.equal(T.available, false);
  T.beginFrame(); T.enter('sky'); t += 2; T.leave(); assert.deepEqual(T.endFrame().cpu, { other: 0, sky: 2 });
  assert.deepEqual(T.poll(), []);
  const gl = fakeGl(0), U = createSectionTimer({ gl, now: () => t });
  U.beginFrame(); gl.work(1); U.endFrame();
  gl.setDisjoint(true); assert.deepEqual(U.poll(), []); assert.equal(U.notes.disjoint, 1); assert.equal(U.notes.pending, 0);
  gl.setDisjoint(false);
  class K { f(a) { t += a; return a * 2; } g() { throw new Error('boom'); } }
  const undo = U.wrap(K.prototype, 'f', 'models');
  U.wrap(K.prototype, 'g', 'models');
  assert.equal(U.wrap(K.prototype, 'nope', 'x'), null, 'a method it does not have: skipped');
  assert.equal(U.wrap(K.prototype, 'f', 'models'), null, 'wrapped once only');
  const k = new K();
  U.beginFrame(); assert.equal(k.f(3), 6); assert.throws(() => k.g(), /boom/); t += 1; const r = U.endFrame();
  assert.deepEqual(r.cpu, { other: 1, models: 3 }); assert.equal(r.calls.models, 2);
  undo(); U.beginFrame(); k.f(1); assert.deepEqual(U.endFrame().calls, {}, 'undone');
  const s = summarize([{ a: 1, b: 3 }, { a: 3 }, { a: 2, b: 1 }]);
  assert.deepEqual(Object.keys(s), ['a', 'b']);
  assert.equal(s.a.mean, 2); assert.equal(s.a.median, 2); assert.ok(Math.abs(s.a.share - 0.6) < 1e-9);
});

test('the tool sorts a profile\'s samples into the frame\'s parts by file and function, inside the game\'s frame only, the card\'s waits left out', () => {
  assert.equal(partOfFrame({ functionName: 'frameRecords', url: 'http://x/src/flight/gpu-ground.js' }), 'ground records');
  assert.equal(partOfFrame({ functionName: 'tileFor', url: 'http://x/src/flight/gpu-ground.js' }), 'ground');
  assert.equal(partOfFrame({ functionName: 'nearFrame', url: 'http://x/src/flight/flora.js' }), 'scatter');
  assert.equal(partOfFrame({ functionName: 'cloudShadeField', url: 'http://x/src/flight/gpu-clouds.js' }), 'clouds');
  assert.equal(partOfFrame({ functionName: 'texSubImage2D', url: '' }), 'gl calls');
  assert.equal(partOfFrame({ functionName: 'frame', url: 'http://x/src/flight/card-feed.js' }), 'feed');
  assert.equal(partOfFrame({ functionName: 'x', url: 'http://x/src/space/galaxy.js' }), 'other');
  const node = (id, functionName, url, children = []) => ({ id, callFrame: { functionName, url, lineNumber: 0 }, children });
  const p = { nodes: [node(1, '(root)', '', [2, 5]), node(2, 'frame', 'http://x/src/render/app.js', [3, 4, 6]), node(3, 'frameRecords', 'http://x/src/flight/gpu-ground.js'), node(4, 'drawImage', ''), node(5, 'idle', 'http://x/src/flight/flora.js'), node(6, 'nearFrame', 'http://x/src/flight/flora.js')],
    samples: [3, 3, 4, 5, 6], timeDeltas: [1000, 1000, 5000, 9000, 2000] };
  const r = rankProfile(p);
  assert.equal(r.totalMs, 4);
  assert.deepEqual(r.parts.map(([k, v]) => [k, v.ms]), [['ground records', 2], ['scatter', 2]], 'the wait and the sample outside the frame left out');
  for (const [url, cls, methods, part] of PART_METHODS) { assert.ok(url.startsWith('/src/') && cls && methods.length && part); }
});

// ───────── the volume's cloud shade from a lattice kept between frames ─────────
test('the volume\'s cloud shade read from the lattice kept between frames is the direct sums\' within one level over a drive, with far fewer evaluations; it is laid again when the star turns', async () => {
  const shots = await groundShots(data), sc = shots[0].scene, D2R = Math.PI / 180, b = sc.byId.earth, tex = bodyTexture(b.b, sc.texSeed);
  const view = { W: W0, H: H0, focal: F0 }, N = (CLOUD_NODES + 1) * (CLOUD_NODES_H + 1), rot = (v) => rotate(v, b.axis, -b.spin);
  const at = (la, ln, alt, f, Lturn = 0) => {
    const pt = groundPoint(b, la * D2R, ln * D2R, alt), c = lookFrom(b, pt, 60 + f * 0.8, 2 + Math.sin(f / 10)), L = rot(v3.norm(v3.mul(b.c, -1)));
    return { pt, c: { body: b, tex, eyeB: rot(v3.sub(c.p, b.c)), fB: rot(c.f), rB: rot(c.r), uB: rot(c.u), Lb: v3.norm(v3.add(L, v3.mul(v3.norm(v3.cross(L, [0, 0, 1])), Lturn))), overG: alt / 1000, cloudOff: cloudOffOf(b, 1000 + f / 60), clim: climateOf(b) } };
  };
  // (a sunlit place with cloud over it, seen from 300 m: the field has some range there)
  let place = null;
  for (let ln = 0; ln < 360 && !place; ln += 7) for (let la = -50; la <= 50 && !place; la += 10) {
    const { pt, c } = at(la, ln, 300, 0);
    if (pt.sun < 20) continue;
    const o = new Uint8Array(N);
    if (cloudShadeField(c, view, o) && new Set(o).size > 12) place = { la, ln };
  }
  assert.ok(place, 'a shaded place on Earth');
  const cache = new CloudShadeCache();
  let worst = 0, sum = 0, n = 0, values = new Set();
  for (let f = 0; f < 40; f++) {
    const { c } = at(place.la + f * 1e-5, place.ln + f * 2e-5, 300, f), A = new Uint8Array(N), B = new Uint8Array(N);
    const a = cloudShadeField(c, view, A), bb = cloudShadeField(c, view, B, cache);
    assert.equal(bb, a, 'the same answer to "any shade"');
    for (let k = 0; k < N; k++) { const d = Math.abs(A[k] - B[k]); worst = Math.max(worst, d); sum += d; n++; values.add(A[k]); }
  }
  assert.ok(values.size > 12, `the field has range (${values.size} values)`);
  assert.ok(worst <= 1, `within one level (${worst})`);
  assert.ok(sum / n < 0.05, `and nearly always equal (mean ${(sum / n).toFixed(3)})`);
  assert.ok(cache.made < 40 * N * 0.5, `lattice points worked out ${cache.made}, against ${40 * N} nodes`);
  const made = cache.made, key = cache.key;
  cloudShadeField(at(place.la, place.ln, 300, 40).c, view, new Uint8Array(N), cache);
  assert.equal(cache.key, key, 'the same lattice the next frame');
  cloudShadeField(at(place.la, place.ln, 300, 41, STAR_TURN * 2).c, view, new Uint8Array(N), cache);
  assert.notEqual(cache.key, key, 'laid again once the star has turned');
  assert.ok(cache.made > made);
  // (the sheet's one tap is not cached: the lattice is left alone)
  const sheet = { ...at(place.la, place.ln, 300, 42).c, clim: null }, k2 = cache.key, A = new Uint8Array(N), B = new Uint8Array(N);
  cloudShadeField(sheet, view, A); cloudShadeField(sheet, view, B, cache);
  assert.deepEqual(B, A); assert.equal(cache.key, k2);
});

// ───────── the ground's rings ─────────
async function groundSetup() {
  const shot = (await groundShots(data)).find((x) => x.name === 'groundRace'), o = shot.opts(false), R = new SpaceRenderer(), near = R.groundBody(o), body = near.body;
  const eyeB = rotate(v3.sub(o.cam.p, body.c), body.axis, -body.spin), nb = v3.norm(eyeB), alt = Math.max(0.0005, near.alt - relief(body, nb)), tex = bodyTexture(body.b, o.scene.texSeed);
  return { body, near, eyeB, nb, alt, tex, grids: groundGrids(body, nb, alt) };
}

test('a near ring\'s frame records, kept for the triangles whose tile and facing are what they were, are a fresh ring\'s records as the eye drives through it', async () => {
  const { body, near, eyeB, tex, grids } = await groundSetup();
  const pow2 = (v) => 2 ** Math.round(Math.log2(v)), Rm = body.R * 1000, Tmax = pow2(grids.at(-1).g * 4000), origin = { Rm, u0: Math.floor((grids[0].cu * Rm) / Tmax) * Tmax, w0: Math.floor((grids[0].cv * Rm) / Tmax) * Tmax };
  const vxOf = (g, d) => { const n = g.n, vx = new Float64Array(n * n * 3); for (let i = 0; i < n * n; i++) for (let k = 0; k < 3; k++) vx[i * 3 + k] = (g.pos[i * 3 + k] - eyeB[k]) * 1000 - d[k]; return vx; };
  let compared = 0, kept = 0;
  for (const gi of [0, 1, 2]) {
    const g = grids[gi], S = staticTris(body, tex, g, near.alt, [120, 100, 90]), tile = pow2(g.g * 4000), view = { focal: 222 };
    const L = TRIS * DYN_TEXELS * 4, out = new Float32Array(L * 2);
    for (let f = 0; f < 60; f++) {
      const vx = vxOf(g, [f * 0.4, f * 0.17 * Math.sin(f / 9), 0.02 * f]);
      const a = frameRecords(body, g, S, vx, view, origin, tile, out, TRIS); // (the second ring's rows of a table)
      if (S.recSig.vx[0] !== vx[0]) continue; // (held: the eye moved under the ring's hold, the records left as they were by design)
      if (f > 0) kept++;
      const fresh = new Float32Array(L), b = frameRecords(body, g, staticTris(body, tex, g, near.alt, [120, 100, 90]), vx, view, origin, tile, fresh, 0);
      assert.equal(a, b, `ring ${gi} frame ${f}: the count drawn`);
      for (let t = 0; t < TRIS; t++) {
        const o = t * 12, on = fresh[o + 8];
        assert.equal(out[L + o + 8], on, `ring ${gi} frame ${f} triangle ${t}: drawn or not`);
        // (a triangle not drawn has only its flag read; a drawn one its whole record)
        if (on) for (let k = 0; k < 12; k++) assert.equal(out[L + o + k], fresh[o + k], `ring ${gi} frame ${f} triangle ${t} texel ${k >> 2}.${k & 3}`);
      }
      compared++;
    }
  }
  assert.ok(compared > 100 && kept > 50, `${compared} frames compared, ${kept} made from kept records`);
});

test('the grids asked twice for the same eye are the first call\'s, and a ring\'s pinned rim, kept with its grid, is the one worked out afresh', async () => {
  const { body, nb, alt, grids } = await groundSetup();
  const again = groundGrids(body, nb, alt);
  assert.notEqual(again, grids, 'a list of its own (the caller may change it)');
  assert.equal(again.length, grids.length);
  again.forEach((g, k) => { assert.equal(g.pos, grids[k].pos); assert.equal(g.memo, grids[k].memo); assert.deepEqual(g.hole, grids[k].hole); });
  // (another eye a cell over: the grids it shares keep their rims; each rim is its vertices' midpoints)
  const moved = groundGrids(body, v3.norm(v3.add(nb, [grids[0].step * 3, 0, 0])), alt);
  for (const g of moved.slice(0, -1)) {
    assert.ok(g.stitched);
    const n = g.n;
    for (let i = 1; i < n - 1; i += 2) for (let q = 0; q < 3; q++) {
      const mid = (a, b2) => (g.pos[a * 3 + q] + g.pos[b2 * 3 + q]) / 2;
      assert.ok(Math.abs(g.pos[i * 3 + q] - mid(i - 1, i + 1)) < 1e-9 && Math.abs(g.pos[(i * n) * 3 + q] - mid((i - 1) * n, (i + 1) * n)) < 1e-9, 'the rim on its neighbors\' midpoints');
    }
  }
});

test('the rings ahead of the eye, made a slice at a time, are the very grids and statics the frame that crosses into them takes: it makes none', async () => {
  const { body, near, nb, alt, tex, grids } = await groundSetup();
  // (a ring's statics as a job are staticTris's, slice for slice)
  const g = grids[1], once = staticTris(body, tex, g, near.alt, [120, 100, 90]), job = staticTrisGen(body, tex, g, near.alt, [120, 100, 90]);
  let r, slices = 0; while (!(r = job.next()).done) slices++;
  assert.ok(slices >= 8, `${slices} slices`); assert.deepEqual(r.value.T, once.T); assert.deepEqual(r.value.idx, once.idx);
  // (an eye a few finest cells on, as a rover half a second ahead)
  const step = grids[0].step, nbA = v3.norm(v3.add(nb, [step * 5, step * 3, 0]));
  assert.notEqual(finestKey(body, nbA, alt), finestKey(body, nb, alt), 'another finest grid');
  const c = { body, tex, nearAlt: near.alt, rockC: [120, 100, 90], crisp: true, seabed: false };
  let ahead = null, calls = 0;
  while (!ahead) { ahead = groundGridsAhead(body, nbA, alt, performance.now() + 0.05); calls++; }
  while (!staticsAhead(c, ahead, performance.now() + 0.05)) calls++;
  assert.ok(calls > 3, `made over ${calls} calls`);
  const later = groundGrids(body, nbA, alt);
  assert.equal(later.length, ahead.length);
  later.forEach((g2, k) => { assert.equal(g2.pos, ahead[k].pos, `ring ${k}: the same vertices`); assert.ok(staticsOf(c, g2), `ring ${k}: its statics there`); });
  const before = staticsOf(c, later[0]), plan = planGround({ ...c, grids: later, eyeB: v3.mul(nbA, body.R + 0.002), lamps: [] });
  assert.ok(plan.ok); assert.equal(plan.slots[0].S, before, 'the plan takes the statics made ahead');
});

// ───────── the ships' cast shadows (kept as a check: a reuse of their arrays was tried and measured no faster) ─────────
test('the cast shadows are the same frame after frame and follow the eye as a fresh renderer works them out, for the Beetle and the racers (the shadows\' arrays were tried reused: no gain measured, left as they were)', async () => {
  const shots = (await groundShots(data)).filter((s) => ['groundRover', 'groundRace'].includes(s.name));
  assert.equal(shots.length, 2);
  for (const sh of shots) {
    const o = sh.opts(false), A = new SpaceRenderer();
    A.use(1);
    const first = JSON.stringify(A.shadowCasts(o));
    assert.ok(JSON.parse(first).some((c) => c.tris.length), `${sh.name}: something cast`);
    assert.equal(JSON.stringify(A.shadowCasts(o)), first, `${sh.name}: the same the second time`);
    // (the eye moved: the reused arrays hold the new frame's corners, as a fresh renderer works them out)
    const o2 = { ...o, cam: { ...o.cam, p: v3.add(o.cam.p, [0.0004, 0.0002, 0]) } }, B = new SpaceRenderer();
    B.use(1);
    const got = A.shadowCasts(o2), want = B.shadowCasts(o2);
    assert.equal(JSON.stringify(got), JSON.stringify(want), `${sh.name}: after a move`);
    assert.notEqual(JSON.stringify(got), first, `${sh.name}: and it moved`);
  }
});
