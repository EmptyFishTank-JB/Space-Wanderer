// Fire groups (firegroups.js): up to ten, A to J; weapons and utilities each on 1, 2 or neither; an older save's made whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FG_MAX, FG_LETTERS, defaultGroups, normalizeGroups, setGroupCount, cycleItem, weaponOn, kitOn, describeGroup } from '../src/flight/firegroups.js';

test('an older save (two groups, weapons only) is kept and made whole', () => {
  const L = normalizeGroups([{ guns: 'P', mining: 'S' }, { guns: 'S', mining: 'P' }]);
  assert.equal(L.length, 2);
  assert.deepEqual(L[1], { guns: 'S', mining: 'P', heatsink: '-', chaff: '-', cells: '-', ecm: '-' });
  assert.equal(normalizeGroups(null).length, 2);
  assert.equal(normalizeGroups(Array.from({ length: 14 }, () => ({}))).length, FG_MAX);
});

test('up to ten groups, lettered A to J', () => {
  const L = defaultGroups();
  setGroupCount(L, 12);
  assert.equal(L.length, 10);
  assert.equal(FG_LETTERS[L.length - 1], 'J');
  setGroupCount(L, 0);
  assert.equal(L.length, 1);
});

test('each item round 1, 2, neither; utilities go off by trigger', () => {
  const G = defaultGroups()[0];
  G.guns = 'P'; G.mining = 'S'; // (changed: a new group is clear now; the weapons and mining laser set here as an older save's would be)
  assert.equal(cycleItem(G, 'chaff'), 'P');
  assert.equal(cycleItem(G, 'cells'), 'P');
  assert.equal(cycleItem(G, 'cells'), 'S');
  assert.equal(cycleItem(G, 'ecm', -1), 'S');
  assert.equal(cycleItem(G, 'ecm', -1), 'P');
  assert.deepEqual(kitOn(G, 'P'), ['chaff', 'ecm']);
  assert.deepEqual(kitOn(G, 'S'), ['cell']);
  assert.equal(weaponOn(G, 'P'), 0);
  assert.equal(weaponOn(G, 'S'), 1);
  G.guns = '-';
  assert.equal(weaponOn(G, 'P'), null);
  assert.equal(describeGroup(G, (k) => k !== 'ecm'), '1: chaff launcher · 2: mining laser, shield cell bank');
});
