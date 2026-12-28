// The Redline Burn's controls, HUD, sounds and air (src/ui/controls.js, src/flight/redline-hud.js, src/ui/pilot/redline.js,
// src/flight/redline-air.js; docs/redline/): its bindings fit the Elite-style pad and the keyboard without clashing, the
// HUD draws its cues in the HUD's colors, the pilot module hands the keys on and turns events into sounds, and the air's
// roughness comes from one adapter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, KEY_DEFAULTS, inConflict, conflicts, keyActions } from '../src/ui/controls.js';
import { BTN } from '../src/ui/gamepad.js';
import { CMD_OF } from '../src/ui/pilot/consts.js';
import { drawRedline, marginText } from '../src/flight/redline-hud.js';
import { roughAir, deepConvection, SOURCE } from '../src/flight/redline-air.js';
import { redlineOps } from '../src/ui/pilot/redline.js';
import { EFFECTS } from '../src/ui/haptics.js';
import { readFileSync } from 'node:fs';

test('the pad: B (the boost) held with Y (the drive) lights the burn, B with X vents it; the keyboard R and SHIFT+R; none clashes with another ship function', () => {
  const a = Object.fromEntries(ACTIONS.map((x) => [x.id, x]));
  assert.deepEqual(a['ship.redline'].def, { mods: [BTN.B], b: BTN.Y });
  assert.deepEqual(a['ship.redlineAbort'].def, { mods: [BTN.B], b: BTN.X });
  assert.deepEqual(KEY_DEFAULTS['ship.redline'], ['r']);
  assert.deepEqual(KEY_DEFAULTS['ship.redlineAbort'], ['shift+r']);
  for (const id of ['ship.redline', 'ship.redlineAbort']) for (const slot of [0, 2]) assert.ok(!inConflict(id, slot), `${id} slot ${slot}: ${conflicts(id, slot, slot === 0 ? a[id].def : KEY_DEFAULTS[id][0])}`);
  assert.deepEqual(keyActions('ship', 'r'), ['ship.redline']);
  assert.deepEqual(keyActions('ship', 'shift+r'), ['ship.redlineAbort']);
  assert.equal(CMD_OF['ship.redline'], 'redline');
  assert.equal(CMD_OF['ship.redlineAbort'], 'redlineAbort');
  // (the boost's Tab is read held, so the burn is not on SHIFT+TAB, which would boost too)
  assert.ok(!KEY_DEFAULTS['ship.redline'].some((k) => /tab/i.test(k)));
});

