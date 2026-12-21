// Landing and transition feedback, put together (src/flight/landing-feedback.js, landing-draw.js): the craft's events become banners and their toasts are withheld (the sentence kept
// in the comms log); the HUD options get the chip, banner, cue and idle hint; every slot clears the others at the UI layer's sizes; the SHIFT+B binding, the SHIFT glyph, the HINTS
// setting and the glass HUD's chip. Spec: claude_review/Space-Wanderer_Grok_Bot_Landing_and_Transition_Feedback_Spec_2026-12-21.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, atLatLon, v3 } from '../src/flight/world3d.js';
import { makeCraft, placeOnGround, flyStep } from '../src/flight/craft.js';
import { createFeedback } from '../src/flight/landing-feedback.js';
import { drawModeBox, drawBanner, drawGlideCue, drawGroundWord, drawIdle, groundScope, fitPrompt, promptBudget, BANNER_Y, BANNER_SUB_Y, BANNER_MAX_W, cueY } from '../src/flight/landing-draw.js';
import { textWidth, WIDE_GLYPHS } from '../src/render/gfx.js';
import { controls, KEY_DEFAULTS, ACTIONS, promptOf, keyLabel } from '../src/ui/controls.js';
import { OPTION_ROWS } from '../src/flight/panels.js';
import { glassData } from '../src/flight/glasshud.js';
import { newMarks, marksOn } from '../src/flight/waypoint.js';
import { syncParkedMark, PARKED_MARK } from '../src/flight/rover-parked.js';
import { BannerQueue } from '../src/flight/transitions.js';

const D = Math.PI / 180, sol = getSystem(MW1_SEED, 'real:sol', data.space);
const mkScene = () => { const s = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt); s.t = 0; return s; };
const mkFb = (over = {}) => { const log = []; const fb = createFeedback({ K: (id, f) => f, log: (who, text) => log.push([who, text]), hints: () => true, ...over }); return { fb, log }; };
const ship = (over = {}) => ({ kind: 'ship', mode: 'normal', fr: { kind: 'star' }, gear: false, ...over });

test('a craft\'s event becomes its banner; its toast is withheld and the sentence goes to the comms log; an alert keeps its toast', () => {
  const { fb, log } = mkFb(), c = ship({ msg: 'Gravity drive engaged', msgT: 1.5, event: { kind: 'gravity' } });
  const b = fb.craftEvent(c);
  assert.equal(b.title, 'GRAVITY CRUISE'); assert.equal(c.msgT, 0); assert.equal(c.event, null);
  assert.deepEqual(log, [['Ship', 'Gravity drive engaged']]);
  const e = ship({ msg: 'Emergency drop: pulled up out of the glide. Hull 97%', msgT: 5, event: { kind: 'glideBroken', hull: 0.97 } });
  fb.craftEvent(e); assert.equal(e.msgT, 5); assert.equal(log.length, 2);
  assert.equal(fb.craftEvent(ship()), null);
});

test('the landed banner says to deploy the Beetle when one can go out; lift off with one out adds BEETLE PARKED', () => {
  const { fb } = mkFb();
  assert.match(fb.craftEvent(ship({ event: { kind: 'landed', body: 'Earth' } }), { deployable: true }).sub, /DEPLOY THE BEETLE SHIFT\+B/);
  assert.equal(fb.craftEvent(ship({ event: { kind: 'landed', body: 'Earth' } }), { deployable: false }).sub, 'EARTH');
  const q = fb.queue; q.clear();
  fb.craftEvent(ship({ event: { kind: 'liftoff' } }), { ceilMin: 11, parked: { body: 'Earth', system: 'Sol' } });
  assert.deepEqual([q.cur.b.id, ...q.queue.map((b) => b.id)], ['liftoff', 'beetleParked']);
});

