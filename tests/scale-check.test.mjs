// The pure helpers of the scale-check shots (tools/scale-check-lib.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { focalOf, vfovOf, angleSpanDeg, project, solarTime, hhmm, spreadOf, blobs } from '../tools/scale-check-lib.mjs';

test('the default lens at 320x180', () => {
  assert.ok(Math.abs(focalOf(1.25) - 221.7) < 0.2);
  assert.ok(Math.abs((vfovOf(1.25) * 180) / Math.PI - 44.2) < 0.2);
});

test('the angle a beast spans from the cab eye', () => {
  assert.ok(Math.abs(angleSpanDeg(2.7, 20, 0, 1.75) - 4.96) < 0.05);
  assert.ok(angleSpanDeg(2.7, 10, 0, 1.75) > angleSpanDeg(2.7, 20, 0, 1.75));
});

test('projection: the middle, to the right, above, behind', () => {
  assert.deepEqual(project(0, 0, 5, 1.25), [160, 90]);
  const [x, y] = project(1, 1, 5, 1.25);
  assert.ok(x > 160 && y < 90);
  assert.equal(project(0, 0, -1, 1.25), null);
});

test('solar time, clock text and the spread', () => {
  assert.equal(solarTime(30, 0), 14);
  assert.ok(Math.abs(solarTime(-170, 170) - 13.3333) < 0.001);
  assert.equal(hhmm(13.5), '13:30');
  assert.equal(spreadOf(1000), 8);
});

test('blobs: two islands, the larger first', () => {
  const m = [1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1];
  const b = blobs(m, 4, 3);
  assert.equal(b.length, 2);
  assert.equal(b[0].n, 3);
  assert.deepEqual([b[1].x0, b[1].y0, b[1].n], [3, 2, 1]);
});
