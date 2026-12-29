// The galaxy map's grid on the card at the middle zooms (docs/galmap-mw/README.md, "A quieter grid at the middle zooms"): one set of
// lines at a time, handed over smoothly as the zoom moves, fading with the distance from the focus; the processor keeps gridTiers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridTiers, gridTiersCard, gridCardMix, gridLevelWeight, gridFocusFade, GRID_CARD, mapView, project, FOC } from '../src/flight/galview.js';
import { drawMwGrid, gridLabel, sectorLineAlpha, sectorLineAlphaCard, SECTOR_NAMES_CARD } from '../src/flight/galmw.js';
import { midLift, MID_LIFT, diskGain, fieldGain } from '../src/render/gpu/galdisk-gl.js';

const at = (d, s) => (gridTiersCard(d).find((g) => g.s === s) || { a: 0, w: 0, labelA: 0 });

test('close in, the card draws the processor\'s grid; from the middle zooms on, its own', () => {
  assert.equal(gridCardMix(60), 0);
  assert.equal(gridCardMix(GRID_CARD.mid[0]), 0);
  assert.equal(gridCardMix(GRID_CARD.mid[1]), 1);
  assert.equal(gridCardMix(140000), 1);
  for (const d of [10, 60, 200, 400, 600]) {
    const card = gridTiersCard(d), cpu = gridTiers(d);
    assert.deepEqual(card.map((g) => [g.s, g.a, g.ext, g.major]), cpu.map((g) => [g.s, g.a, g.ext, g.major]), `${d} ly`);
    for (const g of card) assert.deepEqual(g.fade, [0.6 * g.ext, g.ext], 'the edge fade gridTiers has always had');
  }
});

test('two neighboring decades\' weights always sum to 1, and a set is full at its own spacing and gone a decade off', () => {
  for (let px = 1; px <= 2000; px *= 1.03) { const w = gridLevelWeight(px); assert.ok(w >= 0 && w <= 1); }
  for (let px = GRID_CARD.px / 10; px <= GRID_CARD.px; px *= 1.03) assert.ok(Math.abs(gridLevelWeight(px) + gridLevelWeight(px * 10) - 1) < 1e-9, `${px.toFixed(1)} units`);
  assert.equal(gridLevelWeight(GRID_CARD.px), 1);
  assert.equal(gridLevelWeight(GRID_CARD.px * 10), 0);
  assert.equal(gridLevelWeight(GRID_CARD.px / 10), 0);
  assert.equal(gridLevelWeight(1, true), 1, 'the coarsest set (10,000 ly) held as the zoom goes out');
});

test('at the middle zooms one set of lines leads: the 3,000 ly view a 1,000 ly grid alone, the 12,000 and 30,000 ly ones 10,000 ly', () => {
  const lead = (d) => gridTiersCard(d).filter((g) => g.w >= 0.5);
  for (const [d, s] of [[3000, 1000], [12000, 10000], [30000, 10000], [120000, 10000]]) {
    assert.deepEqual(lead(d).map((g) => g.s), [s], `${d} ly`);
    for (const g of gridTiersCard(d)) if (g.s !== s) assert.ok(g.a < 0.01, `${d} ly: the ${g.s} ly set all but gone`);
  }
  assert.equal(gridLabel(3000, true), '1,000');
  assert.equal(gridLabel(12000, true), '10,000');
  assert.equal(gridLabel(3000), '1,000 / 100', 'the processor\'s header as it was');
  // most of the middle zooms have a single set at nine tenths or more (the hand-over is the middle half of each decade at most)
  let one = 0, n = 0;
  for (let d = GRID_CARD.mid[1]; d <= 100000; d *= 1.02, n++) if (gridTiersCard(d).some((g) => g.w >= 0.9)) one++;
  assert.ok(one / n > 0.5, `${Math.round((100 * one) / n)}% of the zooms`);
  for (let d = GRID_CARD.mid[1]; d <= 140000; d *= 1.02) assert.ok(gridTiersCard(d).filter((g) => g.a > 0.01).length <= 2, `${Math.round(d)} ly: never more than two sets`);
});

test('nothing pops as the zoom moves: each set\'s strength, label and fade change smoothly, and no set draws more than 55 lines a side', () => {
  let prev = null;
  for (let d = 5; d <= 140000; d *= 1.01) {
    const cur = new Map(gridTiersCard(d).map((g) => [g.s, g]));
    if (prev) for (const s of new Set([...cur.keys(), ...prev.keys()])) {
      const a = cur.get(s), b = prev.get(s);
      assert.ok(Math.abs((a ? a.a : 0) - (b ? b.a : 0)) < 0.03, `spacing ${s} at ${Math.round(d)} ly`);
      if (a && b) {
        if (a.a > 0.02 && b.a > 0.02) assert.ok(Math.abs(a.labelA - b.labelA) < 0.12, `the ${s} ly labels at ${Math.round(d)} ly`);
        assert.ok(Math.abs(a.fade[1] - b.fade[1]) / b.fade[1] < 0.05, `the ${s} ly fade at ${Math.round(d)} ly`);
      }
    }
    for (const g of cur.values()) { assert.ok(g.ext / g.s <= 55 + 1e-9); assert.ok(g.fade[0] <= g.fade[1] && g.fade[1] <= g.ext + 1e-9); }
    prev = cur;
  }
});

