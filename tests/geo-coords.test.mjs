// Coordinates on the worlds: one latitude and longitude, in the world's own turning frame, for the HUD under the compass
// and the system map's world view. Round trips of latLonOf/posOf, the poles, the date line, the readout's precision by
// height, the HUD hidden in deep space (and its line clear of the heading box), and the map's readout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, advance, v3, relief, atLatLon, toBody } from '../src/flight/world3d.js';
import { latLonOf, posOf, dirOf, latLonOnBall, fmtLatLon, decimalsFor, coordsAt, COORD_RANGE, wrapLon } from '../src/flight/geo.js';
import { coordsLine } from '../src/flight/hud.js';
import { drawWorldFocus, worldFocus } from '../src/flight/sysmap.js';
import { textWidth, GLYPHS } from '../src/render/gfx.js';

const sp = data.space, solSys = getSystem(MW1_SEED, 'real:sol', sp);
const sol = (mt = solSys.startMt) => systemScene(MW1_SEED, 'real:sol', sp, mt);
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const nearV = (a, b, tol, msg) => assert.ok(v3.len(v3.sub(a, b)) <= tol, `${msg || ''} ${a} vs ${b}`);

test('latLonOf and posOf are each other\'s inverse, on every world and as it turns', () => {
  const scene = sol();
  for (const b of scene.bodies.filter((x) => x.kind !== 'star' && x.basis)) {
    for (const [lat, lon, alt] of [[0, 0, 0], [37.5, -122.25, 12], [-61.2, 99.9, 0.002], [89.5, 10, 300], [-12, 179.5, 5]]) {
      const p = posOf(b, lat, lon, alt), q = latLonOf(b, p);
      const tol = (1e-6 + ((1e-15 * v3.len(b.c)) / b.R) * 57.3) / Math.cos((lat * Math.PI) / 180); // (a tiny moon far from its star: the sum's own rounding)
      close(q.lat, lat, tol, `${b.id} lat`); close(q.lon, lon, tol, `${b.id} lon`); close(q.alt, alt, 1e-6 * b.R + 1e-9 + 1e-15 * v3.len(b.c), `${b.id} alt`);
    }
  }
  // the world turns: the same place keeps its coordinates, and its world position moves (but the poles' do not)
  const e = scene.byId.earth, p0 = posOf(e, 20, 40, 0);
  advance(scene, scene.mt + 3600);
  assert.ok(v3.len(v3.sub(posOf(e, 20, 40, 0), p0)) > 1, 'a place goes round with the world');
  const q = latLonOf(e, posOf(e, 20, 40, 0)); close(q.lat, 20, 1e-6); close(q.lon, 40, 1e-6);
});

test('the frame is relief()\'s: dirOf is atLatLon in degrees, and a world point\'s body-fixed direction reads back', () => {
  const e = sol().byId.earth;
  nearV(dirOf(e, 33, -71), atLatLon(e, (33 * Math.PI) / 180, (-71 * Math.PI) / 180), 1e-12);
  const n = dirOf(e, 33, -71), p = v3.add(e.c, v3.mul(require_fromBody(e, n), e.R + relief(e, n)));
  const q = latLonOf(e, p); close(q.lat, 33, 1e-6); close(q.lon, -71, 1e-6);
  nearV(toBody(e, v3.norm(v3.sub(p, e.c))), n, 1e-9);
});
import { fromBody } from '../src/flight/world3d.js';
function require_fromBody(b, n) { return fromBody(b, n); }

test('north is along the spin axis: the poles are on it, whatever the spin', () => {
  const scene = sol();
  for (const id of ['earth', 'mars', 'jupiter']) {
    const b = scene.byId[id];
    for (const t of [0, 1234, 98765]) {
      advance(scene, scene.mt + t);
      nearV(posOf(b, 90, 0), v3.add(b.c, v3.mul(b.axis, b.R)), 1e-6 * b.R, `${id} north`);
      nearV(posOf(b, -90, 33), v3.add(b.c, v3.mul(b.axis, -b.R)), 1e-6 * b.R, `${id} south`);
    }
    close(latLonOf(b, posOf(b, 90, 0)).lat, 90, 1e-6);
  }
  // east is positive longitude: a step east along the equator, seen from above the north pole, goes counterclockwise
  const e = scene.byId.earth, a = posOf(e, 0, 10), c = posOf(e, 0, 11);
  assert.ok(v3.dot(v3.cross(v3.sub(a, e.c), v3.sub(c, e.c)), e.axis) > 0);
});

