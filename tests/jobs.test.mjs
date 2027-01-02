// The job workers (src/jobs/pool.js, docs/engine/workers.md) in Node's worker threads (tests/fixtures/node-worker.mjs): the pool hands buffers over without a copy,
// runs by priority, cancels; and every job moved off the main thread gives the main thread's own result, byte for byte: a world's plates, faces, drainage, base
// map and fine map, a plain world's map (src/jobs/world-jobs.js), world-prep.js's worker way (against the golden hashes the main thread's slices are held to,
// tests/world-prep.test.mjs), and the ship's life caught up on a worker (src/jobs/sim-jobs.js) against catchUpSync, state and events.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { nodeWorkerFactory } from './fixtures/node-worker.mjs';
import { setJobWorkerFactory, setJobWorkers, submit, jobsAvailable, shutdownJobs, poolSize, buffersOf, MAX_WORKERS, jobStats, resetJobStats, warmJobs } from '../src/jobs/pool.js';
import { terrainFor, facesGen, settleRivers, peekTerrain, riversState, facesBuilt } from '../src/flight/terrain.js';
import { bodyTexture, hiTextureJob, plainTextureJob, forgetTexture, textureReady, textureHasHi } from '../src/render/celestial.js';
import { prepTick, prepStats, resetPrepStats, prefetchPlates } from '../src/flight/world-prep.js';
import { data, fresh, DAY, HOUR } from './helpers.mjs';
import { catchUp, catchUpSync } from '../src/sim/index.js';
import { workerChunks } from '../src/jobs/sim-jobs.js';
import { drain } from '../src/sim/events.js';
import { hullsAhead } from '../src/ships/index.js';

