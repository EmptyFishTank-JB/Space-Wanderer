// Target ahead from the reticle (src/flight/aimpick.js; owner, 2026-12-31: "the targeting doesn't follow the dot and is more towards the nose
// of the ship"): in the chase view the camera looks down at a point just ahead of the ship, so the picture's middle sits on the ship's nose
// while the reticle (the nose's line, far ahead) sits above it; target ahead now picks round the reticle's line of sight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aimLine, pickAhead, AHEAD_CONE } from '../src/flight/aimpick.js';
import { v3 } from '../src/flight/world3d.js';

const FOC = 250;
const project = (cam, p) => { const d = v3.sub(p, cam.p), z = v3.dot(d, cam.f); return z <= 0 ? null : { x: 160 + (FOC * v3.dot(d, cam.r)) / z, y: 90 - (FOC * v3.dot(d, cam.u)) / z, z }; };
// the survey ship's chase camera (view.js camera0): 0.23 km back, 0.05 km up, looking at a point 0.6 of that ahead of the ship
const ship = { p: [0, 0, 0], f: [1, 0, 0], u: [0, 0, 1] };
const back = 138 * 0.00167, up = 138 * 0.00036;
const camP = [-back, 0, up], look = v3.norm(v3.sub([back * 0.6, 0, 0], camP));
const chase = { p: camP, f: look, r: v3.norm(v3.cross(look, [0, 0, 1])), u: v3.cross(v3.norm(v3.cross(look, [0, 0, 1])), look) };

test('the chase camera: the reticle is above the picture\'s middle, and aimLine is its line', () => {
  const a = aimLine(project, chase, ship);
  assert.equal(a.reticle, true);
  assert.ok(a.at[1] < 90 - 20, `the dot at y ${a.at[1].toFixed(1)}, well above the middle`);
  assert.deepEqual(a.dir.map((v) => +v.toFixed(6)), [1, 0, 0]);
});

test('target ahead picks what is on the dot, not what is at the picture\'s middle (by the ship\'s nose)', () => {
  const a = aimLine(project, chase, ship), D = 3;
  const onDot = { id: 'salvage', p: v3.add(chase.p, v3.mul(a.dir, D)), R: 0.002 }, onMiddle = { id: 'canister', p: v3.add(chase.p, v3.mul(chase.f, D)), R: 0.002 };
  assert.equal(pickAhead(chase.p, a.dir, [onDot, onMiddle]).id, 'salvage');
  // the old way, round the camera's forward axis, picked the other
  assert.equal(pickAhead(chase.p, chase.f, [onDot, onMiddle]).id, 'canister');
  // and on screen it is the one drawn nearest the dot
  const q1 = project(chase, onDot.p), q2 = project(chase, onMiddle.p);
  assert.ok(Math.hypot(q1.x - a.at[0], q1.y - a.at[1]) < Math.hypot(q2.x - a.at[0], q2.y - a.at[1]));
});

test('the reticle off the picture (looking round) or none (on foot): round the picture\'s middle', () => {
  const lookingBack = { p: [0, 0, 0], f: [-1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] };
  const a = aimLine(project, lookingBack, ship);
  assert.equal(a.reticle, false); assert.deepEqual(a.at, [160, 90]); assert.deepEqual(a.dir, [-1, 0, 0]);
  assert.equal(aimLine(project, chase, null).reticle, false);
});

test('more than one under the dot: the nearer (a station before its world); a world the dot is on beats a small thing off it', () => {
  const from = [0, 0, 0], dir = [1, 0, 0];
  const world = { id: 'world', p: [50000, 0, 0], R: 6000 }, station = { id: 'station', p: [400, 0.5, 0], R: 1 }, buoy = { id: 'buoy', p: [100, 4, 0], R: 0.01 };
  assert.equal(pickAhead(from, dir, [world, station, buoy]).id, 'station');
  assert.equal(pickAhead(from, dir, [world, buoy]).id, 'world');
});

test('nothing within the cone: nothing picked', () => {
  const far = { id: 'x', p: [1, Math.tan(AHEAD_CONE + 0.05), 0], R: 0 };
  assert.equal(pickAhead([0, 0, 0], [1, 0, 0], [far]), null);
  assert.equal(pickAhead([0, 0, 0], [1, 0, 0], [{ id: 'behind', p: [-5, 0, 0], R: 0.1 }]), null);
});

test('the pilot: target ahead goes by the camera as drawn and the reticle\'s line (aimLine, pickAhead)', () => {
  const P = readFileSync(new URL('../src/ui/pilot.js', import.meta.url), 'utf8');
  const body = P.slice(P.indexOf('function targetAhead()'), P.indexOf('function cycleTarget('));
  assert.match(body, /const cam = session\.cam \|\| session\.camTrue/);
  assert.match(body, /aimLine\(SpaceRenderer\.projectPicture, cam,/);
  assert.match(body, /pickAhead\(cam\.p, aim\.dir,/);
});
