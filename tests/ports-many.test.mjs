// More ports in a busier system (ports.js stationsIn, basesIn): the first station and settlement as they always were,
// more the more populous the system, none extra in a frontier outpost's; the flight's scene builds them all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { neighbors, starById } from '../src/space/galaxy.js';
import { inhabited, stationIn, baseIn, stationsIn, basesIn } from '../src/space/ports.js';
import { systemScene, v3, stationById, stationKey } from '../src/flight/world3d.js';
import { ports } from '../src/flight/missions.js';

const s = fresh('ports-many'), seed = s.space.galaxySeed;
const settled = [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 300, data.space)]
  .map((c) => ({ id: c.id, who: inhabited(seed, starById(seed, c.id, data.space)) })).filter((c) => c.who);

test('every port of a system: the first of each as before, more in a busier one, ids and names all their own', () => {
  assert.ok(settled.length > 10, 'settled systems near');
  for (const { id, who } of settled) {
    const sts = stationsIn(seed, id, data.space), bs = basesIn(seed, id, data.space);
    const st0 = stationIn(seed, id, data.space), b0 = baseIn(seed, id, data.space);
    if (st0) assert.deepEqual(sts[0], st0, 'the first station as it always was');
    if (b0) assert.deepEqual(bs[0], b0, 'the first settlement as it always was');
    assert.ok(id === 'real:sol' || (sts.filter((p) => !p.frontier).length <= 4 && bs.filter((b) => !b.ocean && !b.city).length <= 4)); // (the city: Port Merrow on Tamsin, authored.js, comes on top of the generated settlements in Mavis 1102's system); // (an ocean station, a water world's port, comes on top of the settlements) // (Sol's ports are placed by hand: five stations) // (frontier: a station set by hand, Haldane over Kelvaris, comes on top of the four generated)
    if (who.outpost) { assert.ok(sts.length <= 1, 'an outpost has its one station'); assert.ok(bs.length <= 1); }
    const all = [...sts, ...bs];
    assert.equal(new Set(all.map((p) => p.id)).size, all.length, 'ids their own');
    assert.equal(new Set(sts.map((p) => p.name)).size, sts.length, 'station names their own');
  }
  // the busier, the more
  const many = (c) => stationsIn(seed, c.id, data.space).length + basesIn(seed, c.id, data.space).length;
  const busy = settled.filter((c) => c.who.pop > 0.6), quiet = settled.filter((c) => !c.who.outpost && c.who.pop < 0.2);
  const mean = (l) => l.reduce((a, c) => a + many(c), 0) / Math.max(1, l.length);
  assert.ok(busy.length && quiet.length, 'busy and quiet systems both near');
  assert.ok(mean(busy) > mean(quiet) + 1, `busy ${mean(busy).toFixed(1)} against quiet ${mean(quiet).toFixed(1)}`);
});

test('the flight\'s scene has every station round its world, the first the one it works with, each a port with a board', () => {
  const c = settled.find((x) => stationsIn(seed, x.id, data.space).length >= 3);
  assert.ok(c, 'a system with three stations or more');
  const sc = systemScene(seed, c.id, data.space, 4e6);
  assert.ok(sc.stations.length >= 3);
  assert.equal(sc.station, sc.stations[0]);
  for (const st of sc.stations) {
    assert.ok(v3.len(v3.sub(st.c, v3.add(sc.byId[st.host].c, st.off))) < 1e-6, `${st.name} round its world`);
    assert.equal(stationById(sc, stationKey(sc, st)), st, 'found by the id it is targeted by');
  }
  for (let i = 0; i < sc.stations.length; i++) for (let j = i + 1; j < sc.stations.length; j++) assert.ok(v3.len(v3.sub(sc.stations[i].c, sc.stations[j].c)) > 100, 'well apart');
  const P = ports(sc);
  for (const st of sc.stations) assert.ok(P.some((p) => p.id === st.id && p.kind === 'station'), `${st.name} a port`);
  for (const b of sc.bases) assert.ok(P.some((p) => p.id === b.id && p.kind === 'base'));
  // settlements on the same world each keep their own level ground
  for (const b of sc.bases) assert.ok(sc.byId[b.bodyId].flats.some((f) => v3.len(v3.sub(f.n, b.nb)) < 1e-9), `${b.name} on its own flat`);
});
