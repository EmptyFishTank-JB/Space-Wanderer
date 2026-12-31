// The game's saves written between frames (src/persist/write-behind.js, docs/engine/hitches.md): with idle callbacks (as in a browser) a save waits for one and
// the key's newest is what lands; a read flushes first; a cleared key or a replaced game lets go of what waits; the page going writes at once. Its own file: the
// idle callback is put in place before the module loads (Node has none, and without one a save is written at once, as the other tests rely on).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const queue = [];
// (a browser's window as far as the module needs it: idle callbacks, and its page events)
const ev = new EventTarget();
globalThis.addEventListener = ev.addEventListener.bind(ev); globalThis.dispatchEvent = ev.dispatchEvent.bind(ev);
globalThis.requestIdleCallback = (fn, o) => { queue.push({ fn, o }); return queue.length; };
const idle = (room = 50, didTimeout = false) => { const q = queue.splice(0); for (const { fn } of q) fn({ didTimeout, timeRemaining: () => room }); };
const store = () => { const m = new Map(); return { m, sets: 0, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem(k, v) { this.sets++; m.set(k, String(v)); }, removeItem: (k) => m.delete(k) }; };

const W = await import('../src/persist/write-behind.js');
const { saveProfile, loadProfile } = await import('../src/flight/career.js');
const { saveFlight, loadFlight, clearFlight, FLIGHT_KEY } = await import('../src/flight/savegame.js');
const { buildGameExport } = await import('../src/flight/gameexport.js');
const { clearCareer } = await import('../src/ui/mainmenu.js');

test('a save waits for an idle period, and two saves of a key are one write of the newer', () => {
  const s = store(), p = { credits: 5 };
  saveProfile(p, s);
  assert.equal(s.sets, 0, 'not written in the frame that asked');
  p.credits = 9; saveProfile(p, s);
  assert.equal(W.pendingWrites(), 1);
  idle(0.5); // (an idle period with too little room: it waits for the next)
  assert.equal(s.sets, 0); assert.equal(queue.length, 1, 'asked again');
  idle(50);
  assert.equal(s.sets, 1, 'one write'); assert.equal(JSON.parse(s.getItem('terrarium.pilot')).credits, 9, 'the newer');
  assert.equal(W.pendingWrites(), 0);
});

test('a timed-out idle callback writes whatever the room', () => {
  const s = store();
  saveProfile({ credits: 1 }, s);
  idle(0, true);
  assert.equal(s.sets, 1);
});

test('a read sees what was saved: loadProfile, loadFlight and the export flush first', () => {
  const s = store(), p = loadProfile(store()); // (a new career's profile)
  p.credits = 77; saveProfile(p, s);
  assert.equal(s.sets, 0);
  assert.equal(loadProfile(s).credits, 77);
  const s2 = store();
  saveProfile({ credits: 3 }, s2);
  assert.equal(JSON.parse(buildGameExport(s2)).profile.credits, 3, 'the export has the save just asked for');
  const s3 = store(), o = { bad: true };
  saveFlight(o, s3);
  loadFlight(s3); // (not a valid flight: null, but the write is made first)
  assert.equal(s3.getItem(FLIGHT_KEY), JSON.stringify(o));
});

test('a cleared flight or a replaced career is never written back over by a save still waiting', () => {
  const s = store();
  saveFlight({ t: 1 }, s);
  clearFlight(s);
  idle(50, true);
  assert.equal(s.getItem(FLIGHT_KEY), null, 'the flight stays cleared');
  saveProfile({ credits: 1 }, s); saveFlight({ t: 2 }, s);
  clearCareer(s);
  idle(50, true);
  assert.equal(s.getItem('terrarium.pilot'), null); assert.equal(s.getItem(FLIGHT_KEY), null);
});

test('as the page goes, what waits is written, and later saves are written at once', () => {
  const s = store();
  saveProfile({ credits: 4 }, s);
  globalThis.dispatchEvent(new Event('pagehide'));
  assert.equal(JSON.parse(s.getItem('terrarium.pilot')).credits, 4, 'flushed');
  saveProfile({ credits: 6 }, s);
  assert.equal(JSON.parse(s.getItem('terrarium.pilot')).credits, 6, 'the pilot\'s own pagehide save, written at once');
  globalThis.dispatchEvent(new Event('pageshow'));
  saveProfile({ credits: 8 }, s);
  assert.equal(JSON.parse(s.getItem('terrarium.pilot')).credits, 6, 'back: waits again');
  idle(50);
  assert.equal(JSON.parse(s.getItem('terrarium.pilot')).credits, 8);
});
