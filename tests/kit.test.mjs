// The utility mounts' kit: what's fitted, its rounds, making them up at a port, and the heat the ship makes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep } from '../src/flight/craft.js';
import { recover } from '../src/flight/combat.js';
import { UTIL, utilitiesOf, fullLoad, rearm, useRound } from '../src/flight/kit.js';
import { OUTFIT, fit, newProfile } from '../src/flight/career.js';
import { outfitRows } from '../src/flight/panels.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };

test('the mounts: as many as the ship has, each with one piece of kit; its rounds, and the price of more', () => {
  const o = { util1: 'heatsink', util2: 'heatsink', util3: 'chaff', util4: 'ecm' };
  assert.deepEqual(utilitiesOf(o, 4), { heatsink: 2, chaff: 1, cells: 0, ecm: 1 });
  assert.deepEqual(utilitiesOf(o, SHIP_TYPES.courser.utility), { heatsink: 2, chaff: 0, cells: 0, ecm: 0 }, 'the Courser has two mounts');
  const load = fullLoad(utilitiesOf(o, 4));
  assert.deepEqual(load, { heatsink: 2 * UTIL.heatsink.ammo, chaff: UTIL.chaff.ammo, cells: 0 });
  const ammo = { ...load };
  assert.ok(useRound(ammo, 'heatsink') && useRound(ammo, 'chaff'));
  assert.ok(!useRound({ heatsink: 0 }, 'heatsink'));
  assert.equal(rearm(ammo, utilitiesOf(o, 4)).cost, UTIL.heatsink.rearm + UTIL.chaff.rearm);
  assert.deepEqual(rearm(ammo, utilitiesOf(o, 4)).ammo, load);
});

test('outfitting fits kit to the mounts the ship has, and only those', () => {
  const p = newProfile(); p.credits = 50000;
  assert.match(fit(p, 'util1', 'cells'), /Fitted: Shield cell bank/);
  assert.ok(outfitRows(p, 2).every((r) => !/^util[34]$/.test(r.slot)));
  assert.ok(outfitRows(p, 4).some((r) => r.slot === 'util4'));
  assert.equal(OUTFIT.util1.length, 5);
});

test('heat: a boost heats the ship, silent running keeps it in and the shields down, a heat sink throws it out', () => {
  const s = fresh('kit-tests');
  const sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 3e6);
  const c = makeCraft('ship', v3.mul([1, 0.2, 0], sc.star.R * 40), [0, 1, 0]);
  c.fuel = 1; c.heat = 0;
  flyStep(sc, c, { ...I, boost: true }, 0.05);
  assert.ok(c.heat > 0.05, 'the boost\'s kick');
  const cool = (silent) => { const k = { ...c, heat: 0.5, silent, rot: [0, 0, 0], v: [0, 0, 0] }; for (let i = 0; i < 40; i++) flyStep(sc, k, I, 0.05); return k.heat; };
  assert.ok(cool(true) > cool(false) + 0.03, 'silent running sheds far less');
  const sh = { shield: 1, cap: 1, lastHit: -99, silent: true };
  recover(sc, sh, 0.1);
  assert.equal(sh.shield, 0, 'no shields running silent');
  const k = { ...c, heat: 0.6, rot: [0, 0, 0], v: [0, 0, 0], heatIn: 0.2 };
  flyStep(sc, k, I, 1);
  assert.ok(k.heat > 0.6, 'what the ship makes (the guns, a shield cell) heats it');
  const j = { ...c, heat: 0.6, rot: [0, 0, 0], v: [0, 0, 0], sinkUntil: sc.t + 10 };
  const plain = { ...c, heat: 0.6, rot: [0, 0, 0], v: [0, 0, 0] };
  flyStep(sc, j, I, 1); flyStep(sc, plain, I, 1);
  assert.ok(j.heat < plain.heat, 'a heat sink just thrown: it cools fast');
});
