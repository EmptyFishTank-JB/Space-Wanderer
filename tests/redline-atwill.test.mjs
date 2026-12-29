// The Redline Burn lit at will (2026-12-29, the owner; docs/redline/README.md, docs/DECISIONS.md): anywhere in a gas giant's air,
// refused out of it; out of the danger zone a fast climb the pilot cuts (no autopilot cut), faster than the boost from the water
// deck to over the cloud tops, calm air not punishing; the boost held off while it burns; the burn and the vent named apart on
// the bindings, the wheel, the help and the prompts (saved custom bindings kept: the ids are the same); the HUD's labeled panel
// (HEAT, time to damage, CLIMB, the ESCAPE verdict, the cooldown; OPTIONAL out of danger); the one-time explainer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, v3, atLatLon } from '../src/flight/world3d.js';
import { makeCraft, ortho, flyStep, onCraftSay } from '../src/flight/craft.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { RL, redlineView, timeToDamage, verdictOf, veerLimits, burnSpec } from '../src/flight/redline.js';
import { drawRedline, panelRows, PANEL } from '../src/flight/redline-hud.js';
import { redlineOps, redlinePrompts, explainerText } from '../src/ui/pilot/redline.js';
import { ACTIONS, KEY_DEFAULTS, shortLabel, helpFor, loadControls, saveControls, setBinding, controls } from '../src/ui/controls.js';
import { BTN } from '../src/ui/gamepad.js';
import { UW, UH } from '../src/render/ui.js';

const at = mavisAt(MW1_SEED, data.space);
const scene = () => { const sc = systemScene(MW1_SEED, at.systemId, data.space, 1e6); sc.t = 0; sc.mt = 1000; return sc; };
const IDLE = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
/** A survey ship `alt` km over Mavis 1102's 1-bar level (negative: under it), nose up, throttle full, in the quiet air at (-0.4, 2.0). */
function shipAt(sc, alt, type = 'survey', lat = -0.4, lon = 2.0) {
  const b = sc.byId[at.bodyId], c = makeCraft('ship', [0, 0, 0]);
  Object.assign(c, { type, spec: SHIP_TYPES[type].spec, ratedBar: SHIP_TYPES[type].ratedBar, hull: 1, fuel: 1, heat: 0.2, gear: false });
  const n = atLatLon(b, lat, lon), o = ortho(n, v3.norm(v3.cross([0, 0, 1], n)));
  Object.assign(c, { fr: { kind: 'spin', id: b.id }, p: v3.mul(n, b.R + alt), f: o.f, r: o.r, u: o.u, v: [0, 0, 0], mode: 'normal', throttle: 1 });
  return { c, b };
}
const altOf = (c, b) => v3.len(c.p) - b.R;
/** The stick that keeps the nose straight up (the burn's autopilot does it while it burns). */
const noseUp = (c) => { const n = v3.norm(c.p), k = (a) => Math.max(-1, Math.min(1, 2 * a)); return { ...IDLE, pitch: k(Math.atan2(v3.dot(n, c.u), v3.dot(n, c.f))), yaw: k(Math.atan2(v3.dot(n, c.r), v3.dot(n, c.f))) }; };
/** Fly secs at 30 steps a second, each step's input from inputOf(c); returns the lines said. */
function fly(sc, c, secs, inputOf = () => IDLE) {
  const said = [];
  onCraftSay((x, m) => { if (x === c && said[said.length - 1] !== m) said.push(m); });
  try { for (let i = 0; i < Math.round(secs * 30); i++) { sc.t += 1 / 30; flyStep(sc, c, inputOf(c), 1 / 30); if ((c.hull ?? 1) <= 0) break; } } finally { onCraftSay(null); }
  return said;
}
/** The climb (m/s, mean) over secs from alt, after 3 s coming up to speed: 'boost' (the boost each time it's ready) or 'burn' (the burn lit, the boost when it isn't burning). */
function climbRate(mode, alt, secs = 20) {
  const sc = scene(), { c, b } = shipAt(sc, alt);
  fly(sc, c, 3, noseUp);
  const a0 = altOf(c, b);
  if (mode === 'burn') c.rlAsk = 'toggle';
  fly(sc, c, secs, (x) => ({ ...noseUp(x), boost: true }));
  return ((altOf(c, b) - a0) * 1000) / secs;
}

