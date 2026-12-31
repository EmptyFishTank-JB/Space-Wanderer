// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The VISOR HUD style's own parts (src/flight/hudstyles/visor.js): its two settings, the oval compass (the whole oval as the compass sphere), the rim radar,
// the status pips, the gravity drive approach card and the altitude readout; and that every tile stays on the layer and clear of the others at every layer size,
// whatever the settings, with the status pips all lit, the help up, a target behind you, a pad's scope, a descent over a world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft } from '../src/flight/craft.js';
import * as UI from '../src/render/ui.js';
import { hudState } from '../src/flight/hudstate.js';
import { overlaps } from '../src/flight/hudtiles.js';
import { compassPoint, compassMark } from '../src/flight/hud.js';
import { drawHudAny } from '../src/flight/hudstyles/index.js';
import * as visor from '../src/flight/hudstyles/visor.js';
import { DROP_KM, SAFE_DROP_KMS } from '../src/flight/craft.js';
import { videoRows, VIDEO_ROWS } from '../src/flight/panels.js';

const sc = (() => { const s = fresh('hud-visor'); return systemScene(s.space.galaxySeed, s.space.systemId, data.space, 2e6); })();
let calls = 0;
const ctx = new Proxy({}, { get: (t, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'canvas' ? {} : (...a) => { if (k === 'fillRect' || k === 'drawImage') calls++; return a; }), set: () => true });
const SIZES = { '320x180': [960, 540, 3, 1], '480x270': [960, 540, 3, 0.667, 3], '640x360': [1280, 720, 2, 0.5, 2], '960x540': [960, 540, 3, 0.333, 3], '426x240': [1920, 1080, 6, 0.75, 2] }; // (the layer follows the render scale now: each size with its scale, and 426x240, the 2X default)
function layer(name) { const [w, h, s, k, rs = 1] = SIZES[name]; UI.setUiSize(k); UI.layoutUi(w, h, s, rs); return [UI.UW, UI.UH]; }
/** A frame's options: the target at `at` (km from you, in the nose's frame: right, up, ahead), the craft in the mode asked. */
function opts(kind = 'calm', over = {}, at = [20, 3, 0]) {
  const c = makeCraft('ship', v3.add(sc.station ? sc.station.c : [0, 0, 0], [5, 0, 0]), [1, 0, 0], [0, 0, 1]);
  c.fr = { kind: 'star' }; c.pips = [4, 2, 6]; c.v = [0.05, 0, 0]; c.throttle = 0.4; c.hardpoints = true; c.cap = 0.5;
  if (kind === 'cruise') { c.mode = 'gravity'; c.sc = 40; c.scLim = 80; }
  if (kind === 'combat') { c.shield = 0.3; c.hull = 0.5; c.heat = 0.9; }
  const cam = { p: c.p, f: c.f, r: c.r, u: c.u }, tp = v3.add(c.p, v3.add(v3.mul(c.f, at[0]), v3.add(v3.mul(c.r, at[1]), v3.mul(c.u, at[2]))));
  const o = {
    scene: sc, craft: c, cam, nose: c, t: 1, craftWorld: c.p, radarK: 1, marks: [], blips: [], prompts: ['B REQUEST DOCKING', 'Y DOCKING COMPUTER: ON'], kit: 'HS 2  CH 3',
    comms: [{ who: 'port', text: 'you are cleared inbound, pad four, mind the traffic', age: 2 }],
    target: { name: 'Korolev Port', kind: 'station', kindLabel: 'Drum station', p: tp }, hardpoints: 'DEPLOYED', fireGroup: 'A',
    route: { name: 'Kepler', left: 3 }, mission: { title: 'DELIVER MEDICAL', where: 'KOROLEV PORT', left: '40 MIN LEFT', col: [240, 200, 120] }, cargo: { used: 12, cap: 48 },
    modules: [{ n: 'PLANT', k: 1 }, { n: 'THRUST', k: 0.4 }, { n: 'WARP', k: 0.9 }, { n: 'SHLD', k: 0.3 }], help: ['W S THROTTLE', 'A D YAW'], toast: 'SHIELDS AT 30%',
    ...over,
  };
  if (kind === 'combat') o.blips = [{ p: v3.add(c.p, [-1, 0.5, 0]), kind: 'ship', hostile: true, f: [1, 0, 0] }, { p: v3.add(c.p, [3, 1, 0]), kind: 'ship', hostile: true, f: [-1, 0, 0] }];
  return o;
}
/** Everything that can be lit, lit. */
const FULL = { wanted: true, nightVision: true, silent: true, sink: true, ap: 'ON', chaff: true, cell: true, massLocked: true, warp: { cool: 12 }, mission: undefined };
const reset = () => { UI.setVisorCompass('oval'); UI.setVisorRadar('scope'); UI.setHudStyle('classic'); };

