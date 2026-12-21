// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The ship's systems: its modules and their power, flight assist off, the
// shield generator switched off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep } from '../src/flight/craft.js';
import { recover } from '../src/flight/combat.js';
import { shipModules, powerUse, POWER_CAP } from '../src/flight/shipsys.js';
import { newProfile } from '../src/flight/career.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const scene = () => { const s = fresh('shipsys-tests'); return systemScene(s.space.galaxySeed, s.space.systemId, data.space, 3e6); };

test('the modules: the core ones and what is fitted, within the plant\'s output; worn as the hull is', () => {
  const p = newProfile(), c = { hull: 1 };
  const mods = shipModules(p, c);
  for (const id of ['plant', 'thrusters', 'warp', 'life', 'distributor', 'sensors', 'tank', 'weapons', 'shield', 'scoop', 'dockpc', 'hatch']) assert.ok(mods.some((m) => m.id === id), id);
  assert.ok(mods.every((m) => m.on && m.health === 1));
  const P = powerUse(mods);
  assert.ok(P.used > 0 && P.used <= POWER_CAP, `${P.used} MW of ${POWER_CAP}`);
  // better shields draw more; switched off, nothing
  p.outfit.shield = 'prismatic';
  const more = powerUse(shipModules(p, c)).used;
  assert.ok(more > P.used);
  const off = powerUse(shipModules(p, { hull: 1, off: { shield: true } })).used;
  assert.ok(off < more);
  // a dented hull wears them, the thrusters more than the tank
  const worn = shipModules(p, { hull: 0.5 });
  const h = (id) => worn.find((m) => m.id === id).health;
  assert.ok(h('thrusters') < h('tank') && h('tank') < 1);
  assert.equal(shipModules({ ...p, dockComputer: false }, c).find((m) => m.id === 'dockpc').on, false);
});

test('flight assist off: the ship keeps its speed and its turn when you let go', () => {
  const sc = scene();
  const c = makeCraft('ship', v3.mul([1, 0.2, 0], sc.star.R * 40), [0, 1, 0]);
  c.faOff = true; c.throttle = 1;
  for (let i = 0; i < 40; i++) flyStep(sc, c, { ...I, yaw: 1 }, 0.05);
  const v = v3.len(c.v), turn = c.rot[1];
  assert.ok(v > 0.05 && turn > 0.1, 'thrust and a turn built up');
  c.throttle = 0;
  for (let i = 0; i < 40; i++) flyStep(sc, c, I, 0.05);
  assert.ok(Math.abs(v3.len(c.v) - v) < 1e-9, 'drifting on at the same speed');
  assert.ok(Math.abs(c.rot[1] - turn) < 1e-9, 'still turning');
  // flight assist on again: it stops the turn and the ship
  c.faOff = false;
  for (let i = 0; i < 200; i++) flyStep(sc, c, I, 0.05);
  assert.ok(v3.len(c.v) < 1e-6 && Math.abs(c.rot[1]) < 1e-3);
});

test('the shield generator switched off: no shields, and none coming back', () => {
  const sc = scene();
  const c = { shield: 0.6, cap: 1, lastHit: -999, off: { shield: true } };
  recover(sc, c, 1);
  assert.equal(c.shield, 0);
  for (let i = 0; i < 100; i++) recover(sc, c, 1);
  assert.equal(c.shield, 0);
  c.off.shield = false;
  sc.t = 1e6;
  for (let i = 0; i < 100; i++) recover(sc, c, 1);
  assert.ok(c.shield > 0.5, 'back on, they come back');
});