test('lit at will anywhere in a giant\'s air: 30 km under the 1-bar level (where the drive holds) it lights, as a climb, not a rescue, and the autopilot doesn\'t cut it for being safe', () => {
  const sc = scene(), { c, b } = shipAt(sc, -30);
  fly(sc, c, 0.5, noseUp);
  assert.ok(c.redline && c.redline.ctx && !c.redline.ctx.zone && c.redline.ctx.safe, 'out of the danger zone, the drive holding');
  c.rlAsk = 'toggle';
  const said = fly(sc, c, 6);
  assert.ok(c.redline.on, said.join(' | '));
  assert.equal(c.redline.rescue, false);
  assert.ok(said.some((s) => /REDLINE BURN: full climb/.test(s)), said.join(' | '));
  assert.ok(!said.some((s) => /Clear of the depths/.test(s)), 'no autopilot cut for being safe');
  assert.ok(c.redline.t > RL.CLEAR_S * 2);
  assert.ok(altOf(c, b) > -28.5, `climbed to ${altOf(c, b).toFixed(1)} km`);
  // the HUD: the calm OPTIONAL state, the verdict CLEAR, the climb, the time to damage counting down
  const v = redlineView(c, sc.t);
  assert.ok(v.on && v.optional && !v.rescue);
  assert.equal(v.verdict, 'CLEAR');
  assert.ok(v.climb > 300, `climb ${v.climb.toFixed(0)} m/s`);
  assert.ok(v.ttd > 0 && v.ttd < burnSpec(c).holdS);
  // cut by the pilot: the cooldown, as ever
  c.rlAsk = 'toggle';
  const s2 = fly(sc, c, 0.2);
  assert.ok(!c.redline.on && c.redline.cool > 0 && s2.some((s) => /Redline burn cut/.test(s)));
});