test('the settings: OVAL and SCOPE by default, each value in turn, others refused', () => {
  reset();
  assert.deepEqual(UI.VISOR_COMPASS, ['oval', 'ball', 'both']); assert.deepEqual(UI.VISOR_RADAR, ['scope', 'rim', 'both']);
  assert.equal(UI.visorCompass(), 'oval'); assert.equal(UI.visorRadar(), 'scope');
  assert.equal(UI.stepVisorCompass(1), 'ball'); assert.equal(UI.stepVisorCompass(1), 'both'); assert.equal(UI.stepVisorCompass(1), 'oval'); assert.equal(UI.stepVisorCompass(-1), 'both');
  assert.equal(UI.stepVisorRadar(1), 'rim'); assert.equal(UI.stepVisorRadar(-1), 'scope'); assert.equal(UI.stepVisorRadar(-1), 'both');
  assert.equal(UI.setVisorCompass('nonsense'), 'both', 'a value that is not there changes nothing');
  assert.equal(UI.setVisorRadar('nonsense'), 'both');
  for (const k of [...UI.VISOR_COMPASS, ...UI.VISOR_RADAR]) assert.ok(UI.VISOR_OPTION_NAMES[k]);
  reset();
});

test('the oval compass is the compass sphere: ahead in the middle, 90 degrees off at the rim, hollow behind and dead behind at the middle, the oval\'s axes scaling x and y', () => {
  layer('320x180');
  const g = visor.geometry(), at = (p) => visor.ovalCompass(hudState(opts('calm', {}, p)), g);
  const ahead = at([20, 0, 0]); assert.ok(ahead.front); assert.equal(ahead.x, g.cm); assert.equal(ahead.y, g.cy);
  const right = at([0, 0, 20]), up = at([0, 20, 0]), left = at([0, 0, -20]); // (compass frame: [ahead, right, up] in opts' own order: ahead, right, up)
  void right; void up; void left;
  const side = at([0.0001, 20, 0]), top = at([0.0001, 0, 20]);
  assert.ok(Math.abs(side.x - (g.cm + g.crx)) <= 1 && Math.abs(side.y - g.cy) <= 1, 'dead right is on the rim, level');
  assert.ok(Math.abs(top.y - (g.cy - g.cry)) <= 1 && Math.abs(top.x - g.cm) <= 1, 'dead above is on the rim, at the top');
  assert.ok(Math.abs(g.cry / g.crx - g.ry / g.rx) < 1e-9, 'the compass ring has the oval\'s own proportions');
  const behind = at([-20, 0, 0]); assert.ok(!behind.front, 'behind: hollow'); assert.equal(behind.x, g.cm); assert.equal(behind.y, g.cy, 'dead behind: at the middle');
  const bl = at([-20, 12, 0]); assert.ok(!bl.front && bl.x > g.cm, 'behind and to the right: hollow, to the right of the middle');
  // the same rule as hud.js's compass ball
  const o = opts('calm', {}, [5, 7, 3]), S = hudState(o), p = compassPoint(S.target.dir, o.nose), m = visor.ovalCompass(S, g);
  assert.equal(m.x, Math.round(g.cm + p.x * g.crx)); assert.equal(m.y, Math.round(g.cy - p.y * g.cry));
  assert.deepEqual(compassMark(ctx, 0, 0, 5, S.target.dir, o.nose, [1, 1, 1], null, 3), p, 'compassMark takes an oval and answers compassPoint\'s point');
  assert.equal(visor.ovalCompass({ ...S, target: null }, g), null, 'no target, no mark');
});