test('the date line: 180 and -180 are one place, read as 180 with neither letter', () => {
  const e = sol().byId.earth;
  nearV(posOf(e, 10, 180), posOf(e, 10, -180), 1e-6);
  assert.equal(wrapLon(-180), 180); assert.equal(wrapLon(190), -170); assert.equal(wrapLon(-190), 170); assert.equal(wrapLon(540), 180);
  assert.equal(fmtLatLon(10, 180, 2), '10.00°N 180.00°');
  assert.equal(fmtLatLon(10, -179.9999, 2), '10.00°N 180.00°');
  assert.equal(fmtLatLon(10, 179.999, 1), '10.0°N 180.0°');
  assert.equal(fmtLatLon(0, 0, 1), '0.0° 0.0°');
  assert.equal(fmtLatLon(-12.3456, -101.2301, 3), '12.346°S 101.230°W');
  assert.equal(fmtLatLon(12.345, 101.23, 3), '12.345°N 101.230°E');
  const q = latLonOf(e, posOf(e, 5, 179.99999)); assert.ok(q.lon > 179.9);
});

test('the readout\'s precision grows as you come down: none from high orbit, a meter or so on the ground', () => {
  const e = sol().byId.earth, steps = [e.R * 2, 20000, 2000, 500, 50, 10, 1, 0.1, 0].map((a) => decimalsFor(e, a));
  assert.equal(steps[0], 0, 'high orbit');
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] >= steps[i - 1], `${steps}`);
  assert.equal(decimalsFor(e, 10), 3, 'a 10 km glide');
  assert.equal(decimalsFor(e, 0), 5, 'on the ground: a meter');
  assert.ok(decimalsFor(sol().byId.mars, 0) <= 5);
  // (the last decimal is worth about a meter on the Earth, and the string is compact)
  assert.ok(fmtLatLon(-33.12345, -101.12345, 5).length <= 24);
});

test('coordsAt: hidden in deep space and at a star, shown inside a world\'s orbital range, the digits by height', () => {
  const scene = sol(), e = scene.byId.earth, sun = scene.bodies.find((b) => b.kind === 'star');
  assert.equal(coordsAt(scene, v3.add(e.c, v3.mul(v3.norm([1, 1, 1]), e.R * (COORD_RANGE + 0.5)))), null, 'beyond the range');
  assert.equal(coordsAt(scene, v3.add(sun.c, [sun.R * 2, 0, 0])), null, 'a star has no coordinates');
  const hi = coordsAt(scene, posOf(e, 12.4, -101.4, e.R * 1.5)), h0 = Math.max(0, relief(e, dirOf(e, 12.5, -101.25))), lo = coordsAt(scene, posOf(e, 12.5, -101.25, h0 + 0.5)), ground = coordsAt(scene, posOf(e, 12.5, -101.25, h0)); // (heights are over the ground below)
  assert.equal(hi.body, e); assert.equal(hi.text, '12°N 101°W');
  assert.match(lo.text, /^12\.5\d{3,4}°N 101\.25\d{2,3}°W$/);
  assert.equal(ground.text, '12.50000°N 101.25000°W');
  // (deep space: nothing near any world)
  assert.equal(coordsAt(scene, [1e12, 0, 0]), null);
});

