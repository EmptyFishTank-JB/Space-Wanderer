// The four faction emblems: original pixel icons as data, in each faction's color, at 7, 9 and 15 px, drawn by one function.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EMBLEMS, EMBLEM_FACTIONS, EMBLEM_SIZES, FACTION_COLORS, emblemPixels, emblemSizeFor, drawEmblem } from '../src/render/emblems.js';
import { FACTION_C } from '../src/flight/panels.js';
import { FACTIONS } from '../src/space/mapfilter.js';

test('four emblems, one per major faction, each in three sizes with square, well-formed grids', () => {
  assert.deepEqual([...EMBLEM_FACTIONS].sort(), [...FACTIONS].sort());
  assert.deepEqual(EMBLEM_SIZES, [7, 9, 15]);
  for (const f of EMBLEM_FACTIONS) for (const n of EMBLEM_SIZES) {
    const rows = EMBLEMS[f][n];
    assert.equal(rows.length, n, `${f} ${n} rows`);
    for (const r of rows) { assert.equal(r.length, n, `${f} ${n} width`); assert.match(r, /^[.#+o]+$/); }
    const solid = rows.join('').replace(/\./g, '').length;
    assert.ok(solid >= n && solid < n * n * 0.7, `${f} ${n}: ${solid} lit pixels, a small icon with air in it`);
    assert.ok(rows[0].includes('#') || rows[0].includes('+'), 'touches the top');
    assert.ok(rows[n - 1].includes('#'), 'touches the bottom');
  }
});

test('the emblems are different from one another at every size', () => {
  for (const n of EMBLEM_SIZES) {
    const seen = new Set(EMBLEM_FACTIONS.map((f) => EMBLEMS[f][n].join('/')));
    assert.equal(seen.size, 4, `size ${n}`);
  }
});

test('colors: the faction color is the emblem body, the map uses the same colors, tones stay in its hue', () => {
  for (const f of EMBLEM_FACTIONS) {
    assert.deepEqual(FACTION_C[f], FACTION_COLORS[f]);
    const pix = emblemPixels(f, 9), col = FACTION_COLORS[f];
    assert.ok(pix.some(([, , c]) => c.join() === col.join()), 'the body is the faction color');
    const lum = (c) => c[0] + c[1] + c[2];
    for (const [, , c] of pix) assert.ok(c.every((v) => v >= 0 && v <= 255));
    const big = emblemPixels(f, 15), tones = new Set(big.map(([, , c]) => lum(c)));
    assert.ok(tones.size >= 2, 'the large one shades');
    assert.ok(Math.min(...tones) <= lum(col) && Math.max(...tones) >= lum(col), "the faction color is inside the range of its tones");
  }
  assert.equal(emblemPixels('nobody', 9), null);
  assert.equal(emblemPixels('hale', 8), null);
  assert.deepEqual(emblemPixels('hale', 7, [10, 20, 30]).find(([, , c]) => c.join() === '10,20,30') !== undefined, true, 'a given color replaces it');
});

test('size by room: none under about 7 px, 7, 9 for the middle, 15 close up', () => {
  assert.equal(emblemSizeFor(3), 0); assert.equal(emblemSizeFor(6), 0);
  assert.equal(emblemSizeFor(7), 7); assert.equal(emblemSizeFor(8), 7);
  assert.equal(emblemSizeFor(9), 9); assert.equal(emblemSizeFor(12), 9);
  assert.equal(emblemSizeFor(14), 15); assert.equal(emblemSizeFor(60), 15);
});

test('drawEmblem paints the pixels in the faction color at the given place, with an outline when asked, and nothing for an unknown one', () => {
  const run = (f, n, outline) => { const px = []; const ctx = { set fillStyle(v) { this.s = v; }, fillRect(x, y) { px.push([x, y, this.s]); } }; const ok = drawEmblem(ctx, f, 20, 30, n, 1, outline); return { ok, px }; };
  const plain = run('lantern', 9, false), lined = run('lantern', 9, true);
  assert.equal(plain.ok, true);
  assert.equal(plain.px.length, emblemPixels('lantern', 9).length);
  assert.ok(plain.px.every(([x, y]) => x >= 20 && x < 29 && y >= 30 && y < 39), 'inside its box');
  assert.ok(lined.px.length > plain.px.length, 'the outline adds pixels');
  assert.ok(lined.px.some(([x, y]) => x < 20 || y < 30 || x > 28 || y > 38), 'round the box');
  assert.equal(run('nobody', 9, false).ok, false);
  assert.equal(run('cobalt', 0, false).px.length, 0);
});