test('the lines fade with their distance from the focus at the middle zooms, never close in', () => {
  for (const r of [0, 100, 1e4, 1e6]) assert.equal(gridFocusFade(200, r), 1);
  for (const d of [3000, 12000, 30000]) {
    assert.equal(gridFocusFade(d, 0), 1);
    assert.equal(gridFocusFade(d, GRID_CARD.near * d), 1, 'full round the focus');
    assert.equal(gridFocusFade(d, GRID_CARD.far * d), 0, 'gone far from it');
    let last = 1;
    for (let r = 0; r <= 2 * d; r += d / 50) { const f = gridFocusFade(d, r); assert.ok(f <= last + 1e-12); last = f; }
    for (const g of gridTiersCard(d)) assert.deepEqual(g.fade.map(Math.round), [GRID_CARD.near * d, Math.min(GRID_CARD.far * d, g.fade[1])].map(Math.round));
  }
  // between, it eases in with the zoom
  for (let d = 500; d < 2000; d *= 1.02) assert.ok(Math.abs(gridFocusFade(d * 1.02, d) - gridFocusFade(d, d)) < 0.05);
});

// a canvas that counts the grid's strokes
const counter = () => {
  const c = { segs: 0, alpha: [], getTransform: () => ({ a: 1 }), save() {}, restore() {}, beginPath() {}, moveTo() { c.segs++; }, lineTo() {}, stroke() {}, set strokeStyle(v) { c.alpha.push(Number(/,\s*([\d.]+)\)$/.exec(v)?.[1] ?? 1)); }, lineWidth: 1 };
  return c;
};
const viewOf = (dist, pitch) => { const v = mapView({ focus: [0, 0, 0], yaw: -1.2, pitch, dist, drop: 0 }, { w: 320, h: 180 }); const p = (q) => project(v, q); return { v, p }; };

test('drawn: the card\'s grid at 3,000 and 12,000 ly has far fewer lines than the processor\'s, and the labels follow the leading set', () => {
  for (const [d, pitch] of [[3000, 0.6], [12000, 0.8]]) {
    const { v, p } = viewOf(d, pitch);
    const cpu = counter(), card = counter();
    const lc = drawMwGrid(cpu, v, v.planeZ, p, 0.3, false), lg = drawMwGrid(card, v, v.planeZ, p, 0.3, true);
    assert.ok(card.segs < cpu.segs * 0.6, `${d} ly: ${card.segs} segments on the card, ${cpu.segs} on the processor`);
    assert.ok(lg.length > 0 && lg.length <= lc.length, 'still lines to read coordinates off');
    assert.equal(lg.labelA, 1);
    assert.ok(Math.max(...card.alpha) <= 1.6 * GRID_CARD.peak + 0.02 && Math.max(...card.alpha) < Math.max(...cpu.alpha), 'quieter than the processor\'s majors (the axes 1.6 times the rest on both)');
  }
  // close in the two are the same
  const { v, p } = viewOf(60, 0.45), a = counter(), b = counter();
  drawMwGrid(a, v, v.planeZ, p, 0.3, false); drawMwGrid(b, v, v.planeZ, p, 0.3, true);
  assert.equal(a.segs, b.segs);
  void FOC;
});

test('the sector boundaries on the card: as they were close in, quieter at the middle zooms, gone before they lie as a second lattice; fewer names', () => {
  for (const d of [100, 400, 600]) assert.equal(sectorLineAlphaCard(d), sectorLineAlpha(d));
  assert.ok(sectorLineAlphaCard(3000) <= 0.5 * sectorLineAlpha(3000) && sectorLineAlphaCard(3000) > 0.2);
  assert.ok(sectorLineAlphaCard(12000) < 0.05 && sectorLineAlpha(12000) > 0.9);
  assert.ok(SECTOR_NAMES_CARD < 14);
});

test('the glow and the field lift at the middle zooms on the card only (uniforms), none close in or of the whole galaxy', () => {
  assert.equal(midLift(400, MID_LIFT.glow), 1);
  assert.equal(midLift(60000, MID_LIFT.glow), 1);
  assert.ok(Math.abs(midLift(5000, MID_LIFT.glow) - (1 + MID_LIFT.glow)) < 1e-9);
  for (let d = 100; d < 100000; d *= 1.02) assert.ok(Math.abs(midLift(d * 1.02, MID_LIFT.glow) - midLift(d, MID_LIFT.glow)) < 0.03);
  // (diskGain and fieldGain themselves unchanged: the processor's exposure, and the field's own range)
  assert.ok(Math.abs(diskGain(1, 2000) - 0.3) < 1e-12);
  assert.equal(fieldGain(60), 0);
});
