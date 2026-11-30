// The other peoples' tongues: without the Parley, what they say comes out in
// their own language (the same word the same every time, names kept), and
// with it, plain speech. The Parley is bought once at an outfitter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TONGUES, PARLEY, foreign, heard, understands, buyParley } from '../src/aliens/tongue.js';
import { SPECIES_IDS } from '../src/aliens/alien.js';
import { outfitRows } from '../src/flight/panels.js';
import { newProfile } from '../src/flight/career.js';

test('every people but humans has a tongue', () => {
  for (const id of SPECIES_IDS) assert.ok(TONGUES[id], `${id} has a tongue`);
  assert.ok(understands(newProfile(), 'human'));
  for (const id of SPECIES_IDS) assert.ok(!understands(newProfile(), id), `${id}: not without the Parley`);
});

test('a line in a tongue: every word turned, the same word the same in every line, names and punctuation kept', () => {
  const a = foreign('oru', 'The cargo is late again. Brandt Station pays well.');
  assert.notEqual(a, 'The cargo is late again. Brandt Station pays well.');
  assert.ok(a.includes('Brandt Station'), 'names kept');
  assert.equal((a.match(/\./g) || []).length, 2, 'the sentences kept');
  assert.ok(!/\b(cargo|late|again|pays)\b/i.test(a), 'no word left as it was');
  // the same word, the same sound
  const w1 = foreign('kethri', 'cargo').toLowerCase(), w2 = foreign('kethri', 'The cargo').split(' ')[1].toLowerCase();
  assert.equal(w1, w2);
  assert.equal(foreign('selleth', 'Walk well, friend.'), foreign('selleth', 'Walk well, friend.'), 'the same every time');
  // and each tongue its own
  const all = new Set(SPECIES_IDS.map((id) => foreign(id, 'We are glad you came.')));
  assert.equal(all.size, SPECIES_IDS.length);
});

test('with the Parley, plain speech; it is bought once, at its price', () => {
  const p = newProfile();
  p.credits = PARLEY.price - 1;
  assert.equal(buyParley(p), 'Not enough credits');
  assert.equal(heard(p, 'mhuun', 'Good haul today.').heard, false);
  assert.ok(heard(p, 'mhuun', 'Good haul today.').tongue);
  p.credits = PARLEY.price + 100;
  assert.ok(buyParley(p).startsWith('Bought'));
  assert.equal(p.credits, 100);
  assert.ok(p.translator);
  assert.deepEqual(heard(p, 'mhuun', 'Good haul today.'), { text: 'Good haul today.', heard: true, tongue: null });
  assert.ok(buyParley(p).includes('already'));
  assert.equal(p.credits, 100, 'not charged twice');
});

test('the outfitter sells it, first on the list, and shows it owned', () => {
  const p = newProfile();
  const [r] = outfitRows(p);
  assert.equal(r.id, 'parley');
  assert.ok(r.personal && !r.fitted);
  p.translator = true;
  assert.ok(outfitRows(p)[0].fitted);
});
