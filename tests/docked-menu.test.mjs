// The docked menu (src/flight/dockmenu.js): up by itself on a port's pad, its tiles (refuel, repair, restock, the
// hangar's lift) and its list (the services, launch, disembark), each item's state from the ship's, the game's own
// actions behind them, the quick fade in free look, and its place on the UI layer at every UI size.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dockItems, dockNav, dockChoose, dockWanted, fadeStep, drawDockMenu, dockRect, crShort, DOCK_ITEMS, DOCK_FIRST, TILES, ROWS, FADE_IN, FADE_OUT, MENU_W, MENU_H } from '../src/flight/dockmenu.js';
import { layoutUi, UI_MIN, UI_MAX, UI_STEP } from '../src/render/ui.js';
import * as UI from '../src/render/ui.js';

// a ship that wants nothing, at a station, with credits to spare
const at = (over = {}) => ({ fuel: 1, hull: 1, credits: 5000, fuelCost: 0, repairCost: 0, restock: { cost: 0, min: 0 }, hangar: null, port: { kind: 'station' }, ready: 0, walk: 'CONCOURSE', computer: true, launchKey: 'SHIFT+L', ...over });
const item = (items, id) => items.find((x) => x.id === id);

test('the menu has the four tiles, then the services, launch and disembark, and starts on the services', () => {
  assert.deepEqual(TILES, ['refuel', 'repair', 'restock', 'hangar']);
  assert.deepEqual(ROWS, ['services', 'launch', 'disembark']);
  assert.deepEqual(dockItems(at()).map((x) => x.id), DOCK_ITEMS);
  assert.equal(DOCK_ITEMS[DOCK_FIRST], 'services');
});

test('nothing needed: the tank full, the hull whole, all stocked; each tile says so and is off', () => {
  const it = dockItems(at());
  assert.deepEqual(['refuel', 'repair', 'restock'].map((id) => [item(it, id).value, item(it, id).enabled]), [['FULL', false], ['100%', false], ['FULL', false]]);
  assert.match(item(it, 'refuel').why, /TANK IS FULL/);
  assert.match(item(it, 'repair').why, /HULL IS SOUND/);
  assert.match(item(it, 'restock').why, /ALL STOCKED/);
});

test('something to do and the credits for it: the tile shows the cost and is on; without the credits, off and in red', () => {
  const it = dockItems(at({ fuel: 0.4, fuelCost: 384, hull: 0.5, repairCost: 1600, restock: { cost: 640, min: 160 } }));
  assert.equal(item(it, 'refuel').value, '384 CR');
  assert.equal(item(it, 'repair').value, '1.6K CR');
  assert.ok(['refuel', 'repair', 'restock'].every((id) => item(it, id).enabled && item(it, id).need));
  assert.match(item(it, 'refuel').why, /^ENTER REFUEL FROM 40%: 384 CR$/);
  // no credits: off, red, and saying why
  const broke = dockItems(at({ credits: 100, fuel: 0.4, fuelCost: 384, hull: 0.5, repairCost: 1600, restock: { cost: 640, min: 160 } }));
  for (const id of ['refuel', 'repair', 'restock']) {
    assert.equal(item(broke, id).enabled, false, id);
    assert.deepEqual(item(broke, id).col, [255, 110, 90]);
    assert.match(item(broke, id).why, /NOT ENOUGH CREDITS/);
  }
  // enough for one part of the restock (the rounds, or the launchers), not all of it: on, for what can be had
  const part = item(dockItems(at({ credits: 300, restock: { cost: 640, min: 160 } })), 'restock');
  assert.ok(part.enabled);
  assert.match(part.why, /WHAT YOU CAN/);
});

test('the costs are short enough for a tile', () => {
  assert.deepEqual([0, 640, 1000, 3249, 9940, 9960, 12400].map(crShort), ['0 CR', '640 CR', '1.0K CR', '3.2K CR', '9.9K CR', '10K CR', '12K CR']);
});

test('the hangar tile is there but off until the stations have hangars; its hook turns it on', () => {
  const off = item(dockItems(at()), 'hangar');
  assert.equal(off.enabled, false);
  assert.match(off.why, /HANGARS/);
  const on = item(dockItems(at({ hangar: { why: 'ENTER UP TO THE PAD' } })), 'hangar');
  assert.equal(on.enabled, true);
  assert.equal(on.why, 'ENTER UP TO THE PAD');
});

test('the list: the missions to hand in on the services, the way off the pad, and no disembarking where there is no concourse', () => {
  const it = dockItems(at({ ready: 2 }));
  assert.equal(item(it, 'services').label, 'STATION SERVICES');
  assert.equal(item(it, 'services').right, '2 TO HAND IN');
  assert.equal(item(it, 'launch').right, 'SHIFT+L');
  assert.ok(item(it, 'disembark').enabled);
  assert.equal(item(it, 'disembark').right, 'CONCOURSE');
  const base = dockItems(at({ port: { kind: 'base' }, walk: null }));
  assert.equal(item(base, 'services').label, 'PORT SERVICES');
  assert.equal(item(base, 'disembark').enabled, false);
  assert.equal(item(base, 'disembark').right, 'NONE HERE');
  assert.match(item(base, 'launch').why, /LIFT OFF/);
  // an aerostat: its promenade
  assert.equal(item(dockItems(at({ port: { kind: 'spire' }, walk: 'PROMENADE' })), 'disembark').right, 'PROMENADE');
});

