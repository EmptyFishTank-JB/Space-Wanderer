// Gusts in a gas giant's air (src/flight/giant-gusts.js gustAt, craft.js gustStep): the air alive round a ship whether it
// flies through it or drifts with the wind; stronger in a storm's wall and deeper down; pure and deterministic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, v3, atLatLon } from '../src/flight/world3d.js';
import { makeCraft, flyStep } from '../src/flight/craft.js';
import { airAt, weatherOf, greatOf } from '../src/flight/atmosphere.js';
import { gustAt, couplingAt, gustShakeCam } from '../src/flight/giant-gusts.js';

const s0 = fresh('gusts-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const scene = systemScene(seed, at.systemId, data.space, 0), b = scene.byId[at.bodyId];
const G = greatOf(weatherOf(b));
const place = (lat, lon, alt) => v3.mul(atLatLon(b, lat, lon), b.R + alt);
const CALM = [0.05, 2.5, 10], WALL = [G.latitude + G.wall * G.width, G.longitude, 0];

/** A ship left alone in the air for `secs` (no stick, throttle 0): with flight assist off it starts drifting with the wind. */
function coast(where, { fa = false, secs = 10 } = {}) {
  const p = place(...where), n = v3.norm(p), c = makeCraft('ship', p, v3.norm(v3.cross(b.axis || [0, 0, 1], n)), n, { kind: 'spin', id: b.id });
  c.mode = 'normal'; c.faOff = !fa; c.throttle = 0; c.hull = 1;
  if (!fa) c.v = airAt(b, p, 0).wind.slice();
  scene.mt = 0; scene.t = 0;
  const dt = 1 / 60, f0 = c.f.slice();
  let ref = p.slice(), dev = 0, turn = 0, shake = 0, dvMax = 0, vPrev = c.v.slice();
  for (let i = 0; i < secs * 60; i++) {
    scene.mt += dt; scene.t += dt;
    flyStep(scene, c, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, dt);
    if (!fa) ref = v3.add(ref, v3.mul(airAt(b, ref, scene.mt).wind, dt));
    dev = Math.max(dev, v3.len(v3.sub(c.p, ref)) * 1000);
    turn = Math.max(turn, (Math.acos(Math.min(1, v3.dot(c.f, f0))) * 180) / Math.PI);
    shake = Math.max(shake, c.shake);
    dvMax = Math.max(dvMax, (v3.len(v3.sub(c.v, vPrev)) * 1000) / dt); vPrev = c.v.slice();
  }
  return { c, dev, turn, shake, dvMax };
}

test('a ship coasting with the wind (no thrust, no airspeed) is still pushed about, turned and shaken by the gusts', () => {
  const r = coast(CALM);
  assert.ok(r.dev > 2, `pushed off the wind's own path: ${r.dev.toFixed(1)} m in 10 s`);
  assert.ok(r.turn > 0.5, `turned: ${r.turn.toFixed(2)}°`);
  assert.ok(r.shake > 0.05, `shaken: ${r.shake.toFixed(2)}`);
  assert.ok(r.dvMax > 0.2, `a real change of velocity: ${r.dvMax.toFixed(2)} m/s²`);
  assert.ok(r.c.gust && r.c.gust.k > 0, 'the gust kept on the craft for the camera');
});
test('with flight assist holding the ship still, a gust still moves it before the thrusters catch it', () => {
  const r = coast(CALM, { fa: true });
  assert.ok(r.dev > 0.5, `${r.dev.toFixed(2)} m`);
  assert.ok(r.dev < 50, `but caught: ${r.dev.toFixed(1)} m`);
});
test('rougher in the great storm\'s eyewall than in calm air, and rougher deeper down than up in the thin air', () => {
  const calm = gustAt(b, place(...CALM), 50), wall = gustAt(b, place(...WALL), 50);
  assert.ok(wall.intensity > calm.intensity + 0.3, `${wall.intensity} against ${calm.intensity}`);
  const r0 = coast(CALM), r1 = coast(WALL);
  assert.ok(r1.dev > 3 * r0.dev && r1.shake > r0.shake, `${r1.dev} m against ${r0.dev} m`);
  const high = gustAt(b, place(0.05, 2.5, 60), 50), deep = gustAt(b, place(0.05, 2.5, -40), 50);
  assert.ok(deep.intensity > high.intensity, `${deep.intensity} deep against ${high.intensity} high`);
  assert.ok(deep.couple > high.couple, 'the denser air shoves harder');
  assert.equal(gustAt(b, place(0.05, 2.5, 600), 50).intensity, 0, 'out of the air: none');
});
test('pure: the same place and time the same gust; it changes over time and along the way; a faster craft is shoved harder', () => {
  const p = place(...CALM), a = gustAt(b, p, 12.3), a2 = gustAt(b, p, 12.3);
  assert.deepEqual(a, a2);
  assert.ok(v3.len(v3.sub(a.gust, gustAt(b, p, 14).gust)) > 1e-5, 'on in time');
  assert.ok(v3.len(v3.sub(a.gust, gustAt(b, v3.add(p, [1.5, 0, 0]), 12.3).gust)) > 1e-5, 'on along the way');
  assert.ok(couplingAt(0.17, 300) > couplingAt(0.17, 0) * 2);
  // the camera's share: a small turn, none at rest
  const cam = { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  assert.equal(gustShakeCam(cam, 0, 3), cam);
  const s = gustShakeCam(cam, 1, 3.3), ang = (Math.acos(Math.min(1, v3.dot(s.f, cam.f))) * 180) / Math.PI;
  assert.ok(ang > 0.01 && ang < 2, `${ang}°`);
});
