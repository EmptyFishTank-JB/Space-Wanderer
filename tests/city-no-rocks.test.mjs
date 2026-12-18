// No invisible rocks in a city: render.js detail() draws no boulders or stones within a city's flat (or in the sea), so the
// rocks the ship's legs, the rover's wheels and the suit's feet meet (world3d.js boulderTop, rockTop) are left out there too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, boulderTop, rockTop, v3, wetAt } from '../src/flight/world3d.js';

const at = mavisAt(MW1_SEED, data.space), sc = systemScene(MW1_SEED, at.systemId, data.space, 1e6);
const site = sc.bases.find((b) => b.city), body = sc.byId[site.bodyId], flat = body.flats.find((f) => f.city);
/** n directions in a ring band (km from the flat's middle, lo..hi), spread round it. */
function around(lo, hi, n) {
  const t1 = v3.norm(v3.cross(flat.n, Math.abs(flat.n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), t2 = v3.cross(flat.n, t1), out = [];
  for (let k = 0; k < n; k++) { const a = k * 2.399963, d = (lo + (hi - lo) * ((k * 0.618034) % 1)) / body.R; out.push(v3.norm(v3.add(flat.n, v3.add(v3.mul(t1, Math.cos(a) * d), v3.mul(t2, Math.sin(a) * d))))); }
  return out;
}

test('nothing to bump into in the city: no boulder or stone anywhere inside its flat', () => {
  assert.ok(body.relief > 0 && flat.r > 1, 'Tamsin has relief and a city flat');
  let n = 0;
  for (const d of around(0, flat.r - 0.05, 6000)) { assert.equal(boulderTop(body, d), 0); assert.equal(rockTop(body, d), 0); n++; }
  assert.equal(n, 6000);
});

test('the rocks are still there on open land outside the city', () => {
  const land = around(flat.r + 1, flat.r + 6, 20000).filter((d) => !wetAt(body, d));
  assert.ok(land.length > 1000, 'land outside the city to sample');
  assert.ok(land.some((d) => rockTop(body, d) > 0), 'some stone or boulder outside the city');
});
