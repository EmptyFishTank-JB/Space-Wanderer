// Lightning grown by the dielectric breakdown model (lightning.js): a connected channel from its start to what it
// reached for, the same from the same seed, its shape set by η.
import test from 'node:test';
import assert from 'node:assert/strict';
import { growBolt, boltStart, boltGrow, boltPhase } from '../src/flight/lightning.js';

test('a bolt reaches down from the top to the bottom, every cell joined to the channel next to it', () => {
  const b = growBolt({ w: 32, h: 48, eta: 1.5, mode: 'down', seed: 7 });
  assert.ok(b.hit >= 0, 'it struck');
  assert.equal(b.cells[0].y, 0); assert.equal(b.cells[b.hit].y, 47);
  for (const c of b.cells.slice(1)) { const p = b.cells[c.parent]; assert.ok(Math.abs(c.x - p.x) <= 1 && Math.abs(c.y - p.y) <= 1, 'a step to a neighbor'); }
  // the struck path runs from the hit back to the start
  let i = b.hit, n = 0; while (i >= 0) { assert.ok(b.main.has(i)); i = b.cells[i].parent; n++; }
  assert.equal(n, b.main.size);
  assert.deepEqual(growBolt({ w: 32, h: 48, eta: 1.5, mode: 'down', seed: 7 }).cells.length, b.cells.length, 'the same from the same seed');
});

test('η shapes it: lower, bushier (more cells to strike); a crawler reaches out to the side', () => {
  const avg = (eta) => { let s = 0; for (let k = 0; k < 4; k++) s += growBolt({ w: 32, h: 48, eta, seed: 3 + k }).cells.length; return s / 4; };
  assert.ok(avg(0.7) > avg(2.6) * 1.5);
  const c = growBolt({ w: 56, h: 24, eta: 1.3, mode: 'crawl', seed: 4 });
  assert.ok(c.hit >= 0 && (c.cells[c.hit].x === 0 || c.cells[c.hit].x === 55));
});

test('grown a few steps a frame, then the stroke and its re-strikes, then gone', () => {
  const st = boltStart({ w: 32, h: 48, eta: 1.6, seed: 9 });
  let frames = 0; while (!st.done) { boltGrow(st, 10); frames++; }
  assert.ok(frames > 3, 'its leader seen stepping out');
  assert.ok(boltPhase(0.02, { leader: 0, stroke: 0.08, after: 0.5 }).stroke === 1);
  assert.equal(boltPhase(1, { leader: 0, stroke: 0.08, after: 0.5 }), null);
});