const md5 = (a) => (a ? crypto.createHash('md5').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex') : 'null');
const sim = (id, type = 'earth_like', radiusKm = 6371) => ({ id, type, kind: 'planet', radiusKm, atmosphere: 'thick', tempK: 288 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (the golden hashes of tests/world-prep.test.mjs: the main thread's whole builds, before any slicing; e1 / r1 in 'sysA', g1 in 'goldSys')
const GOLD_RIV = { r: '5661bfed8018d9a723ce2d24bee6d6c7', vl: 'b6fcb33ee68cae59dd2eae5e6dc0836a' };
const GOLD_TEX = { earth_like: ['36308aa0f865be53866807c5dc72046e', '31dd5c9eb21ce919404cace3300ae425'], rocky: ['28d2cbdcc17b0d237892e739db2995a3', '8b532977e649120346c3e8d9388ac075'] };

setJobWorkerFactory(nodeWorkerFactory);
test.after(() => shutdownJobs());

test('the pool: its size, buffers handed over, priorities, cancelling', async () => {
  assert.equal(poolSize(16), 8, '16 cores: 14 wanted, held to MAX_WORKERS'); assert.equal(MAX_WORKERS, 8);
  assert.equal(poolSize(4), 2); assert.equal(poolSize(2), 1); assert.equal(poolSize(undefined), 2);
  assert.equal(buffersOf({ a: new Float32Array(4), b: [new Uint8Array(2)], c: { d: new Float32Array(1) } }).size, 3);
  assert.ok(jobsAvailable());
  const a = new Float64Array([1, 2, 3]);
  const r = await submit('echo', { a }, { transfer: [a.buffer] }).promise;
  assert.equal(a.byteLength, 0, 'the argument\'s buffer went over (no copy)'); assert.deepEqual([...r.a], [1, 2, 3]);
  // priorities: with every worker busy, the queue goes lowest number first
  const busy = []; for (let i = 0; i < poolSize(); i++) busy.push(submit('spin', { n: 3e6 }));
  const order = [];
  const jobs = [5, 1, 3].map((p) => { const h = submit('spin', { n: 10, v: p }, { priority: p }); h.promise.then(() => order.push(p)); return h.promise; });
  await Promise.all([...busy.map((h) => h.promise), ...jobs]);
  if (poolSize() === 1) assert.deepEqual(order, [1, 3, 5]); else assert.equal(order[0], 1, `the most urgent first: ${order}`);
  // cancelling: a queued job never runs; a running one's promise rejects at once
  const long = submit('spin', { n: 2e8 }, { affinity: 'k' }), queued = submit('spin', { n: 10 }, { affinity: 'k' });
  await sleep(50);
  queued.cancel(); long.cancel();
  await assert.rejects(queued.promise, (e) => e.cancelled === true); await assert.rejects(long.promise, (e) => e.cancelled === true);
  assert.equal(await submit('spin', { n: 10, v: 7 }, { affinity: 'k' }).promise, (await submit('spin', { n: 10, v: 7 }).promise), 'the worker is free again (the shared flag stopped it)');
  // switched off: no jobs, the callers take their main-thread way
  setJobWorkers(false); assert.equal(submit('echo', {}), null); assert.equal(jobsAvailable(), false);
  setJobWorkers(true); setJobWorkerFactory(nodeWorkerFactory);
});

test('a world made on a worker is the main thread\'s, byte for byte: plates, faces, drainage, base map, fine map', async () => {
  for (const [b, sys] of [[sim('wj1'), 'jobSys'], [sim('wj2', 'rocky', 3400), 'jobSys']]) {
    const args = { b, sysSeed: sys, tv: null };
    const [wb, wh] = await Promise.all([submit('world-base', args, { affinity: b.id }).promise, submit('world-hi', args, { affinity: b.id }).promise]);
    const P = terrainFor(b, sys); for (const _ of facesGen(P)); settleRivers(P);
    const t = bodyTexture(b, sys); for (const _ of hiTextureJob(b, sys));
    assert.equal(md5(wb.P.grid), md5(P.grid), `${b.id}: faces`); assert.deepEqual([...wb.P.built], [...P.built]);
    assert.equal(md5(wb.P.riv && wb.P.riv.r), md5(P.riv && P.riv.r), `${b.id}: rivers`); assert.equal(md5(wb.P.riv && wb.P.riv.vl), md5(P.riv && P.riv.vl), `${b.id}: valleys`);
    assert.equal(md5(wb.t.data), md5(t.data), `${b.id}: base map`); assert.equal(md5(wb.t.clouds), md5(t.clouds)); assert.equal(md5(wb.t.sea), md5(t.sea));
    assert.equal(md5(wh.rgba), md5(t.hi.rgba), `${b.id}: fine map`);
    assert.equal(wb.P.rivJob, undefined, 'no generator crosses');
  }
  const m = { id: 'wj3', type: 'rocky', kind: 'moon', radiusKm: 900 };
  const wt = await submit('plain-tex', { b: m, sysSeed: 'jobSys', tv: null }).promise;
  const g = plainTextureJob(m, 'jobSys'); let r; while (!(r = g.next()).done); forgetTexture(m, 'jobSys');
  assert.equal(md5(wt.data), md5(r.value.data), 'a plain world\'s map'); assert.equal(md5(wt.clouds), md5(r.value.clouds));
});

test('world-prep with workers: every world in reach posted, taken in whole, the golden bytes; the frame spends ~nothing on them', async () => {
  const e1 = sim('e1'), r1 = sim('r1', 'rocky', 4000), g1 = sim('g1');
  const scene = { bodies: [{ id: 'e1', texSeed: 'sysA', R: 6371, c: [0, 0, 0], b: e1 }, { id: 'r1', texSeed: 'sysA', R: 4000, c: [40000, 0, 0], b: r1 }, { id: 'g1', texSeed: 'goldSys', R: 6371, c: [0, 90000, 0], b: g1 }] };
  for (const s of scene.bodies) assert.equal(peekTerrain(s.b, s.texSeed), null, `${s.id} not made yet in this process`);
  for (let i = 0; i < 1e4 && hullsAhead(performance.now() + 50); i++); // (the traffic's hulls, prepTick's other main-thread job, made first: the ticks timed are the worlds')
  assert.equal(warmJobs(), poolSize(), 'the workers started ahead (a worker thread starts synchronously in Node, ~15 ms; a page\'s worker loads off the main thread)');
  resetPrepStats(); resetJobStats();
  let worst = 0, ticks = 0;
  for (let i = 0; i < 3000; i++) {
    const r = prepTick(scene, [0, 0, 6371 * 8], 0.016, {}); worst = Math.max(worst, r.ms); ticks++;
    if (!r.pending) break;
    await sleep(5);
  }
  for (const s of scene.bodies) assert.ok(textureReady(s.b, s.texSeed), `${s.id}: its map came back`);
  assert.ok(jobStats.byKind['world-base'] && jobStats.byKind['world-base'].n === 3, 'the three worlds were made on workers');
  assert.ok(jobStats.byKind['world-plates'] && jobStats.byKind['world-plates'].n === 3, 'each world\'s plates came first, on their own (the renderer\'s first look needs them)');
  const Pe = peekTerrain(e1, 'sysA'), Pg = peekTerrain(g1, 'goldSys');
  assert.ok(['fading', 'ready'].includes(riversState(Pe)), 'the drainage landed and faded in (prepTick fades it), as the slices leave it');
  assert.equal(md5(Pg.riv.r), GOLD_RIV.r); assert.equal(md5(Pg.riv.vl), GOLD_RIV.vl);
  assert.equal(md5(bodyTexture(e1, 'sysA').data), GOLD_TEX.earth_like[0]); assert.equal(md5(bodyTexture(e1, 'sysA').clouds), GOLD_TEX.earth_like[1]);
  assert.equal(md5(bodyTexture(r1, 'sysA').data), GOLD_TEX.rocky[0]); assert.equal(md5(bodyTexture(r1, 'sysA').clouds), GOLD_TEX.rocky[1]);
  assert.ok(prepStats.adoptWorst < 20, `taking a world in: ${prepStats.adoptWorst.toFixed(2)} ms at worst`);
  assert.ok(worst < 150, `the longest prep tick ${worst.toFixed(1)} ms (a world's base is ~1 to 3 s of work, three of them here; 150, not 40: a full-suite run beside other jobs hit 46)`);
  assert.ok(prepStats.total < 1500, `all the ticks together ${prepStats.total.toFixed(0)} ms (sliced here, the three worlds are 4 to 8 s of the main thread)`);
  // near a world: its fine map comes from the worker that made its base
  for (let i = 0; i < 3000 && !textureHasHi(e1, 'sysA'); i++) { prepTick(scene, [0, 0, 6371 * 3], 0.016, {}); await sleep(5); }
  assert.ok(textureHasHi(e1, 'sysA'), 'the fine map came back');
  const t = bodyTexture(e1, 'sysA'), hi = t.hi; t.hi = null;
  for (const _ of hiTextureJob(e1, 'sysA'));
  assert.equal(md5(hi.rgba), md5(t.hi.rgba), 'the same fine map as the main thread\'s');
});

test('the ship\'s life caught up on a worker is catchUpSync\'s: the same state, the same events, the torpor booked the same', async () => {
  const d2 = structuredClone(data); d2.config.catchup.maxDays = 1; // (3 days away: 2 booked as torpor, 1 lived tick by tick, in 50,000-tick chunks)
  for (const [D, secs] of [[data, 2 * DAY + 5 * HOUR + 17], [d2, 3 * DAY + 3 * HOUR]]) {
    const a = fresh('jobs'), b = fresh('jobs');
    a.wallMs = b.wallMs = 1e12;
    const ea = [], eb = [];
    // (events as delivered, written out then: an event may hold an object of the live state that changes after, as the journal's write sees it at that moment)
    catchUpSync(a, D, secs, { onEvents: (e) => ea.push(JSON.stringify(e)), advanceWall: true });
    const chunks = workerChunks(D);
    assert.ok(chunks, 'a worker way here');
    const checkpoints = [];
    await catchUp(b, D, secs, { onEvents: (e) => { eb.push(JSON.stringify(e)); }, onCheckpoint: (s, n) => checkpoints.push(n), advanceWall: true, runChunk: chunks, yieldFn: () => Promise.resolve() });
    drain(a); drain(b);
    assert.equal(JSON.stringify(b), JSON.stringify(a), 'the same state');
    assert.deepEqual(eb, ea, `the same events in the same order, chunk by chunk (${ea.length} deliveries)`);
    assert.ok(checkpoints.length >= 2, 'a checkpoint a chunk');
  }
});

test('a jump\'s destination: its plate worlds\' plates and faces sent for from the records alone, before the scene is built', async () => {
  const recs = [sim('pp1'), sim('pp2', 'rocky', 3000), { id: 'pp3', type: 'gas_giant', kind: 'planet', radiusKm: 60000 }, { id: 'pp4', type: 'rocky', kind: 'moon', radiusKm: 800 }];
  const ready = prefetchPlates(recs, 'ppSys');
  assert.equal(typeof ready, 'function');
  assert.equal(ready(), false, 'not in yet');
  for (let i = 0; i < 2000 && !ready(); i++) await sleep(5);
  assert.ok(ready(), 'in');
  for (const b of recs.slice(0, 2)) { const P = peekTerrain(b, 'ppSys'); assert.ok(P && facesBuilt(P), `${b.id}: plates and faces`); assert.equal(riversState(P), P.living ? 'idle' : 'none', 'the drainage comes later, with the base'); }
  for (const b of recs.slice(2)) assert.equal(peekTerrain(b, 'ppSys'), null, `${b.id}: no plates (a giant, a small moon)`);
  // (the faces' bytes against the main thread's own: the second test)
});
