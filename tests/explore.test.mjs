// Exploration: the discovery scan, worlds resolved and mapped, and what the data sells for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { honk, chart, chartOf, worldValue, unsold, sellData, signalOf, WORLD, HONK_VALUE, MAP_K, FIRST_K, SURVEY_K } from '../src/flight/explore.js';
import { newProfile } from '../src/flight/career.js';

const types = { s1: { a: 'earth_like', b: 'rocky' }, s2: { c: 'gas_giant' } };
const typeOf = (sys, id) => types[sys][id];

test('the rarer the world, the more its data is worth; mapped, first, and from the survey ship, more again', () => {
  assert.ok(WORLD.earth_like.value > WORLD.water_world.value && WORLD.water_world.value > WORLD.gas_giant.value && WORLD.gas_giant.value > WORLD.rocky.value);
  const base = worldValue('gas_giant', 1);
  assert.equal(worldValue('gas_giant', 0), 0);
  assert.equal(worldValue('gas_giant', 2), Math.round(base * MAP_K));
  assert.equal(worldValue('gas_giant', 1, { first: true, survey: true }), Math.round(base * FIRST_K * SURVEY_K));
});

test('scans are kept until sold, at the best level reached, and sold only once', () => {
  const p = newProfile();
  assert.equal(chartOf(p, 's1'), null);
  assert.ok(honk(p, 's1', { first: true }));
  assert.ok(!honk(p, 's1'), 'once');
  assert.ok(chart(p, 's1', 'a', 1));
  assert.ok(!chart(p, 's1', 'a', 1), 'resolved already');
  assert.ok(chart(p, 's1', 'b', 2), 'mapped, which resolves it too');
  chart(p, 's2', 'c', 1, { survey: true });
  const U = unsold(p, typeOf);
  assert.deepEqual(U.map((u) => u.sys), ['s1', 's2'], 'the richest first');
  const s1 = Math.round(HONK_VALUE * FIRST_K) + worldValue('earth_like', 1, { first: true }) + worldValue('rocky', 2, { first: true });
  assert.equal(U[0].value, s1);
  const cr = p.credits, got = sellData(p, typeOf);
  assert.equal(got, s1 + worldValue('gas_giant', 1, { survey: true }));
  assert.equal(p.credits, cr + got);
  assert.deepEqual(unsold(p, typeOf), [], 'nothing left to sell');
  // mapping a world sold as resolved: only the difference is new
  chart(p, 's1', 'a', 2);
  assert.equal(unsold(p, typeOf)[0].value, worldValue('earth_like', 2, { first: true }) - worldValue('earth_like', 1, { first: true }));
});

test('each world is a signal at its own place on the scanner band, the same every time', () => {
  const a = signalOf({ id: 'p1', type: 'water_world', seed: 1234 }), b = signalOf({ id: 'p1', type: 'water_world', seed: 1234 });
  assert.deepEqual(a, b);
  assert.ok(a.at > 0 && a.at < 1);
  assert.equal(a.label, WORLD.water_world.label);
});