test('the oval mark steps aside while the target itself is in view ahead, and is back when it is not', () => {
  layer('320x180');
  const run = (at) => { const o = opts('calm', {}, at); let S; for (let i = 0; i < 20; i++) { o.t = 10 + i * 0.1; S = hudState(o); visor.place(S); } return S.v.cf; };
  assert.ok(run([20, 0.5, 0.2]) < 0.2, 'in view: faded');
  assert.ok(run([-20, 3, 0]) > 0.9, 'behind: shown');
  assert.ok(run([2, 30, 0]) > 0.9, 'far off to the side: shown');
});

test('the rim radar: bearings (ahead at the top, right at the right, behind at the foot), above and below, hostile, the nearest, nothing out of range', () => {
  layer('320x180');
  const o = opts('calm'), c = o.craft, at = (f, r, u) => v3.add(c.p, v3.add(v3.mul(c.f, f), v3.add(v3.mul(c.r, r), v3.mul(c.u, u))));
  o.blips = [{ p: at(2, 0, 0), kind: 'ship' }, { p: at(0, 3, 0), kind: 'ship', hostile: true }, { p: at(-4, 0, 0), kind: 'ship' }, { p: at(0, 5, 3), kind: 'object' }, { p: at(0, -6, -3), kind: 'ship' }, { p: at(40, 0, 0), kind: 'ship' }, { p: at(1, 1, 0), kind: 'ship', own: true }];
  const L = visor.rimContacts(hudState(o)), near = (a) => L.find((q) => Math.abs(q.ang - a) < 0.05);
  assert.equal(L.length, 5, 'out of range and your own ships are left out');
  assert.ok(near(-Math.PI / 2), 'ahead: the top'); assert.ok(near(0).hostile, 'right: the right, hostile'); assert.ok(near(Math.PI / 2), 'behind: the foot');
  assert.deepEqual(L.map((q) => q.lvl).sort(), [-1, 0, 0, 0, 1], 'one above, one below, three level');
  assert.ok(L[0].near && !L[1].near && L.filter((q) => q.nearHostile).length === 1 && near(0).nearHostile, 'the nearest is marked, and the nearest hostile');
  assert.deepEqual(L.map((q) => q.dist), [...L.map((q) => q.dist)].sort((a, b) => a - b), 'nearest first');
});

test('the status pips: none when nothing is on; amber and red only for what wants action; they fit, or end in a +N', () => {
  layer('320x180');
  const off = hudState(opts('calm', { hardpoints: null, fireGroup: null, route: null }));
  off.c.hardpoints = false; assert.deepEqual(visor.statusChips({ ...off, gear: false, lights: false, scoop: false, mass: false, faOff: false, wanted: false, hardpoints: null, heat: 0, shieldsOff: false, warp: null, o: {} }), []);
  const o = opts('calm', FULL); o.craft.gear = true; o.craft.lights = true; o.craft.hatch = true; o.craft.faOff = true; o.craft.heat = 0.95; o.craft.off = { shield: true };
  const chips = visor.statusChips(hudState(o)), ids = chips.map((q) => q.id);
  for (const id of ['wanted', 'heat', 'mass', 'fa', 'shoff', 'hard', 'grp', 'gear', 'lights', 'scoop', 'nv', 'silent', 'sink', 'dock', 'warp', 'chaff', 'cell']) assert.ok(ids.includes(id), `${id} is a pip`);
  const WARN = ['wanted', 'heat', 'mass', 'fa', 'shoff', 'warp'];
  for (const q of chips) if (q.col === UI_C().amber || q.col === UI_C().red) assert.ok(WARN.includes(q.id), `${q.id} is amber or red but is not a warning`);
  assert.equal(chips[0].id, 'wanted', 'the most urgent first');
  const wide = visor.fitChips(chips, 1000); assert.equal(wide.shown.length, chips.length); assert.equal(wide.rest, 0);
  const narrow = visor.fitChips(chips, 90); assert.ok(narrow.w <= 90 && narrow.rest > 0 && narrow.shown.length + narrow.rest === chips.length, 'what does not fit is counted');
  assert.deepEqual(visor.fitChips(chips, 2).shown, []);
});
function UI_C() { return { amber: [240, 200, 120], red: [255, 110, 90] }; }

