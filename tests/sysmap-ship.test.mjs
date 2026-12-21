// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// Your ship on the 3D orrery: a small solid dart pointing the way you are going: its velocity when it moves (gravity drive
// too), its facing when it is nearly stopped or docked, a smooth blend between.
import test from 'node:test';
import assert from 'node:assert/strict';
import { v3 } from '../src/flight/world3d.js';
import { shipHeading, dartFaces, SPEED_LO, SPEED_HI } from '../src/flight/sysmap-ship.js';

const close = (a, b, e = 1e-6) => v3.len(v3.sub(a, b)) < e;

test('a ship at rest, docked or drifting slowly points the way it faces', () => {
  const f = v3.norm([1, 2, 0.5]);
  assert.ok(close(shipHeading({ f }), f));
  assert.ok(close(shipHeading({ f, v: [0, 0, 0] }), f));
  assert.ok(close(shipHeading({ f, v: v3.mul([0, 1, 0], SPEED_LO * 0.9) }), f));
});

test('a moving ship, in gravitational cruise too, points along its velocity, whatever way it faces', () => {
  const f = [1, 0, 0];
  assert.ok(close(shipHeading({ f, v: [0, 3, 0] }), [0, 1, 0]));
  assert.ok(close(shipHeading({ f, v: [0, 0, -SPEED_HI * 1.01] }), [0, 0, -1]));
  assert.ok(close(shipHeading({ f, v: [-5e5, 0, 0] }), [-1, 0, 0]), 'flying backward: where it is going'); // (gravity drive's speeds: hundreds of thousands of km/s)
});

test('between the two speeds the heading turns smoothly from the facing to the velocity', () => {
  const f = [1, 0, 0];
  let prev = 0;
  for (let k = 0; k <= 20; k++) {
    const sp = SPEED_LO + (SPEED_HI - SPEED_LO) * (k / 20), h = shipHeading({ f, v: [0, sp, 0] }), ang = Math.acos(Math.max(-1, Math.min(1, h[0])));
    assert.ok(Math.abs(v3.len(h) - 1) < 1e-9);
    assert.ok(ang >= prev - 1e-9, 'never turns back');
    assert.ok(ang - prev < 0.3, 'in small steps');
    prev = ang;
  }
  assert.ok(Math.abs(prev - Math.PI / 2) < 1e-6);
  assert.ok(close(shipHeading({ f: [1, 0, 0], v: [-SPEED_LO * 0.5 - SPEED_HI * 0.5, 0, 0] }), [-1, 0, 0]), 'opposite the facing at the middle of the blend: the velocity');
});

test('the dart\'s tip is where the heading points on the screen, and it turns in 3D with the camera', () => {
  const cam = { r: [1, 0, 0], u: [0, 0, 1], f: [0, 1, 0] }, light = [0, -1, 0.3];
  const side = dartFaces([1, 0, 0], cam, light, 10), up = dartFaces([0, 0, 1], cam, light, 10), away = dartFaces([0, 1, 0], cam, light, 10);
  assert.ok(side.tip[0] > 9 && Math.abs(side.tip[1]) < 1e-6, 'pointing right: the tip to the right');
  assert.ok(up.tip[1] < -9 && Math.abs(up.tip[0]) < 1e-6, 'pointing up: the tip above (y down)');
  assert.ok(Math.hypot(...away.tip) < 1e-6, 'pointing away: the tip on the middle');
  assert.ok(side.faces.length >= 3 && side.faces.length <= 8);
  assert.ok(side.faces.every((F, i) => i === 0 || F.z <= side.faces[i - 1].z), 'farthest first');
  // seen from the other side, the faces it shows are not the same
  const back = dartFaces([1, 0, 0], { r: [-1, 0, 0], u: [0, 0, 1], f: [0, -1, 0] }, light, 10);
  assert.ok(back.faces.some((F) => F.k !== side.faces[0].k) || back.faces.length !== side.faces.length);
});
