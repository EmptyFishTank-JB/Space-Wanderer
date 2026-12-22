// The power distributor, controller first: SYS, ENG and WEP side by side, left, middle, right, in the order the D-pad feeds them (D-pad left: systems, up:
// engines, right: weapons, down: balanced), each a column of pips growing upward, its label under it, a D-pad glyph for the directions. Every HUD style does
// it in its own skin (CLASSIC and CONSOLE in their bays, CLUSTER in its foot, VISOR along the rim, HALO as three arcs in the ring's foot), readable at every
// layer size, nothing on anything, and what is lit follows the pips.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft } from '../src/flight/craft.js';
import * as UI from '../src/render/ui.js';
import { STYLES, drawHudAny } from '../src/flight/hudstyles/index.js';
import { hudState } from '../src/flight/hudstate.js';
import { PIP_SETS, PIP_RESET, pipGeom, pipsUneven } from '../src/flight/hudtiles.js';
import { pipsGeom, geometry as haloGeometry } from '../src/flight/hudstyles/halo.js';
import { PIP_LOOK } from '../src/flight/hud.js';
import { pipLook } from '../src/flight/hudstyles/visor.js';
import { ACTIONS } from '../src/ui/controls.js';
import { BTN } from '../src/ui/gamepad.js';

const sc = (() => { const s = fresh('hud-pips'); return systemScene(s.space.galaxySeed, s.space.systemId, data.space, 2e6); })();
const SIZES = { '320x180': [960, 540, 3, 1], '480x270': [960, 540, 3, 0.667, 3], '640x360': [1280, 720, 2, 0.5, 2], '960x540': [960, 540, 3, 0.333, 3], '426x240': [1920, 1080, 6, 0.75, 2] }; // (the layer follows the render scale now: each size with its scale, and 426x240, the 2X default)
function layer(name) { const [w, h, s, k, rs = 1] = SIZES[name]; UI.setUiSize(k); UI.layoutUi(w, h, s, rs); }
const COL = { blue: 'rgba(140,190,255,', amber: 'rgba(240,200,120,', red: 'rgba(255,110,90,' };
function opts(pips = [8, 2, 2]) {
  const c = makeCraft('ship', v3.add(sc.station ? sc.station.c : [0, 0, 0], [5, 0, 0]), [1, 0, 0], [0, 0, 1]);
  c.fr = { kind: 'star' }; c.pips = pips; c.v = [0.05, 0, 0]; c.throttle = 0.4; c.hardpoints = true; c.cap = 0.5;
  return { scene: sc, craft: c, cam: { p: c.p, f: c.f, r: c.r, u: c.u }, nose: c, t: 1, craftWorld: c.p, radarK: 1, marks: [], blips: [], prompts: [], kit: null, comms: [], target: null, route: null, ...{} };
}
/** A canvas that keeps every filled rectangle with its color and the alpha it was drawn at. */
function recorder() {
  const rects = [];
  let fill = '';
  const ctx = new Proxy({ set fillStyle(v) { fill = v; }, get fillStyle() { return fill; }, fillRect(x, y, w, h) { rects.push({ x, y, w, h, c: fill }); }, createLinearGradient: () => ({ addColorStop() {} }), canvas: {} }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { if (k === 'fillStyle') fill = v; return true; } });
  return { ctx, rects };
}
const inside = (r, b) => r.x >= b.x && r.y >= b.y && r.x + r.w <= b.x + b.w && r.y + r.h <= b.y + b.h;

test('the order follows the controller\'s binds: D-pad left feeds SYS, up ENG, right WEP, down balances', () => {
  const def = (id) => ACTIONS.find((a) => a.id === id).def;
  const dirOf = (b) => ({ [BTN.LEFT]: 'left', [BTN.UP]: 'up', [BTN.RIGHT]: 'right', [BTN.DOWN]: 'down' })[b.b];
  for (const place of ['ship', 'rover']) {
    for (const s of PIP_SETS) { const d = def(`${place}.${s.cmd}`); if (!d) { assert.ok(place === 'rover' && s.cmd === 'pipWep', 'only the Beetle\'s power to weapons is unbound (it has no weapons)'); continue; } /* (rover.pipWep freed: src/ui/controls.js MOVED) */ assert.equal(d.mods.length, 0, `${s.cmd}: the D-pad alone`); assert.equal(dirOf(d), s.dir, `${place}.${s.cmd}`); }
    assert.equal(dirOf(def(`${place}.${PIP_RESET.cmd}`)), PIP_RESET.dir, `${place}: down balances`);
  }
  assert.deepEqual(PIP_SETS.map((s) => s.dir), ['left', 'up', 'right'], 'the columns, left to right, are the D-pad directions in order');
  assert.deepEqual(PIP_SETS.map((s) => s.full), ['SYS', 'ENG', 'WEP']);
});

