// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The ship's status on the dashboard (src/flight/hud.js): beside its hologram the fuel gauge (and the rate it's being
// burned at) and three lights, MASS LOCKED, LANDING GEAR and CARGO SCOOP, in place of the same text flags; under the
// hologram the hull's curved meter, its percent, green then amber then red. Where each goes at every UI size.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboard, drawHud, massLocked, statusPips, hullMeter, fuelGauge, fmtRate, dashRight, STATUS_W, STATUS_H } from '../src/flight/hud.js';
import { MASS_LOCK_KM } from '../src/flight/craft.js';
import { dockRect } from '../src/flight/dockmenu.js';
import { layoutUi, UI_MIN, UI_MAX, UI_STEP } from '../src/render/ui.js';
import * as UI from '../src/render/ui.js';

const GREEN = [150, 240, 190], AMBER = [240, 200, 120], RED = [255, 110, 90];
function recorder() {
  const rects = [];
  let fill = '';
  const ctx = {
    set fillStyle(v) { fill = v; }, get fillStyle() { return fill; },
    strokeStyle: '', lineWidth: 1, globalAlpha: 1, globalCompositeOperation: 'source-over',
    fillRect(x, y, w, h) { rects.push({ x, y, w, h, c: fill }); },
    createLinearGradient: () => ({ addColorStop() {} }), save() {}, restore() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, ellipse() {}, arc() {}, fill() {}, stroke() {}, drawImage() {},
  };
  return { ctx, rects };
}
const ship = (over = {}) => ({ kind: 'ship', mode: 'normal', fr: { kind: 'star' }, p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], v: [0, 0, 0], spec: { vmax: 0.2 }, throttle: 0, pips: [4, 4, 4], shield: 1, hull: 1, fuel: 1, heat: 0, ...over });
const cam = { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
const station = { c: [0, 0, 0], name: 'Test Exchange' };
const colorOf = (c) => (a) => a.c === `rgb(${c.join(',')})` || a.c.startsWith(`rgba(${c.join(',')},`);

test('mass locked: inside the station, or within its lock of it, docked too; never in gravitational cruise', () => {
  const sc = { station };
  assert.ok(massLocked(ship({ fr: { kind: 'station' } }), sc, [0, 0, 0]), 'inside');
  assert.ok(massLocked(ship({ mode: 'docked', fr: { kind: 'station' } }), sc, [0, 0, 0]), 'docked');
  assert.ok(massLocked(ship(), sc, [MASS_LOCK_KM - 1, 0, 0]), 'just outside, near it');
  assert.ok(!massLocked(ship(), sc, [MASS_LOCK_KM + 1, 0, 0]), 'clear of it');
  assert.ok(!massLocked(ship({ mode: 'gravity' }), sc, [1, 0, 0]), 'in gravitational cruise');
  assert.ok(!massLocked({ ...ship(), kind: 'rover', fr: { kind: 'station' } }, sc, [0, 0, 0]), 'a ship\'s, not the rover\'s');
  assert.ok(!massLocked(ship(), { station: null }, [0, 0, 0]), 'no station in the system');
});

test('the three lights: mass locked, the gear down, the cargo scoop open', () => {
  assert.deepEqual(statusPips(ship(), false).map((p) => [p.label, p.on]), [['MASS LOCKED', false], ['LANDING GEAR', false], ['CARGO SCOOP', false]]);
  assert.deepEqual(statusPips(ship({ gear: true, hatch: true }), true).map((p) => p.on), [true, true, true]);
  assert.deepEqual(statusPips(ship({ gear: true }), false).map((p) => p.on), [false, true, false]);
});

test('the hull meter: its share, its percent, green, amber under 60%, red under 30%', () => {
  assert.deepEqual(hullMeter(1), { k: 1, col: GREEN, label: '100%' });
  assert.deepEqual(hullMeter(0.6).col, GREEN);
  assert.deepEqual(hullMeter(0.59).col, AMBER);
  assert.deepEqual(hullMeter(0.3).col, AMBER);
  assert.deepEqual(hullMeter(0.29).col, RED);
  assert.equal(hullMeter(0.226).label, '23%');
  assert.deepEqual(hullMeter(-0.5), { k: 0, col: RED, label: '0%' });
  assert.equal(hullMeter(undefined).k, 1);
});

test('the fuel gauge: the tank\'s level, red under a fifth, and the burn in tons an hour', () => {
  assert.equal(fuelGauge(ship({ fuel: 0.5 })).k, 0.5);
  assert.deepEqual(fuelGauge(ship({ fuel: 0.15 })).col, RED);
  assert.equal(fuelGauge(ship()).rate, null, 'no rate given: none shown');
  assert.equal(fuelGauge(ship(), 0).rate, '0.00 T/H');
  assert.deepEqual([2.304, 23.04, 184.3].map(fmtRate), ['2.30 T/H', '23.0 T/H', '184 T/H']);
});

// what the dashboard draws, for a ship (o: more of the HUD's options)
function dash(c, o = {}) {
  const { ctx, rects } = recorder();
  dashboard(ctx, { cam, blips: [], radarK: 1, ...o }, c, null, [0, 0, 0], 0);
  return rects;
}
const at = (W, H) => { UI.setUiSize(1); layoutUi(W, H, 1); };

test('the lights drawn beside the hologram: lit solid, off as outlines; the fuel bar as full as the tank', () => {
  at(480, 270);
  const L = dashRight(480, 270, true);
  assert.ok(L.beside, 'room beside the hologram on a wide layer');
  const inBlock = (r) => r.x >= L.sx && r.x < L.sx + STATUS_W && r.y >= L.sy && r.y < L.sy + STATUS_H;
  const lit = (rects) => rects.filter((r) => inBlock(r) && r.w === 4 && r.h === 5 && r.c.startsWith('rgba(120,225,255'));
  assert.equal(lit(dash(ship(), { massLocked: false })).length, 0);
  assert.equal(lit(dash(ship({ gear: true, hatch: true }), { massLocked: true })).length, 3);
  assert.equal(lit(dash(ship({ hatch: true }), { massLocked: false })).length, 1);
  // the tank: a bar STATUS_W wide when full, half that at half
  const bar = (rects) => rects.find((r) => inBlock(r) && r.h === 3 && r.y === L.sy + 7 && r.c.startsWith('rgba(255,170,80'));
  assert.equal(bar(dash(ship({ fuel: 1 }))).w, STATUS_W);
  assert.equal(bar(dash(ship({ fuel: 0.5 }))).w, STATUS_W / 2);
});

test('the hull meter round the hologram\'s foot: lit as far as the hull goes, in its color', () => {
  at(480, 270);
  const L = dashRight(480, 270, true), cx = L.hx + L.hw / 2, foot = L.hy + L.hh / 2;
  // (the band's pixels, not its percent's under it: the text's rows start 7 up from the foot)
  const band = (rects, col) => rects.filter((r) => r.w === 1 && r.h === 1 && r.y > foot + 4 && r.y < 270 - 8 && Math.abs(r.x - cx) < L.hw / 2 + 10 && colorOf(col)(r));
  const full = band(dash(ship({ hull: 1 })), GREEN).length, half = band(dash(ship({ hull: 0.5 })), AMBER).length, low = band(dash(ship({ hull: 0.2 })), RED).length;
  assert.ok(full > 60, `the whole band lit: ${full}`);
  assert.ok(half > full * 0.35 && half < full * 0.65, `half of it at half: ${half} of ${full}`);
  assert.ok(low > 0 && low < full * 0.3, `a fifth at a fifth, in red: ${low}`);
  assert.equal(band(dash(ship({ hull: 0.5 })), GREEN).filter((r) => r.y > foot + 4).length > 20, false, 'no green left at half');
  // lit from the left
  const lx = band(dash(ship({ hull: 0.3 })), AMBER).map((r) => r.x);
  assert.ok(Math.max(...lx) < cx, 'the lit part on the left');
});

test('the ship\'s mass lock, gear and cargo scoop are lights now, not text flags; the skiff keeps its gear flag', () => {
  const scene = { station: { ...station, c: [0, 0, 0] }, sys: { name: 'Test' }, byId: {}, bodies: [] };
  const flagsOf = (c) => {
    const { ctx, rects } = recorder();
    drawHud(ctx, { scene, craft: c, cam, t: 0, craftWorld: [1, 0, 0], target: null, prompts: [], blips: [], marks: [], comms: [], bodies: [], scBlips: [] });
    return rects.filter((r) => r.x === 2 && r.h === 9 && r.c === 'rgba(0,0,0,0.5)').length; // (each flag's backing, down the left)
  };
  at(426, 240);
  assert.equal(flagsOf(ship({ fr: { kind: 'station' }, gear: true, hatch: true })), 0, 'no MASS LOCKED, GEAR DOWN or CARGO SCOOP OUT for the ship');
  assert.equal(flagsOf({ ...ship({ fr: { kind: 'station' }, gear: true }), kind: 'skiff' }), 1, 'the skiff\'s GEAR DOWN');
});

// the UI layers the game can have: common screens (and a small window), the picture scale as the app works it out
// (fit, pixel perfect), at every UI size the slider offers
function layers() {
  const out = [];
  for (const [w, h] of [[1280, 720], [1920, 1080], [2560, 1440], [1366, 768], [1440, 900], [3840, 2160], [1024, 768], [800, 450]]) {
    const best = Math.min(w / 320, h / 180);
    for (const s of [best, Math.max(1, Math.floor(best))]) for (const rs of [1, 1.5, 2, 3]) for (let size = UI_MIN; size <= UI_MAX + 1e-9; size += UI_STEP) if (rs <= s) out.push({ cw: Math.round(320 * s), ch: Math.round(180 * s), s, size, rs }); // (the layer follows the render scale now)
  }
  return out;
}
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('at every UI size, on every screen: the status block and the hull meter inside the layer, clear of the rest', () => {
  let beside = 0, up = 0;
  for (const L of layers()) {
    UI.setUiSize(L.size);
    layoutUi(L.cw, L.ch, L.s, L.rs);
    const W = UI.UW, H = UI.UH, R = dashRight(W, H, true);
    const rects = dash(ship({ gear: true, hull: 0.45, fuel: 0.6 }), { massLocked: true, fuelUse: 23.04 });
    // (the dashboard's right side as it was runs past a layer under 288 wide, a small window at a big UI size; there only
    // what's new here is held to the layer: the block, below)
    if (W >= 288) for (const r of rects) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H, `${W}x${H} (UI ${L.size.toFixed(2)}): drawn outside ${JSON.stringify(r)}`);
    const block = { x: R.sx - 2, y: R.sy - 2, w: STATUS_W + 4, h: STATUS_H + 4 }; // (on its backing)
    assert.ok(block.x >= 0 && block.x + block.w <= W && block.y >= 0, `${W}x${H}: the block on the layer`);
    // clear of the hologram and its rings (7 out each side, its shield's percent 11 above), and of the power distributor
    const holo = { x: R.hx - 7, y: R.hy - 11, w: R.hw + 14, h: H - (R.hy - 11) }, pipsBox = { x: Math.round(W / 2) + 50, y: H - 30, w: 40, h: 30 };
    assert.ok(!overlap(block, holo), `${W}x${H}: the block clear of the hologram ${JSON.stringify(block)} ${JSON.stringify(holo)}`);
    assert.ok(!overlap(block, pipsBox), `${W}x${H}: clear of the pips`);
    // and of the docked menu in the middle
    const m = dockRect(W, H);
    assert.ok(!overlap(block, { x: m.x, y: m.y - 3, w: m.w, h: m.h + 3 }), `${W}x${H}: clear of the docked menu`);
    if (R.beside) beside++; else up++;
  }
  assert.ok(beside > 20 && up > 20, `both placings seen: ${beside} beside, ${up} up at the right`);
});

test('the rover\'s dashboard keeps its own fuel bar and no lights, with the hull meter under its hologram', () => {
  at(426, 240);
  const rover = { kind: 'rover', mode: 'ground', f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], v: [0, 0, 0], speedRover: 0, spec: { vmax: 0.025 }, throttle: 0, hull: 0.8, fuel: 1, heat: 0, pips: [4, 4, 4] };
  const rects = dash(rover);
  assert.ok(!rects.some((r) => r.w === 4 && r.h === 5 && r.c.startsWith('rgba(120,225,255')), 'no status lights');
  assert.ok(rects.some((r) => r.w === 4 && r.h === 24), 'its fuel bar');
  const L = dashRight(426, 240, false), cx = L.hx + L.hw / 2;
  assert.ok(rects.filter((r) => r.w === 1 && r.h === 1 && Math.abs(r.x - cx) < L.hw / 2 + 10 && r.y > L.hy + L.hh / 2 + 4 && colorOf(GREEN)(r)).length > 40, 'its hull meter');
});
