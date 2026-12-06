// Landing that follows the ground (craft.js): each craft's feet find the ground under them; it settles tilted to the
// plane through them, or where that's steeper than its gear takes, it can't and slides off downhill. Boulders count
// (world3d.js's boulderTop: the ones the renderer draws).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, solid, boulderTop, atLatLon } from '../src/flight/world3d.js';
import { makeCraft, ortho, settleOn, groundUnderLegs, gearLegs, MAX_SLOPE_DEG } from '../src/flight/craft.js';

const deg = Math.PI / 180, R = 1000;
const body = { R, g: 9.8 };
const craft = (kind) => { const c = makeCraft(kind, [0, 0, 0]); c.p = [0, 0, R + c.spec.clear]; const o = ortho([1, 0, 0], [0, 0, 1]); c.f = o.f; c.r = o.r; c.u = o.u; return c; };
// (ground rising along +x at a slope: its height at a direction from the middle)
const slope = (a) => (n) => n[0] * R * Math.tan(a);

test('flat ground: it settles square on its feet', () => {
  const c = craft('ship'), s = settleOn(body, c, () => 0);
  assert.ok(s.ok && s.slope < 0.001);
  assert.ok(Math.abs(v3.len(s.p) - (R + c.spec.clear)) < 1e-6, 'its middle its clearance over the ground');
});

test('a slope: tilted with it where its gear takes it; past that, no landing, and it slides downhill', () => {
  for (const [kind, ok, bad] of [['ship', 10, 18], ['skiff', 16, 26]]) {
    const c = craft(kind), a = settleOn(body, c, slope(ok * deg)), b = settleOn(body, c, slope(bad * deg));
    assert.ok(a.ok && Math.abs(a.slope / deg - ok) < 0.5, `${kind} on ${ok}°`);
    assert.ok(v3.dot(a.N, [-Math.sin(ok * deg), 0, Math.cos(ok * deg)]) > 0.999, 'tilted to the ground');
    assert.ok(!b.ok && b.slope > b.max, `${kind} on ${bad}°: too steep`);
    assert.ok(b.downhill[0] < -0.9, 'downhill: toward the lower ground');
  }
  assert.ok(MAX_SLOPE_DEG.ship < MAX_SLOPE_DEG.skiff, 'a ship\'s legs take less than the skiff\'s skids');
});

test('a boulder under one foot tips it toward the others', () => {
  const c = craft('ship'), [fx, fy] = gearLegs(c)[0];
  const foot0 = v3.norm([fx / 1000, fy / 1000, R]);
  const hAt = (n) => (v3.len(v3.sub(n, foot0)) * R < 0.004 ? 0.003 : 0); // (3 m high under the front port foot)
  const g = groundUnderLegs(body, c, hAt);
  assert.ok(g.slope > 0.5 * deg, 'tipped');
  assert.ok(g.N[0] < 0 && g.N[1] < 0, 'leaning away from the boulder');
});

test('boulders where the renderer draws them, a few meters high', () => {
  const s = fresh('landing-ground'), sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 0);
  const b = sc.bodies.find((x) => solid(x) && x.relief > 0 && x.b.type !== 'water_world');
  let hits = 0, max = 0;
  for (let i = 0; i < 4000; i++) { const t = boulderTop(b, atLatLon(b, 0.2 + (i % 80) * 4e-6, 1.1 + Math.floor(i / 80) * 4e-6)); if (t > 0) { hits++; max = Math.max(max, t); } }
  assert.ok(hits > 20, `${hits}`);
  assert.ok(max * 1000 > 1 && max * 1000 <= 11, `${max * 1000} m`);
});