test('the gate: out of a giant\'s air it is refused with a one-line reason', () => {
  const sc = scene(), { c } = shipAt(sc, 500); // (500 km over the 1-bar level: past where the giant's air model reaches)
  fly(sc, c, 0.2);
  c.rlAsk = 'toggle';
  const said = fly(sc, c, 0.3);
  assert.ok(said.some((s) => /No redline burn here: only inside a gas giant's air/.test(s)), said.join(' | '));
  assert.ok(!(c.redline && c.redline.on));
  // the skiff never has it
  const sk = makeCraft('skiff', [0, 0, 0]);
  assert.equal(burnSpec(sk), null);
});

test('faster than the boost at every sampled depth, from the water deck (-64 km) to over the cloud tops (+20 km), over 20 s', () => {
  for (const alt of [-64, -50, -33, -5, 3, 20]) {
    const boost = climbRate('boost', alt), burn = climbRate('burn', alt);
    assert.ok(burn > boost, `${alt} km: the burn ${burn.toFixed(0)} m/s, the boost ${boost.toFixed(0)} m/s`);
    // (out of the danger zone, much faster: the water deck is its edge, where a burn lit is the rescue the autopilot cuts once clear)
    if (alt > -60) assert.ok(burn > 1.3 * boost, `${alt} km: ${(burn / boost).toFixed(2)}x`);
  }
});

test('the climb from 30 km under the 1-bar level to 55 km over it: the burn (cut at the parts\' warning heat, lit again once cool) well ahead of the boost alone, no part marked', () => {
  const run = (mode) => {
    const sc = scene(), { c, b } = shipAt(sc, -30);
    let t = 0;
    onCraftSay(() => {});
    try {
      while (altOf(c, b) < 55 && t < 600) {
        const r = c.redline;
        if (mode === 'burn' && t > 0.2) {
          if (!(r && r.on) && !(r && r.cool > 0) && (c.heat || 0) < 0.5) c.rlAsk = 'toggle';
          else if (r && r.on && c.heat > RL.HEAT_WARN) c.rlAsk = 'toggle';
        }
        sc.t += 1 / 30; t += 1 / 30;
        flyStep(sc, c, { ...noseUp(c), boost: true }, 1 / 30);
      }
    } finally { onCraftSay(null); }
    return { t, c };
  };
  const boost = run('boost'), burn = run('burn');
  assert.ok(boost.t < 600 && burn.t < 600);
  assert.ok(burn.t < boost.t * 0.85, `the burn ${burn.t.toFixed(0)} s, the boost ${boost.t.toFixed(0)} s`);
  assert.ok(Object.values(burn.c.redline.parts).every((h) => h === 1), 'no part marked');
  assert.ok(burn.c.fuel < boost.c.fuel, 'and it cost fuel');
});

test('calm air isn\'t punishing: hands off, an at-will burn holds the vector; the veer allows more off it in calm air than in rough, and guidance failed is as rough as it gets', () => {
  const sc = scene(), { c } = shipAt(sc, 20); // (quiet air over the tops)
  fly(sc, c, 1, noseUp);
  c.rlAsk = 'toggle';
  const said = fly(sc, c, 20);
  assert.ok(c.redline.on && !said.some((s) => /TUMBLING/.test(s)), said.join(' | '));
  const calm = veerLimits(c, { gfail: 0 }, { turb: 0.2 }), rough = veerLimits(c, { gfail: 0 }, { turb: 0.8 }), failed = veerLimits(c, { gfail: 3 }, { turb: 0.2 });
  assert.ok(calm.limit > rough.limit && calm.hold > rough.hold);
  assert.equal(rough.limit, RL.VEER_LIMIT); assert.equal(failed.limit, RL.VEER_LIMIT); assert.equal(failed.hold, RL.VEER_HOLD);
});

test('the boost is held off while the burn runs (the drive is already past its limit)', () => {
  const sc = scene(), { c } = shipAt(sc, -10);
  fly(sc, c, 0.5, noseUp);
  c.rlAsk = 'toggle'; fly(sc, c, 0.2);
  const n = c.boosts || 0;
  fly(sc, c, 3, (x) => ({ ...IDLE, boost: true }));
  assert.ok(c.redline.on);
  assert.equal(c.boosts || 0, n);
});

test('the bindings: the burn and the vent named apart (the wheel cut both to REDLINE BURN before), the same ids and combos, saved custom bindings kept, both in the help', () => {
  const a = Object.fromEntries(ACTIONS.map((x) => [x.id, x]));
  assert.match(a['ship.redline'].label, /^REDLINE BURN: light or cut/);
  assert.match(a['ship.redlineAbort'].label, /^REDLINE VENT: dump the heat \(cuts the burn/);
  assert.equal(shortLabel('ship.redline'), 'REDLINE BURN');
  assert.equal(shortLabel('ship.redlineAbort'), 'REDLINE VENT');
  assert.deepEqual(a['ship.redline'].def, { mods: [BTN.B], b: BTN.Y });
  assert.deepEqual(a['ship.redlineAbort'].def, { mods: [BTN.B], b: BTN.X });
  assert.deepEqual(KEY_DEFAULTS['ship.redline'], ['r']); assert.deepEqual(KEY_DEFAULTS['ship.redlineAbort'], ['shift+r']);
  // a custom binding saved under the ids comes back
  const mem = new Map(), store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  loadControls(store);
  setBinding('ship.redline', { mods: [BTN.B], b: BTN.RB }); saveControls();
  loadControls(store);
  assert.deepEqual(controls.bind['ship.redline'], { mods: [BTN.B], b: BTN.RB });
  assert.deepEqual(controls.bind['ship.redlineAbort'], { mods: [BTN.B], b: BTN.X });
  loadControls({ getItem: () => null, setItem() {} });
  const help = helpFor('ship').join(' ');
  assert.ok(/R REDLINE BURN/.test(help) && /SHIFT\+R REDLINE VENT: DUMP HEAT/.test(help), help);
  // the prompts name the full combo and what each does, apart
  const K = (key, id) => ({ 'ship.redline': 'B+Y', 'ship.redlineAbort': 'B+X' }[id]);
  assert.deepEqual(redlinePrompts({ on: true }, 'normal', K), ['B+Y CUT THE REDLINE BURN', 'B+X REDLINE VENT: DUMP HEAT']);
  assert.deepEqual(redlinePrompts({ zone: true, cool: 0, vent: 0 }, 'normal', K), ['B+Y LIGHT THE REDLINE BURN: CLIMB OUT']);
  assert.deepEqual(redlinePrompts({ on: true }, 'gravity', K), []);
});

test('the one-time explainer: said the first time the burn lights, stored in the career, not again', () => {
  const said = [], saves = [], ship = { kind: 'ship', hull: 1, redline: { events: ['ignite'], on: true, t: 0, dist: [0, 0], parts: { t1: 1, t2: 1, plant: 1, coils: 1 } } };
  const pl = { sound: { play() {} }, session: { ship, t: 0 }, flying: 'ship', say: (s) => said.push(s), profile: {}, save: () => saves.push(1) };
  const R = redlineOps(pl);
  R.redlineTick(1 / 30);
  assert.equal(said.length, 1);
  assert.match(said[0], /^REDLINE BURN: the main drive pushed past its limit/);
  assert.match(said[0], /cuts it; .* vents the heat/);
  assert.equal(pl.profile.redlineTold, true); assert.equal(saves.length, 1);
  ship.redline.events.push('ignite');
  R.redlineTick(1 / 30);
  assert.equal(said.length, 1, 'not again');
  assert.match(explainerText((k, id) => (id === 'ship.redline' ? 'B+Y' : 'B+X')), /B\+Y cuts it; B\+X vents the heat/);
});

test('the panel: labeled rows (HEAT with its damage line, time to damage, CLIMB, the ESCAPE verdict in words, the burn or cooldown), calm OPTIONAL out of danger, inside the 320 x 180 HUD left of the right-hand column', () => {
  assert.equal(UW, 320); assert.equal(UH, 180);
  const base = { on: true, t: 6, holdS: 22, heat: 0.5, cool: 0, vent: 0, ttd: 12.2, climb: 612.4, tumble: 0, margin: null };
  const opt = panelRows({ ...base, optional: true, verdict: 'CLEAR' });
  assert.deepEqual(opt.map((r) => r[0]), ['REDLINE', 'HEAT', 'DAMAGE IN', 'CLIMB', 'ESCAPE', 'BURN']);
  assert.equal(opt[0][1], 'OPTIONAL'); assert.equal(opt[2][1], '13 S'); assert.equal(opt[3][1], '+612 M/S'); assert.equal(opt[4][1], 'CLEAR'); assert.equal(opt[5][1], '6 S');
  const red = panelRows({ ...base, optional: false, verdict: verdictOf({ ok: false, level: 'red' }), margin: { level: 'red' }, ttd: 0 });
  assert.equal(red[0][1], 'RESCUE'); assert.equal(red[2][1], 'NOW');
  assert.ok(red.some((r) => r[1] === 'WON\'T MAKE IT'));
  assert.equal(verdictOf({ ok: true, level: 'amber' }), 'COSTLY'); assert.equal(verdictOf(null, true), 'CLEAR'); assert.equal(verdictOf(null), null);
  const cool = panelRows({ ...base, on: false, cool: 14.2, optional: true, verdict: 'CLEAR' });
  assert.deepEqual(cool[cool.length - 1].slice(0, 2), ['COOLDOWN', '15 S']);
  // the panel inside the HUD, clear of the right-hand column (from W - 58) and the top lines
  assert.ok(PANEL.x >= UW / 2 + 30 && PANEL.x + PANEL.w + 2 <= UW - 60 && PANEL.y >= 40 && PANEL.y + 7 * PANEL.row + 3 < UH - 60);
  // drawn: something; an idle (prompt-only) view: nothing
  const rects = [], ctx = { fillStyle: '', strokeStyle: '', globalAlpha: 1, fillRect(x, y, w, h) { rects.push([x, y, w, h]); }, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {}, ellipse() {}, drawImage() {}, createLinearGradient: () => ({ addColorStop() {} }) };
  drawRedline(ctx, { t: 1, redline: { idle: true, prompts: [] } });
  assert.equal(rects.length, 0);
  drawRedline(ctx, { t: 1, redline: { ...base, optional: true, verdict: 'CLEAR', warnings: [], push: [0, 0], prompts: [] } });
  assert.ok(rects.length > 20);
  assert.ok(rects.every(([x, y]) => x >= 0 && x < UW && y >= 0 && y < UH));
  // time to damage: a fresh ship lit now, under its duration; at the damage line, none left
  const c = makeCraft('ship', [0, 0, 0]); c.type = 'survey'; c.heat = 0.2;
  assert.ok(timeToDamage(c) > 15 && timeToDamage(c) < burnSpec(c).holdS);
  c.heat = 0.95; assert.equal(timeToDamage(c), 0);
});
