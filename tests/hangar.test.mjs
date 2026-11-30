// The hangar follows the station's shape: an octagonal prism with pads on
// every face, each pad's up toward the axis. A ship set down on a wall or the
// ceiling sits square to it; the docking computer takes a ship to a ceiling
// pad and back out without a scrape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, stationFrame, stationClear, v3, PADS, FACES, STATION, octR } from '../src/flight/world3d.js';
import { makeCraft, flyStep, placeOnPad } from '../src/flight/craft.js';
import { dockingStep } from '../src/flight/autopilot.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };

test('pads on every face of the hangar, each one\'s up toward the axis', () => {
  const faces = new Set(PADS.map((p) => p.face));
  assert.equal(faces.size, 8, 'all eight faces');
  for (const p of PADS) {
    assert.ok(Math.abs(octR(p.c[1], p.c[2]) - STATION.hangar.A) < 0.01, `pad ${p.n} on its face`);
    assert.ok(v3.dot(p.up, v3.mul(FACES[p.face], -1)) > 0.999, `pad ${p.n} faces the axis`);
    assert.ok(stationClear(v3.add(p.c, v3.mul(p.up, 40)), [20, 20, 10]), `clear above pad ${p.n}`);
    assert.ok(!stationClear(v3.add(p.c, v3.mul(p.up, -10)), [5, 5, 5]), `pad ${p.n}'s face is solid`);
  }
  assert.ok(PADS.some((p) => p.up[2] < -0.99), 'some on the ceiling');
});

test('a ship set down on a wall pad sits square to it', () => {
  const c = makeCraft('ship', [0, 0, 0]);
  const pad = PADS.find((p) => Math.abs(p.up[1]) > 0.99);
  placeOnPad({}, c, pad.n);
  assert.ok(v3.dot(c.u, pad.up) > 0.999);
  assert.ok(Math.abs(v3.dot(v3.sub(c.p.map((x) => x * 1000), pad.c), pad.up) - c.spec.clear * 1000) < 0.01);
});

test('the docking computer takes a ship to a ceiling pad, and back out, without a scrape', () => {
  const s = fresh('hangar-tests');
  const sys = [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)].find((c) => stationIn(s.space.galaxySeed, c.id, data.space));
  const sc = systemScene(s.space.galaxySeed, sys.id, data.space, 3e6), st = sc.station, fr0 = stationFrame(st, 0);
  const pad = PADS.find((p) => p.up[2] < -0.99);
  const c = makeCraft('ship', [0, 0, 0], v3.add(v3.mul(st.axis, -1), [0.2, 0.1, 0]), [0.3, 0.5, 0.8], { kind: 'body', id: st.host });
  c.type = 'kestrel'; c.spec = SHIP_TYPES.kestrel.spec; c.dock = pad.n;
  c.p = v3.sub(v3.add(st.c, v3.add(v3.mul(st.axis, 6), v3.mul(fr0.u, 0.3))), sc.byId[st.host].c);
  let hits = 0;
  for (let i = 0; i < 40000 && c.mode !== 'docked'; i++) { sc.t += 0.05; const ap = dockingStep(sc, c, 0.05); flyStep(sc, c, ap ? ap.input : I, 0.05); if (c.shake === 0.5) hits++; }
  assert.equal(c.mode, 'docked', c.msg);
  assert.ok(v3.dot(c.u, pad.up) > 0.99, 'square to the ceiling pad, its up down toward the axis');
  c.undock = true;
  let done = false;
  for (let i = 0; i < 20000 && !done; i++) { sc.t += 0.05; const ap = dockingStep(sc, c, 0.05); if (ap && ap.done) done = true; flyStep(sc, c, ap ? ap.input : I, 0.05); if (c.shake === 0.5) hits++; }
  assert.ok(done, 'flew out');
  assert.equal(hits, 0, 'never touched the station');
});
