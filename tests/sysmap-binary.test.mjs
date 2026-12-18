// Binary pairs on the system map's chart: two bodies that go round a shared center (their barycenter) lying outside
// the heavier of them, as Pluto and Charon do, sit side by side joined by a bracket over them, a mark on it over the
// shared center; both picked like anything else, the panel saying what they are. The Moon's center with Earth lies
// inside Earth, so the Moon still hangs under Earth.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { neighbors } from '../src/space/galaxy.js';
import { systemScene } from '../src/flight/world3d.js';
import { barycenter, binaryPairs, pairOf, pairLines, systemTree, stepSel, bodyFacts, drawSystemMap, cursorPick } from '../src/flight/sysmap.js';

// a 2D context that takes every call, keeping the rectangles filled (the chart's lines are 1 px rectangles)
const fakeCtx = (rects = []) => new Proxy({}, {
  get(o, k) {
    if (k === 'createImageData' || k === 'getImageData') return (a, b, w = a, h = b) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(4, w * h * 4)) });
    if (k === 'fillRect') return (x, y, w, h) => rects.push([x, y, w, h]);
    if (k in o) return o[k];
    return () => {};
  },
  set(o, k, v) { o[k] = v; return true; },
});
globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return fakeCtx(); } };

const sol = systemScene(MW1_SEED, 'real:sol', data.space, 0);
const mapOf = (scene) => ({ scene, texSeed: scene.texSeed, t: 1, marks: [], ship: null, bookmarked: new Set(), describe: (it) => [String(it.name), 'x'] });
const big = { w: 9000, h: 1400 }; // (the whole chart in view at once)

test('the rule: a shared center outside the heavier body makes a binary pair', () => {
  // Pluto and Charon: Charon about an eighth of Pluto's mass, 19,591 km out, their center ~2,040 km from Pluto's, past
  // its 1,188 km radius; Earth and the Moon: ~4,670 km from Earth's center, inside its 6,371
  const pc = barycenter(sol.byId.pluto.b.mass, sol.byId.pluto.R, sol.byId.charon.b.mass, sol.byId.charon.R, sol.byId.charon.b.a * 299792);
  assert.ok(pc.binary && pc.big === 0 && pc.d > 1900 && pc.d < 2200, `Pluto-Charon ${pc.d}`);
  const em = barycenter(sol.byId.earth.b.mass, sol.byId.earth.R, sol.byId.luna.b.mass, sol.byId.luna.R, sol.byId.luna.b.a * 299792);
  assert.ok(!em.binary && em.d > 4000 && em.d < 5000, `Earth-Moon ${em.d}`);
  // either way round: the heavier one's center is what's measured from
  assert.equal(barycenter(1, 1, 3, 2, 100).big, 1);
});

test("Sol's binary pairs: Pluto and Charon, Orcus and Vanth; not Earth and the Moon, nor any giant's moons", () => {
  const pairs = binaryPairs(sol).map((p) => `${p.a}+${p.b}`).sort();
  assert.deepEqual(pairs, ['orcus+vanth', 'pluto+charon']);
  assert.equal(pairOf(binaryPairs(sol), 'earth'), null);
  assert.equal(pairOf(binaryPairs(sol), 'luna'), null);
});

test('a binary star: a companion is a pair with the star where their shared center lies outside the heavier star', () => {
  // generated companions are tens to hundreds of AU out: always a pair with an ordinary star
  const s = fresh('binary-star'), seed = s.space.galaxySeed;
  let withComp = null;
  for (const c of neighbors(seed, s.space.pos, 300, data.space)) { const sc = systemScene(seed, c.id, data.space, 0); if (sc.sys.star.companion) { withComp = sc; break; } }
  assert.ok(withComp, 'a system with a companion');
  const sp = binaryPairs(withComp).find((p) => p.kind === 'star');
  assert.ok(sp && [sp.a, sp.b].sort().join() === 'companion,star', 'the star and its companion');
  assert.ok(sp.dKm > sp.aRKm);
  // a star swollen past where their center would be, its companion light and near: not a pair
  const fake = (radiusLs, sepAU) => ({ sys: { name: 'Test', star: { mass: 15, radius: radiusLs, companion: { cls: 'M', mass: 0.2, radiusSun: 0.3, sepAU } } }, star: { name: 'Test A' }, bodies: [] });
  assert.equal(binaryPairs(fake(3000, 25)).length, 0, 'inside the giant');
  assert.equal(binaryPairs(fake(2.3, 25)).length, 1, 'outside an ordinary star');
});

