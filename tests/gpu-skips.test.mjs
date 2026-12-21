// The record of GPU passes a card could not prepare (src/render/gpu/skips.js): kept per card (its renderer string) and per shader build (a hash), forgotten by RETRY SKIPPED GPU PASSES, and the options' note about
// them in the pixel font's letters, two lines at most.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hashText, readSkips, skipFor, storeSkip, clearSkips, skippedNote, featureName, SKIPS_KEY, WHY_NOTES } from '../src/render/gpu/skips.js';
import { rendererNote } from '../src/render/gpu/choose.js';
import { wrap } from '../src/flight/panels.js';
import { GLYPHS, WIDE_GLYPHS, textWidth } from '../src/render/gfx.js';

const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test('a skip is kept for a card and a shader build, and only those', () => {
  const st = store();
  assert.equal(skipFor('RTX 3060', 'sea', 'aaaa', st), null);
  assert.ok(storeSkip('RTX 3060', 'sea', 'aaaa', { why: 'slow', ms: 61234.7 }, st));
  const k = skipFor('RTX 3060', 'sea', 'aaaa', st);
  assert.equal(k.why, 'slow'); assert.equal(k.ms, 61235);
  assert.equal(skipFor('RTX 3060', 'sea', 'bbbb', st), null, 'another build of the shaders tries it again');
  assert.equal(skipFor('GTX 1050', 'sea', 'aaaa', st), null, 'another card tries it again');
  assert.equal(skipFor('RTX 3060', 'ground', 'aaaa', st), null);
});

test('clearSkips forgets all of them, or one card\'s, or one feature\'s', () => {
  const st = store();
  storeSkip('A', 'sea', 'h', { why: 'slow', ms: 1 }, st); storeSkip('A', 'ground', 'h', { why: 'error', ms: 2 }, st); storeSkip('B', 'sea', 'h', { why: 'slow', ms: 3 }, st);
  assert.equal(clearSkips(st, 'A', 'sea'), 1);
  assert.equal(skipFor('A', 'ground', 'h', st).why, 'error');
  assert.equal(clearSkips(st, 'A'), 1);
  assert.equal(clearSkips(st), 1, 'the rest');
  assert.deepEqual(readSkips(st).cards, {});
  assert.equal(clearSkips(st), 0);
});

test('no storage, or a record that does not parse, is an empty one and never throws', () => {
  assert.deepEqual(readSkips({ getItem: () => { throw new Error('private window'); } }).cards, {});
  const st = store(); st.setItem(SKIPS_KEY, '{not json');
  assert.deepEqual(readSkips(st).cards, {});
  assert.equal(storeSkip('A', 'sea', 'h', { why: 'slow', ms: 1 }, { setItem: () => { throw new Error('full'); }, getItem: () => null }), false);
});

test('only the last eight cards are kept', () => {
  const st = store();
  for (let i = 0; i < 11; i++) storeSkip(`card${i}`, 'sea', 'h', { why: 'slow', ms: 1 }, st);
  assert.equal(Object.keys(readSkips(st).cards).length, 8);
  assert.equal(skipFor('card10', 'sea', 'h', st).why, 'slow'); assert.equal(skipFor('card0', 'sea', 'h', st), null);
});

test('hashText is stable and tells texts apart', () => {
  assert.equal(hashText('abc'), hashText('abc')); assert.notEqual(hashText('abc'), hashText('abd')); assert.match(hashText('x'), /^[0-9a-f]{8}$/);
});

test('the note names the passes and why: SEA ON PROCESSOR (TOO SLOW TO PREPARE)', () => {
  assert.equal(skippedNote([{ feature: 'sea', why: 'slow' }]), 'SEA ON PROCESSOR (TOO SLOW TO PREPARE)');
  assert.equal(skippedNote([{ feature: 'sea', why: 'slow' }, { feature: 'ground', why: 'blocked' }]), 'SEA, GROUND ON PROCESSOR (TOO SLOW TO PREPARE)', 'slow and blocked read the same to the player');
  assert.equal(skippedNote([{ feature: 'models', why: 'error' }]), 'MODELS ON PROCESSOR (WOULD NOT BUILD HERE)');
  assert.equal(skippedNote([]), '');
  assert.equal(featureName('sea clouds'), 'NEAR CLOUDS'); assert.equal(featureName('unheard'), 'UNHEARD');
  const many = ['sea', 'sea clouds', 'ground', 'under', 'models', 'fx', 'air'].map((f, i) => ({ feature: f, why: i % 2 ? 'error' : 'slow' }));
  assert.match(skippedNote(many), /PASSES ON PROCESSOR|ON PROCESSOR/);
  assert.ok(skippedNote(many).length <= 78, 'long lists are shortened to fit');
});

test('the RENDERER row says GPU · SEA ON PROCESSOR (TOO SLOW TO PREPARE), fits two lines, and every letter is in the font', () => {
  const state = { path: 'gpu', reason: 'setting', softwareGpu: false, gpu: 'RTX', skipped: [{ feature: 'sea', why: 'slow', ms: 61000 }] };
  assert.equal(rendererNote('gpu', state), 'GPU · SEA ON PROCESSOR (TOO SLOW TO PREPARE)');
  assert.notEqual(rendererNote('gpu', { ...state, skipped: [] }), rendererNote('gpu', state), 'with none skipped, the plain GPU note');
  const notes = [rendererNote('gpu', state), rendererNote('gpu', { ...state, skipped: [{ feature: 'sea', why: 'slow' }, { feature: 'sea clouds', why: 'slow' }, { feature: 'ground', why: 'error' }, { feature: 'under', why: 'error' }, { feature: 'models', why: 'slow' }] }), ...Object.values(WHY_NOTES)];
  for (const s of notes) {
    const lines = wrap(s, 42);
    assert.ok(lines.length <= 2, `two lines: ${s}`);
    for (const l of lines) assert.ok(textWidth(l) <= 170, l);
    for (const ch of s) assert.ok(GLYPHS[ch] || WIDE_GLYPHS[ch], `"${ch}" in "${s}"`);
  }
});