function recorder() {
  const rects = [];
  let fill = '';
  const ctx = {
    set fillStyle(v) { fill = v; }, get fillStyle() { return fill; },
    strokeStyle: '', lineWidth: 1, globalCompositeOperation: 'source-over', globalAlpha: 1,
    fillRect(x, y, w, h) { rects.push({ x, y, w, h, c: fill }); },
    createLinearGradient: () => ({ addColorStop() {} }),
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, ellipse() {}, arc() {}, fill() {}, stroke() {}, drawImage() {},
  };
  return { ctx, rects };
}
const cam = { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
const view = (o = {}) => ({ on: true, t: 10, holdS: 22, heat: 0.95, cool: 0, vent: 0, zone: true, safe: false, margin: { ok: true, level: 'amber', t: 14, hull: 0.8, damaged: true }, dir: [1, 0, 0.05], th: 0.1, tumble: 0, gfail: 0, stress: 0, sinking: 0, push: [0, 0.5], warnings: [['THRUSTER 2 OVERHEATING', 'red']], prompts: [], ...o });

test('the HUD: the margin\'s words, the cue, the gauge, the warnings and the glow, in the HUD\'s colors', () => {
  assert.match(marginText({ ok: true, level: 'green', t: 13.2 }), /ESCAPE GREEN · 14 S BURN/);
  assert.match(marginText({ ok: false, why: 'weak' }), /NO ESCAPE/);
  assert.match(marginText({ ok: false, why: 'coils' }), /DRIVE BURNS OUT/);
  const { ctx, rects } = recorder();
  drawRedline(ctx, { cam, t: 1, redline: view() });
  const cols = new Set(rects.map((r) => r.c));
  assert.ok(rects.length > 100, `${rects.length} rectangles`);
  for (const c of ['rgb(240,200,120)', 'rgb(255,110,90)']) assert.ok([...cols].some((x) => x.startsWith(c.replace(')', '')) || x.includes(c.slice(4, -1))), `${c} used`);
  assert.ok(rects.some((r) => /255,\s*60,\s*30/.test(r.c)), 'the red glow round the edge');
  // nothing to show: nothing drawn
  const z = recorder(); drawRedline(z.ctx, { cam, t: 1, redline: null }); assert.equal(z.rects.length, 0);
  // the vector behind: an arrow on the rim, not a ring
  const b = recorder(); drawRedline(b.ctx, { cam, t: 1, redline: view({ dir: [-1, 0, 0], on: false }) });
  assert.ok(b.rects.length > 0);
});

test('the pilot\'s module: the keys reach only the ship flown; its events become sounds and rumble', () => {
  const played = [], ship = { kind: 'ship', hull: 1, redline: { events: ['ignite', 'tumble'], on: true, t: 3, dist: [0, 0.4], parts: { t1: 1, t2: 1, plant: 1, coils: 1 } } };
  const pl = { sound: { play: (n) => played.push(n) }, session: { ship, skiff: { kind: 'skiff' }, t: 0 }, flying: 'ship', say: (s) => played.push(`say:${s}`) };
  const R = redlineOps(pl);
  R.redlineCmd('redline'); assert.equal(ship.rlAsk, 'toggle');
  R.redlineCmd('redlineAbort'); assert.equal(ship.rlAsk, 'abort');
  pl.flying = 'skiff'; R.redlineCmd('redline'); assert.ok(played.some((s) => /No redline burn/.test(s)));
  pl.flying = 'ship';
  R.redlineTick(1 / 30);
  assert.deepEqual(played.filter((s) => !s.startsWith('say:')), ['redlineOn', 'redlineAlarm']);
  assert.equal(ship.redline.events.length, 0);
  // a ship made whole in one go (the insurer's, a tow's): the burn's damage goes with it
  ship.redline.parts.t1 = 0.2; ship.redline.hullSeen = 0.1; ship.hull = 1;
  R.redlineTick(1 / 30);
  assert.equal(ship.redline.parts.t1, 1);
  for (const id of ['redline', 'redlinePushL', 'redlinePushR', 'tumble', 'redlineKick', 'redlineVent']) assert.ok(EFFECTS[id] && EFFECTS[id].desc, id);
});

test('the air\'s roughness comes from one adapter: atmosphere.js\'s turbulence, and a convection stand-in below 2 bar, stronger deeper and under a storm', () => {
  assert.equal(SOURCE, 'atmosphere');
  assert.equal(deepConvection(1.5, 1, [0, 0, 0], 0), 0);
  assert.ok(deepConvection(8, 0, [0, 0, 0], 0) > deepConvection(4, 0, [0, 0, 0], 0));
  assert.ok(deepConvection(8, 1, [0, 0, 0], 0) > deepConvection(8, 0, [0, 0, 0], 0));
  const body = { id: 'g1', kind: 'planet', type: 'gas_giant', R: 70000, g: 24, axis: [0, 0, 1], basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], seed: 3 };
  const r = roughAir(body, [70000 - 70, 0, 0], 0);
  assert.ok(r.turb >= r.layer && r.turb >= r.conv && r.bar > 2);
  assert.equal(roughAir(null, [0, 0, 0], 0), null);
  // nothing else in the burn reads atmosphere.js's turbulence (the switch to the wind work's turbulenceAt is one file)
  const src = readFileSync(new URL('../src/flight/redline.js', import.meta.url), 'utf8');
  assert.ok(!/turbulenceAt\(|\ba\.turb\b|airAt\(/.test(src) && /from '\.\/redline-air\.js'/.test(src));
});