test('stepping through it: along the tiles, down to the list, up off its top back to the tile it left', () => {
  let m = { sel: DOCK_FIRST, col: 0 };
  m = dockNav(m, 'up'); assert.equal(DOCK_ITEMS[m.sel], 'refuel');
  m = dockNav(m, 'right'); m = dockNav(m, 'right'); assert.equal(DOCK_ITEMS[m.sel], 'restock');
  m = dockNav(m, 'right'); m = dockNav(m, 'right'); assert.equal(DOCK_ITEMS[m.sel], 'hangar', 'no further than the last tile');
  m = dockNav(m, 'left'); assert.equal(DOCK_ITEMS[m.sel], 'restock');
  m = dockNav(m, 'down'); assert.equal(DOCK_ITEMS[m.sel], 'services');
  m = dockNav(m, 'down'); m = dockNav(m, 'down'); m = dockNav(m, 'down'); assert.equal(DOCK_ITEMS[m.sel], 'disembark', 'no further than the last row');
  m = dockNav(m, 'left'); assert.equal(DOCK_ITEMS[m.sel], 'disembark', 'left and right do nothing in the list');
  m = dockNav(m, 'up'); m = dockNav(m, 'up'); m = dockNav(m, 'up'); assert.equal(DOCK_ITEMS[m.sel], 'restock', 'back up to the tile it came down from');
});

test('choosing an item does the game\'s own action for it; one that\'s off does nothing and says why', () => {
  const done = [];
  const act = Object.fromEntries(DOCK_ITEMS.map((id) => [id, () => { done.push(id); return id === 'refuel' ? 'Refueled: 384 CR' : null; }]));
  const it = dockItems(at({ fuel: 0.4, fuelCost: 384, hull: 0.5, repairCost: 1600, restock: { cost: 640, min: 160 } }));
  for (const id of ['refuel', 'repair', 'restock', 'services', 'launch', 'disembark']) {
    const r = dockChoose(it, DOCK_ITEMS.indexOf(id), act);
    assert.ok(r.ok, id);
    assert.equal(done[done.length - 1], id);
  }
  assert.equal(dockChoose(it, 0, act).note, 'Refueled: 384 CR', 'what the action said, for the menu\'s line');
  done.length = 0;
  const full = dockItems(at({ walk: null }));
  for (const id of ['refuel', 'repair', 'restock', 'hangar', 'disembark']) {
    const r = dockChoose(full, DOCK_ITEMS.indexOf(id), act);
    assert.equal(r.ok, false, id);
    assert.equal(r.note, item(full, id).why);
  }
  assert.deepEqual(done, [], 'nothing done for an item that is off');
});

