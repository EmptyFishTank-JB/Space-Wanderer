// The galaxy map's pans on the card without a hitch (docs/galaxy-map/gpu-stage4.md, "Pans: the worst frame"): the bubbles' world sends what
// a pan changed as a few rectangles a texture (bubbles-world.js WorldTex.takeRects), never the whole neighbor lists for a scatter of runs,
// and a full build leaves the lists room to grow (IDX_ROOM), so a pan never makes a new storage on the card; and the measuring tool pans the
// game's way (each star's record kept from frame to frame, as the pilot keeps them) and reports the worst frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAX_RECTS, joinRuns } from '../src/render/gpu/haze-gl.js'; // (2026-12-29: joinRuns moved here from bubbles-world.js, removed with the bubble view; the glass world's four tests retired)
import { StarDeck, SLOT, REBASE_LY as DECK_REBASE } from '../src/render/gpu/mapstars.js';

// (retired 2026-12-29 with the bubble view: 'takeRects: ...', 'a long pan through a field of bubbles: ...', 'a pan past REBASE_LY moves the origin under the world ...', the glass bubbles' world's own)

test('the star deck: the camera past REBASE_LY moves the slots\' places to the new origin where they are, no record written again', () => {
  const D = new StarDeck(), stars = Array.from({ length: 50 }, (_, i) => ({ pos: [i * 3.3, -i * 1.7, i * 0.1] }));
  const frame = (C) => { D.begin('S|1', C); for (const s of stars) { const i = D.slot(s); if (D.changed(i, s)) { D.write(i, s.pos[0], s.pos[1], s.pos[2], 1, 0, 0, 0, 0, [255, 255, 255], 1); D.mark(i, s); } } D.end(); };
  frame([0, 0, 0]); D.lo = Infinity; D.hi = -1;
  frame([DECK_REBASE + 40.6, 0, 0]);
  assert.equal(D.stats.wrote, 0, 'no record written again');
  assert.deepEqual(D.O, [Math.round(DECK_REBASE + 40.6), 0, 0]);
  assert.ok(D.lo === 0 && D.hi === stars.length - 1, 'every slot to send');
  for (const [i, s] of stars.entries()) for (let c = 0; c < 3; c++) assert.equal(D.f[i * SLOT + c], Math.fround(s.pos[c] - D.O[c]), 'each place from the star\'s own, relative to the new origin');
});

// (retired 2026-12-29 with the bubble view: 'prewarmWorld runs the world\'s panning code once a page ...')

test('joinRuns: a buffer\'s runs joined across small gaps, then across the smallest till there are at most max; every item still in one', () => {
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