test('pipGeom: three columns side by side, left to right, each four cells growing upward, the label under, the glyph over the middle one; nothing overlaps', () => {
  for (const pad of ['top', 'left', 'right', null]) for (const label of ['full', 'short', 'one']) for (const o of [{ w: 7, h: 3 }, { w: 11, h: 4, gap: 1, cg: 2 }, { w: 8, h: 2, lift: [1, 0, 1], lean: 0.5, cg: 3 }]) {
    const g = pipGeom({ ...o, label, pad }), tag = JSON.stringify({ ...o, label, pad });
    assert.ok(g.cols[0].x + g.cols[0].w <= g.cols[1].x && g.cols[1].x + g.cols[1].w <= g.cols[2].x, `${tag}: left, middle, right in turn`);
    const boxes = [];
    g.cols.forEach((c, i) => {
      assert.equal(c.cells.length, 4, `${tag}: four pips`);
      for (let j = 1; j < 4; j++) assert.ok(c.cells[j].y < c.cells[j - 1].y, `${tag}: the pips grow upward`);
      const cells = c.cells.map((q) => ({ x: q.x, y: q.y, w: g.cw, h: g.ch }));
      cells.forEach((q) => { assert.ok(q.x >= 0 && q.x + q.w <= g.w && q.y >= 0, `${tag}: a cell is inside the block`); boxes.push([`c${i}`, q]); });
      assert.ok(c.label.y >= Math.max(...cells.map((q) => q.y + q.h)), `${tag}: the label under its column`);
      assert.ok(c.label.x >= 0 && c.label.x + c.label.w <= g.w && c.label.y + c.label.h <= g.h, `${tag}: the label inside the block`);
      boxes.push([`l${i}`, c.label]);
    });
    if (g.pad) { assert.ok(g.pad.x >= 0 && g.pad.x + g.pad.w <= g.w && g.pad.y >= 0 && g.pad.y + g.pad.h <= g.h, `${tag}: the glyph inside`); boxes.push(['pad', g.pad]); }
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      const p = boxes[a][1], q = boxes[b][1];
      assert.ok(!(p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h), `${tag}: ${boxes[a][0]} and ${boxes[b][0]} overlap`);
    }
  }
});

/** The lit (high alpha) and dim rectangles of each of the three colors inside a box: how many pip cells (a half one a half cell) each has lit, and where they are. */
function readPips(rects, box, cols = COL) {
  const out = {};
  for (const [name, c] of Object.entries(cols)) {
    const mine = rects.filter((r) => typeof r.c === 'string' && r.w >= 2 && r.c.startsWith(c) && inside(r, box)), lit = mine.filter((r) => r.c.endsWith(',0.95)'));
    out[name] = { lit: lit.length, area: lit.reduce((a, r) => a + r.w * r.h, 0), x: lit.length ? lit.reduce((a, r) => a + (r.x + r.w / 2), 0) / lit.length : null };
  }
  return out;
}

