// The camera views (each craft's view key, and the race camera) are kept in the saved controls, so a relaunch keeps them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { controls, loadControls, saveControls } from '../src/ui/controls.js';

const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test('the views chosen survive a save and a fresh load', () => {
  const s = store();
  loadControls(s);
  assert.deepEqual(controls.views, {});
  controls.views = { ship: 'chase', rover: 'chase' }; controls.raceView = 'cockpit';
  saveControls();
  controls.views = {}; controls.raceView = undefined;
  loadControls(s);
  assert.deepEqual(controls.views, { ship: 'chase', rover: 'chase' });
  assert.equal(controls.raceView, 'cockpit');
});

test('an old save without views loads the defaults', () => {
  const s = store();
  s.setItem('x', 'y');
  loadControls(s);
  assert.deepEqual(controls.views, {});
  assert.equal(controls.raceView, undefined);
});
