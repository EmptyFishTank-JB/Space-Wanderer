// Worlds made ready between frames (src/flight/world-prep.js, terrain.js jobs, celestial.js textureJob): the sliced builds reach
// the very result the whole build did (golden hashes taken from the whole builds before the slicing), each slice is short,
// the work a frame is held to its budget, the drainage's carving fades in, and the ground never changes once the player is low.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { terrainFor, terrainUnit, terrainJob, startRivers, stepRivers, settleRivers, riversState, facesGen, facesBuilt, fadeRivers, peekTerrain } from '../src/flight/terrain.js';
import { bodyTexture, textureJob, hiTextureJob, setLazyTextures, wantedTextures, textureReady, textureNow, HI_W, HI_H } from '../src/render/celestial.js';
import { prepTick, prepState, settleWorld, PREP, prepStats, resetPrepStats } from '../src/flight/world-prep.js';

const md5 = (a) => crypto.createHash('md5').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
const sim = (id, type = 'earth_like', radiusKm = 6371) => ({ id, type, kind: 'planet', radiusKm, atmosphere: 'thick', tempK: 288 });
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const DIRS = [[1, 0, 0], [0.3, 0.5, 0.8124], [-0.6, 0.2, 0.7746], [0, -1, 0], [0.1, 0.9, 0.4243]].map(unit);
const sceneOf = (b, sys, at = [0, 0, 0]) => ({ bodies: [{ id: b.id, texSeed: sys, R: b.radiusKm, c: at, b }] });
/** Time each step of a generator: [slices, worst ms, total ms]. */
function profile(g) { let n = 0, worst = 0, total = 0; for (;;) { const t = performance.now(), r = g.next(), d = performance.now() - t; n++; total += d; worst = Math.max(worst, d); if (r.done) return { n, worst, total, value: r.value }; } }

// golden: the whole builds' results, from the code before the slicing (heights, river raster, valley raster; the 384 map's colors and clouds)
const GOLD_RIV = { r: '5661bfed8018d9a723ce2d24bee6d6c7', vl: 'b6fcb33ee68cae59dd2eae5e6dc0836a', lakes: 9, h: ['-0.658478097', '-0.128130409', '-0.701008803', '0.078591414', '0.182325459'] };
const GOLD_TEX = { earth_like: ['36308aa0f865be53866807c5dc72046e', '31dd5c9eb21ce919404cace3300ae425'], rocky: ['28d2cbdcc17b0d237892e739db2995a3', '8b532977e649120346c3e8d9388ac075'] };

test('a world built in slices (plates, faces, drainage) is the world built whole', () => {
  const b = sim('g1'), job = terrainJob(b, 'goldSys');
  assert.ok(job, 'a plate world has a job');
  const pj = profile(job), P = peekTerrain(b, 'goldSys');
  assert.ok(P && P === pj.value, 'its plates are kept when the job is done');
  assert.ok(pj.n > 20, `plates in ${pj.n} slices`);
  assert.equal(riversState(P), 'idle'); assert.equal(facesBuilt(P), false);
  startRivers(P);
  assert.equal(riversState(P), 'building');
  assert.equal(terrainUnit(P, DIRS[0], false) < 0 || terrainUnit(P, DIRS[0], false) >= 0, true, 'heights asked while it builds do not start the whole build');
  assert.equal(riversState(P), 'building', 'still in slices');
  let ticks = 0, worst = 0;
  for (;;) { const t = performance.now(), done = stepRivers(P, 1.5); worst = Math.max(worst, performance.now() - t); ticks++; if (done) break; }
  assert.ok(facesBuilt(P), 'the faces came first');
  assert.equal(riversState(P), 'fading', 'the carving fades in once it lands');
  assert.ok(ticks > 100, `${ticks} frames' worth`);
  assert.ok(worst < 30, `longest frame ${worst.toFixed(1)} ms (the whole drainage took ~400)`); // (30, not 15: full-suite runs beside other jobs hit 16-17 ms; still far under the whole drainage's ~400)
  settleRivers(P); // (the carving fully in, to compare with the whole build's)
  assert.equal(md5(P.riv.r), GOLD_RIV.r); assert.equal(md5(P.riv.vl), GOLD_RIV.vl); assert.equal(P.riv.lakes, GOLD_RIV.lakes);
  assert.deepEqual(DIRS.map((d) => terrainUnit(P, d).toFixed(9)), GOLD_RIV.h);
});

