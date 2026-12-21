// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The dev racer page's launches keep their own throwaway save (the user: the tester was moving their real ship into gravity drive far from the main system).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebPlatform, isSandbox } from '../src/platform.js';

const fakeLS = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test('a dev race address is a sandbox; the game\'s own address is not', () => {
  assert.equal(isSandbox({ location: { search: '?skipmenu=1&speeder=tube&tube=the-plunge' } }), true);
  assert.equal(isSandbox({ location: { search: '?sandbox=1' } }), true);
  assert.equal(isSandbox({ location: { search: '' } }), false);
  assert.equal(isSandbox({ location: { search: '?skipmenu=1' } }), false);
});

test('in a sandbox the save goes to memory, never to the player\'s localStorage', () => {
  const ls = fakeLS(); ls.setItem('terrarium:save', 'REAL');
  const p = createWebPlatform({ location: { search: '?speeder=circuit&sandbox=1' }, localStorage: ls });
  assert.equal(p.storage.getItem('terrarium:save'), null, 'the real save is not read');
  p.storage.setItem('terrarium:save', 'TEST');
  assert.equal(ls.getItem('terrarium:save'), 'REAL', 'the real save is untouched');
});

test('the game itself still saves to localStorage', () => {
  const ls = fakeLS();
  const p = createWebPlatform({ location: { search: '' }, localStorage: ls });
  p.storage.setItem('k', 'v');
  assert.equal(ls.getItem('k'), 'v');
});