test('the gravity drive approach: the drop window, the safe speed, the throttle\'s advice, the scale', () => {
  layer('320x180');
  const cruise = (d, sp, over = {}) => { const o = opts('cruise', over, [d, 0, 0]); o.craft.sc = sp; return visor.dropState(hudState(o)); };
  assert.equal(visor.dropState(hudState(opts('calm'))), null, 'not in gravitational cruise: none');
  assert.equal(visor.dropState(hudState({ ...opts('cruise'), target: null })), null, 'no target: none');
  const now = cruise(DROP_KM - 5, SAFE_DROP_KMS - 5); assert.ok(now.win && now.safe && now.now && now.advice.startsWith('DROP NOW'));
  const fast = cruise(DROP_KM - 5, SAFE_DROP_KMS + 20); assert.ok(fast.win && !fast.now && /SLOW TO/.test(fast.advice) && fast.act);
  const far = cruise(5e5, 40); assert.ok(!far.win && !far.now && far.u < far.uWin, 'far: outside the window, the mark short of it');
  assert.ok(cruise(1e3, 40).u > far.u && cruise(1e3, 40).u < far.uWin && cruise(DROP_KM - 5, 5).u > far.uWin, 'the mark runs toward the window as you close, and enters it at the drop distance');
  const slow = cruise(1e6, 1), quick = cruise(300, 70);
  assert.equal(slow.advice, 'THROTTLE UP'); assert.equal(quick.advice, 'THROTTLE DOWN');
  assert.ok(/ETA|^\d/.test(String(far.eta)) || far.eta === null || far.eta > 0);
});

test('the altitude readout: altitude, climb or sink, the gravity drive line, the glide and the drop, the gravity', () => {
  const body = { kind: 'planet', g: 4.9 }, S = (o) => ({ o: { gauge: null, ...(o.o || {}) }, alt: null, c: { mode: 'normal' }, gravity: 0.5, ...o });
  assert.equal(visor.altLines({ ...S({}), o: {} }), null, 'away from any ground: none');
  const low = visor.altLines(S({ o: { gauge: { alt: 3, shown: 3, min: 7, body } }, alt: { alt: 3, vs: -0.01, body } })).map((r) => r[0]);
  assert.ok(low[0].startsWith('ALT') && /^SINK 10 M\/S/.test(low[1]) && /GC ABOVE/.test(low[2]) && /^G 0.50/.test(low[3]), low.join('|')); // (2026-12-31: SC renamed GC on screen, gravity cruise)
  const up = visor.altLines(S({ o: { gauge: { alt: 30, shown: 30, min: 7, body } }, alt: { alt: 30, vs: 0.02, body } })).map((r) => r[0]);
  assert.ok(/^CLIMB 20/.test(up[1]) && up[2] === 'GC READY'); // (2026-12-31: SC renamed GC on screen)
  const gl = visor.altLines(S({ c: { mode: 'glide' }, o: { gauge: { alt: 9, shown: 9, min: 7, body, glideEnd: 2 } } })).map((r) => r[0]);
  assert.ok(gl.some((s) => /^GLIDE END/.test(s)) && gl.includes('GLIDING'));
  const drop = visor.altLines(S({ c: { mode: 'gravity' }, o: { gauge: { alt: 8, shown: 8, min: 7, body } } })).map((r) => r[0]);
  assert.ok(drop.some((s) => /^DROPS AT/.test(s)), 'in gravitational cruise low over a world: where it drops you');
  const star = visor.altLines(S({ o: { gauge: { alt: 8, shown: 8, min: 7, body, star: true, warn: true } } }));
  assert.ok(/^DROP/.test(star[1][0]) && star[1][1][0] === 255, 'by a star: the drop line, red when close');
});

