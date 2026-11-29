// Bookmarks: systems and what's in them, marked and listed, kept with the record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toggleBookmark, isBookmarked, removeBookmark, bookmarksIn, bookmarkList, bookmarkedSystems, MAX_BOOKMARKS } from '../src/flight/bookmarks.js';
import { newProfile, loadProfile, saveProfile } from '../src/flight/career.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test('a bookmark goes on, and comes off again the second time', () => {
  const p = newProfile();
  assert.deepEqual(p.bookmarks, []);
  const sys = { sys: 's1', sysName: 'Kestrel', pos: [10, 0, 0], id: null, name: 'Kestrel', kind: 'system' };
  assert.equal(toggleBookmark(p, sys), 'added');
  assert.ok(isBookmarked(p, 's1'));
  assert.equal(toggleBookmark(p, { ...sys, id: 'b2', name: 'Kestrel 2', kind: 'world' }), 'added');
  assert.ok(isBookmarked(p, 's1', 'b2'));
  assert.ok(!isBookmarked(p, 's1', 'b3'));
  assert.equal(bookmarksIn(p, 's1').length, 2);
  assert.equal(toggleBookmark(p, sys), 'removed');
  assert.ok(!isBookmarked(p, 's1') && isBookmarked(p, 's1', 'b2'), 'the system off, its world still on');
  removeBookmark(p, { sys: 's1', id: 'b2' });
  assert.equal(p.bookmarks.length, 0);
});

test('the list runs nearest first, a system before what is in it', () => {
  const p = newProfile();
  toggleBookmark(p, { sys: 'far', sysName: 'Far', pos: [50, 0, 0], id: null, name: 'Far' });
  toggleBookmark(p, { sys: 'near', sysName: 'Near', pos: [3, 4, 0], id: 'station', name: 'Near Port', kind: 'station' });
  toggleBookmark(p, { sys: 'near', sysName: 'Near', pos: [3, 4, 0], id: null, name: 'Near' });
  const L = bookmarkList(p, [0, 0, 0]);
  assert.deepEqual(L.map((b) => b.name), ['Near', 'Near Port', 'Far']);
  assert.equal(L[0].ly, 5);
  const S = bookmarkedSystems(p);
  assert.equal(S.length, 2);
  assert.deepEqual(S.find((s) => s.sys === 'near'), { sys: 'near', name: 'Near', pos: [3, 4, 0], own: true, n: 2 });
});

test('bookmarks have a limit, and outlast the flight with the record', () => {
  const p = newProfile();
  for (let i = 0; i < MAX_BOOKMARKS; i++) assert.equal(toggleBookmark(p, { sys: `s${i}`, sysName: `S${i}`, pos: [i, 0, 0], id: null, name: `S${i}` }), 'added');
  assert.equal(toggleBookmark(p, { sys: 'one-more', sysName: 'X', pos: [0, 0, 0], id: null, name: 'X' }), 'full');
  const st = mem();
  saveProfile(p, st);
  const back = loadProfile(st);
  assert.equal(back.bookmarks.length, MAX_BOOKMARKS);
  assert.ok(isBookmarked(back, 's7'));
  // a record saved before bookmarks existed loads with none
  st.setItem('terrarium.pilot', JSON.stringify({ v: 1, credits: 10 }));
  assert.deepEqual(loadProfile(st).bookmarks, []);
});
