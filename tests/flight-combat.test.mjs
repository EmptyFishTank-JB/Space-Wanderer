// Fighting: lasers on their line, shields before hulls and coming back,
// pirates that press and break and run, and the law: bounties, crimes, notoriety.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, worldOf } from '../src/flight/craft.js';
import { makeFighter, aiInput, shoot, recover, damage, LASER, SHIELD, specFor } from '../src/flight/combat.js';
import { CLASSES } from '../src/flight/traffic.js';
import { newProfile, crime, wantedIn, PRICES, WANTED_S } from '../src/flight/career.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
function setup() {
  const s = fresh('combat-tests');
  const sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 1e6);
  const me = makeCraft('ship', v3.mul([1, 0.3, 0], sc.star.R * 30), [0, 1, 0]);
  Object.assign(me, { shield: 1, hull: 1, cap: 1, lastHit: -99, dmgK: 1 });
  return { sc, me };
}

test('a laser hits what is on its line, within range, and drains the guns', () => {
  const { sc, me } = setup();
  const ahead = makeFighter(sc, 'pirate', 'a', me, [0, 1, 0], 1.5, [0, -1, 0]);
  const aside = makeFighter(sc, 'pirate', 'b', me, [1, 0, 0], 1.5, [-1, 0, 0]);
  const far = makeFighter(sc, 'pirate', 'c', me, [0, 1, 0.001], LASER.range + 1, [0, -1, 0]);
  const r = shoot(sc, me, [aside, far, ahead], 0.1);
  assert.equal(r.hit, ahead, 'the one ahead');
  assert.ok(ahead.shield < 1 && aside.shield === 1 && far.shield === 1);
  assert.ok(me.cap < 1, 'the capacitor drains');
  me.cap = 0;
  assert.equal(shoot(sc, me, [ahead], 0.1), null, 'flat guns do not fire');
});

test('the shield takes it first, the hull after; the shield comes back once the hits stop', () => {
  const { sc, me } = setup();
  sc.t = 0;
  damage(sc, me, 0.6);
  assert.ok(Math.abs(me.shield - 0.4) < 1e-9 && me.hull === 1);
  damage(sc, me, 0.6);
  assert.equal(me.shield, 0);
  assert.ok(me.hull < 1 && me.hull > 0.8, 'the rest went to the hull');
  sc.t = SHIELD.down - 1; recover(sc, me, 1);
  assert.equal(me.shield, 0, 'not yet: a downed shield waits longer');
  sc.t = SHIELD.down + 5; recover(sc, me, 1);
  assert.ok(me.shield > 0, 'coming back');
  assert.equal(damage(sc, me, 100), true, 'enough of it and you are done');
});

test('a pirate closes, fires, breaks off when close, and runs when it is hurt', () => {
  const { sc, me } = setup();
  const p = makeFighter(sc, 'pirate', 'p', me, [0, -1, 0.1], 3, [0, 1, 0]);
  let fired = 0, broke = false, minD = Infinity;
  for (let i = 0; i < 1600; i++) {
    sc.t += 0.05;
    const { input, fire } = aiInput(sc, p, me, 0.05);
    flyStep(sc, p, input, 0.05); flyStep(sc, me, { ...I, yaw: 0.3 }, 0.05);
    if (fire && shoot(sc, p, [me], 0.05)) fired++;
    recover(sc, p, 0.05); recover(sc, me, 0.05);
    if (p.ai.state === 'break') broke = true;
    minD = Math.min(minD, v3.len(v3.sub(worldOf(sc, p).p, worldOf(sc, me).p)));
  }
  assert.ok(minD < 0.6, `it closed in (${(minD * 1000).toFixed(0)} m)`);
  assert.ok(fired > 20, 'it fired');
  assert.ok(me.shield < 1 || me.hull < 1, 'and hit');
  assert.ok(broke, 'it broke off and came round');
  p.hull = 0.2;
  aiInput(sc, p, me, 0.05);
  assert.equal(p.ai.state, 'flee');
  assert.ok(p.wanted && p.bounty > 0, 'a pirate is wanted, with a bounty');
});

test('ships of each class fly by their size', () => {
  const small = specFor(CLASSES.find((c) => c.id === 'wren')), big = specFor(CLASSES.find((c) => c.id === 'heron'));
  assert.ok(small.vmax > big.vmax && small.rates[0] > big.rates[0]);
});

test('crime: a bounty on you for a while, notoriety for a killing', () => {
  const p = newProfile();
  crime(p, 'sys', 'assault', 100);
  assert.equal(wantedIn(p, 'sys', 101), true);
  assert.equal(wantedIn(p, 'elsewhere', 101), false);
  assert.equal(p.wanted.sys.fine, PRICES.assault);
  assert.equal(p.notoriety, 0);
  crime(p, 'sys', 'murder', 200);
  assert.equal(p.notoriety, 1);
  assert.equal(p.wanted.sys.fine, PRICES.assault + PRICES.murder);
  assert.equal(wantedIn(p, 'sys', 200 + WANTED_S + 1), false, 'it lapses');
});

test('outfitting: fit better kit for its price (half the old one back), and the ship changes with it', async () => {
  const { OUTFIT, outfitK, fit } = await import('../src/flight/career.js');
  const p = newProfile();
  p.credits = 30000;
  assert.deepEqual(outfitK(p), { dmgK: 1, drainK: 1, mount: 'fixed', shieldK: 1, capK: 1, scoopK: 1, pressureK: 1 }, 'stock from new');
  assert.match(fit(p, 'shield', 'prismatic'), /Fitted/);
  assert.equal(p.credits, 30000 - OUTFIT.shield[2].price);
  assert.match(fit(p, 'shield', 'reinforced'), /back/, 'a cheaper one refunds');
  assert.equal(p.credits, 30000 - OUTFIT.shield[2].price - OUTFIT.shield[1].price + Math.round(OUTFIT.shield[2].price / 2));
  p.credits = 0;
  assert.equal(fit(p, 'laser', 'beam'), 'Not enough credits');
  // a stronger shield takes the same hit for less; harder lasers hit harder
  const { sc, me } = setup();
  const a = { ...me, shield: 1, shieldK: 1 }, b = { ...me, shield: 1, shieldK: 2 };
  damage(sc, a, 0.5); damage(sc, b, 0.5);
  assert.ok(b.shield > a.shield);
  const t1 = makeFighter(sc, 'pirate', 't1', me, [0, 1, 0], 1, [0, -1, 0]), t2 = makeFighter(sc, 'pirate', 't2', me, [0, 1, 0], 1, [0, -1, 0]);
  shoot(sc, { ...me, cap: 1, dmgK: 1 }, [t1], 0.5);
  shoot(sc, { ...me, cap: 1, dmgK: 1.8 }, [t2], 0.5);
  assert.ok(t2.shield < t1.shield);
});
