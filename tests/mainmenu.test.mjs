// The main menu (src/ui/mainmenu.js): when it comes up, its pages and items, moving through them and what each does,
// where each sits on the picture, a new career clearing only the career; and its backdrop (src/flight/menuscene.js):
// the station small in front of the giant, the lamps blinking, the camera's slow drift; the film's menu look.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import {
  EDITOR_URL, SKIP_PARAM, ABOARD_ONCE_KEY, menuAtBoot, takeAboardOnce, markAboardOnce, MAIN, OPTIONS, CONFIRM, CONFIRM_LINES,
  newMenu, menuItems, menuKey, menuHover, menuClick, LAYOUT, menuBoxes, menuAt, CAREER_KEYS, clearCareer,
} from '../src/ui/mainmenu.js';
import { STAGE, DRIFT, stageMenu, menuCam, onPicture, menuLamps, lampsSeen } from '../src/flight/menuscene.js';
import { lampColor } from '../src/flight/render.js';
import { STATION_TYPES } from '../src/flight/stationtypes.js';
import { v3 } from '../src/flight/world3d.js';
import { FOCAL } from '../src/render/celestial.js';
import { textWidth } from '../src/render/gfx.js';
import { worldStore, MW1 } from '../src/space/world.js';
import { MENU_FX, flickerAt, barAt } from '../src/render/film.js';

const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const ids = (m) => menuItems(m).map((it) => it.id);

test('the menu comes up at boot in the game only: not with ?skipmenu, not at ?wanderer, not on a reload into a new game', () => {
  assert.equal(menuAtBoot({ game: true, params: new URLSearchParams('') }), true);
  assert.equal(menuAtBoot({ game: true, params: new URLSearchParams(`?${SKIP_PARAM}`) }), false);
  assert.equal(menuAtBoot({ game: true, params: new URLSearchParams('?skipmenu&debug') }), false);
  assert.equal(menuAtBoot({ game: false, params: new URLSearchParams('?wanderer') }), false);
  assert.equal(menuAtBoot({ game: true, params: new URLSearchParams(''), aboardOnce: true }), false);
  // the once-only mark: set before a reload, taken (and cleared) by the next boot
  const s = store();
  assert.equal(takeAboardOnce(s), false);
  markAboardOnce(s);
  assert.equal(s.getItem(ABOARD_ONCE_KEY), '1');
  assert.equal(takeAboardOnce(s), true);
  assert.equal(takeAboardOnce(s), false, 'once only');
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} };
  assert.equal(takeAboardOnce(broken), false);
  assert.doesNotThrow(() => markAboardOnce(broken));
  assert.equal(takeAboardOnce(null), false);
});

test('the main page: CONTINUE first, then NEW CAREER (when the game can start one), the editor, the options, export and import', () => {
  assert.deepEqual(ids(newMenu()), ['continue', 'newCareer', 'options', 'developer']); // (SHIP EDITOR is under DEVELOPER, export and import under OPTIONS)
  assert.deepEqual(MAIN.map((x) => x.label), ['CONTINUE', 'NEW CAREER', 'OPTIONS', 'DEVELOPER']);
  assert.deepEqual(ids(newMenu({ newCareer: false })), ['continue', 'options', 'developer']);
  const m = newMenu();
  assert.equal(m.page, 'main');
  assert.equal(m.sel, 0);
  assert.equal(menuKey(m, 'Enter'), 'continue');
  // up and down wrap round; Escape on the main page does nothing
  menuKey(m, 'ArrowUp'); assert.equal(m.sel, 3); // (four items now)
  menuKey(m, 'ArrowDown'); assert.equal(m.sel, 0);
  assert.equal(menuKey(m, 'Escape'), null); assert.equal(m.page, 'main'); assert.equal(m.sel, 0);
  // what each does: the editor, the export, the import (Space and E choose too, as on the pause screen)
  // (the editor, the export and the import moved to DEVELOPER and OPTIONS: see mainmenu-pages.test.mjs)
  m.sel = 2; assert.equal(menuKey(m, ' '), null); assert.equal(m.page, 'options');
  assert.equal(menuKey(m, 'x'), null, 'other keys do nothing');
  assert.equal(EDITOR_URL, 'editor/index.html');
  for (const at of ['http://h/', 'http://h/?skipmenu', 'http://h/index.html']) assert.equal(new URL(EDITOR_URL, at).pathname, '/editor/index.html');
});

