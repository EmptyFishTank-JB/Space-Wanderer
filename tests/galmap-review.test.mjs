// The Milky Way's galaxy map after review: the budget chosen again every few ly the view moves (not at each 20 ly
// cube) and eased in and out so no star pops; the frustum's sides, so the budget goes to stars on the screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mapView, microTier, starAlpha, starField, DEFAULT_YAW, DEFAULT_PITCH } from '../src/flight/galview.js';

const size = { w: 426, h: 240 };
const cam = (dist, focus = [0, 0, 0]) => ({ focus, yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, dist });
const fill = (f, v, t) => { let c = []; for (let i = 0; i < 400 && (i < 2 || !f.complete); i++) c = f.update(v, t, { genMs: 50 }); return f.update(v, t); };

test('the budget follows the view a few ly at a time, and stars chosen or dropped ease in and out', () => {
  const f = starField(MW1_SEED, data.space), t = microTier(26);
  const a = fill(f, mapView(cam(26, [0.5, 0.5, 0]), size), t);
  let w = f.drawn(0);
  assert.ok(w.length === a.length && w.every((e) => e.w === 1), 'the first stars of an opening are there at once');
  // (6 ly on, inside the same 20 ly cube: chosen again)
  const b = fill(f, mapView(cam(26, [6.5, 0.5, 0]), size), t), A = new Set(a.map((s) => s.id)), B = new Set(b.map((s) => s.id));
  const added = b.filter((s) => !A.has(s.id)), dropped = a.filter((s) => !B.has(s.id));
  assert.ok(added.length > 0 && dropped.length > 0, `chosen again within the cube: ${added.length} in, ${dropped.length} out`);
  w = f.drawn(16);
  const wOf = new Map(w.map((e) => [e.st.id, e.w]));
  assert.ok(added.every((s) => wOf.get(s.id) > 0 && wOf.get(s.id) < 0.3), 'the new ones fading in');
  assert.ok(dropped.every((s) => wOf.has(s.id) && wOf.get(s.id) > 0.7), 'the dropped ones still there, fading out');
  for (let ms = 32; ms <= 2000; ms += 16) w = f.drawn(ms);
  assert.equal(w.length, b.length, 'settled: the dropped ones gone');
  assert.ok(w.every((e) => e.w > 0.98));
});

test("the frustum's sides: a star well off the screen to the side isn't in the volume", () => {
  const v = mapView({ ...cam(300), pitch: 0.2 }, size), t = microTier(300); // (tipped low, 0.2: the far cutoff is the distance from the eye, and at the default tip the camera is 157 ly over the plane)
  const ahead = v.C.map((c, i) => c + v.f[i] * 120);
  const onAxis = [ahead[0], ahead[1], v.planeZ], side = [ahead[0] + v.r[0] * 400, ahead[1] + v.r[1] * 400, v.planeZ];
  assert.ok(starAlpha(v, t, onAxis) > 0.5, `ahead: ${starAlpha(v, t, onAxis)}`);
  assert.equal(starAlpha(v, t, side), 0, 'far off to the side');
});