test('the pilot\'s own events: a banner, the toast hushed, the sentence in the log', () => {
  const { fb, log } = mkFb(); let hushed = 0;
  fb.push({ kind: 'beetleDeployed', kit: 'Cargo pallet', said: 'The lift sets the Beetle down' }, () => hushed++);
  assert.equal(hushed, 1); assert.deepEqual(log, [['Ship', 'The lift sets the Beetle down']]);
  assert.equal(fb.queue.cur.b.title, 'BEETLE DEPLOYED');
});

const opts = (c, over = {}) => ({ craft: c, craftWorld: [0, 0, 0], prompts: [], gauge: { alt: 5, min: 11, shown: 5, body: {} }, horizon: { up: [0, 0, 1], body: { axis: [0, 0, 1] } }, nose: { f: [1, 0, 0] }, ...over });

test('decorate: the chip, no flash on load, a flash when the word changes, the banner view', () => {
  const { fb } = mkFb(), c = ship();
  let o = fb.decorate(opts(c), c, { t: 0 });
  assert.equal(o.chip.word, 'FLIGHT'); assert.ok(o.chipT > 5); assert.equal(o.nearWorld, true);
  c.mode = 'landed'; o = fb.decorate(opts(c), c, { t: 0.05 });
  assert.equal(o.chip.word, 'LANDED'); assert.equal(o.chipT, 0);
  o = fb.decorate(opts(c), c, { t: 0.2 }); assert.ok(o.chipT > 0 && o.chipT <= 0.1);
  fb.push({ kind: 'gearDown' }); o = fb.decorate(opts(c), c, { t: 0.25 });
  assert.equal(o.banner.b.title, 'GEAR DOWN');
});

test('decorate: the idle hint only when HINTS is on, and only after the quiet time; input restarts the wait', () => {
  for (const on of [true, false]) {
    const { fb } = mkFb({ hints: () => on }), c = ship({ mode: 'landed' });
    let o; for (let t = 0; t <= 9; t += 0.1) o = fb.decorate(opts(c, { gauge: null, horizon: null }), c, { t, hasTarget: false });
    if (on) { assert.ok(o.idle); assert.equal(o.idle.text, 'NEXT: LIFT OFF SHIFT+L'); } else assert.equal(o.idle, null);
  }
  const { fb } = mkFb(), c = ship({ mode: 'landed' }); let o;
  for (let t = 0; t <= 9; t += 0.1) { if (Math.abs(t - 5) < 0.05) fb.poke(); o = fb.decorate(opts(c, { gauge: null, horizon: null }), c, { t }); }
  assert.equal(o.idle, null);
});

test('decorate: a banner up keeps the idle hint away', () => {
  const { fb } = mkFb(), c = ship({ mode: 'landed' });
  fb.push({ kind: 'landed', body: 'Earth' });
  let o; for (let t = 0; t < 1.5; t += 0.1) o = fb.decorate(opts(c, { gauge: null, horizon: null }), c, { t });
  assert.ok(o.banner); assert.equal(o.idle, null);
});

test('the cue under the compass: shown near a world in the approach with a mark; not without a mark, not landed', () => {
  const { fb } = mkFb(), sc = mkScene(), earth = sc.byId.earth, c = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, c, 'earth', atLatLon(earth, 10 * D, 20 * D), [0, 0, 1]); c.mode = 'normal'; c.p = v3.mul(v3.norm(c.p), v3.len(c.p) + 8);
  const cw = v3.add(earth.c, v3.mul(v3.norm(c.p), v3.len(c.p)));
  const o0 = opts(c, { craftWorld: cw, horizon: { up: v3.norm(c.p), body: { axis: [0, 0, 1], ...earth } }, wp: { d: 6.2, bearing: 42, name: 'LANDING' } });
  const o = fb.decorate(o0, c, { t: 0, scene: sc });
  assert.ok(o.glideCue && /^MARK 042° · 6\.2 KM/.test(o.glideCue.text), o.glideCue && o.glideCue.text);
  assert.equal(fb.decorate(opts(c, { craftWorld: cw, horizon: o0.horizon }), c, { t: 0.1, scene: sc }).glideCue, null);
  assert.equal(fb.decorate({ ...o0 }, { ...c, mode: 'landed' }, { t: 0.2, scene: sc }).glideCue, null);
});

