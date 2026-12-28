// Leaving the survey ship's helm says where the ship is: holding its course only in flight (found in the Mavis 1102 play test: docked at an aerostat, its tube sealed,
// the line was "The ship holds its course"). docs/mavis/playtest.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leaveHelmLine } from '../src/ui/pilot/consts.js';

test('in flight the ship holds its course; down, it sits on its pad or its gear', () => {
  assert.match(leaveHelmLine({ mode: 'normal' }), /holds its course/);
  assert.match(leaveHelmLine({ mode: 'gravity' }), /holds its course/);
  for (const c of [{ mode: 'docked' }, { mode: 'landed', atSpire: 2 }, { mode: 'landed', atBase: 'x' }]) { assert.doesNotMatch(leaveHelmLine(c), /course/); assert.match(leaveHelmLine(c), /on its pad/); }
  assert.match(leaveHelmLine({ mode: 'landed' }), /on its gear/);
});