/** The frames every layout check runs: each mode, with the pips all lit and the other things up. */
const FRAMES = {
  calm: () => opts('calm'), cruise: () => opts('cruise'), combat: () => opts('combat', FULL), behind: () => opts('combat', FULL, [-20, 6, 2]), noTarget: () => opts('calm', { target: null, help: null }),
  descent: () => opts('calm', { gauge: { alt: 3, shown: 2.9, min: 7, body: { kind: 'planet', g: 4.9 } }, glide: null }), star: () => opts('cruise', { gauge: { alt: 8, shown: 8, min: 7, star: true, warn: true, body: { kind: 'star' } } }),
  pad: () => opts('calm', { padView: { docked: false }, padMorph: 1 }),
  dropNow: () => { const o = opts('cruise', {}, [DROP_KM - 4, 1, 0]); o.craft.sc = 6; return o; },
};
for (const [cm, rd] of [['oval', 'scope'], ['ball', 'rim'], ['both', 'both'], ['oval', 'rim']]) {
  test(`VISOR (compass ${cm}, radar ${rd}): no tile overlaps another or leaves the layer at any layer size, in every frame; the holograms and the pips are always there`, () => {
    UI.setVisorCompass(cm); UI.setVisorRadar(rd);
    for (const name of Object.keys(SIZES)) {
      layer(name);
      for (const [fk, mk] of Object.entries(FRAMES)) {
        const o = mk(); if (fk === 'combat' || fk === 'behind') { o.craft.gear = true; o.craft.lights = true; o.craft.hatch = true; o.craft.faOff = true; }
        const S = hudState(o), placed = visor.place(S), ids = placed.map((q) => q.id);
        assert.equal(overlaps(placed), null, `${name} ${fk}: ${JSON.stringify(overlaps(placed))}`);
        for (const r of placed) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= UI.UW && r.y + r.h <= UI.UH, `${name} ${fk}: ${r.id} is inside the layer`);
        assert.ok(ids.includes('own'), `${name} ${fk}: your hologram`); assert.ok(ids.includes('pips'), `${name} ${fk}: the power distributor`);
        assert.equal(ids.includes('thol'), !!o.target, `${name} ${fk}: the target's hologram only with a target`);
        assert.equal(ids.includes('ball'), !!o.target && cm !== 'oval', `${name} ${fk}: the ball only for BALL or BOTH, with a target`);
        assert.equal(ids.includes('radar'), rd !== 'rim' || fk === 'cruise' || fk === 'star' || fk === 'dropNow' || fk === 'pad', `${name} ${fk}: the scope by the setting; always in gravitational cruise and over a pad`);
        if (fk === 'combat' || fk === 'behind') assert.ok(ids.includes('status'), `${name} ${fk}: the status pips`);
        if (fk === 'cruise' || fk === 'dropNow') assert.ok(ids.includes('drop'), `${name} ${fk}: the approach card`);
        if (fk === 'descent') assert.ok(ids.includes('alt'), `${name} ${fk}: the altitude readout`);
      }
    }
    reset();
  });
}

test('VISOR draws every frame, in every setting, at 320x180 and 960x540, with a held button too, and the oval compass costs a bounded number of marks', () => {
  UI.setHudStyle('visor');
  for (const name of ['320x180', '960x540']) {
    layer(name);
    for (const [cm, rd] of [['oval', 'scope'], ['ball', 'rim'], ['both', 'both']]) {
      UI.setVisorCompass(cm); UI.setVisorRadar(rd);
      for (const [fk, mk] of Object.entries(FRAMES)) if (fk !== 'pad') assert.equal(drawHudAny(ctx, mk()), 'visor'); // (the pad frame's scope needs the game's own pad view; the layout test covers it)
      assert.equal(drawHudAny(ctx, opts('combat', { holdWheel: { held: 'X', mods: [2], spots: { up: 'NEXT TARGET', down: 'PREV TARGET', left: 'FIRE GROUP BACK', right: 'FIRE GROUP NEXT', lb: 'TOP THREAT', rb: 'NEXT HOSTILE' }, more: [], ids: {} }, help: null })), 'visor');
    }
  }
  layer('320x180'); UI.setVisorCompass('oval'); UI.setVisorRadar('scope');
  calls = 0; drawHudAny(ctx, opts("combat", FULL)); assert.ok(calls < 4500, `a busy combat frame is ${calls} marks (a canvas's cached tracks are one image; here, with no canvas, they are drawn)`);
  reset();
});

test('the options: VISOR\'s two rows follow HUD STYLE on the VIDEO page only while VISOR is the style', () => {
  assert.deepEqual(videoRows('classic'), VIDEO_ROWS); assert.deepEqual(videoRows('halo'), VIDEO_ROWS);
  const v = videoRows('visor'), i = v.indexOf('hudStyle');
  assert.deepEqual(v.slice(i, i + 4), ['hudStyle', 'visorCompass', 'visorRadar', 'renderer']);
  assert.equal(v.length, VIDEO_ROWS.length + 2); assert.equal(v[v.length - 1], 'back');
});
