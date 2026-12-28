// The ship's keyboard: the layout from before the Elite binds, restored. The mouse pitches and yaws, W/S thrust, A/D
// roll, Q/E slide, Space and C thrust up and down, Shift+W/S set the throttle, X cuts it. Saved keys that were only the
// previous defaults move to it; keys the player set themselves stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStorage } from '../src/persist/snapshot.js';
import { controls, loadControls, saveControls, keyActions, keysOf, SHIP_KEYS_REV1, KEYS_REV } from '../src/ui/controls.js';

const fresh = () => loadControls(new MemoryStorage());
const KEY = 'terrarium.controls';
/** Storage holding a save made under the old layout (its keys as given over the old defaults). */
const savedOld = (keys = {}, extra = {}) => { const st = new MemoryStorage(); st.setItem(KEY, JSON.stringify({ v: 2, bind: {}, bind2: {}, keys: { ...SHIP_KEYS_REV1, ...keys }, axes: {}, inv: {}, ...extra })); return st; };

test('the default ship keys: each key does one thing', () => {
  fresh();
  const only = (key, id) => assert.deepEqual(keyActions('ship', key), [id], `${key} is ${id}`);
  only('a', 'ship.kRollLeft'); only('d', 'ship.kRollRight');
  only('q', 'ship.kLeft'); only('e', 'ship.kRight');
  only(' ', 'ship.kUp'); only('c', 'ship.kDown');
  only('x', 'ship.stop');
  only('ArrowUp', 'ship.kPitchUp'); only('ArrowDown', 'ship.kPitchDown'); only('ArrowLeft', 'ship.kYawLeft'); only('ArrowRight', 'ship.kYawRight');
  assert.deepEqual(keyActions('ship', 'w'), ['ship.thrUp']);
  assert.deepEqual(keyActions('ship', 's'), ['ship.thrDown']);
  assert.deepEqual(keysOf('ship.kUp'), [' ', null]);
  assert.deepEqual(keysOf('ship.kDown'), ['c', null]);
  for (const k of ['r', 'f']) assert.deepEqual(keyActions('ship', k).filter((id) => id !== 'ship.redline'), [], `${k} no longer thrusts`); // (R is the Redline Burn now, src/flight/redline.js: not a thrust)
});

test('A and D no longer yaw, and nothing else on the ship page shares a key', () => {
  fresh();
  assert.ok(!keysOf('ship.kYawLeft').includes('a') && !keysOf('ship.kYawRight').includes('d'));
  const seen = new Map();
  for (const id of Object.keys(controls.keys)) {
    if (!id.startsWith('ship.')) continue;
    for (const k of controls.keys[id]) if (k) { assert.ok(!seen.has(k), `${k}: ${id} and ${seen.get(k)}`); seen.set(k, id); }
  }
});

test('keys saved as the old defaults move to the restored ones', () => {
  loadControls(savedOld());
  assert.deepEqual(keysOf('ship.kRollLeft'), ['a', null]);
  assert.deepEqual(keysOf('ship.kYawRight'), ['ArrowRight', null]);
  assert.deepEqual(keysOf('ship.kUp'), [' ', null]);
  assert.deepEqual(keysOf('ship.kDown'), ['c', null]);
  assert.deepEqual(keyActions('ship', 'd'), ['ship.kRollRight']);
});

test('a save with no ship keys at all (never touched) is on the new defaults too', () => {
  const st = new MemoryStorage(); st.setItem(KEY, JSON.stringify({ v: 2, bind: {}, keys: {}, axes: {} }));
  loadControls(st);
  assert.deepEqual(keysOf('ship.kRollLeft'), ['a', null]);
});

test('keys the player set stay: one changed key keeps every saved key as it was', () => {
  loadControls(savedOld({ 'ship.kUp': ['t', ' '] }));
  assert.deepEqual(keysOf('ship.kUp'), ['t', ' ']);
  assert.deepEqual(keysOf('ship.kYawLeft'), ['a', null], 'the rest of the saved keys are theirs too');
  assert.deepEqual(keysOf('ship.kRollLeft'), ['ArrowLeft', null]);
});

test('a save already on the new layout is left alone, even where it matches the old defaults', () => {
  loadControls(savedOld({}, { kv: KEYS_REV }));
  assert.deepEqual(keysOf('ship.kYawLeft'), ['a', null]);
});

test('once saved, the layout is marked: the migration does not run again over a later choice', () => {
  const st = savedOld();
  loadControls(st);
  saveControls();
  assert.equal(JSON.parse(st.getItem(KEY)).kv, KEYS_REV);
  loadControls(st);
  assert.deepEqual(keysOf('ship.kRollLeft'), ['a', null]);
  controls.keys['ship.kRollLeft'] = ['ArrowLeft', null]; saveControls(); // (the player picks the old key on purpose)
  loadControls(st);
  assert.deepEqual(keysOf('ship.kRollLeft'), ['ArrowLeft', null]);
});
