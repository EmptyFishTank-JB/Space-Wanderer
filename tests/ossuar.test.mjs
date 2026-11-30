// The Ossuar: a brood creature, not a people. It never comes to the stations
// or signs on as crew, says nothing, is drawn in every view like the others,
// and the survey ship carries one in stasis in its xeno containment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alienOf, modelOf, describe, linesFor, speciesMix, fromMix, PEOPLE, SPECIES_IDS, CREATURES } from '../src/aliens/alien.js';
import { renderSprite, VIEWS } from '../src/aliens/sprite.js';
import { understands } from '../src/aliens/tongue.js';

test('the Ossuar is a creature: among the peoples drawn, never in a station\'s mix', () => {
  assert.ok(PEOPLE.ossuar && CREATURES.ossuar);
  assert.ok(!SPECIES_IDS.includes('ossuar'));
  for (let s = 0; s < 200; s++) for (const m of speciesMix(s)) assert.notEqual(m.id, 'ossuar');
  for (let s = 0; s < 50; s++) assert.notEqual(fromMix(speciesMix(s), s / 50), 'ossuar');
});

test('it says nothing, and its card says so', () => {
  const a = alienOf(42, { species: 'ossuar' });
  assert.deepEqual(a.lines, []);
  assert.deepEqual(linesFor(a), []);
  assert.match(describe(a).info, /no speech/);
  assert.match(describe(a).sub, /^Ossuar · .+ Brood$/);
  assert.ok(understands({}, 'ossuar'), '(nothing to translate)');
});

test('its castes and broods: a warden is bigger and its crest longer; each brood its own colors', () => {
  const d = modelOf(alienOf(7, { species: 'ossuar', role: 'drone', faction: 'reckoning' })), w = modelOf(alienOf(7, { species: 'ossuar', role: 'warden', faction: 'reckoning' }));
  assert.ok(w.anchors.headTop > d.anchors.headTop);
  const skins = new Set(['reckoning', 'cinder', 'pale'].map((f) => modelOf(alienOf(9, { species: 'ossuar', faction: f })).mats.shell.join(',')));
  assert.equal(skins.size, 3);
});

test('it is drawn in all eight views, the tail behind it in profile', () => {
  const m = modelOf(alienOf(11, { species: 'ossuar', role: 'drone' }));
  const opaque = (s) => { let n = 0; for (const v of s.data) if (v >>> 24) n++; return n; };
  for (let v = 0; v < VIEWS; v++) { const s = renderSprite(m, v, 0); assert.ok(opaque(s) > 150, `view ${v} drawn`); }
  // side on, the tail and crest make it much wider than it is face on
  const width = (s) => { let lo = s.w, hi = -1; for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.data[y * s.w + x] >>> 24) { lo = Math.min(lo, x); hi = Math.max(hi, x); } return hi - lo; };
  assert.ok(width(renderSprite(m, 2, 0)) > width(renderSprite(m, 0, 0)) * 2.5);
});
