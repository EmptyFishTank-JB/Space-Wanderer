// The game's progress exported to a file and read back in: the career and the flight, refused if it isn't one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGameExport, readGameExport, applyGameExport } from '../src/flight/gameexport.js';
import { FLIGHT_KEY } from '../src/flight/savegame.js';

const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test('an export carries the career and reads back; a stranger file is refused', () => {
  const profile = { v: 1, credits: 1234, missions: [{ id: 'm1' }] };
  const a = store({ 'terrarium.pilot': JSON.stringify(profile) });
  const r = readGameExport(buildGameExport(a));
  assert.ok(r.ok);
  assert.deepEqual(r.profile, profile);
  assert.equal(r.flight, null);
  const b = store({ [FLIGHT_KEY]: '{"old":1}' });
  assert.ok(applyGameExport(r, b));
  assert.deepEqual(JSON.parse(b.getItem('terrarium.pilot')), profile);
  assert.equal(b.getItem(FLIGHT_KEY), null, 'no flight in it: the old one cleared');
  assert.equal(readGameExport('{"format":"other"}').ok, false);
  assert.equal(readGameExport('not json').ok, false);
});
