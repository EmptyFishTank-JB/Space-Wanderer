// The faction bubbles as a power diagram: ownership by smallest power distance, same-faction merge, walls between factions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bubbleOwners } from '../src/flight/galview.js';

const at = (o, x, y) => o.own[y * o.w + x];
const name = (o, x, y) => (at(o, x, y) < 0 ? null : o.facs[at(o, x, y)]);

test('bubble ownership: nothing outside every disc, the circle outside where nothing presses', () => {
  const o = bubbleOwners({ a: [{ x: 50, y: 50, r: 20 }] }, 100, 100);
  assert.equal(name(o, 50, 50), 'a'); assert.equal(name(o, 69, 50), 'a'); assert.equal(name(o, 71, 50), null);
  assert.equal(name(o, 5, 5), null);
  assert.equal(name(o, 50 + 13, 50 + 13), 'a'); assert.equal(name(o, 50 + 14, 50 + 14), null, 'round: corner of the box is out');
});

test('different factions meet at the radical line, nearer the smaller bubble', () => {
  // centers 40 apart, radii 30 and 20: the wall at x = 50 + (40^2 + 30^2 - 20^2) / (2 * 40) = 50 + 26.25
  const o = bubbleOwners({ a: [{ x: 50, y: 50, r: 30 }], b: [{ x: 90, y: 50, r: 20 }] }, 140, 100);
  const wall = 76.25;
  for (let x = 62; x < 108; x++) {
    const want = x + 0.5 < wall ? 'a' : 'b';
    assert.equal(name(o, x, 50), want, `x=${x}`);
  }
  assert.ok(wall - 50 > 40 / 2, 'the bigger bubble pushes the wall past the midpoint');
  // the wall is straight (vertical here): same column off the axis too
  assert.equal(name(o, 75, 45), 'a'); assert.equal(name(o, 77, 45), 'b');
  // overlap region has exactly one owner each, no pixel is both
  assert.equal(name(o, 20, 50), 'a'); assert.equal(name(o, 109, 50), 'b');
});

test('same faction merges: two discs, one faction index everywhere across the join', () => {
  const o = bubbleOwners({ a: [{ x: 40, y: 50, r: 25 }, { x: 70, y: 50, r: 25 }] }, 120, 100);
  for (let x = 16; x <= 94; x++) assert.equal(name(o, x, 50), 'a', `x=${x}`);
  assert.equal(name(o, 55, 20), null, 'the notch between the circles stays empty');
});

test('three factions meet at a point; every pixel takes the smallest power distance', () => {
  const discs = { a: [{ x: 40, y: 60, r: 28 }], b: [{ x: 80, y: 60, r: 28 }], c: [{ x: 60, y: 30, r: 28 }] };
  const o = bubbleOwners(discs, 120, 100);
  const all = Object.entries(discs).flatMap(([f, ds]) => ds.map((d) => ({ f, ...d })));
  for (let y = 0; y < 100; y += 3) for (let x = 0; x < 120; x += 3) {
    let best = null, bp = 0;
    for (const d of all) { const p = (x + 0.5 - d.x) ** 2 + (y + 0.5 - d.y) ** 2 - d.r * d.r; if (p < bp) { bp = p; best = d.f; } }
    assert.equal(name(o, x, y), best, `${x},${y}`);
  }
  const seen = new Set(); for (let i = 0; i < o.own.length; i++) seen.add(o.own[i]);
  assert.ok(seen.has(0) && seen.has(1) && seen.has(2));
});

test('bubbles obey the map filter: exempt stars (Sol, here, the pick) and your own system get none when filtered out', async () => {
  const { bubbleItems } = await import('../src/flight/galview.js');
  const st = (id, filtered, exempt) => ({ id, pos: [0, 0, 0], faction: 'meridian', inhabited: true, pop: 1e6, filtered, hidden: filtered && !exempt, exempt });
  const gal = { here: { id: 'h', pos: [1, 1, 1], faction: 'meridian', pop: 1e6 }, hereShown: false, stars: [st('sol', true, true), st('a', false, false), st('b', true, false)] };
  assert.deepEqual(bubbleItems(gal, false).length, 1, 'only the star the filter passes');
  assert.equal(bubbleItems({ ...gal, stars: [st('h', true, true)] }, true).length, 0, 'the current system, exempt but filtered out: none');
  assert.equal(bubbleItems({ ...gal, hereShown: true }, false).length, 2, 'your own system when the filter passes it');
  assert.equal(bubbleItems(gal, false).some((i) => i.pos[0] === 1), false, 'and none for it when filtered out');
});
