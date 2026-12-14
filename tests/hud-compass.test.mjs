// The HUD compass is a true sphere seen from its middle: the target's direction in the nose's frame, projected
// orthographically (right, up), solid on the near hemisphere and hollow on the far one; nothing is clamped to the rim.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compassPoint, compassMark } from '../src/flight/hud.js';

// a nose along +x, right +y, up +z
const nose = { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
const unit = (az, el) => [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)]; // az: toward the right
const D = Math.PI / 180;
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-9, `${m}: ${a} vs ${b}`);

test('ahead is the middle, in front', () => {
  const p = compassPoint([1, 0, 0], nose);
  near(p.x, 0, 'x'); near(p.y, 0, 'y'); assert.equal(p.z, 1);
});
test('dead behind is the middle too, on the far side', () => {
  const p = compassPoint([-1, 0, 0], nose);
  near(p.x, 0, 'x'); near(p.y, 0, 'y'); assert.equal(p.z, -1);
});
test('90 degrees left sits on the left rim, neither side', () => {
  const p = compassPoint(unit(-90 * D, 0), nose);
  near(p.x, -1, 'x'); near(p.y, 0, 'y'); near(p.z, 0, 'z');
});
test('behind and slightly left: near the middle, a little left, far side (not pushed to the rim)', () => {
  const p = compassPoint(unit(-170 * D, 0), nose);
  assert.ok(p.z < 0 && p.x < 0 && p.x > -0.2 && Math.abs(p.y) < 1e-9, JSON.stringify(p));
  assert.ok(Math.hypot(p.x, p.y) < 0.2, 'near the middle');
});
test('above and below are up and down the ball', () => {
  const up = compassPoint(unit(0, 90 * D), nose), dn = compassPoint(unit(0, -90 * D), nose);
  near(up.y, 1, 'up'); near(dn.y, -1, 'down'); near(up.x, 0, 'x');
  const back = compassPoint(unit(180 * D, 45 * D), nose);
  assert.ok(back.z < 0 && back.y > 0.7, 'above and behind: far side, high');
});
test('every direction lies on the unit sphere', () => {
  for (let k = 0; k < 50; k++) { const p = compassPoint(unit(k * 1.3, Math.sin(k) * 1.2), nose); near(Math.hypot(p.x, p.y, p.z), 1, 'unit'); }
});

// the ball as drawn: a recorder of the filled pixels
function drawn(d) {
  const rects = []; let fill = '';
  const ctx = { set fillStyle(v) { fill = v; }, get fillStyle() { return fill; }, fillRect(x, y, w, h) { rects.push({ x, y, w, h, c: fill }); } };
  compassMark(ctx, 50, 50, 7, d, nose, [255, 0, 0]);
  return rects.filter((r) => /^rgba?\(255,0,0/.test(r.c));
}
test('drawn: a solid square ahead at the middle; a hollow ring at the middle behind (its center empty)', () => {
  const solid = drawn([1, 0, 0]).filter((r) => r.w === 3 && r.h === 3);
  assert.equal(solid.length, 1); assert.deepEqual([solid[0].x, solid[0].y], [49, 49]);
  const behind = drawn([-1, 0, 0]);
  assert.equal(behind.filter((r) => r.w === 3).length, 0, 'no solid square');
  assert.ok(behind.some((r) => r.x === 49 && r.y === 48), 'the ring\'s top'); // the 5x5 ring round (50, 50)
  assert.ok(!behind.some((r) => r.x === 50 && r.y === 50), 'the center left open');
});
test('drawn: behind and left sits left of the middle, not on the rim', () => {
  const ring = drawn(unit(-170 * D, 0)), xs = ring.map((r) => r.x);
  assert.ok(Math.min(...xs) < 48 && Math.max(...xs) < 52, 'a little left of the middle');
});
