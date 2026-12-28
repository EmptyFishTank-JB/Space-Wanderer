// The rover's HUD as a flat screen display (CAB HUD: SCREEN, the default since the owner's call of 2026-12-28; docs/rover-hud/README.md): every piece at the screen's edges and corners,
// the middle clear but for a small reticle and the world's marks, all of the old HUD's information still shown, the aft camera a small monitor in the cab, and the hologram parked
// behind the setting, still reachable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { roverHudLayout, drawRoverHud, statusRows, drawCompass, STATUS_ROWS } from '../src/flight/roverhud.js';
import { CAB_HUDS, cabHud, setCabHud } from '../src/render/graphics.js';
import { newRoverScreens, drawRoverScreens } from '../src/flight/roverscreens.js';
import { glassHudOn } from '../src/flight/rover-cab.js';
import { SCREEN_TILES, SCREEN_MONITOR } from '../src/vehicles/beetle-hud-layout.js';
import { loadBeetle } from '../src/vehicles/trailglass.js';
import { readoutPolys } from '../src/vehicles/trailglass-draw.js';

/** A stand-in for the UI layer: records each fill and each string drawn (the text goes through `fine`, as the finer UI layer's does). */
function stubCtx() {
  const fills = [], strings = [];
  const ctx = { fillStyle: '', k: 2, fillRect(x, y, w, h) { fills.push({ x, y, w, h }); }, fine(_c, s, x, y) { strings.push({ s: String(s), x, y }); return x + String(s).length * 4; }, beginPath() {}, moveTo() {}, lineTo() {}, fill() {}, save() {}, restore() {} };
  return { ctx, fills, strings };
}
/** The HUD options of a Beetle in its cab: a waypoint, the comms, a prompt, the lift's line. */
const opts = (extra = {}) => ({
  t: 1, craft: { kind: 'rover', fr: { kind: 'body', id: 'p1' }, fuel: 0.82, hull: 0.9, heat: 0, pips: [4, 6, 2] }, scene: { byId: { p1: { name: 'Pell 2621 C' } }, sys: { name: 'Pell' } },
  chip: { line: 'BEETLE', cls: 'ok' }, prompts: ['ESC LEAVE THE SEAT'], msgs: [{ text: 'WAYPOINT SET: CAMP ONE', src: 'ship' }], roverLine: 'LIFT 211 M · 266 DEG', roverKitLine: 'SAMPLES 3/12', ...extra,
});
const glass = { heading: 267, wpBearing: 280, nav: { name: 'CAMP ONE', dist: '161 M', eta: '--', arrived: false }, coords: ['11.45916°N', '88.50000°E'], attitude: { pitch: 2, roll: -3, slope: 4, tip: 0 } };
const tiles = { speed: 6.2, top: 25, hull: 0.9, pips: [4, 6, 2], steer: 0.2, travel: [0, 0.1, 0, 0, -0.1, 0], scan: [{ a: 0.3, k: 0.6, c: [255, 120, 90] }], lift: { distance: 211, bearing: 266 }, t: 1 };
const inside = (r, Z) => r.x < Z.x1 && r.x + r.w > Z.x0 && r.y < Z.y1 && r.y + r.h > Z.y0;

test('the screen display is the default cab HUD; the glass and the parked hologram are still there to choose', () => {
  assert.deepEqual(CAB_HUDS, ['screen', 'glass', 'hologram']);
  assert.equal(cabHud(), 'screen');
  assert.equal(setCabHud('hologram'), 'hologram'); assert.equal(setCabHud('nope'), 'hologram'); assert.equal(setCabHud('screen'), 'screen');
});

test('the layout: every piece on the layer, at its edges and corners, none over another, none in the middle (the UI sizes and render scales)', () => {
  // (320 x 180 at 100%; 427 x 240 and 640 x 360 the smaller UI sizes at 2x; 480 x 270 1.5x at 100%... the layer is the picture's units over the UI step)
  for (const [W, H] of [[320, 180], [427, 240], [480, 270], [640, 360], [960, 540], [384, 216]]) {
    const L = roverHudLayout(W, H), Z = L.clear, names = Object.keys(L).filter((n) => n !== 'clear');
    assert.ok(Z.x1 - Z.x0 >= W * 0.39 && Z.y1 - Z.y0 >= H * 0.54, `the clear middle is at least 40% x 55% (${W}x${H})`);
    for (const n of names) {
      const r = L[n];
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= H, `${n} on the layer at ${W}x${H}`);
      if (n !== 'compass') assert.ok(!inside(r, Z), `${n} clear of the middle at ${W}x${H}`); // (the compass tape runs along the top edge, above the clear box)
      else assert.ok(r.y + r.h <= Z.y0, `the compass tape above the middle at ${W}x${H}`);
    }
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      const a = L[names[i]], b = L[names[j]];
      assert.ok(!(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y), `${names[i]} and ${names[j]} apart at ${W}x${H}`);
    }
    // the corners' pieces stay in their corners: top left, top right, bottom right, bottom left
    assert.ok(L.nav.x + L.nav.w <= W / 2 && L.nav.y + L.nav.h <= H / 2 && L.status.x >= W / 2 && L.status.y + L.status.h <= H / 2);
    assert.ok(L.speed.x >= W / 2 && L.speed.y >= H / 2 && L.panel.x + L.panel.w <= W * 0.6 && L.panel.y >= H / 2);
  }
});