test('each slice of every job is short', () => {
  const b = sim('s1');
  let worst = 0;
  const run = (g) => { const p = profile(g); worst = Math.max(worst, p.worst); return p; };
  const pj = run(terrainJob(b, 'sliceSys')), P = peekTerrain(b, 'sliceSys');
  const fj = run(facesGen(P));
  startRivers(P); const rj = run(P.rivJob);
  const tj = run(textureJob(b, 'sliceSys'));
  assert.ok(textureReady(b, 'sliceSys'));
  const hj = run(hiTextureJob(b, 'sliceSys'));
  for (const [name, p, whole] of [['plates', pj, 40], ['faces', fj, 40], ['drainage', rj, 350], ['texture', tj, 250], ['fine map', hj, 1500]]) assert.ok(p.worst < p.total / 8 || p.worst < 20, `${name}: worst slice ${p.worst.toFixed(1)} ms of ${p.total.toFixed(0)} total`);
  assert.ok(worst < 30, `no slice over 30 ms anywhere (worst ${worst.toFixed(1)}; CI machines are slow, the numbers on a quiet one are 2 to 4)`);
});

test('the texture built in slices is the whole build (golden hashes of the 384 x 192 maps), living and barren', () => {
  for (const type of ['earth_like', 'rocky']) {
    const b = sim(type === 'earth_like' ? 'e1' : 'r1', type, type === 'earth_like' ? 6371 : 4000);
    const pj = terrainJob(b, 'sysA'); if (pj) profile(pj);
    const P = terrainFor(b, 'sysA');
    if (P.living) { startRivers(P); profile(P.rivJob); settleRivers(P); } // (the textures were painted with the drainage whole)
    const j = textureJob(b, 'sysA'); assert.ok(j);
    const p = profile(j), t = p.value;
    assert.equal(md5(t.data), GOLD_TEX[type][0], `${type}: colors`); assert.equal(md5(t.clouds), GOLD_TEX[type][1], `${type}: clouds`);
    assert.equal(bodyTexture(b, 'sysA'), t, 'the cache has it');
    assert.equal(textureJob(b, 'sysA'), null, 'nothing more to do');
  }
});

test('the fine map: 1024 x 512, color and a height code that agrees with the base map\'s sea', () => {
  const b = sim('e1'), t = bodyTexture(b, 'sysA');
  const j = hiTextureJob(b, 'sysA'); assert.ok(j);
  const hi = profile(j).value;
  assert.equal(hi.w, HI_W); assert.equal(hi.h, HI_H); assert.equal(hi.rgba.length, HI_W * HI_H * 4);
  assert.equal(bodyTexture(b, 'sysA').hi, hi);
  // the coarse map's sea at the coarse texels' own places is the fine map's below-128 there (nearly everywhere: the coast's texel can fall either side)
  let agree = 0, n = 0;
  for (let j2 = 2; j2 < 190; j2 += 3) for (let i = 0; i < 384; i += 3) {
    const k = j2 * 384 + i, ih = Math.round(j2 / 191 * 511) * HI_W + Math.round(i / 384 * HI_W) % HI_W, code = hi.rgba[ih * 4 + 3];
    n++; if ((t.sea[k] === 1) === (code < 128)) agree++;
  }
  assert.ok(agree / n > 0.97, `${(100 * agree / n).toFixed(1)}% of the sea agrees`);
  assert.equal(hiTextureJob(b, 'sysA'), null, 'built once');
});

test('a world asked for before its map is ready gets a cheap stand-in, then the real one', () => {
  setLazyTextures(true);
  try {
    const b = sim('l1'), P = (profile(terrainJob(b, 'lazySys')), terrainFor(b, 'lazySys'));
    const t0 = performance.now(), c = bodyTexture(b, 'lazySys'), dt = performance.now() - t0;
    assert.ok(c.coarse, 'a coarse map');
    assert.ok(dt < 160, `the stand-in took ${dt.toFixed(0)} ms (the real map ~300)`); // (160, not 80: a loaded full-suite run took 85 ms; still well under the real map's ~300)
    assert.equal(c.data.length, 384 * 192 * 3);
    assert.equal(bodyTexture(b, 'lazySys'), c, 'the same stand-in until the real one lands');
    assert.deepEqual(wantedTextures().map((w) => w.b.id), ['l1']);
    assert.notEqual(riversState(P), 'none');
    assert.equal(riversState(P) === 'idle', false, 'the stand-in never builds the drainage whole');
    // the prep (the player far off, the world the target) builds it
    const scene = sceneOf(b, 'lazySys');
    let frames = 0;
    while (!textureReady(b, 'lazySys') && frames < 20000) { prepTick(scene, [3000 * 6371, 0, 0], 1 / 60, { targetId: 'l1', budgetMs: 3 }); frames++; }
    assert.ok(textureReady(b, 'lazySys'), 'built between frames');
    const real = bodyTexture(b, 'lazySys');
    assert.ok(!real.coarse && real !== c && real.clim);
    assert.deepEqual(wantedTextures(), []);
  } finally { setLazyTextures(false); }
});

