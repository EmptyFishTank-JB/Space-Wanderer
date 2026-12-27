// The galaxy map's pans on the card without a hitch (docs/galaxy-map/gpu-stage4.md, "Pans: the worst frame"): the bubbles' world sends what
// a pan changed as a few rectangles a texture (bubbles-world.js WorldTex.takeRects), never the whole neighbor lists for a scatter of runs,
// and a full build leaves the lists room to grow (IDX_ROOM), so a pan never makes a new storage on the card; and the measuring tool pans the
// game's way (each star's record kept from frame to frame, as the pilot keeps them) and reports the worst frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BubbleWorld, WorldTex, CALL_BYTES, MAX_RECTS, IDX_ROOM, joinRuns } from '../src/render/gpu/bubbles-world.js';
import { TEXW } from '../src/render/gpu/bubbles-pack.js';

const COLS = [[255, 205, 110], [120, 200, 255], [200, 150, 255]], FACS = ['lantern', 'meridian', 'cobalt'];
/** A seeded field of settled systems, n of them over `spread` ly (three factions, radii 1.2 to 6.2 ly). */
function field(n, spread, seed = 5) {
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
  const out = [];
  for (let i = 0; i < n; i++) out.push({ pos: [(rnd() - 0.5) * spread, (rnd() - 0.5) * spread, (rnd() - 0.5) * spread * 0.2], r: 1.2 + rnd() * 5, fi: Math.floor(rnd() * 3) });
  return out;
}
/** The card's copy of a texture: what takeRects says to send, applied (rows of TEXW texels, ch channels). */
function apply(card, T, up) {
  if (!card.data || card.rows !== T.rows || up.full) { card.data = Float32Array.from(T.data); card.rows = T.rows; return 1; }
  for (const [x, y, w, h] of up.rects) {
    assert.ok(x >= 0 && w > 0 && h > 0 && x + w <= TEXW && y + h <= T.rows, 'a rectangle inside the texture');
    assert.ok(h === 1 || (x === 0 && w === TEXW), 'a span of one row, or a band of whole rows');
    const a = (y * TEXW + x) * T.ch, n = (h > 1 ? TEXW * h : w) * T.ch;
    card.data.set(T.data.subarray(a, a + n), a);
  }
  return up.rects.length;
}

test('takeRects: scattered runs go as a few rectangles that cover every texel written; grown or mostly written, all of it', () => {
  const t = new WorldTex(1, 300 * TEXW);
  t.takeRects();
  for (let i = 0; i < 200; i++) t.mark(100 * TEXW + ((i * 1543) % (60 * TEXW)), 3); // (200 runs over 60 of the 300 rows: take() would send all 300 whole)
  const card = { data: Float32Array.from(t.data), rows: t.rows };
  for (let i = 0; i < t.data.length; i++) t.data[i] = i % 97; // (what the marks stand for: every texel marked has a new value)
  const d = t.d.slice(), up = t.takeRects();
  assert.equal(up.full, false);
  assert.ok(up.rects.length <= MAX_RECTS, `at most ${MAX_RECTS} calls (${up.rects.length})`);
  apply(card, t, up);
  for (let i = 0; i < d.length; i += 2) for (let k = d[i]; k < d[i + 1]; k++) assert.equal(card.data[k], t.data[k], `texel ${k} sent`);
  let bytes = 0; for (const [, , w, h] of up.rects) bytes += w * h * 4;
  assert.ok(bytes < 0.75 * t.data.byteLength, 'less than the whole of it');
  assert.deepEqual(t.takeRects().rects, [], 'taken once');
  // a run of one row: one span, no more than it
  t.mark(5, 3); t.mark(7, 4);
  assert.deepEqual(t.takeRects().rects, [[5, 0, 6, 1]]);
  // two spans rows apart, the rows between cheaper than a call: one band of whole rows
  t.mark(TEXW * 10 + 3, 2); t.mark(TEXW * 11 + 900, 2);
  assert.ok(2 * TEXW * 4 - 16 <= CALL_BYTES, '(the case is one the join takes)');
  assert.deepEqual(t.takeRects().rects, [[0, 10, TEXW, 2]]);
  t.ensure(400 * TEXW); assert.equal(t.takeRects().full, true, 'grown: all of it');
  for (let r = 0; r < 390; r++) t.mark(r * TEXW, TEXW);
  assert.equal(t.takeRects().full, true, 'mostly written: all of it');
});

