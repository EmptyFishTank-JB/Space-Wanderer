// The galaxy map's picture of the whole Milky Way (src/render/galmacro.js): the proxy points drawn from the density the
// same every time, where the galaxy is; the map's light (a warm core, the arms bluer); the picture cast on the plane,
// the same for the same view, the galaxy where it should be and nothing past its edge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { samplePoints, macroPoints, macroTexture, renderMacro, addLine, addDot } from '../src/render/galmacro.js';
import { mapView, project, macroAlpha } from '../src/flight/galview.js';
import { MW, armsAt } from '../src/space/milkyway.js';

test('the proxy points are drawn from the density, the same every time, and differ with another seed', () => {
  const a = samplePoints(3000), b = samplePoints(3000), c = samplePoints(3000, 'another');
  assert.deepEqual(a.pos, b.pos);
  assert.deepEqual(a.col, b.col);
  assert.notDeepEqual(a.pos, c.pos);
  const P = macroPoints();
  assert.ok(P.n >= 10000 && P.n <= 30000, 'the spec\'s 10-30k');
  assert.equal(macroPoints(), P, 'made once');
  // where the galaxy is: inside its disk, mostly near the plane, crowding toward the core
  let inDisk = 0, nearPlane = 0, inner = 0;
  for (let k = 0; k < a.n; k++) {
    const x = a.pos[k * 3], y = a.pos[k * 3 + 1], z = a.pos[k * 3 + 2], r = Math.hypot(x - MW.core[0], y - MW.core[1]);
    if (r < MW.radius) inDisk++;
    if (Math.abs(z) < 2000) nearPlane++;
    if (r < MW.radius / 2) inner++;
  }
  assert.ok(inDisk / a.n > 0.99, `${inDisk}`);
  assert.ok(nearPlane / a.n > 0.6, `${nearPlane}`);
  assert.ok(inner / a.n > 0.5, 'more in the inner half of the disk than the outer, though it is a quarter of the area');
});

test('the map\'s light: the core bright and warm, an arm bluer than the core, nothing past the rim', () => {
  const T = macroTexture(), L = T.levels[0], n = L.n;
  const at = (x, y) => { const i = Math.floor(((x - MW.core[0]) / MW.mapSize + 0.5) * n), j = Math.floor(((y - MW.core[1]) / MW.mapSize + 0.5) * n); return [0, 1, 2].map((c) => L.data[(j * n + i) * 3 + c]); };
  const core = at(MW.core[0], MW.core[1]);
  assert.ok(core[0] > 0.5 && core[0] > core[2], 'warm at the core');
  // a point on an arm, out in the disk
  let arm = null;
  for (let x = -12000; x < 12000 && !arm; x += 250) { const A = armsAt(x, 2000); if (A.arm > 0.6 && A.dust < 0.2) arm = [x, 2000]; }
  assert.ok(arm, 'found an arm near Sol');
  const ac = at(...arm);
  assert.ok(ac[2] / ac[0] > core[2] / core[0], 'the arm bluer than the core');
  assert.deepEqual(at(MW.core[0] + 49900, MW.core[1] + 49900), [0, 0, 0]);
  assert.ok(T.levels.length > 4 && T.levels[T.levels.length - 1].n === 4, 'halved down to 4 × 4');
});

test('the picture: the same for the same view; the core lit where it projects; dark past the galaxy; fast enough', () => {
  const size = { w: 426, h: 240 }, v = mapView({ focus: [0, 0, 0], yaw: -Math.PI / 2, pitch: 1.05, dist: 140000 }, size);
  const w = v.MW, h = v.bottom - v.top, A = new Uint8ClampedArray(w * h * 4), B = new Uint8ClampedArray(w * h * 4);
  renderMacro(A, w, h, v, 0, v.top, macroAlpha(140000));
  renderMacro(B, w, h, v, 0, v.top, macroAlpha(140000));
  assert.deepEqual(A, B);
  const q = project(v, MW.core), px = (x, y) => { const o = (Math.floor(y - v.top) * w + Math.floor(x)) * 4; return [A[o], A[o + 1], A[o + 2], A[o + 3]]; };
  const c = px(q.x, q.y);
  assert.ok(c[0] > 120 && c[0] >= c[2], `the core warm and bright: ${c}`);
  assert.deepEqual(px(2, v.top + 2), [0, 0, 0, 255], 'a corner far off the galaxy dark (and opaque)');
  // zoomed in, the faint layer is cheap and opaque everywhere
  const v2 = mapView({ focus: [0, 0, 0], yaw: -Math.PI / 2, pitch: 0.55, dist: 20 }, size);
  const t0 = performance.now();
  for (let i = 0; i < 5; i++) renderMacro(A, w, h, v2, 0, v2.top, macroAlpha(20));
  assert.ok((performance.now() - t0) / 5 < 40, 'well inside a frame');
  for (let i = 3; i < A.length; i += 4 * 97) assert.equal(A[i], 255);
});

test('stars and stems are added into the picture (light added, clipped to it)', () => {
  const R = { data: new Uint8ClampedArray(10 * 10 * 4), w: 10, h: 10, x0: 0, y0: 0 };
  addDot(R, 5, 5, [100, 50, 20], 1, 2);
  addDot(R, 5, 5, [100, 50, 20], 1, 1);
  const o = (5 * 10 + 5) * 4;
  assert.deepEqual([...R.data.slice(o, o + 3)], [200, 100, 40]);
  addLine(R, -5, 0, 20, 0, [10, 10, 10], 1);
  assert.equal(R.data[0], 10); assert.equal(R.data[9 * 4], 10);
});