test('NEW CAREER asks first, NO picked; the export is offered and the question stays; YES starts it', () => {
  const m = newMenu();
  m.sel = 1;
  assert.equal(menuKey(m, 'Enter'), null);
  assert.equal(m.page, 'confirm');
  assert.equal(m.sel, 0, 'NO, to begin with');
  assert.deepEqual(ids(m), CONFIRM.map((x) => x.id));
  assert.equal(menuItems(m)[0].id, 'no');
  // NO: back to the main page, on NEW CAREER
  assert.equal(menuKey(m, 'Enter'), null);
  assert.equal(m.page, 'main'); assert.equal(m.sel, 1);
  // again: the export first (and still asked), then YES
  menuKey(m, 'Enter');
  menuKey(m, 'ArrowDown');
  assert.equal(menuKey(m, 'Enter'), 'export');
  assert.equal(m.page, 'confirm');
  menuKey(m, 'ArrowDown');
  assert.equal(menuKey(m, 'Enter'), 'newCareer');
  // Escape (or Backspace) from the question: back, on NEW CAREER
  const n = newMenu(); n.sel = 1; menuKey(n, 'Enter'); menuKey(n, 'ArrowDown');
  menuKey(n, 'Backspace');
  assert.equal(n.page, 'main'); assert.equal(n.sel, 1);
  // no new career: the item isn't there, and BACK from OPTIONS lands on OPTIONS still
  const o = newMenu({ newCareer: false }); o.sel = 1; menuKey(o, 'Enter'); assert.equal(o.page, 'options'); // (OPTIONS is second without NEW CAREER)
  menuKey(o, 'Escape'); assert.equal(menuItems(o)[o.sel].id, 'options');
});

test('OPTIONS: the settings screens the pause menu opens, FULLSCREEN, and back', () => {
  const m = newMenu();
  m.sel = 2; // (OPTIONS is third now)
  assert.equal(menuKey(m, 'Enter'), null);
  assert.equal(m.page, 'options');
  assert.deepEqual(ids(m), OPTIONS.map((x) => x.id));
  const got = [];
  for (const i of [0, 1, 2, 3, 5]) { m.sel = i; got.push(menuKey(m, 'Enter')); } // (AUDIO, VIDEO, GAME, CONTROLS, FULLSCREEN; SAVE DATA between)
  assert.deepEqual(got, ['audio', 'video', 'game', 'controls', 'fullscreen']);
  assert.equal(m.page, 'options', 'a screen opened from it comes back to it');
  m.sel = 6; // (BACK is seventh)
  assert.equal(menuKey(m, 'Enter'), null);
  assert.equal(m.page, 'main'); assert.equal(m.sel, 2, 'back on OPTIONS');
  menuKey(m, 'Enter'); menuKey(m, 'Escape');
  assert.equal(m.page, 'main'); assert.equal(m.sel, 2);
});