test('a long pan through a field of bubbles: no full upload and no new storage after the first build, a few calls a texture, the card\'s copies right', () => {
  const all = field(20000, 400), w = new BubbleWorld(), cards = {};
  let frames = 0, calls = 0, worst = 0;
  for (let f = 0; f < 120; f++) {
    const C = [-60 + f, -20 + f * 0.4, 0], set = all.filter((s) => Math.hypot(s.pos[0] - C[0], s.pos[1] - C[1]) < 70);
    w.sync(set, FACS, COLS, null, { kS: 2, C: [C[0], C[1] - 40, 30] });
    let n = 0;
    for (const [name, T] of Object.entries(w.tex)) {
      const card = cards[name] || (cards[name] = {}), rows = card.rows, up = T.takeRects(), was = card.data;
      if (f > 0 && name === 'uIdx') assert.equal(T.rows, rows, `frame ${f}: the neighbor lists not grown (${T.rows} rows, room ${IDX_ROOM})`);
      if (f > 0 && T.rows >= 8) assert.ok(rows === T.rows && !up.full, `frame ${f}, ${name}: not sent whole (${T.rows} rows)`);
      if (f > 0 && was && rows === T.rows) assert.ok(up.full || up.rects.length <= MAX_RECTS, `frame ${f}, ${name}: at most ${MAX_RECTS} calls`);
      n += apply(card, T, up);
      assert.deepEqual(card.data, T.data, `frame ${f}, ${name}: the card's copy is the world's`);
    }
    if (f > 0) { frames++; calls += n; worst = Math.max(worst, n); }
  }
  assert.equal(w.stats.builds, 1, 'built once, then updated');
  assert.ok(w.stats.added > 2000 && w.stats.removed > 1500, `the pan moved spheres in and out (${w.stats.added} in, ${w.stats.removed} out)`);
  assert.ok(worst <= 6 * MAX_RECTS && calls / frames < 40, `a few calls a frame (${(calls / frames).toFixed(1)} on average, ${worst} the most)`);
});

test('joinRuns: a buffer's runs joined across small gaps, then across the smallest till there are at most max; every item still in one', () => {
  const runs = [[0, 2], [5, 6], [100, 101], [400, 410], [412, 413]];
  assert.deepEqual(joinRuns(runs, 10), [[0, 6], [100, 101], [400, 413]]);
  assert.deepEqual(joinRuns(runs, 10, 2), [[0, 101], [400, 413]]);
  assert.deepEqual(joinRuns(runs, 0), runs);
  const many = Array.from({ length: 300 }, (_, i) => [i * 50, i * 50 + 1 + (i % 3)]), J = joinRuns(many, 4, MAX_RECTS);
  assert.ok(J.length <= MAX_RECTS);
  for (const [a, b] of many) assert.ok(J.some(([x, y]) => x <= a && b <= y), `run ${a}..${b} sent`);
});

test('the stage 4 tool pans the game\'s way (records kept) and reports the worst frame and what it uploaded', () => {
  const tool = fs.readFileSync(new URL('../tools/galmap-stage4.mjs', import.meta.url), 'utf8'), page = fs.readFileSync(new URL('../dev/galmap-stage3.js', import.meta.url), 'utf8');
  assert.match(tool, /KEEP = opt\('--recs', 'kept'\) !== 'fresh'/, 'records kept unless --recs fresh');
  assert.equal((tool.match(/keepRecs: k/g) || []).length, 2, 'in the warm-up and in the measured frames');
  assert.match(tool, /ms max@i/, 'the worst frame a column');
  for (const k of ['msMax', 'msMaxAt', 'recMax', 'cardMax', 'links', 'texAllocs', 'bufAllocs']) assert.ok(page.includes(k), `the page measures ${k}`);
});