test('the work a frame is held to its budget, and the fine map is let go of when the world is far', () => {
  const b = sim('p1'), scene = sceneOf(b, 'budgetSys');
  resetPrepStats();
  const per = [];
  let frames = 0;
  for (; frames < 6000; frames++) {
    const d = Math.max(3, 400 * Math.pow(0.996, frames)) * 6371;
    per.push(prepTick(scene, [d, 0, 0], 1 / 60, { targetId: 'p1' }).ms);
    if (prepState(scene.bodies[0]).hi) break;
  }
  const st = prepState(scene.bodies[0]);
  assert.equal(st.hi, true, 'the fine map built on the way in');
  assert.ok(st.texture && st.rivers !== 'idle' && st.rivers !== 'building');
  const sorted = [...per].sort((p, q) => p - q);
  assert.ok(sorted[Math.floor(sorted.length * 0.99)] < PREP.budgetMs * PREP.nearK + PREP.hiMs + 12, `p99 ${sorted[Math.floor(sorted.length * 0.99)].toFixed(1)} ms against a budget of ${PREP.budgetMs}`);
  assert.ok(sorted[sorted.length - 1] < 40, `worst ${sorted[sorted.length - 1].toFixed(1)} ms (the whole builds were 400 and 300)`);
  assert.equal(prepStats.settled, 0, 'nothing had to be finished whole');
  // far away again: the fine map goes
  prepTick(scene, [PREP.hiDropR * 2 * 6371, 0, 0], 1 / 60, {});
  assert.equal(prepState(scene.bodies[0]).hi, false);
});

test('the ground does not change under the player once low: the drainage is finished at once, and a fade in progress is never run low', () => {
  const b = sim('c1'), body = sceneOf(b, 'lowSys').bodies[0];
  profile(terrainJob(b, 'lowSys'));
  const P = peekTerrain(b, 'lowSys');
  startRivers(P);
  // high over it with the drainage half done: its heights carry no rivers yet
  const SPIRAL = Array.from({ length: 700 }, (_, k) => { const z = 1 - (2 * k + 1) / 700, a = k * 2.399963, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), z, r * Math.sin(a)]; });
  const sample = (fine) => SPIRAL.map((d) => terrainUnit(P, d, fine));
  const dry = sample(true);
  while (!stepRivers(P, 4)) { /* land it */ }
  assert.equal(riversState(P), 'fading');
  const heights = [];
  for (let i = 0; i < 100; i++) { fadeRivers(P, 1 / 30); heights.push(P.rivK); }
  assert.ok(heights.every((v, i) => i === 0 || v >= heights[i - 1]) && heights[heights.length - 1] === 1, 'the fade runs up to 1, never back');
  assert.equal(riversState(P), 'ready');
  const wet = sample(true);
  // now a player low over a second world that nothing prepared: it is settled whole at once, and the heights stay put from there
  const b2 = sim('c2'), scene2 = sceneOf(b2, 'lowSys2', [0, 0, 0]);
  terrainFor(b2, 'lowSys2');
  const r = prepTick(scene2, [1.3 * 6371, 0, 0], 1 / 60, {});
  assert.equal(r.settled, 1);
  const P2 = peekTerrain(b2, 'lowSys2');
  assert.equal(riversState(P2), 'ready'); assert.ok(textureReady(b2, 'lowSys2'));
  const a1 = DIRS.map((d) => terrainUnit(P2, d, true));
  for (let i = 0; i < 30; i++) prepTick(scene2, [1.3 * 6371, 0, 0], 1 / 60, {});
  const a2 = DIRS.map((d) => terrainUnit(P2, d, true));
  assert.deepEqual(a1, a2, 'the ground under a landed ship is the same height frame after frame');
  assert.equal(settleWorld(scene2.bodies[0], P2), false, 'already whole');
  assert.notDeepEqual(dry, wet, 'the carving does change the heights (so the fade is needed)');
  void body;
});