test('the mouse: an item under it is the pick, a click chooses it; the boxes fit the picture and their words', () => {
  for (const page of ['main', 'options', 'confirm']) {
    const m = { ...newMenu(), page }, boxes = menuBoxes(m), items = menuItems(m);
    assert.equal(boxes.length, items.length);
    boxes.forEach((b, i) => {
      assert.ok(b[0] >= 0 && b[1] >= 0 && b[0] + b[2] <= 320 && b[1] + b[3] <= 180, `${page} ${i} on the picture`);
      assert.ok(textWidth(items[i].label) + 8 <= b[2], `${items[i].label} fits its box`);
      assert.equal(menuAt(m, b[0] + b[2] / 2, b[1] + b[3] / 2), i);
      if (i) assert.ok(b[1] >= boxes[i - 1][1] + boxes[i - 1][3], 'no two overlap');
    });
    assert.equal(menuAt(m, 300, 5), -1, 'nothing over the backdrop');
    // (the list stays left of the station, and clear of the name above it and the foot's line below)
    assert.ok(boxes.every((b) => b[0] + b[2] < 140 && b[1] > LAYOUT.titleY + 40 && b[1] + b[3] < 166));
  }
  // the question's words end above its choices
  assert.ok(LAYOUT.y0 + 10 + CONFIRM_LINES.length * 8 <= LAYOUT.confirmY0 - 2);
  assert.ok(CONFIRM_LINES.every((l) => LAYOUT.x + textWidth(l) < 170), 'the question kept over the shade');
  const m = newMenu();
  menuHover(m, 3); assert.equal(m.sel, 3); // (four items on the main page now)
  menuHover(m, 99); assert.equal(m.sel, 3, 'off the list: no change');
  menuHover(m, -1); assert.equal(m.sel, 3);
  assert.equal(menuClick(m, 0), 'continue'); assert.equal(m.sel, 0);
  assert.equal(menuClick(m, -1), null);
  assert.equal(menuClick(m, 2), null); assert.equal(m.page, 'options');
});

test('a new career clears that galaxy\'s career alone: the record and the flight, not the settings nor the other galaxy', () => {
  assert.deepEqual(CAREER_KEYS, ['terrarium.pilot', 'terrarium.flight']);
  const s = store({ 'terrarium.pilot': '{"v":1}', 'terrarium.flight': '{}', 'terrarium.controls': '{"x":1}', 'terrarium.world': MW1, 'terrarium.mw1.pilot': '{"v":1,"credits":9}', 'terrarium.mw1.flight': '{}', 'space-wanderer.uiSize': '0.7' });
  clearCareer(worldStore(s, MW1));
  assert.equal(s.getItem('terrarium.mw1.pilot'), null);
  assert.equal(s.getItem('terrarium.mw1.flight'), null);
  for (const k of ['terrarium.pilot', 'terrarium.flight', 'terrarium.controls', 'terrarium.world', 'space-wanderer.uiSize']) assert.notEqual(s.getItem(k), null, `${k} kept`);
  clearCareer(worldStore(s, 'legacy'));
  assert.equal(s.getItem('terrarium.pilot'), null);
  assert.equal(s.getItem('terrarium.flight'), null);
  assert.equal(s.getItem('terrarium.controls'), '{"x":1}');
});

// ── the backdrop ──
const stage = stageMenu(data.space);
/** Where the ray from the camera through p first meets a sphere (center c, radius R), km along it, or null. */
function rayHit(o, p, c, R) {
  const d = v3.norm(v3.sub(p, o)), oc = v3.sub(o, c), b = v3.dot(oc, d), k = b * b - (v3.dot(oc, oc) - R * R);
  return k < 0 ? null : -b - Math.sqrt(k);
}

test('the backdrop: Mavis 1102, a spire station staged in front of it, small and far off, the giant behind it all round the drift', () => {
  assert.equal(stage.planet.b.authored, 'mavis', 'the game\'s own giant');
  assert.equal(stage.planet.type, 'gas_giant');
  assert.equal(stage.st.type, 'spire');
  assert.deepEqual(stage.scene.stations, [stage.st]);
  const reach = STATION_TYPES.spire.reach; // km out from its middle, all told
  for (let t = 0; t <= DRIFT.period; t += 2) {
    const cam = menuCam(stage, t), q = onPicture(cam, stage.st.c);
    assert.ok(q, `in front of the camera at ${t}`);
    // on the right of the picture, clear of the menu down the left
    assert.ok(q.x > 170 && q.x < 260 && q.y > 40 && q.y < 130, `on the picture's right at ${t}: ${q.x.toFixed(0)}, ${q.y.toFixed(0)}`);
    // small but whole: across at most a fifth of the picture, at least a dozen pixels
    const px = (2 * reach * FOCAL) / q.z;
    assert.ok(px < 64 && px > 12, `${px.toFixed(0)} px across at ${t}`);
    assert.ok(q.z > 50 && q.z < 90, 'far off, and near enough to be drawn whole (not a speck)');
    // the giant behind it: the line of sight through the station meets the giant beyond it
    const hit = rayHit(cam.p, stage.st.c, stage.planet.c, stage.planet.R);
    assert.ok(hit && hit > q.z * 100, `the giant behind the station at ${t}`);
  }
  // and the giant's middle off to the right of the station, its edge in the picture
  const c0 = onPicture(menuCam(stage, 0), stage.planet.c);
  assert.ok(c0 && c0.x > 200, 'the giant to the right');
});