test('the drawing: nothing drawn in the middle but the reticle; every piece of the old HUD\'s information is said', () => {
  const W = 320, H = 180, L = roverHudLayout(W, H), { ctx, fills, strings } = stubCtx();
  drawRoverHud(ctx, opts({ boresight: { x: 160, y: 80 } }), glass, tiles, null, { W, H });
  const Z = L.clear, mid = fills.filter((f) => inside(f, Z));
  for (const f of mid) assert.ok(Math.abs(f.x - 160) <= 6 && Math.abs(f.y - 80) <= 6 && f.w <= 3 && f.h <= 3, `only the small reticle in the middle (${JSON.stringify(f)})`);
  assert.ok(mid.length > 0 && mid.length <= 3, 'the reticle: three ticks');
  for (const s of strings) assert.ok(!(s.x > Z.x0 && s.x < Z.x1 && s.y > Z.y0 && s.y < Z.y1), `no words in the middle: ${s.s}`);
  const said = strings.map((s) => s.s).join('|');
  // the six tiles: speed, power, hull, waves, wheels, map, the ship's distance and bearing
  for (const w of ['SPEED', '22 KM/H', 'SY', 'EN', 'WP', 'HULL', 'WHL', 'SHIP', '211 M', 'BRG 266']) assert.ok(said.includes(w), `says ${w}`);
  // the text tiles: heading, nav, attitude, comms, prompts, status (and the lift's line, the kit)
  for (const w of ['267', 'N', 'WP CAMP ONE', 'DIST 161 M', 'ETA --', '11.45916°N', '88.50000°E', 'P+02', 'R-03', 'S04', 'WAYPOINT SET: CAMP ONE', 'ESC LEAVE THE SEAT', 'FUEL 82%', 'LIFT 211 M 266', 'SAMPLES 3/12', 'BEETLE', 'NEAR PELL 2621 C']) assert.ok(said.includes(w), `says ${w}`);
});

test('the warnings: the tip warning, low fuel, a low hull; status rows page past what fits', () => {
  const { ctx, strings } = stubCtx();
  drawRoverHud(ctx, opts({ t: 0.05, craft: { ...opts().craft, fuel: 0.1, hull: 0.2 } }), { ...glass, attitude: { pitch: 30, roll: 35, slope: 36, tip: 2 } }, tiles, null, { W: 320, H: 180 });
  const said = strings.map((s) => s.s).join('|');
  for (const w of ['TIP!', 'FUEL 10%', 'HULL 20%']) assert.ok(said.includes(w), `warns ${w}`);
  const many = statusRows(opts({ craft: { ...opts().craft, heat: 0.9, hull: 0.1, handbrake: true }, roverJet: { jet: 0.5, on: true, assistOn: true, recall: 12 } }));
  assert.ok(many.length > STATUS_ROWS, 'more rows than fit');
  const pages = new Set();
  for (const t of [0, 3.1, 6.2, 9.3]) { const k = stubCtx(); drawRoverHud(k.ctx, opts({ t, craft: { ...opts().craft, heat: 0.9, hull: 0.1, handbrake: true }, roverJet: { jet: 0.5, on: true, assistOn: true, recall: 12 } }), glass, tiles, null, { W: 320, H: 180 }); pages.add(k.strings.filter((s) => s.x > 200 && s.y < 70).map((s) => s.s).join(',')); }
  assert.ok(pages.size >= 2, 'the status pages through its rows');
});

test('the compass tape: drawn from the heading, nothing over a pole; the waypoint\'s bearing marked', () => {
  const L = roverHudLayout(320, 180), a = stubCtx(), b = stubCtx();
  assert.equal(drawCompass(a.ctx, L.compass, 90, 100), true); assert.ok(a.strings.some((s) => s.s === 'E') && a.strings.some((s) => s.s === '090'));
  assert.equal(drawCompass(b.ctx, L.compass, null), false); assert.equal(b.fills.length, 0);
});

test('the screens in the screen display: the aft camera\'s tile alone is drawn and placed in the cab, as a monitor at the right edge; the glass HUD still holds the ship HUD off', async () => {
  const S = newRoverScreens(null, 'classic', { screen: true });
  assert.ok(S.screen && !S.holo && S.glass.screen);
  const rev0 = Object.fromEntries(Object.entries(S.tex).map(([n, t]) => [n, t.rev]));
  drawRoverScreens(S, { ...tiles, t: 0, rear: null });
  for (const [n, t] of Object.entries(S.tex)) assert.equal(t.rev > rev0[n], n === 'aft_camera', `${n} drawn: ${n === 'aft_camera'}`);
  assert.equal(glassHudOn(true, S), true, 'the cab HUD is on in the cockpit: the ship HUD stays off, the screen display drawn in its place');
  await loadBeetle();
  const polys = readoutPolys(S);
  assert.deepEqual([...new Set(polys.map((p) => p.part))], ['readout_aft_camera'], 'one quad, the aft monitor, and no marker sheet');
  assert.ok(SCREEN_TILES.aft_camera.right_degrees >= 25 && Math.abs(SCREEN_TILES.aft_camera.up_degrees) <= 8, 'at the right edge, near the eye\'s level');
  assert.ok(SCREEN_MONITOR.radius < 0.62, 'nearer than the glass');
});

test('the hologram is parked, not gone: its screens and its panels are still made when it is chosen', async () => {
  await loadBeetle();
  const S = newRoverScreens(null, 'classic', { holo: true });
  assert.ok(S.holo && !S.screen);
  const parts = new Set(readoutPolys(S).map((p) => p.part));
  assert.ok(parts.has('readout_hud_markers') && parts.has('readout_heading') && parts.has('readout_pips_speed_hull') && parts.size >= 13, 'the twelve panels and the marker band');
});
