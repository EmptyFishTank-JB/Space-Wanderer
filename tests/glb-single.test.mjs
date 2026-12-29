// A set of one file (a ship, a prop: no levels, no zones) appears: its level is sent ahead while nothing is on show, and drawn from the next frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { make, boxPrim } from './glb-fixtures.mjs';
import { GlbSet, glbFrame } from '../src/models/glb/view.js';
import { setGlbWorker } from '../src/models/glb/load.js';

setGlbWorker(false);
test('a one-file set is drawn from its second frame on the card', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glb-single-'));
  try {
    const r = await make((w) => [w.node({ name: 'ship', mesh: w.mesh('ship', [{ ...boxPrim([0, 0, 0], [12, 5, 3]), mat: w.material({ name: 'hull', base: [0.5, 0.5, 0.5, 1] }) }]) })]);
    fs.writeFileSync(path.join(dir, 'ship.glb'), r.bytes);
    const set = new GlbSet({ file: 'ship.glb', base: `${dir}/` });
    await set.ready;
    for (let i = 0; i < 100 && set.levels[0].state !== 'loaded'; i++) await new Promise((ok) => setTimeout(ok, 5));
    const store = {}, view = { W: 320, H: 180, FOCAL: 221.765 }, I = { q: [-200, 0, 20], sc: 1, rows: [[0, 1, 0], [0, 0, 1], [1, 0, 0]], L: [0, 0, 1], U: [0, 0, 1], dm: 201 };
    const draw = (t) => { const ctx = glbFrame(store, view), items = []; return { shown: set.items(I, ctx, items, t), items, ctx }; };
    const a = draw(0);
    assert.equal(a.shown, false);
    assert.equal(a.ctx.preload.length, 1, 'sent ahead while nothing is on show');
    const b = draw(1 / 60);
    assert.equal(b.shown, true);
    assert.equal(b.items.length, 1);
    assert.equal(b.ctx.stats.uploads, 0, 'already on the card');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
