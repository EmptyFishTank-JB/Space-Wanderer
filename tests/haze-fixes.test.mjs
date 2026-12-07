// A giant's air, from its review: a ray that runs out of steps takes the rest of its way as the air it last found, not
// as empty (no dark floor showing through a deck's top from high up); the rings in the air aren't shaded where the
// air hides them (the same picture, within a level); a weather made from a seed comes back the same object.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GiantAir } from '../src/flight/haze.js';
import { weatherOf } from '../src/flight/atmosphere.js';

function mavis() {
  const s = fresh('haze-fixes'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space);
  const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
  return { scene, b };
}
/** A camera alt km over the day side, looking along the ground and `look` down (radians). */
function camAt(b, alt, look) {
  const sun = v3.norm(v3.mul(b.c, -1)), n = v3.norm(v3.add(sun, [0, 0, 0.2]));
  const east = v3.norm(v3.cross(n, [0, 0, 1])), f = v3.norm(v3.add(v3.mul(east, Math.cos(look)), v3.mul(n, -Math.sin(look)))), r = v3.norm(v3.cross(f, n)), u = v3.cross(r, f);
  return { p: v3.add(b.c, v3.mul(n, b.R + alt)), f, r, u };
}

test('from 60 km looking down into the decks, no ray ends on the dark floor with the air half seen through', () => {
  const { scene, b } = mavis();
  for (const look of [0.3, 0.6]) {
    const Rn = new SpaceRenderer();
    Rn.giantAir(b, { scene, cam: camAt(b, 60, look), t: 100 });
    const A = Rn.airFrame.A, n = A.nbx * A.nby;
    let bad = 0, floor = 0;
    for (let k = 0; k < n; k++) if (A.bg[k] === 0) { floor++; if (A.endT[k] > 0.1) bad++; }
    assert.ok(bad <= n * 0.01, `look ${look}: ${bad} of ${n} rays (${floor} on the floor) show it through the air`);
  }
});

test('the rings in the air: not shading what the air hides leaves the same picture, within a level', () => {
  const { scene, b } = mavis();
  assert.ok(b.rings, 'Mavis 1102 has rings');
  for (const [alt, look] of [[-20, 0.1], [10, 0.25], [30, -0.15]]) {
    const cam = camAt(b, alt, look), o = { scene, cam, t: 40, orbits: false };
    const a = new SpaceRenderer(), c = new SpaceRenderer(), hides = GiantAir.prototype.hides;
    a.render(null, o, 1);
    GiantAir.prototype.hides = () => false;
    try { c.render(null, o, 1); } finally { GiantAir.prototype.hides = hides; }
    let worst = 0, diff = 0;
    for (let k = 0; k < a.R.color.length; k++) {
      const p = a.R.color[k], q = c.R.color[k];
      if (p === q) continue;
      diff++;
      worst = Math.max(worst, Math.abs((p & 255) - (q & 255)), Math.abs(((p >>> 8) & 255) - ((q >>> 8) & 255)), Math.abs(((p >>> 16) & 255) - ((q >>> 16) & 255)));
    }
    assert.ok(worst <= 2, `${alt} km: ${diff} pixels differ, by up to ${worst}`);
  }
});

test('a giant\'s weather made from its seed is the same object each time it\'s asked for', () => {
  const g = { seed: 77, id: 'gen-giant', type: 'gas_giant' };
  assert.equal(weatherOf(g), weatherOf(g));
  assert.notEqual(weatherOf(g), weatherOf({ ...g, id: 'another' }));
  assert.deepEqual(weatherOf({ ...g }), weatherOf(g));
});
