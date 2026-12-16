// Race tracks (src/flight/racetrack.js): the same settlement and seed give the same track; gates lie on the ground; a circuit is 4 to 10 km,
// closed, with the settlement near; a run goes from one settlement out over the valleys; pylons, markers and rocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { circuitTrack, p2pTrack, relayFor, p2pPairs, siteOfBase, trackFromSpec, pylonsNear, markersNear, obstaclesNear, nearestPoint, makeFrame, TRACK, circuitLengthFor, devSite } from '../src/flight/racetrack.js';
import { hasVenue, raceWork } from '../src/flight/missions.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId], site = siteOfBase(base);

test('the same settlement and seed give the same circuit, to the last gate; another seed, another', () => {
  const a = circuitTrack(body, site, 'seed-a'), b = circuitTrack(body, site, 'seed-a'), c = circuitTrack(body, site, 'seed-b');
  assert.deepEqual(a.gates, b.gates);
  assert.deepEqual(a.pts.slice(0, 50), b.pts.slice(0, 50));
  assert.deepEqual(a.rocks, b.rocks);
  assert.equal(a.id, b.id);
  assert.notDeepEqual(a.gates, c.gates);
  // (and from a mission's spec, the same again)
  const spec = { kind: 'circuit', seed: 'seed-a', baseId: base.id };
  assert.deepEqual(trackFromSpec(scene, spec).gates, trackFromSpec(scene, spec).gates);
});

test('a circuit: closed, 4 to 10 km, gates in order round it on the ground, 2 or 3 laps, the settlement near and clear', () => {
  for (const seed of ['a', 'b', 'c', 'd']) {
    const t = circuitTrack(body, site, seed);
    assert.ok(t.length >= TRACK.circuitLength[0] - 400 && t.length <= TRACK.circuitLength[1] + 400, `${t.length}`);
    assert.ok([2, 3].includes(t.laps));
    const first = t.pts[0], last = t.pts[t.pts.length - 1];
    assert.ok(Math.hypot(first.x - last.x, first.y - last.y) < TRACK.lineStep * 1.5, 'it closes');
    assert.ok(t.gates.length >= 6 && t.gates.length <= 20, `${t.gates.length} gates`);
    t.gates.forEach((g, k) => {
      assert.equal(g.k, k);
      assert.ok(Math.abs(g.g - t.ground(g.x, g.y)) < 1e-6, 'a gate stands on the ground there');
      assert.ok(Number.isFinite(g.g));
    });
    const dmin = Math.min(...t.pts.map((p) => Math.hypot(p.x, p.y)));
    assert.ok(dmin >= TRACK.clear - 40 && dmin < TRACK.clear + 600, `near the settlement: ${dmin}`);
    assert.ok(Math.hypot(t.gates[0].x, t.gates[0].y) < TRACK.clear + 700, 'the start is by the settlement');
    // no bend tighter than the handling can take
    let worst = 0;
    for (let i = 0; i < t.pts.length; i++) { const a = t.pts[i], b = t.pts[(i + 1) % t.pts.length]; let d = b.hd - a.hd; d = Math.atan2(Math.sin(d), Math.cos(d)); worst = Math.max(worst, Math.abs(d) / TRACK.lineStep); }
    assert.ok(worst < 1 / 100, `tightest bend ${1 / worst} m`);
    // the grid: slots behind the start gate, on the ground, facing along
    assert.equal(t.slots.length, 8);
    for (const s of t.slots) assert.ok(Math.hypot(s.x - t.gates[0].x, s.y - t.gates[0].y) > 10);
  }
});

test('the length asked of a seed is the one the circuit has (the board quotes it before the track is made)', () => {
  const t = circuitTrack(body, site, 'q', circuitLengthFor('q'));
  assert.ok(Math.abs(t.length - circuitLengthFor('q')) < 120, `${t.length} vs ${circuitLengthFor('q')}`);
});