for (const st of Object.keys(STYLES)) {
  test(`${st}: the power distributor is one tile, SYS left, ENG middle, WEP right, on the layer clear of everything, at every layer size`, () => {
    for (const name of Object.keys(SIZES)) {
      layer(name);
      for (const pips of [[8, 2, 2], [4, 4, 4], [0, 8, 4]]) {
        const S = hudState(opts(pips)), placed = STYLES[st].place(S), p = placed.find((r) => r.id === 'pips');
        assert.ok(p, `${st} ${name}: the pips are there`);
        assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= UI.UW && p.y + p.h <= UI.UH, `${st} ${name}: on the layer`);
        // drawn: where the lit pips of each color are, side by side in the D-pad's order
        const { ctx, rects } = recorder(); UI.setHudStyle(st); drawHudAny(ctx, opts(pips)); UI.setHudStyle('classic');
        const box = { x: p.x - 1, y: p.y - 1, w: p.w + 2, h: p.h + 2 }, got = readPips(rects, box, st === 'visor' ? { blue: COL.blue, amber: 'rgba(190,232,255,', red: 'rgba(215,200,255,' } : COL);
        const xs = [got.blue.x, got.amber.x, got.red.x];
        assert.deepEqual(xs.map((x) => x !== null), pips.map((n) => n > 0), `${st} ${name} ${pips}: a column is lit when it has power`);
        const on = xs.filter((x) => x !== null);
        for (let i = 1; i < on.length; i++) assert.ok(on[i - 1] < on[i], `${st} ${name} ${pips}: SYS left of ENG left of WEP (${on.map((x) => x.toFixed(1))})`);
      }
    }
  });
}

test('what is lit follows the pips: 4 / 1 / 1 shows four lit cells, then one, then one (halves are half a cell), in every style', () => {
  for (const st of ['classic', 'console', 'cluster', 'visor']) {
    for (const name of ['320x180', '960x540']) {
      layer(name);
      const S = hudState(opts([8, 2, 2])), PG = pipGeom(PIP_LOOK), p = st === 'classic' ? { x: Math.round(UI.UW / 2) + 50, y: UI.UH - 3 - PG.h, w: PG.w, h: PG.h } : STYLES[st].place(S).find((r) => r.id === 'pips');
      const draw = (pips) => { const { ctx, rects } = recorder(); UI.setHudStyle(st); drawHudAny(ctx, opts(pips)); UI.setHudStyle('classic'); return rects; };
      const lit = (rects, c) => rects.filter((r) => r.c === `${c}0.95)` && r.w >= 3 && r.w >= 2 && r.h >= 1 && r.w <= 14 && r.x >= p.x - 1 && r.x + r.w <= p.x + p.w + 1 && r.y >= p.y - 1 && r.y + r.h <= p.y + p.h + 1);
      const a = draw([8, 2, 2]), b = draw([1, 8, 3]), cols = st === 'visor' ? ['rgba(140,190,255,', 'rgba(190,232,255,', 'rgba(215,200,255,'] : [COL.blue, COL.amber, COL.red];
      assert.deepEqual(cols.map((c) => lit(a, c).length), [4, 1, 1], `${st} ${name}: 4 / 1 / 1`);
      assert.deepEqual(cols.map((c) => lit(b, c).length), [1, 4, 2], `${st} ${name}: a half pip is a cell too (1 half / 4 / 1.5)`);
    }
  }
});

test('the D-pad\'s down arm lights when the power is off balance', () => {
  assert.equal(pipsUneven([4, 4, 4]), false);
  assert.equal(pipsUneven([8, 2, 2]), true);
  assert.equal(pipsUneven(null), false);
});

test('HALO: the three arcs sit at the ring\'s foot, left, middle and right (screen angles 90 + A, 90, 90 - A), growing inward, inside the ring', () => {
  for (const name of Object.keys(SIZES)) {
    layer(name);
    const g = haloGeometry(), P = pipsGeom(g);
    assert.deepEqual(P.cols.map((c) => c.a > 90 ? 'left' : c.a < 90 ? 'right' : 'mid'), ['left', 'mid', 'right']);
    for (const c of P.cols) {
      for (let k = 1; k < 4; k++) assert.ok(c.cells[k].r < c.cells[k - 1].r, 'each pip further in');
      assert.ok(c.cells[0].r + c.cells[0].h <= g.R - 4, 'inside the ring');
    }
    const xs = P.cols.map((c) => g.cm + Math.cos((c.a * Math.PI) / 180) * c.cells[0].r);
    assert.ok(xs[0] < xs[1] && xs[1] < xs[2], 'left to right');
    assert.ok(xs[1] - xs[0] >= 8 && xs[2] - xs[1] >= 8, `the columns are clear of each other (${xs.map((x) => x.toFixed(0))})`);
  }
});

test('VISOR: the columns run along the oval\'s foot: the outer two raised, the middle lowest', () => {
  for (const big of [false, true]) { const g = pipLook(big); assert.ok(g.cols[0].y < g.cols[1].y && g.cols[2].y < g.cols[1].y, `raised at the sides (${big})`); }
});
