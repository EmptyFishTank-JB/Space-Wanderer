// The pause menu shows the galaxy's seed on a line at its foot (src/space/world.js seedLine, src/flight/panels.js
// drawPause): the number the galaxy and its worlds are made from, and which galaxy it is, in letters the pixel font has,
// on the panel, under the menu's rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seedLine, MW1_SEED } from '../src/space/world.js';
import { drawPause } from '../src/flight/panels.js';
import { GLYPHS, WIDE_GLYPHS } from '../src/render/gfx.js';

/** A canvas context that draws nothing but keeps the rectangles filled. */
const ctx = () => { const rects = []; return { rects, fillStyle: '', fillRect(x, y, w, h) { rects.push([x, y, w, h]); }, save() {}, restore() {}, translate() {}, setTransform() {} }; };
const ITEMS = ['RESUME', 'OPTIONS', 'GRAPHICS', 'CONTROLS', 'FULLSCREEN: OFF', 'QUIT TO MENU'];
const LINES = ['Gauss 2724: docked', 'Game saved · 1,000 cr · Harmless'];

test('the seed line names the number and the galaxy', () => {
  assert.equal(seedLine(MW1_SEED), `SEED ${MW1_SEED} · MILKY WAY`);
  assert.equal(seedLine(12345), 'SEED 12345 · MILKY WAY'); // (the one galaxy: any seed's line says so)
  assert.equal(seedLine(-1), 'SEED 4294967295 · MILKY WAY'); // (as the galaxy's own unsigned number)
  for (const s of [seedLine(MW1_SEED), seedLine(4294967295)]) for (const ch of s.toUpperCase()) assert.ok(GLYPHS[ch] || WIDE_GLYPHS[ch], `"${ch}" in the pixel font`);
});

test('drawn at the foot of the pause menu: the panel grows by a line, the rows stay on it, the seed under them', () => {
  const plain = drawPause(ctx(), { items: ITEMS, sel: 0, lines: LINES });
  const c = ctx(), boxes = drawPause(c, { items: ITEMS, sel: 0, lines: LINES, foot: seedLine(MW1_SEED) });
  assert.equal(boxes.length, ITEMS.length);
  const shift = plain[0][1] - boxes[0][1];
  assert.ok(shift >= 5 && shift <= 6, `the menu moves up half a line to keep centered: ${shift}`);
  boxes.forEach((b, i) => assert.equal(b[1], plain[i][1] - shift));
  const last = boxes[boxes.length - 1], below = c.rects.filter((r) => r[3] === 1 && r[1] > last[1] + last[3]);
  assert.ok(below.length > 20, 'the seed drawn under the last row');
  for (const r of below) assert.ok(r[1] < 180 && r[0] + r[2] <= 320, 'on the screen');
});
