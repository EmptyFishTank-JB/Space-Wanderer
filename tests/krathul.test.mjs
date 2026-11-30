// The Kra'thul: a people of their own among the others (in the mixes and the crews), their crest the tallest
// thing about them, in their clans' war harness, speaking war-cant or crag-speech, and their own tongue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { alienOf, modelOf, describe, SPECIES_IDS, speciesMix } from '../src/aliens/alien.js';
import { say } from '../src/aliens/speech.js';
import { foreign, TONGUES } from '../src/aliens/tongue.js';
import { dress } from '../src/aliens/body.js';

test('the Kra\'thul are one of the peoples: met on the stations, their own clans', () => {
  assert.ok(SPECIES_IDS.includes('krathul'));
  const seen = new Set();
  for (let s = 0; s < 200; s++) for (const m of speciesMix(s * 977)) seen.add(m.id);
  assert.ok(seen.has('krathul'), 'some stations see them');
  const k = alienOf(55, { species: 'krathul' });
  assert.ok(['redtalon', 'ashcrag', 'ironmaw'].includes(k.faction));
  assert.ok(k.height >= 2.0 && k.height <= 2.4);
  assert.match(describe(k).sub, /^Kra'thul · /);
});

test('their crest is the top of them, and the war harness has its pauldrons, bracers and tabards', () => {
  for (const seed of [1, 2, 3]) {
    const k = alienOf(seed, { species: 'krathul' }), m = modelOf(k);
    const top = Math.max(...m.parts.filter((p) => p.mat === 'horn').map((p) => p.c[2] + Math.max(...p.r)));
    assert.ok(Math.abs(top - k.height) < 0.08, `the crest at ${top.toFixed(2)} for ${k.height}`);
  }
  const A = modelOf(alienOf(9, { species: 'krathul' })).anchors;
  const w = dress('warharness', A), t = dress('tabard', A);
  assert.ok(w.filter((p) => p.mat === 'cloth2').length === 2, 'a tabard front and back');
  assert.ok(w.filter((p) => p.mat === 'horn').length >= 6, 'pauldrons rimmed and spiked');
  assert.ok(w.filter((p) => p.mat === 'dark').length === 2, 'two bracers');
  assert.ok(t.length < w.length && !t.some((p) => p.mat === 'horn'), 'the plain tabard has no harness');
});

test('war-cant has no maybes and growls; crag-speech says "this hunter"; their tongue is its own', () => {
  const w = say('warcant', 'Maybe I think it might work.', 3);
  assert.doesNotMatch(w, /\bmaybe\b|\bmight\b/i);
  assert.match(w, /I know/);
  assert.match(w, /(Hrask|Krr|Ghah|The strong endure)\.$/);
  assert.match(say('crag', 'I am hungry and my blade is sharp.', 4), /this hunter is hungry/i);
  assert.ok(TONGUES.krathul);
  const f = foreign('krathul', 'Strength endures through every hardship.');
  assert.notEqual(f, 'Strength endures through every hardship.');
  assert.match(f, /'/, 'words joined the Kra\'thul way');
});
