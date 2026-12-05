// Mavis 1102, the painted red gas giant made by hand (authored.js): in every galaxy the gas giant of the settled
// system nearest the start, its first station round it; huge (2.023 times Jupiter's radius); its rings 2,023 ringlets
// across 202,300 km; its moons named for it and out past its rings; findable by name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt, mavisEntry, MAVIS } from '../src/space/authored.js';
import { getSystem } from '../src/space/system.js';
import { stationIn, inhabited } from '../src/space/ports.js';
import { starById } from '../src/space/galaxy.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { ringOf, ringDensity } from '../src/flight/rings.js';
import { ringletK } from '../src/render/celestial.js';

for (const name of ['mavis-a', 'mavis-b', 'mavis-c']) {
  test(`${name}: Mavis 1102 near the start, huge, ringed with 2,023 ringlets 202,300 km across, its station round it`, () => {
    const s = fresh(name), seed = s.space.galaxySeed, at = mavisAt(seed, data.space);
    assert.ok(at, 'found');
    assert.deepEqual(mavisAt(seed, data.space), at, 'the same every time');
    const star = starById(seed, at.systemId, data.space), who = inhabited(seed, star);
    assert.ok(who && !who.outpost, 'a settled system');
    assert.ok(Math.hypot(...star.pos) < 60, 'near the start');
    const sys = getSystem(seed, at.systemId, data.space), g = sys.bodies.find((b) => b.id === at.bodyId);
    assert.equal(g.name, 'Mavis 1102');
    assert.equal(g.type, 'gas_giant'); assert.equal(g.rings, true);
    assert.equal(g.radiusKm, Math.round(2.023 * 71492));
    assert.equal(g.mass, 1102);
    assert.equal(stationIn(seed, at.systemId, data.space).body, g.id, 'its first station round it');
    const sc = systemScene(seed, at.systemId, data.space, 1e6), b = sc.byId[g.id], ring = ringOf(sc, b);
    assert.ok(Math.abs(ring.outer - ring.inner - 202_300) < 1, `${Math.round(ring.outer - ring.inner)} km across`);
    assert.equal(ring.ringlets, 2023);
    let n = 0;
    for (const m of sys.bodies.filter((x) => x.parent === g.id && !x.authored)) { n++; assert.equal(m.name, `Mavis 1102 ${n}`); assert.ok(m.a > g.radius * g.ring.outer, `${m.name} out past the rings`); }
    assert.match(mavisEntry(seed, data.space).name, /Mavis 1102/, 'found by name on the galaxy map');
    assert.ok(MAVIS.about.length > 20);
  });
}

test('the ringlets: 2,023 of them across the rings, sharp up close and blurred to their average far off', () => {
  const G = { inner: 1.3, outer: 1.3 + 202_300 / 144_628, ringlets: 2023 }, span = G.outer - G.inner;
  // count the gaps across the rings, sampled finely
  let gaps = 0, was = 1;
  for (let i = 0; i <= 2023 * 40; i++) { const k = ringletK(G, G.inner + (span * i) / (2023 * 40)); if (k < 0.3 && was >= 0.3) gaps++; was = k; }
  assert.ok(Math.abs(gaps - 2023) <= 1, `${gaps} gaps`);
  // a pixel spanning many ringlets sees none of them
  for (let i = 0; i < 50; i++) assert.equal(ringletK(G, G.inner + span * (i / 50 + 0.003), span / 50), 1);
  assert.equal(ringletK({ inner: 1, outer: 2 }, 1.5), 1, 'a ring without a count: as it was');
});
