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

// ── drawn from the sheet itself (src/aliens/sheet.js, src/aliens/sheets/krathul.js) ──
import { sheetSprite, sheetViews } from '../src/aliens/sheet.js';
import { SHEET } from '../src/aliens/sheets/krathul.js';
import { renderSprite } from '../src/aliens/sprite.js';

const opaque = (s) => s.data.reduce((n, v) => n + (v >>> 24 ? 1 : 0), 0);
const flip = (s) => { const o = new Uint32Array(s.data.length); for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) o[y * s.w + x] = s.data[y * s.w + s.w - 1 - x]; return o; };

test('the front, side and rear are the sheet\'s own, texel for texel; the other sides are their mirrors', () => {
  for (const [view, name] of [[0, 'front'], [2, 'side'], [4, 'back']]) {
    const s = sheetSprite(SHEET, view, 0), src = SHEET.views[name];
    const want = src.rows.join('').replace(/\./g, '').length;
    assert.equal(opaque(s), want, `${name}: every texel of the sheet's`);
    // each of the sheet's rows, its colors in order, somewhere along the same row of the picture
    const row0 = s.h - src.h, pal = SHEET.palette.map(([r, g, b]) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0);
    for (let y = 0; y < src.h; y++) {
      const got = Array.from(s.data.slice((row0 + y) * s.w, (row0 + y + 1) * s.w)).filter((v) => v >>> 24);
      assert.deepEqual(got, [...src.rows[y]].filter((c) => c !== '.').map((c) => pal[SHEET.alphabet.indexOf(c)]), `${name} row ${y}`);
    }
  }
  for (const [a, b] of [[2, 6], [1, 7], [3, 5]]) assert.deepEqual(flip(sheetSprite(SHEET, a, 0)), sheetSprite(SHEET, b, 0).data, `${a} mirrors ${b}`);
  // the quarter views are made, and are neither the front nor the back
  const v = sheetViews(SHEET);
  for (const q of [1, 3]) { assert.ok(v[q].px.filter((p) => p >= 0).length > 1200); assert.notDeepEqual(v[q].px, v[0].px); assert.notDeepEqual(v[q].px, v[4].px); }
});

test('a Red Talon wears the sheet\'s red; another clan its own color, shaded as the sheet shades it; they walk; as tall as they are', () => {
  const tab = (ind) => { const m = modelOf(ind), s = renderSprite(m, 0, 0), ids = new Set(SHEET.groups.cloth2); const pal = SHEET.palette; return { m, s, ids, pal }; };
  const red = alienOf(3, { species: 'krathul', faction: 'redtalon' }), ash = alienOf(3, { species: 'krathul', faction: 'ashcrag' });
  const a = modelOf(red), b = modelOf(ash);
  assert.equal(a.sheetK.cloth2, undefined, 'the sheet\'s own clan: its tabard as drawn');
  assert.deepEqual(b.sheetK.cloth2.to, [196, 176, 130]);
  // an Ash Crag tabard texel: tan (red over green over blue), and lighter where the sheet's red is lighter
  const k = (s, i) => sheetSprite(SHEET, 0, 0, b.sheetK).data.find((v, j) => v >>> 24 && sheetViews(SHEET)[0].px[j] === i);
  const [light, dark] = [...SHEET.groups.cloth2].sort((p, q) => SHEET.palette[q][0] - SHEET.palette[p][0]).filter((i) => sheetViews(SHEET)[0].px.includes(i)).filter((_, j, arr) => j === 0 || j === arr.length - 1);
  const rgb = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255];
  const L = rgb(k(null, light)), D = rgb(k(null, dark));
  assert.ok(L[0] > L[1] && L[1] > L[2], `tan: ${L}`);
  assert.ok(L[0] > D[0], 'shaded as drawn');
  void tab;
  // a stride that moves (every frame its own, either way), and as tall as they are
  for (const v of [0, 2]) for (let f = 1; f <= 4; f++) assert.notDeepEqual(renderSprite(a, v, f).data, renderSprite(a, v, 0).data, `view ${v} frame ${f}`);
  assert.notDeepEqual(renderSprite(a, 2, 2).data, renderSprite(a, 2, 4).data, 'one stride, then the other');
  const s = renderSprite(a, 0, 0);
  assert.ok(Math.abs(SHEET.tall / s.ppm - red.height) < 1e-9);
});