test('the chart: Pluto and Charon side by side on the row of worlds, a bracket over them, both picked', () => {
  const tree = systemTree(sol), items = tree.items, P = items.find((i) => i.id === 'pluto'), C = items.find((i) => i.id === 'charon');
  assert.equal(C.mate, P); assert.equal(P.mate, C);
  assert.equal(C.row, 0, 'on the row of worlds'); assert.equal(C.side, 0);
  assert.equal(C.col, P.col + 1, 'the next column');
  assert.equal(tree.cols[C.col].kind, 'pair');
  assert.ok(!tree.cols[P.col].kids.includes(C), "not on Pluto's stem");
  assert.deepEqual(tree.cols[P.col].kids.map((k) => k.id), ['styx', 'nix', 'kerberos', 'hydra'], "Pluto's other moons hang under it as before");
  // the keys step from one to the other
  assert.equal(stepSel(items, items.indexOf(P), 'ArrowRight'), items.indexOf(C));
  assert.equal(stepSel(items, items.indexOf(C), 'ArrowLeft'), items.indexOf(P));
  // drawn: on the same line, Charon right of Pluto, a bar joining them over the two, each under the pointer picked
  for (const z of [0.6, 1, 2, 3]) {
    const rects = [], ui = { sel: items.indexOf(P), czoom: z }, map = { ...mapOf(sol), tree };
    drawSystemMap(fakeCtx(rects), map, ui, null, big);
    const [px, py] = P.at, [cx, cy] = C.at;
    assert.equal(py, cy, `side by side at ${z}`);
    assert.ok(cx > px + P.r + C.r + 4, `apart at ${z}`);
    const bar = rects.find(([x, y, w, h]) => h === 1 && x === Math.min(px, cx) && w === Math.abs(cx - px) + 1 && y < py - P.r);
    assert.ok(bar, `a bracket over them at ${z}`);
    const leg = (lx) => rects.some(([x, y, w, h]) => w === 1 && x === lx && y === bar[1] && h >= 1 && y + h <= py);
    assert.ok(leg(px) && leg(cx), `its legs down to each at ${z}`);
    assert.equal(cursorPick(items, px, py), P, 'Pluto picked where it is');
    assert.equal(cursorPick(items, cx, cy), C, 'Charon picked where it is');
    // the names over each, over the bracket
    const lab = (t) => ui.labels.find((l) => l.text === t);
    assert.ok(lab('PLUTO') && lab('CHARON') && lab('CHARON').y < bar[1] && lab('PLUTO').y < bar[1], 'their names over the bracket');
  }
});

test("the panel and the world's facts say it's a binary pair, and where the shared center is", () => {
  const p = pairOf(binaryPairs(sol), 'pluto'), lines = pairLines(p, 'pluto').join(' ');
  assert.match(lines, /binary pair with Charon/);
  assert.match(lines, /shared center 2,0\d\d km from Pluto's center: \d+ km out past its surface/);
  assert.match(pairLines(p, 'charon').join(' '), /binary pair with Pluto/);
  const rows = Object.fromEntries(bodyFacts(sol, sol.byId.pluto).rows);
  assert.equal(rows['BINARY PAIR'], 'WITH CHARON');
  assert.match(rows['SHARED CENTER'], /^2,0\d\d KM$/);
  assert.match(Object.fromEntries(bodyFacts(sol, sol.byId.charon).rows)['SHARED CENTER'], /^17,\d{3} KM$/, "from Charon's center");
  assert.ok(!bodyFacts(sol, sol.byId.earth).rows.some((r) => r[0] === 'BINARY PAIR'), 'Earth is no pair');
  assert.deepEqual(pairLines(null, 'earth'), []);
});

test('a small body and its partner side by side on their belt\'s stem: Orcus and Vanth', () => {
  const tree = systemTree(sol), O = tree.items.find((i) => i.id === 'orcus'), V = tree.items.find((i) => i.id === 'vanth');
  assert.ok(O && V && O.mate === V && V.side === 3 && V.row === O.row && V.col === O.col);
  drawSystemMap(fakeCtx(), { ...mapOf(sol), tree }, { sel: 0 }, null, big);
  assert.equal(O.at[1], V.at[1]);
  assert.ok(V.at[0] > O.at[0]);
});

test('a binary star on the chart: the companion at the left of the star, on its line, joined to it; a generated world and its partner', () => {
  let sc = null; // (40 ly, not 15: the second pass made the real stars within 13 ly by hand, whose binaries have no moon pairs)
  for (const c of neighbors(MW1_SEED, [0, 0, 0], 40, data.space)) { const x = systemScene(MW1_SEED, c.id, data.space, 0); if (binaryPairs(x).some((p) => p.kind === 'star') && binaryPairs(x).some((p) => p.kind === 'moon')) { sc = x; break; } }
  assert.ok(sc, 'a system with both');
  const tree = systemTree(sc), items = tree.items, S = items[0], K = items.find((i) => i.id === 'companion');
  assert.equal(K.col, -1); assert.equal(K.mate, S);
  drawSystemMap(fakeCtx(), { ...mapOf(sc), tree }, { sel: 0 }, null, big);
  assert.equal(K.at[1], S.at[1], 'on the line');
  assert.ok(K.at[0] < S.at[0] - S.r - K.r, 'at its left');
  assert.equal(stepSel(items, 0, 'ArrowLeft'), items.indexOf(K), 'left from the star picks it');
  const w = items.find((i) => i.mate && i.kind === 'planet'), m = w.mate;
  assert.equal(m.col, w.col + 1); assert.equal(m.at[1], w.at[1]);
  // a companion that isn't a pair (a swollen star's) hangs under the star as before
  const lone = { ...sc, sys: { ...sc.sys, star: { ...sc.sys.star, radius: 1e9 } } };
  const t2 = systemTree(lone), K2 = t2.items.find((i) => i.id === 'companion');
  assert.ok(K2 && K2.col === 0 && K2.row === 1 && !K2.mate);
});
