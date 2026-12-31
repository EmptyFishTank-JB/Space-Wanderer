// The giant perf round (docs/engine/giant-perf.md): the breakdown model faster to the bit, the flashes' growth taken from a worker's tree on their own schedule (exactly what
// showed before), steps owed only briefly, the lightning's programs on the loading screen, the manifest fetched from the app's root.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { boltStart, boltGrow, growAll, boltReplay } from '../src/flight/lightning.js';
import { newFlash, flashStep, lightsOf, eachLit, KINDS } from '../src/flight/lightning3d.js';
import { WARM_LIST } from '../src/render/warm-list.js';

// (the loop as it was before this round, written out: one fresh candidate array a step, φ^η taken for every channel cell's neighbor, the relax with its tests on every cell)
function oldRelax(st, iters) {
  const { w, h, phi, fixed } = st;
  for (let it = 0; it < iters; it++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x;
    if (fixed[k]) continue;
    const l = x > 0 ? phi[k - 1] : phi[k + 1], r = x < w - 1 ? phi[k + 1] : phi[k - 1], u = y > 0 ? phi[k - w] : phi[k + w], d = y < h - 1 ? phi[k + w] : phi[k - w];
    phi[k] += 1.85 * ((l + r + u + d) / 4 - phi[k]);
  }
}
function oldGrow(st, n) {
  const { w, h, eta, R, phi, fixed, inCh, at, target, cells } = st, cand = [], wts = [];
  for (let s = 0; s < n && !st.done; s++) {
    st.step++;
    cand.length = 0; wts.length = 0;
    let sum = 0;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const x = c.x + dx, y = c.y + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const k = at(x, y);
        if (inCh[k] >= 0) continue;
        const p = Math.max(0, phi[k]) ** eta * (dx && dy ? 0.7 : 1);
        if (p <= 0) continue;
        cand.push(k, i); wts.push(p); sum += p;
      }
    }
    if (!wts.length || st.step > st.maxSteps) { st.done = true; break; }
    let pick = R() * sum, j = 0;
    while (j < wts.length - 1 && (pick -= wts[j]) > 0) j++;
    const k = cand[j * 2], parent = cand[j * 2 + 1], x = k % w, y = (k - x) / w;
    inCh[k] = cells.length; cells.push({ x, y, ox: x + st.jx(), oy: y + st.jx(), parent, step: st.step });
    if (target(x, y)) { st.hit = cells.length - 1; st.done = true; }
    fixed[k] = 1; phi[k] = 0;
    oldRelax(st, st.step < 30 ? 4 : 2);
  }
  return st;
}
const settings = (kind, seed) => { const G = KINDS[kind].grid; return { w: G.w, h: G.h, eta: G.eta[0] + ((seed % 5) / 5) * (G.eta[1] - G.eta[0]), mode: G.mode, seed: seed * 977, maxSteps: G.maxSteps }; };
const sameTree = (a, b) => a.cells.length === b.cells.length && a.hit === b.hit && a.step === b.step && a.cells.every((c, i) => c.x === b.cells[i].x && c.y === b.cells[i].y && c.parent === b.cells[i].parent && c.ox === b.cells[i].ox && c.oy === b.cells[i].oy && c.step === b.cells[i].step);

test('boltGrow grows the same tree to the bit as the loop before it, every kind', () => {
  for (const kind of Object.keys(KINDS)) for (let seed = 1; seed <= 3; seed++) {
    const o = settings(kind, seed), a = boltStart(o), b = boltStart(o);
    while (!a.done) oldGrow(a, 10);
    while (!b.done) boltGrow(b, 7);
    assert.ok(sameTree(a, b), `${kind} ${seed}: the tree`);
    assert.ok(a.phi.every((v, i) => Object.is(v, b.phi[i])), `${kind} ${seed}: the field`);
  }
});

test('a tree replayed from growAll is the tree boltGrow grows, from any point and in any steps', () => {
  for (const kind of ['down', 'crawl', 'mega', 'gap']) for (let seed = 1; seed <= 3; seed++) {
    const o = settings(kind, seed), G = growAll(o), a = boltStart(o), b = boltStart(o);
    while (!a.done) boltGrow(a, 10);
    boltGrow(b, 13 * seed); // (grown here a while, as before the worker answers)
    while (!b.done) boltReplay(b, G, 1 + seed);
    assert.ok(sameTree(a, b), `${kind} ${seed}`);
    assert.deepEqual([...b.main].sort((x, y) => x - y), [...a.main].sort((x, y) => x - y));
  }
});

const B = { k: 1, deck: { mid: 0, up: 6, down: 4 }, low: { mid: -25, up: 4, down: 3 }, water: { mid: -55, up: 5, down: 4 } };
const R = 66000, OB = [R - 20, 0, 0];
const shows = (F) => { const ph = F.ph, L = []; if (ph) { for (const l of lightsOf(F)) L.push(...l.p, l.range, l.k); eachLit(F, (o, a, w) => L.push(o, a, w)); } return JSON.stringify([ph && [ph.phase, ph.front, ph.flash, ph.k], F.strikeAt, L, F.segs ? F.segs.length : 0]); };

test('a flash grown from the worker\'s tree shows exactly what it showed before, whenever the tree comes in (or never)', () => {
  for (const kind of ['down', 'intra', 'spider', 'super']) for (const arrive of [0, 1, 3, 8, 1e9]) {
    const A = newFlash({ seed: 5, kind, OB, R, B, dist: 25 }), W = { ...newFlash({ seed: 5, kind, OB, R, B, dist: 25 }), doneAt: null };
    W.grow = { wait: true, tree: null }; W.owe = 0; // (as growAhead leaves it where there is a worker; the copy shares the box, as the game's does)
    for (let f = 0; f < 60 * 4; f++) {
      const t = 100 + f / 60;
      if (f === arrive) { W.grow.tree = growAll(W.go); W.grow.wait = false; }
      flashStep(A, t); flashStep(W, t);
      assert.equal(shows(W), shows(A), `${kind}, tree at frame ${arrive}, frame ${f}`);
      if (!W.owe) assert.equal(W.st.step, A.st.step);
      if (A.over) break;
    }
  }
});

test('steps are owed for two frames at most; a late worker is caught up 20 steps a frame, never the glow\'s whole growth at once', () => {
  const A = newFlash({ seed: 3, kind: 'down', OB, R, B, dist: 25 }), W = newFlash({ seed: 3, kind: 'down', OB, R, B, dist: 25 });
  W.grow = { wait: true, tree: null }; W.owe = 0;
  let worst = 0, worstA = 0;
  for (let f = 0; f < 30; f++) {
    const a0 = A.st.step, w0 = W.st.step;
    flashStep(A, 100 + f / 60); flashStep(W, 100 + f / 60);
    worstA = Math.max(worstA, A.st.step - a0); worst = Math.max(worst, W.st.step - w0);
    if (f >= 2) assert.ok(W.owe <= 60, `frame ${f}: owed ${W.owe}`);
  }
  assert.ok(worst <= worstA + 20 + 10, `a frame grew ${worst} steps against ${worstA}`);
  assert.equal(W.st.step, A.st.step);
});

test('the 3D lightning and the wisps are built by the loading screen; the manifest is fetched from the app\'s root', () => {
  assert.ok(WARM_LIST.some((it) => it.id === 'giant-lightning'));
  const ctx = fs.readFileSync(new URL('../src/render/gpu/context.js', import.meta.url), 'utf8');
  assert.match(ctx, /new URL\('\.\.\/\.\.\/\.\.\/precache-manifest\.js', import\.meta\.url\)/);
});
