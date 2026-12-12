// The galaxy map's realistic view: each star's color by its spectral type and its size relative to the others
// (src/flight/galview.js: spectralOf, starRadius, starSize, starColor, starLook, lookPixels), and the legend's types.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spectralOf, starRadius, starSize, starColor, starLook, lookPixels, STAR_LEGEND, STAR_RADIUS, GLINT, stemFade, SIZE_R0, SIZE_R1 } from '../src/flight/galview.js';
import { CATALOG } from '../src/space/milkyway.js';

const space = JSON.parse(fs.readFileSync(new URL('../data/space.json', import.meta.url))).starClasses;
const real = (key) => ({ cls: CATALOG.find((s) => s.key === key).cls, real: CATALOG.find((s) => s.key === key) });

test('catalog types are read: the brighter star of a pair, giants and supergiants, the letter over the filed class', () => {
  assert.deepEqual(spectralOf({ cls: 'G' }), { letter: 'G', sub: null, lum: 'dwarf' });
  assert.deepEqual(spectralOf(real('sol')), { letter: 'G', sub: 2, lum: 'dwarf' });
  assert.equal(spectralOf(real('sirius')).letter, 'A');
  assert.equal(spectralOf(real('capella')).lum, 'giant');
  assert.equal(spectralOf(real('arcturus')).lum, 'giant');
  const bet = spectralOf(real('betelgeuse'));
  assert.equal(bet.letter, 'M'); assert.equal(bet.lum, 'super');
  assert.equal(spectralOf(real('rigel')).lum, 'super');
  assert.equal(spectralOf(real('canopus')).letter, 'A', 'A9II though filed under F');
  assert.equal(spectralOf(real('canopus')).lum, 'giant');
  assert.equal(spectralOf({ cls: 'D', real: { spec: 'DZ8' } }).letter, 'D');
  assert.equal(spectralOf({ cls: 'BH', real: { spec: 'supermassive black hole, about 4 million solar masses' } }).letter, 'BH');
  assert.equal(spectralOf({ cls: 'M', raw: { real: { spec: 'M3V + M4V' } } }).letter, 'M', 'a map star carries its catalog entry in raw');
});

test('sizes: the class radii lie in data/space.json, and a giant or supergiant is never smaller than its dwarf', () => {
  for (const [k, r] of Object.entries(STAR_RADIUS)) {
    const [lo, hi] = space[k].radius;
    assert.ok(r >= lo && r <= hi, `${k}: ${r} in ${lo}..${hi}`);
  }
  for (const k of 'OBAFGKM') {
    const d = starRadius({ letter: k, lum: 'dwarf' }), g = starRadius({ letter: k, lum: 'giant' }), s = starRadius({ letter: k, lum: 'super' });
    assert.ok(d <= g && g <= s, k);
  }
});

test('size scale: log, compressed, increasing with radius; a supergiant is plainly bigger than a red dwarf and neither vanishes nor fills the screen', () => {
  let prev = -1;
  for (const r of [1e-5, 0.01, SIZE_R0, 0.3, 1, 3, 10, 60, 300, SIZE_R1, 5000]) { const v = starSize(r); assert.ok(v >= prev, `monotonic at ${r}`); prev = v; }
  assert.equal(starSize(1e-5), 0.5, 'the dead stars: a single dot');
  assert.ok(starSize(SIZE_R1) <= 4 && starSize(1e6) <= 4, 'the largest is a disc a few pixels across');
  const red = starSize(starRadius({ letter: 'M', lum: 'dwarf' })), sun = starSize(starRadius({ letter: 'G', lum: 'dwarf' })), sup = starSize(starRadius(spectralOf(real('betelgeuse'))));
  assert.ok(red < 1 && sup > 3.5, `${red} .. ${sup}`);
  assert.ok(red < sun && sun < sup);
  // compressed: 5 orders of magnitude of radius in under 9 pixels across
  assert.ok(2 * starSize(starRadius({ letter: 'M', lum: 'super' })) < 9);
  // pixels: a red dwarf one pixel, a supergiant a disc of dozens
  assert.equal(lookPixels(starLook({ cls: 'M' })).filter((p) => p[2] >= 0.7).length, 1);
  assert.ok(lookPixels(starLook(real('betelgeuse'))).filter((p) => p[2] >= 0.7).length >= 30);
  // the same at any zoom: the disc doesn't change with the distance
  assert.equal(starLook(real('betelgeuse'), 5).rad, starLook(real('betelgeuse'), 5000).rad);
});

test('colors: by spectral type, hot blue to cool red, shaded by the catalog subtype; dead stars their own', () => {
  const blue = (c) => c[2] > c[0], warm = (c) => c[0] > c[2];
  for (const k of 'OBA') assert.ok(blue(starColor({ cls: k })), k);
  for (const k of 'GKM') assert.ok(warm(starColor({ cls: k })), k);
  assert.deepEqual(starColor({ cls: 'O' }), GLINT.O.c);
  assert.ok(starColor({ cls: 'M' })[1] < starColor({ cls: 'K' })[1] && starColor({ cls: 'K' })[1] < starColor({ cls: 'G' })[1]);
  // A0 is the A color; A9 is nearly an F
  const a0 = starColor({ letter: 'A', sub: 0, lum: 'dwarf' }), a9 = starColor({ letter: 'A', sub: 9, lum: 'dwarf' });
  assert.deepEqual(a0, GLINT.A.c);
  assert.ok(Math.abs(a9[0] - GLINT.F.c[0]) < Math.abs(a0[0] - GLINT.F.c[0]));
  // Betelgeuse red, Rigel blue-white, Arcturus orange
  assert.ok(warm(starLook(real('betelgeuse')).c) && blue(starLook(real('rigel')).c) && warm(starLook(real('arcturus')).c));
  assert.deepEqual(starLook({ cls: 'N' }).c, GLINT.N.c);
  assert.deepEqual(starLook({ cls: 'BH' }).c, GLINT.BH.c);
});

test('a black hole is a ring with a dark middle; a flare reaches past the disc; the dwarfs\' flare is a pixel shorter than the class\'s', () => {
  const bh = lookPixels({ rad: 2.5, n: 0, letter: 'BH' });
  assert.ok(!bh.some((p) => p[0] === 0 && p[1] === 0) && bh.length > 8);
  const sup = starLook(real('betelgeuse')), px = lookPixels(sup), far = Math.max(...px.map((p) => Math.abs(p[0])));
  assert.equal(far, Math.floor(sup.rad) + sup.n);
  assert.ok(starLook({ cls: 'O' }).n < GLINT.O.n && starLook({ cls: 'O' }).n > starLook({ cls: 'M' }).n);
  assert.ok(starLook({ cls: 'M' }, 500).n === 0);
});

test('the legend lists every class the map draws, each with a color', () => {
  for (const [k, name] of STAR_LEGEND) { assert.ok(GLINT[k] && STAR_RADIUS[k] > 0 && name, k); }
  assert.deepEqual(STAR_LEGEND.map((r) => r[0]).slice(0, 7), ['O', 'B', 'A', 'F', 'G', 'K', 'M']);
});

test('stems are readable at any depth, never a wash', () => {
  for (const [d, z] of [[5, 5], [16, 10], [25, 60], [20, 2], [1, 100]]) { const f = stemFade(d, z); assert.ok(f >= 0.12 && f <= 0.4, `${f}`); }
});
