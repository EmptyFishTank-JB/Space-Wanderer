// The power distributor: whole pips only, each taken from the system with
// most; of two with the same, from the one that was given a pip first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addPip } from '../src/flight/craft.js';

const pips = (c) => c.pips.map((v) => v / 2); // (kept in halves: shown as whole pips)

test('a pip comes whole, from the system with most', () => {
  const c = { pips: [4, 4, 4] };
  addPip(c, 1); // engines: from systems or weapons (a tie, neither given one yet: systems)
  assert.deepEqual(pips(c), [1, 3, 2]);
  addPip(c, 1); // again: weapons has most
  assert.deepEqual(pips(c), [1, 4, 1]);
  addPip(c, 1); // at most four to one
  assert.deepEqual(pips(c), [1, 4, 1]);
  assert.ok(c.pips.every((v) => v % 2 === 0), 'never a half');
});

test('of two with the same, it comes from the one given a pip first', () => {
  const c = { pips: [4, 4, 4] };
  addPip(c, 0); // systems 3: from engines (a tie, the first)
  assert.deepEqual(pips(c), [3, 1, 2]);
  addPip(c, 2); // weapons: systems has most (3)
  assert.deepEqual(pips(c), [2, 1, 3]);
  addPip(c, 1); // engines: systems 2 and weapons 3: weapons has most
  assert.deepEqual(pips(c), [2, 2, 2]);
  // all even now; systems was given its pip before weapons was, so the next to engines comes from systems
  addPip(c, 1);
  assert.deepEqual(pips(c), [1, 3, 2]);
});

test('half pips left from before are put back to balanced first', () => {
  const c = { pips: [3, 5, 4] };
  addPip(c, 2);
  assert.ok(c.pips.every((v) => v % 2 === 0));
  assert.equal(c.pips.reduce((a, v) => a + v, 0), 12);
});