function rec() {
  const boxes = [], dots = []; let fill = '';
  return { boxes, dots, set fillStyle(v) { fill = v; }, get fillStyle() { return fill; }, fillRect(x, y, w, h) { if (/^rgba\(0,0,0/.test(fill) && w >= 3 && h >= 3) boxes.push({ x, y, w, h }); else if (!/^rgba\(0,0,0/.test(fill)) dots.push({ x, y, w, h, c: fill }); } };
}
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const bounds = (r) => { const x0 = Math.min(...r.boxes.map((b) => b.x)), y0 = Math.min(...r.boxes.map((b) => b.y)), x1 = Math.max(...r.boxes.map((b) => b.x + b.w)), y1 = Math.max(...r.boxes.map((b) => b.y + b.h)); return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; };

test('the banner sits at y 58..77, centered, at most 184 px wide, clear of the compass, coordinates, glide readout, cue and the reticle, at every layer size', () => {
  const worst = { b: { id: 'x', title: 'T'.repeat(40), sub: 'S'.repeat(44), cls: 'ok' }, k: 1, alpha: 1, text: true };
  for (const [W, H] of [[320, 180], [384, 216], [427, 240], [640, 360]]) {
    const r = rec(); drawBanner(r, worst, W);
    const b = bounds(r);
    assert.ok(b.w <= BANNER_MAX_W, `${W}: ${b.w}`); assert.ok(Math.abs(b.x + b.w / 2 - W / 2) <= 1);
    assert.equal(b.y, BANNER_Y); assert.ok(b.y + b.h <= 78);
    const compass = { x: W / 2 - 62, y: 3, w: 124, h: 22 }, coords = { x: W / 2 - 60, y: 26, w: 120, h: 10 }, glide = { x: W / 2 - 90, y: 36, w: 180, h: 9 }, cue = { x: W / 2 - 90, y: 46, w: 180, h: 9 };
    const reticle = { x: W / 2 - 10, y: H / 2 - 10, w: 20, h: 20 };
    for (const [n, q] of Object.entries({ compass, coords, glide, cue, reticle })) assert.ok(!hit(b, q), `${W}x${H}: clear of the ${n}`);
  }
  assert.equal(BANNER_SUB_Y, BANNER_Y + 11);
});

test('the cue sits under the glide readout, and clear of the banner', () => {
  assert.equal(cueY({ coords: {}, glide: {} }), 46); assert.equal(cueY({ glide: {} }), 36); assert.equal(cueY({ coords: {} }), 36); assert.equal(cueY({}), 26);
  const r = rec(); drawGlideCue(r, { text: 'MARK 042° · 12.3 KM · STEER > 15°', parts: [{ s: 'MARK 042° · 12.3 KM', cls: 'plain' }, { s: ' · STEER > 15°', cls: 'warn' }] }, 46, 320);
  const b = bounds(r); assert.ok(b.y + b.h <= BANNER_Y); assert.equal(b.y, 46);
});

test('the chip box: 17 high, and with a 22-glyph where-line its right edge clears the compass tape (x 98)', () => {
  const r = rec(), c = ship({ mode: 'gravity' });
  drawModeBox(r, c, { chip: { word: 'GRAVITY CRUISE', count: '', cls: 'gravity', line: 'GRAVITY CRUISE' } }, 'X'.repeat(22), 0);
  const b = bounds(r); assert.equal(b.h, 17); assert.ok(b.x + b.w <= 97, `right edge ${b.x + b.w}`);
  const r2 = rec(); drawModeBox(r2, ship({ jcharge: 1 }), { chip: { word: 'JUMP CHARGE', count: '5.9', cls: 'warn', line: 'JUMP CHARGE 5.9' } }, 'SOL', 0);
  assert.ok(bounds(r2).x + bounds(r2).w < 98);
});

test('the chip flashes inverted twice in 0.375 s, then steady', () => {
  const chip = { word: 'LANDED', count: '', cls: 'ok', line: 'LANDED' }, c = ship({ mode: 'landed' });
  const plate = (chipT) => { const r = rec(); drawModeBox(r, c, { chip, chipT }, 'EARTH', 0); return r.dots.some((d) => d.w === textWidth('LANDED') + 3 && d.h === 7); };
  assert.equal(plate(0.05), true); assert.equal(plate(0.15), false); assert.equal(plate(0.3), true); assert.equal(plate(0.4), false); assert.equal(plate(5), false); assert.equal(plate(undefined), false);
});

test('the prompt box keeps to its budget (144 px at 320 wide): a parenthetical goes first, then words', () => {
  assert.equal(promptBudget(320), 144);
  const long = 'RS+D-UP LAUNCH (THE COMPUTER FLIES YOU OUT)';
  assert.ok(textWidth(long) > 144);
  const f = fitPrompt(long, 144 - 6); assert.equal(f, 'RS+D-UP LAUNCH');
  const g = fitPrompt('Y DOCKING COMPUTER: TAKE ME IN WITH MORE WORDS THAN ROOM', 100); assert.ok(textWidth(g) <= 100 && g.startsWith('Y DOCKING'), g);
  assert.equal(fitPrompt('B REQUEST DOCKING', 140), 'B REQUEST DOCKING');
  const pf = fitPrompt('\uE000+\uE001 DEPLOY THE BEETLE AND SOME MORE WORDS', 144 - 6); assert.ok(textWidth(pf) + 6 <= 144);
});

test('the ground check: its word in the middle slot only near the ground; the scope draws inside its ellipse', () => {
  const gs = { rank: 2, cls: 'alert', word: 'STEEP 18° MAX 14°', agl: 30, state: 'steep', slope: 0.31, max: 0.24, downhill: [0, 1], feet: [{ x: 5.5, y: 3.1 }, { x: 5.5, y: -3.1 }, { x: -5.5, y: -3.1 }, { x: -5.5, y: 3.1 }], ahead: true };
  const near = rec(); drawGroundWord(near, gs, 0, 112, 320); assert.ok(near.boxes.length === 1 && bounds(near).y === 112);
  const far = rec(); drawGroundWord(far, { ...gs, agl: 200 }, 0, 112, 320); assert.equal(far.boxes.length, 0);
  const none = rec(); drawGroundWord(none, { ...gs, rank: 0, word: 'NO HAZARD SEEN' }, 0, 112, 320); assert.equal(none.boxes.length, 0);
  const r = rec(); groundScope(r, gs, 160, 160, 36, 12, 0);
  assert.ok(r.dots.length > 20);
});

test('the idle hint takes the banner\'s sub row and wipes in', () => {
  const r = rec(); drawIdle(r, { text: 'NEXT: LIFT OFF SHIFT+L', age: 0.01 }, 320); const w1 = bounds(r).w;
  const r2 = rec(); drawIdle(r2, { text: 'NEXT: LIFT OFF SHIFT+L', age: 0.5 }, 320); const b2 = bounds(r2);
  assert.ok(w1 < b2.w); assert.equal(b2.y, BANNER_SUB_Y); assert.equal(b2.h, 8);
});

test('the Beetle binding: SHIFT+B on the keyboard and RS+A on the pad; SHIFT+L prints as the arrow glyph and L in prompts, and the Controls screen keeps the words', () => {
  assert.deepEqual(KEY_DEFAULTS['ship.rover'], ['shift+b']);
  const a = ACTIONS.find((x) => x.id === 'ship.rover'); assert.ok(a); assert.ok(a.def && a.def.mods.length === 1, 'a two-button chord');
  const others = ACTIONS.filter((x) => x.id !== 'ship.rover' && x.place === 'ship' && x.def && x.def.b === a.def.b && x.def.mods.join() === a.def.mods.join());
  assert.equal(others.length, 0, 'no other ship function has that chord');
  assert.ok(WIDE_GLYPHS['\uE030'] && WIDE_GLYPHS['\uE030'].rows.length === 5);
  assert.equal(textWidth('\uE030L'), 9, 'the glyph, its gap and an L');
  assert.equal(promptOf('ship.launch', 'SHIFT+L'), '\uE030L'); assert.equal(promptOf('ship.rover', 'SHIFT+B'), '\uE030B');
  assert.equal(keyLabel('shift+l'), 'SHIFT+L');
  assert.equal(promptOf('ship.gear', 'L'), 'L');
});

test('HINTS is a row on the GAME screen, on by default', () => {
  assert.ok(OPTION_ROWS.some((r) => r.id === 'hints' && r.label === 'HINTS'));
  assert.equal(controls.hints, true);
});

test('a parked Beetle is a mark on its world, so it joins the target cycle (the nav list takes every waypoint of the system); it goes when driven', () => {
  const sc = mkScene(), luna = sc.byId.luna;
  const rover = makeCraft('rover', [0, 0, 0]); placeOnGround(sc, rover, 'luna', atLatLon(luna, 10 * D, 20 * D), [0, 0, 1]);
  const session = { scene: sc, systemId: 'real:sol', rover, marks: newMarks() };
  const m = syncParkedMark(session, false); assert.ok(m && m.name === PARKED_MARK);
  const here = marksOn(session.marks, 'real:sol'); assert.equal(here.length, 1); assert.equal(here[0].body, 'luna');
  assert.equal(syncParkedMark(session, true), null); assert.equal(marksOn(session.marks, 'real:sol').length, 0);
});

test('the Beetle\'s cab: the chip is the status tile\'s first line and the banner the comms tile\'s last', () => {
  const rover = { kind: 'rover', mode: 'normal', fr: { kind: 'star' }, p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], v: [0, 0, 0], speedRover: 0 };
  const g = { fr: { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] }, eye: [0, 0, 1], up: null, axis: null, speed: 0, t: 0 };
  const o = { craft: rover, chip: { word: 'BEETLE', count: '', cls: 'ok', line: 'BEETLE' }, banner: { b: { title: 'BEETLE DEPLOYED', sub: 'CARGO PALLET' }, text: true }, prompts: [], comms: [], marks: [], blips: [] };
  const d = glassData(o, g);
  assert.equal(d.status[0].s, 'BEETLE'); assert.equal(d.comms[d.comms.length - 1].s, 'BEETLE DEPLOYED: CARGO PALLET');
});

test('craft.js sets an event at each transition (and its sentence is still said)', () => {
  const sc = mkScene(), earth = sc.byId.earth, c = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, c, 'earth', atLatLon(earth, 10 * D, 20 * D), [0, 0, 1]);
  c.mode = 'normal'; c.p = v3.mul(v3.norm(c.p), v3.len(c.p) + 1); c.gear = false;
  const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
  flyStep(sc, c, { ...I, gear: true }, 0.05);
  assert.equal(c.gear, true); assert.equal(c.event.kind, 'gearDown'); assert.equal(c.msg, 'Landing gear down');
  c.event = null; flyStep(sc, c, { ...I, gear: true }, 0.05); assert.equal(c.event.kind, 'gearUp');
});

test('each feedback has its own queue', () => {
  const a = mkFb().fb, b = mkFb().fb; a.push({ kind: 'gearDown' }); assert.equal(b.queue.showing, false); assert.ok(a.queue instanceof BannerQueue);
});