test('a run from a settlement to a relay mast keeps to a route, with gates along it on the ground, the same each time', () => {
  const relay = relayFor(body, site, 'r1');
  assert.ok(relay.km >= 12 && relay.km <= 38.1);
  const a = p2pTrack(body, site, { name: 'Relay', x: relay.x, y: relay.y }, 'r1'), b = p2pTrack(body, site, { name: 'Relay', x: relay.x, y: relay.y }, 'r1');
  assert.ok(a && a.kind === 'p2p' && a.laps === 1);
  assert.deepEqual(a.gates, b.gates);
  assert.ok(a.length > relay.km * 1000 * 0.85 && a.length < relay.km * 1000 * 1.6, `${a.length} for ${relay.km} km`);
  for (const g of a.gates) assert.ok(Math.abs(g.g - a.ground(g.x, g.y)) < 1e-6);
  const gs = a.pts.map((p) => p.g);
  let steep = 0;
  for (let i = 1; i < gs.length; i++) steep = Math.max(steep, Math.abs(gs[i] - gs[i - 1]) / TRACK.lineStep);
  assert.ok(steep < 0.45, `the steepest bit of the route: ${steep}`);
  // it starts clear of the settlement and ends clear of the mast
  assert.ok(Math.hypot(a.pts[0].x, a.pts[0].y) > 600);
  assert.ok(Math.hypot(a.pts[a.pts.length - 1].x - relay.x, a.pts[a.pts.length - 1].y - relay.y) > 600);
});

test('settlements in range of one another on a world are found as pairs (10 to 60 km); none in Sol, so a mission goes to the relay', () => {
  assert.deepEqual(p2pPairs(scene), []);
  // (a made-up second settlement 25 km away on the same world)
  const near = { ...base, id: 'base:fake', name: 'Fake', nb: makeFrame(body, base.nb).dir(25000, 0) };
  const pairs = p2pPairs({ bases: [base, near], byId: scene.byId });
  assert.equal(pairs.length, 1);
  assert.ok(pairs[0].km > 24 && pairs[0].km < 26, `${pairs[0].km}`);
  const far = { ...base, id: 'base:far', name: 'Far', nb: makeFrame(body, base.nb).dir(80000, 0) };
  assert.equal(p2pPairs({ bases: [base, far], byId: scene.byId }).length, 0, 'too far');
});

test('pylons stand close to the line both sides, markers on it, rocks beside it, all on the ground; the settlement is solid', () => {
  const t = circuitTrack(body, site, 'p');
  const py = pylonsNear(t, 40, 600, 60);
  assert.ok(py.length > 20 && py.length < 80, `${py.length} pylons`);
  assert.ok(py.some((q) => q.side < 0) && py.some((q) => q.side > 0));
  for (const q of py) { const n = nearestPoint(t, q.x, q.y, 40, 60); assert.ok(n.d > 10 && n.d < 26, `${n.d} m off the line`); assert.ok(Math.abs(q.g - t.ground(q.x, q.y)) < 1e-6); }
  const mk = markersNear(t, 40, 600, 60);
  assert.ok(mk.length >= 5);
  for (const q of mk) assert.ok(nearestPoint(t, q.x, q.y, 40, 60).d < 1.5);
  assert.ok(t.rocks.length >= 8);
  assert.ok(t.rocks.every((r) => Math.abs(r.g - t.ground(r.x, r.y)) < 1e-6 && r.r > 1 && r.h > 1));
  assert.equal(obstaclesNear(t, 0, 0, 3).some((o) => o.kind === 'dome'), true, 'the settlement');
});

test('a world with no settlement gets a seeded dry test field; the same each time', () => {
  const a = devSite(body, 'x'), b = devSite(body, 'x');
  assert.ok(a && a.name.includes('Test Field'));
  assert.deepEqual(a.nb, b.nb);
  const t = trackFromSpec(scene, { kind: 'circuit', seed: 'dev', dev: { bodyId: body.id } });
  assert.ok(t && t.gates.length > 4);
});

test('the board: a venue at a settlement on solid ground has a circuit, a run and a free time trial; the tracks are the settlement\'s own', () => {
  const port = { id: base.id, name: base.name, faction: base.faction, kind: 'base' };
  assert.ok(hasVenue(scene, port));
  assert.ok(!hasVenue(scene, { id: 'x', kind: 'station' }));
  const A = raceWork(scene, port, 1e6, 10), B = raceWork(scene, port, 1e6 + 4 * 3600 * 5, 15);
  assert.deepEqual(A.map((m) => m.variant).filter((v) => v !== 'built' && v !== 'tube'), ['circuit', 'p2p', 'trial']); // (a built raceway may be on the board too, and the free TUBE time trial: tests/tube-racing.test.mjs)
  assert.deepEqual(A[0].track, B[0].track, 'the same track on another board');
  assert.equal(A[2].fee, 0); assert.ok(A[2].practice);
  assert.ok(A[0].fee > 100 && A[0].prizes[0] > A[0].prizes[1] && A[0].prizes[1] > A[0].prizes[2] && A[0].prizes[2] > 0);
});
