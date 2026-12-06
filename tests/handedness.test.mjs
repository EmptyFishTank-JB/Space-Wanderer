// The flight's view is right-handed: r = f × u, so what's to your right in the world is to the right on the screen,
// not as in a mirror. Earth's continents, the real sky and the planets' turning read as they really do; the controls
// turn the ship as they always did, whichever hand its frame is (one from an old save squared on loading).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem, sysDir } from '../src/space/system.js';
import { skyFor } from '../src/render/sky.js';
import { systemScene, advance, v3, atLatLon, fromBody } from '../src/flight/world3d.js';
import { makeCraft, flyStep, ortho, hand } from '../src/flight/craft.js';
import { packSession, unpackSession } from '../src/flight/savegame.js';

const D2R = Math.PI / 180, I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const sol = getSystem(MW1_SEED, 'real:sol', data.space);
const onScreen = (cam, v) => { const z = v3.dot(v, cam.f); return [v3.dot(v, cam.r) / z, v3.dot(v, cam.u) / z]; };

test('a frame is right-handed: r = f × u', () => {
  const o = ortho([0.3, 0.8, -0.2], [0, 0, 1]);
  assert.ok(v3.len(v3.sub(o.r, v3.cross(o.f, o.u))) < 1e-9);
  assert.equal(hand(o), -1);
});

test('the real sky as it is: Orion with celestial north up, Betelgeuse upper left of Rigel; Procyon upper right of Sirius with the galaxy\'s north up', () => {
  const sky = skyFor(MW1_SEED, sol, data.space);
  const dir = (n) => { const s = sky.stars.find((x) => x.name === n); return [Math.cos(s.el) * Math.cos(s.az), Math.cos(s.el) * Math.sin(s.az), Math.sin(s.el)]; };
  const ncp = sysDir(sol, [-0.4838, 0.747, 0.456]); // (the north celestial pole, galactic l 122.93°, b 27.13°)
  const cam = ortho(v3.add(dir('Betelgeuse'), dir('Rigel')), ncp), B = onScreen(cam, dir('Betelgeuse')), R = onScreen(cam, dir('Rigel'));
  assert.ok(B[0] < R[0] && B[1] > R[1], 'Betelgeuse to the upper left');
  const l = 218 * D2R, b = 2 * D2R, cam2 = ortho(sysDir(sol, [Math.cos(b) * Math.cos(l), Math.cos(b) * Math.sin(l), Math.sin(b)]), sysDir(sol, [0, 0, 1]));
  const S = onScreen(cam2, dir('Sirius')), P = onScreen(cam2, dir('Procyon'));
  assert.ok(P[0] > S[0] && P[1] > S[1], 'Procyon to the upper right');
});

test("Earth as it is: looking down on Africa with north up, Arabia and the east to the right", () => {
  const sc = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt), E = sc.byId.earth;
  advance(sc, sol.startMt);
  const at = (la, lo) => fromBody(E, atLatLon(E, la * D2R, lo * D2R));
  const d = at(5, 25), cam = ortho(v3.mul(d, -1), E.axis);
  const rel = (v) => onScreen(cam, v3.sub(v3.mul(v, E.R), v3.mul(d, E.R * 4)));
  assert.ok(rel(at(22, 45))[0] > rel(at(5, 25))[0], 'Arabia to the right of central Africa');
  assert.ok(rel(at(5, 0))[0] < rel(at(5, 25))[0], 'the Gulf of Guinea to the left');
});

test('the controls turn the ship as they always did, a right-handed frame or an old left-handed one', () => {
  const sc = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
  for (const old of [false, true]) {
    // (out in empty space, far from any world, so its frame stays the star's as it's set)
    const c = makeCraft('ship', [4e9, 3e9, 1e9], [1, 0, 0], [0, 0, 1]);
    c.mode = 'normal';
    if (old) c.r = v3.cross(c.u, c.f); // (as frames were made before)
    assert.equal(hand(c), old ? 1 : -1);
    const r0 = c.r.slice(), u0 = c.u.slice(), f0 = c.f.slice();
    for (let i = 0; i < 10; i++) flyStep(sc, c, { ...I, yaw: 1 }, 0.05);
    assert.ok(v3.dot(v3.sub(c.f, f0), r0) > 0.01, `${old ? 'old' : 'new'} frame: yaw turns the nose toward r`);
    assert.equal(hand(c), old ? 1 : -1, 'turning keeps its hand');
    const f1 = c.f.slice(), u1 = c.u.slice();
    for (let i = 0; i < 10; i++) flyStep(sc, c, { ...I, pitch: 1 }, 0.05);
    assert.ok(v3.dot(v3.sub(c.f, f1), u1) > 0.01, `${old ? 'old' : 'new'} frame: pitch raises the nose toward u`);
    void u0;
  }
});

test('an old save\'s left-handed attitude is squared right-handed when it loads', () => {
  const sc = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
  const c = makeCraft('ship', [0, 0, 1e6], [1, 0, 0], [0, 0, 1]);
  c.r = v3.cross(c.u, c.f);
  const s = { seed: MW1_SEED, scene: sc, systemId: 'real:sol', mt0: sol.startMt, t: 0, ship: c, views: {}, comms: [], fighters: [], beams: [], booms: [], diverted: new Set() };
  const back = unpackSession(JSON.parse(JSON.stringify(packSession(s))), data.space);
  assert.equal(hand(back.ship), -1);
  assert.ok(v3.len(v3.sub(back.ship.f, [1, 0, 0])) < 1e-9 && v3.len(v3.sub(back.ship.u, [0, 0, 1])) < 1e-9);
});