test('the HUD line sits under the heading box, centered, and nothing without a place', () => {
  const rects = [], ctx = { fillStyle: '', fillRect(x, y, w, h) { rects.push({ x, y, w, h }); } };
  coordsLine(ctx, null, 4); assert.equal(rects.length, 0);
  const bottom = coordsLine(ctx, { text: '12.345°N 101.230°W' }, 4);
  assert.ok(rects.length > 20);
  // the compass tape at y 4: its heading box stands at y 16..24 (compass(): y + 12, 8 high); the line starts below it
  assert.ok(Math.min(...rects.map((r) => r.y)) >= 4 + 20, 'under the heading box');
  assert.equal(bottom, 4 + 22 + 9);
  const xs = rects.map((r) => r.x), mid = (Math.min(...xs) + Math.max(...rects.map((r) => r.x + r.w))) / 2;
  assert.ok(Math.abs(mid - 160) <= 2, `centered ${mid}`);
  assert.ok(GLYPHS['°'], 'the HUD font has a degree sign'); assert.equal(textWidth('12°N'), textWidth('12AN'), 'as wide as any other glyphs');
});

test('the world map\'s readout: the cursor\'s coordinates over the ball, yours when you\'re near, and the graticule on request', () => {
  const scene = sol(), e = scene.byId.earth, size = { w: 640, h: 360 };
  let fills = 0;
  const ctx = new Proxy({}, { get(o, k) { if (k === 'createImageData' || k === 'getImageData') return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }); if (k === 'measureText') return () => ({ width: 1 }); if (k === 'fillRect' || k === 'lineTo') return () => { fills++; }; if (k in o) return o[k]; return () => {}; }, set(o, k, v) { o[k] = v; return true; } });
  globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return ctx; } };
  const ship = { p: posOf(e, -20, 30, 800), f: [1, 0, 0], v: null };
  const run = (extra = {}, ui = {}) => {
    const map = { scene, texSeed: scene.texSeed, t: 0, marks: [], ship, bookmarked: new Set(), describe: (it) => [String(it.name || it.id), 'x'], charted: {}, ...extra };
    const u = { focus: worldFocus(scene, 'earth'), cursorOn: true, ...ui }; fills = 0;
    drawWorldFocus(ctx, map, u, null, size);
    return { u, fills };
  };
  const a = run();
  // (no pan: the ball's middle is under the cursor, which is the point facing the camera)
  const F = a.u.focus, cp = Math.cos(F.pitch), o = [cp * Math.sin(F.yaw), -cp * Math.cos(F.yaw), Math.sin(F.pitch)], face = latLonOf(e, v3.add(e.c, v3.mul(o, e.R)));
  const m = /^(\d+(?:\.\d+)?)°([NS])? (\d+(?:\.\d+)?)°([EW])?$/.exec(a.u.readout.cursor);
  assert.ok(m, a.u.readout.cursor);
  close((m[2] === 'S' ? -1 : 1) * Number(m[1]), face.lat, 0.5, 'the middle\'s latitude'); close((m[4] === 'W' ? -1 : 1) * Number(m[3]), face.lon, 0.5, 'the middle\'s longitude');
  const yq = coordsAt(scene, ship.p);
  assert.equal(a.u.readout.you.slice(0, 3), yq.text.slice(0, 3));
  assert.ok(/°S /.test(a.u.readout.you) && /°E$/.test(a.u.readout.you), a.u.readout.you);
  // off the ball: nothing under the cursor; far from the world: nothing of yours
  assert.equal(run({}, { cur: { x: 5, y: 150 } }).u.readout.cursor, null);
  assert.equal(run({ ship: { p: posOf(e, 0, 0, e.R * 10), f: [1, 0, 0] } }).u.readout.you, null);
  // latLonOnBall: the disk's middle is what faces the camera; off the disk, none
  const cam = { r: [1, 0, 0], u: [0, 0, 1], f: [0, 1, 0] }; // looking along +y: the near side is -y
  const mid = latLonOnBall(e, cam, 0, 0), want = latLonOf(e, v3.add(e.c, [0, -e.R, 0]));
  close(mid.lat, want.lat, 1e-6); close(mid.lon, want.lon, 1e-6);
  assert.equal(latLonOnBall(e, cam, 1.1, 0), null);
  // the graticule: more lines when it's on
  assert.ok(run({ grid: true }).fills > run({ grid: false }).fills + 50, 'the lines are drawn');
});
