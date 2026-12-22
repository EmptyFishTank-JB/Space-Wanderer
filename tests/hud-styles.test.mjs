// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The HUD styles (src/flight/hudstyles/): the setting and its fall back to CLASSIC, the tile layer's no-overlap rule at every layer size, and each style
// drawing a flight, a gravity drive, a combat and a held-button frame from the game's own state without error.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft } from '../src/flight/craft.js';
import * as UI from '../src/render/ui.js';
import { styleOf, drawHudAny, STYLES } from '../src/flight/hudstyles/index.js';
import { hudState } from '../src/flight/hudstate.js';
import { layout, overlaps } from '../src/flight/hudtiles.js';

const sc = (() => { const s = fresh('hud-styles'); return systemScene(s.space.galaxySeed, s.space.systemId, data.space, 2e6); })();
const ctx = new Proxy({}, { get: (t, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'canvas' ? {} : () => {}), set: () => true });
// layer sizes: [screen w, h, picture scale, UI size] -> the layer in UI units
const SIZES = { '320x180': [960, 540, 3, 1], '480x270': [960, 540, 3, 0.667, 3], '640x360': [1280, 720, 2, 0.5, 2], '960x540': [960, 540, 3, 0.333, 3], '426x240': [1920, 1080, 6, 0.75, 2] }; // (the layer follows the render scale now: each size with its scale, and 426x240, the 2X default)
function layer(name) { const [w, h, s, k, rs = 1] = SIZES[name]; UI.setUiSize(k); UI.layoutUi(w, h, s, rs); return [UI.UW, UI.UH]; }
/** The options a busy frame has: a target, hostiles close and behind, flags, comms, prompts, the new items. */
function opts(kind = 'calm', over = {}) {
  const c = makeCraft('ship', v3.add(sc.station ? sc.station.c : [0, 0, 0], [5, 0, 0]), [1, 0, 0], [0, 0, 1]);
  c.fr = { kind: 'star' }; c.pips = [4, 2, 6]; c.v = [0.05, 0, 0]; c.throttle = 0.4; c.hardpoints = true; c.lights = true; c.gear = true; c.cap = 0.5;
  if (kind === 'cruise') { c.mode = 'gravity'; c.sc = 40; c.scLim = 80; }
  if (kind === 'combat') { c.shield = 0.3; c.hull = 0.5; c.heat = 0.8; }
  const cam = { p: c.p, f: c.f, r: c.r, u: c.u };
  const o = {
    scene: sc, craft: c, cam, nose: c, t: 1, craftWorld: c.p, radarK: 1, marks: [], blips: [], prompts: ['B REQUEST DOCKING', 'Y DOCKING COMPUTER: ON', 'L GEAR UP'], kit: 'HS 2  CH 3',
    comms: [{ who: 'port', text: 'you are cleared inbound, pad four, mind the traffic', age: 2 }, { who: 'heron', text: 'holding at the lane', age: 5 }],
    target: { name: 'Korolev Port', kind: 'station', kindLabel: 'Drum station', p: v3.add(c.p, [20, 3, 0]) }, wanted: kind === 'combat', hardpoints: 'DEPLOYED', fireGroup: 'A',
    route: { name: 'Kepler', left: 3 }, mission: { title: 'DELIVER MEDICAL', where: 'KOROLEV PORT', left: '40 MIN LEFT', col: [240, 200, 120] }, cargo: { used: 12, cap: 48 },
    modules: [{ n: 'PLANT', k: 1 }, { n: 'THRUST', k: 0.4 }, { n: 'WARP', k: 0.9 }, { n: 'SHLD', k: 0.3 }, { n: 'SENS', k: 1 }, { n: 'LIFE', k: 1 }], help: ['W S THROTTLE', 'A D YAW'], toast: 'SHIELDS AT 30%',
    ...over,
  };
  if (kind === 'combat') o.blips = [{ p: v3.add(c.p, [-1, 0.5, 0]), kind: 'ship', hostile: true, f: [1, 0, 0] }, { p: v3.add(c.p, [3, 1, 0]), kind: 'ship', hostile: true, f: [-1, 0, 0] }];
  return o;
}

test('the setting: CLASSIC by default, each style, others refused; a view with no design falls back to CLASSIC', () => {
  assert.equal(UI.HUD_STYLES[0], 'classic');
  assert.equal(UI.setHudStyle('nonsense'), UI.hudStyle());
  for (const st of UI.HUD_STYLES) assert.equal(UI.setHudStyle(st), st);
  const o = opts();
  for (const st of Object.keys(STYLES)) {
    assert.equal(styleOf(o, st), st);
    assert.equal(styleOf({ ...o, craft: { ...o.craft, kind: 'suit' } }, st), 'classic', 'the suit keeps the classic HUD');
    assert.equal(styleOf({ ...o, craft: { ...o.craft, kind: 'rover' } }, st), 'classic', 'the rover keeps the classic HUD');
    assert.equal(styleOf({ ...o, craft: { ...o.craft, mode: 'docked' } }, st), 'classic', 'docked keeps the classic HUD');
  }
  assert.equal(styleOf(o, 'nonsense'), 'classic', 'a style that is not there is CLASSIC');
  UI.setHudStyle('classic');
});

test('the tile layer: placed in order, an optional tile that would overlap is dropped, one that does not fit is dropped', () => {
  const t = (id, w, h, anchor, opt) => ({ id, w, h, anchor, opt, draw() {} });
  const placed = layout([t('a', 50, 20, 'tl'), t('b', 50, 20, 'tl'), t('c', 50, 20, 'br'), t('big', 400, 20, 'tl', true)], {}, 320, 180);
  assert.deepEqual(placed.map((p) => p.id), ['a', 'b', 'c']);
  assert.equal(placed[1].y, placed[0].y + 20 + 2, 'a stack goes down from the top');
  assert.equal(overlaps(placed), null);
  assert.ok(overlaps([{ id: 'x', x: 0, y: 0, w: 10, h: 10 }, { id: 'y', x: 5, y: 5, w: 10, h: 10 }]));
});

for (const st of Object.keys(STYLES)) {
  test(`${st}: no tile overlaps another or leaves the layer, at every layer size, calm, cruise and combat`, () => {
    for (const name of Object.keys(SIZES)) {
      layer(name);
      for (const kind of ['calm', 'cruise', 'combat']) {
        const S = hudState(opts(kind)), placed = STYLES[st].place(S);
        assert.equal(overlaps(placed), null, `${st} ${name} ${kind}: ${JSON.stringify(overlaps(placed))}`);
        for (const r of placed) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= UI.UW && r.y + r.h <= UI.UH, `${st} ${name} ${kind}: ${r.id} is inside the layer`);
      }
    }
  });
  test(`${st}: draws calm, cruise, combat and a held button (a pad) at 320x180 and 960x540 without error`, () => {
    UI.setHudStyle(st);
    for (const name of ['320x180', '960x540']) {
      layer(name);
      for (const kind of ['calm', 'cruise', 'combat']) assert.equal(drawHudAny(ctx, opts(kind)), st);
      assert.equal(drawHudAny(ctx, opts('combat', { holdWheel: { held: 'X', mods: [2], spots: { up: 'NEXT TARGET', down: 'PREV TARGET', left: 'FIRE GROUP BACK', right: 'FIRE GROUP NEXT', lb: 'TOP THREAT', rb: 'NEXT HOSTILE' }, more: [], ids: {} }, help: null })), st);
    }
    UI.setHudStyle('classic');
  });
}