test('the pilot wires the menu to the same actions the services panel uses', () => {
  const src = ['pilot.js', 'pilot/port.js', 'pilot/panel-keys.js'].map((f) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'); // (the pilot.js split: the code this reads is in src/ui/pilot/port.js, src/ui/pilot/panel-keys.js too)
  const act = src.match(/const DOCK_ACT = \{([^\n]*)\};/);
  assert.ok(act, 'the menu\'s actions');
  for (const [id, fn] of [['refuel', 'refuelHere'], ['repair', 'repairHere'], ['restock', 'restockHere'], ['services', 'openServices'], ['launch', 'launchHere'], ['disembark', 'disembarkHere']]) {
    assert.ok(act[1].includes(`${id}: ${fn}`), `${id}: ${fn}`);
  }
  // and the services panel's tabs call them too
  for (const [tab, fn] of [['REFUEL', 'refuelHere()'], ['REPAIR', 'repairHere()'], ['CONCOURSE', 'disembarkHere()'], ['LAUNCH', 'launchHere()']]) {
    assert.ok(src.split('\n').some((l) => l.includes(`tab === '${tab}'`) && l.includes(fn)), `${tab}: ${fn}`);
  }
  // no prompt to press Enter (or Start) for the services any more
  assert.ok(!/SERVICES\$\{nReady/.test(src) && !src.includes("'ENTER', 'ship.start')} SERVICES"), 'the old services prompt is gone');
});

test('it comes up by itself on a port\'s pad, and only there, at the helm, with nothing over it', () => {
  const here = { helm: true, at: 'stn:1', mode: 'docked', panel: false, look: false, help: false, leaving: false };
  assert.ok(dockWanted(here));
  assert.ok(dockWanted({ ...here, mode: 'landed', at: 'base:2' }), 'down on a settlement\'s pad');
  assert.ok(dockWanted({ ...here, mode: 'landed', at: 'spire:sagan' }), 'on an aerostat\'s, its boarding tube on');
  assert.ok(!dockWanted({ ...here, mode: 'landed', at: null }), 'down on bare ground: no port');
  assert.ok(!dockWanted({ ...here, mode: 'normal', at: null }), 'in flight');
  assert.ok(!dockWanted({ ...here, helm: false }), 'out of the seat');
  for (const k of ['panel', 'look', 'help', 'leaving']) assert.ok(!dockWanted({ ...here, [k]: true }), `not with ${k}`);
});

test('free look: it fades out quickly, and back in on leaving it', () => {
  assert.ok(FADE_OUT >= 0.15 && FADE_OUT <= 0.25, `out in ${FADE_OUT} s`);
  assert.ok(FADE_IN >= 0.15 && FADE_IN <= 0.3, `in over ${FADE_IN} s`);
  const h = { helm: true, at: 'stn:1', mode: 'docked' }, dt = 1 / 60;
  let a = 1, t = 0;
  // into free look: part way out after three frames, gone within FADE_OUT
  for (let i = 0; i < 3; i++) { a = fadeStep(a, dockWanted({ ...h, look: true }), dt); t += dt; }
  assert.ok(a > 0.5 && a < 1, `mid fade ${a}`);
  while (a > 0 && t < 1) { a = fadeStep(a, dockWanted({ ...h, look: true }), dt); t += dt; }
  assert.ok(t <= FADE_OUT + dt * 1.5, `gone in ${t.toFixed(3)} s`);
  // out of it again: back up
  t = 0;
  while (a < 1 && t < 1) { a = fadeStep(a, dockWanted(h), dt); t += dt; }
  assert.ok(a === 1 && t <= FADE_IN + dt * 1.5, `back in ${t.toFixed(3)} s`);
});

// a context that keeps every filled rectangle
function recorder() {
  const rects = [];
  let fill = '';
  const ctx = { set fillStyle(v) { fill = v; }, get fillStyle() { return fill; }, fillRect(x, y, w, h) { rects.push({ x, y, w, h, c: fill }); } };
  return { ctx, rects };
}
// the UI layers the game can have: common screens (and a small window), each picture scale as the app works it out
// (fit, and pixel perfect), at every UI size the options' slider offers
function layers() {
  const out = [];
  for (const [w, h] of [[1280, 720], [1920, 1080], [2560, 1440], [1366, 768], [1440, 900], [3840, 2160], [1024, 768], [800, 450], [480, 270]]) {
    const best = Math.min(w / 320, h / 180);
    for (const s of [best, Math.max(1, Math.floor(best))]) {
      for (const rs of [1, 1.5, 2, 3].filter((r) => r <= Math.max(1, s))) for (let size = UI_MIN; size <= UI_MAX + 1e-9; size += UI_STEP) { // (the layer follows the render scale now: each scale the screen has)
        out.push({ cw: Math.round(320 * s), ch: Math.round(180 * s), s, rs, size: Math.round(size * 100) / 100 });
      }
    }
  }
  return out;
}

test('at every UI size, on every screen: the menu inside the layer, above the dashboard, its boxes where it\'s drawn', () => {
  const it = dockItems(at({ fuel: 0.4, fuelCost: 384, ready: 3 }));
  let n = 0;
  for (const L of layers()) {
    UI.setUiSize(L.size);
    layoutUi(L.cw, L.ch, L.s, L.rs); // (the render scale)
    const W = UI.UW, H = UI.UH, R = dockRect(W, H);
    assert.ok(R.x >= 0 && R.x + R.w <= W && R.y - 3 >= 0, `${W}x${H}: ${JSON.stringify(R)}`);
    assert.ok(R.y + R.h <= H - 52, `${W}x${H}: clear of the dashboard's console`);
    const { ctx, rects } = recorder();
    const boxes = drawDockMenu(ctx, { items: it, sel: 0, a: 1, header: 'PAD 12 · A PORT WITH A VERY LONG NAME INDEED, LONGER THAN THE MENU' }, W, H);
    for (const r of rects) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H, `${W}x${H}: drawn outside ${JSON.stringify(r)}`);
    assert.equal(boxes.length, DOCK_ITEMS.length);
    for (const b of boxes) assert.ok(b[0] >= R.x && b[1] >= R.y && b[0] + b[2] <= R.x + R.w && b[1] + b[3] <= R.y + R.h, 'each box inside the menu');
    n++;
  }
  assert.ok(n > 100);
  assert.equal(MENU_W, 137); assert.equal(MENU_H, 70);
});

test('drawn faded: nothing at all once it\'s gone; boxes only while it can be pointed at', () => {
  const { ctx, rects } = recorder();
  assert.deepEqual(drawDockMenu(ctx, { items: dockItems(at()), sel: 4, a: 0 }, 426, 240), []);
  assert.equal(rects.length, 0);
  const half = recorder();
  drawDockMenu(half.ctx, { items: dockItems(at()), sel: 4, a: 0.5 }, 426, 240);
  assert.ok(half.rects.length > 100 && half.rects.every((r) => !/^rgb\(/.test(r.c) || false), 'every part see-through half way');
});