test('the camera drifts slowly round a loop: under a tenth of a pixel a frame, the same after a period', () => {
  let most = 0;
  for (let t = 0; t < DRIFT.period; t += 0.5) {
    const a = onPicture(menuCam(stage, t), stage.st.c), b = onPicture(menuCam(stage, t + 1 / 60), stage.st.c);
    most = Math.max(most, Math.hypot(b.x - a.x, b.y - a.y));
  }
  assert.ok(most < 0.1, `${most.toFixed(3)} px a frame`);
  assert.ok(most > 0.002, 'it does move');
  const a = menuCam(stage, 3), b = menuCam(stage, 3 + DRIFT.period);
  for (const k of ['p', 'f', 'r', 'u']) for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[k][i] - b[k][i]) < 1e-6);
  // a right-handed frame, as the flight's cameras are (r = f × u)
  const c = menuCam(stage, 40), x = v3.cross(c.f, c.u);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(x[i] - c.r[i]) < 1e-9);
});

test('the station\'s lamps: the outside ones, its beacons, slot lights and approach lights among them; they blink', () => {
  const lamps = menuLamps(STAGE.type);
  assert.ok(lamps.length > 50);
  assert.ok(lamps.every((L) => !L.p.inner && !L.p.both && L.p.kind === 'lamp'));
  const tags = new Set(lamps.filter((L) => L.blink).map((L) => L.p.tag));
  for (const t of ['beacon', 'slotL', 'slotR', 'approach']) assert.ok(tags.has(t), t);
  // some face the camera and fall on the station's place in the picture
  const cam = menuCam(stage, 0), seen = lampsSeen(stage, lamps, cam, 0), q = onPicture(cam, stage.st.c);
  assert.ok(seen.length > 20 && seen.length < lamps.length);
  assert.ok(seen.every((s) => Math.hypot(s.x - q.x, s.y - q.y) < 40));
  // the blinking ones go on and off as the game's stations' do (render.js lampColor); the steady ones stay
  const lum = (c) => Math.max(...c);
  for (const tag of ['beacon', 'slotL', 'approach']) {
    const L = lamps.find((x) => x.p.tag === tag), ks = Array.from({ length: 60 }, (_, i) => lum(lampColor(L.p, i * 0.05)) / lum(L.p.c));
    assert.ok(Math.max(...ks) > 0.99 && Math.min(...ks) < 0.5, `${tag} blinks`);
  }
  const steady = lamps.find((x) => !x.blink);
  assert.deepEqual(lampColor(steady.p, 1.234), steady.p.c);
});

test('the film\'s menu look: scan lines a picture row, a slight flicker, darker corners than the film\'s own', () => {
  assert.equal(MENU_FX.rows, 180);
  assert.ok(MENU_FX.scan > 0 && MENU_FX.scan < 0.5);
  assert.ok(MENU_FX.vignette > 0.42, 'darker than the film\'s strongest');
  let most = 0, some = 0;
  for (let t = 0; t < 30; t += 1 / 24) { const f = flickerAt(t, MENU_FX.flicker); assert.ok(f >= 0 && f <= MENU_FX.flicker + 1e-9); most = Math.max(most, f); if (f > 0.001) some++; }
  assert.ok(most > MENU_FX.flicker * 0.9, 'a deeper dip now and then');
  assert.ok(some > 100, 'and mostly a little');
  for (let t = 0; t < 30; t += 0.25) { const b = barAt(t); assert.ok(b >= -0.2 && b <= 1.2); }
});
