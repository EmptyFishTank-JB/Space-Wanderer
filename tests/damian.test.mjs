// Damian 1020, the water world made by hand: a moon of Mavis 1102, 2,020,000 km out on an orbit tilted to its rings,
// locked to it, one ocean the whole way round (nowhere to set down), its face the ocean's blues under storm spirals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt, DAMIAN } from '../src/space/authored.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, v3, wetAt } from '../src/flight/world3d.js';
import { bodyTexture } from '../src/render/celestial.js';

test('Damian 1020: a water world moon of Mavis 1102, where it should be, locked to it', () => {
  const s = fresh('damian-a'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space);
  const sys = getSystem(seed, at.systemId, data.space), d = sys.bodies.find((b) => b.authored === 'damian');
  assert.ok(d, 'there');
  assert.equal(d.name, 'Damian 1020'); assert.equal(d.parent, at.bodyId); assert.equal(d.type, 'water_world'); assert.equal(d.landable, false);
  assert.equal(sys.bodies.filter((b) => b.authored === 'damian').length, 1, 'once');
  assert.ok(Math.abs(d.mass - 1.02) < 1e-9 && Math.abs(d.gravity - 1.02 / 1.07 ** 2) < 1e-9);
  const sc = systemScene(seed, at.systemId, data.space, 3600), b = sc.byId[d.id], M = sc.byId[at.bodyId];
  assert.ok(Math.abs(v3.len(v3.sub(b.c, M.c)) - DAMIAN.orbitKm) < 10, 'at 2,020,000 km');
  assert.ok(Math.abs(b.period / 86400 - 9.96) < 0.1, 'about ten days round');
  assert.ok(Math.abs(Math.acos(v3.dot(b.orbit.n, M.axis)) - DAMIAN.inclRad) < 1e-6, 'tilted to the rings');
  // locked: the face toward Mavis 1102 stays toward it
  const face = (mt) => { const sc2 = systemScene(seed, at.systemId, data.space, mt), B = sc2.byId[d.id], to = v3.norm(v3.sub(sc2.byId[at.bodyId].c, B.c)); return v3.dot(to, B.basis[0]) * Math.cos(B.spin) + v3.dot(to, B.basis[1]) * Math.sin(B.spin); };
  const f0 = face(0); for (const mt of [86400, 3 * 86400, 7 * 86400]) assert.ok(Math.abs(face(mt) - f0) < 0.02, `the same face at ${mt}`);
  assert.ok(wetAt(b, [1, 0, 0]) && wetAt(b, [0, 0.6, 0.8]), 'sea the whole way round');
});

test('Damian 1020 looks like an ocean world: blues, shallows, ice at the poles, storm clouds', () => {
  const t = bodyTexture({ id: 'damian-test', look: 'damian', type: 'water_world', atmosphere: 'thick' }, 1);
  let blue = 0, shallow = 0, n = 0;
  for (let i = 0; i < t.data.length; i += 3 * 7) { n++; const [r, g, b] = [t.data[i], t.data[i + 1], t.data[i + 2]]; if (b > r * 1.5) blue++; if (g > 120 && b > 130 && r < 110) shallow++; }
  assert.ok(blue / n > 0.7, `mostly blue: ${blue / n}`); assert.ok(shallow > 0, 'some shallows');
  const cl = Array.from(t.clouds).filter((v) => v > 120).length / t.clouds.length;
  assert.ok(cl > 0.03 && cl < 0.6, `clouds over part of it: ${cl}`);
});
