// The 3D orrery's stars (each kind its own picture), the habitable zone's band, and the locked-center view: panning the look-at point.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { stationsIn, basesIn } from '../src/space/ports.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { drawOrrery3d, drawWorldFocus, worldFocus, orreryCenter } from '../src/flight/sysmap.js';
import { habitableZone, starKind, paintStar3d, tempColor, paintZone, companionOf } from '../src/flight/sysmap-star.js';

// a canvas that keeps the last image put on it, and a 2D context that takes every other call
const fakeCtx = (cv = null) => new Proxy({}, {
  get(o, k) {
    if (k === 'createImageData') return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'putImageData') return (img) => { if (cv) cv.img = img; };
    if (k === 'measureText') return () => ({ width: 1 });
    if (k in o) return o[k];
    return () => {};
  },
  set(o, k, v) { o[k] = v; return true; },
});
globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return fakeCtx(this); } };

const px = (res, x, y) => { const n = res.canvas.img.width, o = (y * n + x) * 4, d = res.canvas.img.data; return [d[o], d[o + 1], d[o + 2], d[o + 3]]; };
const cam = { r: [1, 0, 0], u: [0, 0.5, 0.866], f: [0, -0.866, 0.5] }; // (looking down on it from the south, 30 degrees up)
const star = (cls, extra = {}) => ({ id: `s-${cls}`, seed: 7, b: { cls, tempK: 5800, color: '#fff4ea', radiusSun: 1, lum: 1, ...extra } });

test('the habitable zone is the band that gets 1.1 to 0.53 of the Sun\'s flux: sqrt(L/1.1) to sqrt(L/0.53) AU', () => {
  const z = habitableZone(star('G'));
  assert.ok(Math.abs(z.inner - Math.sqrt(1 / 1.1)) < 1e-9 && Math.abs(z.outer - Math.sqrt(1 / 0.53)) < 1e-9);
  const m = habitableZone(star('M', { lum: 0.01 }));
  assert.ok(Math.abs(m.inner - 0.0953) < 1e-3 && Math.abs(m.outer - 0.1374) < 1e-3, 'a red dwarf\'s is close in');
  assert.ok(habitableZone(star('F', { lum: 4 })).inner > 1.9, 'a hotter star\'s is farther out');
  assert.equal(habitableZone(star('BH', { lum: 0 })), null);
  assert.equal(habitableZone(star('N', { lum: 0.001 })), null, 'no warmth from a neutron star');
  assert.equal(habitableZone(star('N', { variant: 'PSR', lum: 0.001 })), null);
  assert.equal(habitableZone(star('L', { lum: 0 })), null);
});

test('each kind of star has its own picture', () => {
  assert.deepEqual(['BH', 'N', 'D', 'G', 'L'].map((c) => starKind(star(c))), ['bh', 'neutron', 'wd', 'star', 'brown']);
  assert.equal(starKind(star('N', { variant: 'PSR' })), 'pulsar');
  assert.equal(starKind(star('M', { variant: 'RG' })), 'giant');
  assert.equal(starKind(star('O', { variant: 'WR' })), 'wr');
  assert.ok(tempColor(3000)[0] > tempColor(3000)[2] && tempColor(20000)[2] >= tempColor(20000)[0], 'cool red, hot blue');
  // an ordinary star: a bright ball, a corona round it
  const sun = paintStar3d(star('G'), 20, 1, cam), n = sun.canvas.img.width;
  assert.equal(n, 2 * sun.ext + 1);
  assert.ok(px(sun, sun.ext, sun.ext)[3] === 255 && px(sun, sun.ext, sun.ext)[0] > 120, 'a lit ball');
  assert.ok(px(sun, sun.ext + 24, sun.ext)[3] > 5 && px(sun, sun.ext + 24, sun.ext)[3] < 200, 'a corona past the limb');
  // a black hole: a black ball, the disk around it
  const bh = paintStar3d(star('BH', { lum: 0, tempK: 0, color: '#000000' }), 6, 1, cam, [0, 0, 1]), c = bh.ext;
  assert.deepEqual(px(bh, c, c).slice(0, 3).map((v) => Math.round(v)), [0, 0, 0]);
  assert.equal(px(bh, c, c)[3], 255);
  assert.ok([...Array(40)].some((_, i) => px(bh, c + 8 + (i % 14), c - 20 + i)[3] > 40), 'a disk beyond the shadow');
  // a pulsar: a tiny bright ball and its beams (some light well out of the ball, along a line through it)
  const ps = paintStar3d(star('N', { variant: 'PSR', tempK: 300000 }), 3, 0.3, cam, [0, 0, 1]);
  assert.ok(px(ps, ps.ext, ps.ext)[0] > 200);
  let far = 0;
  for (let y = 0; y < 2 * ps.ext + 1; y++) for (let x = 0; x < 2 * ps.ext + 1; x++) if (Math.hypot(x - ps.ext, y - ps.ext) > 14 && px(ps, x, y)[3] > 30) far++;
  assert.ok(far > 10, 'beams');
  // a white dwarf: small, bright, hot-colored
  const wd = paintStar3d(star('D', { tempK: 15000, radiusSun: 0.01 }), 2, 1, cam);
  assert.ok(px(wd, wd.ext, wd.ext)[2] > 200);
});

test('the band: soft green on the plane, nothing outside the zone', () => {
  const C = [0, -8, 6], f = v3.norm(v3.mul(C, -1)), r = v3.norm(v3.cross(f, [0, 0, 1])), u = v3.cross(r, f);
  const cv = paintZone({ inner: 2, outer: 4 }, { C, r, u, f, foc: 150, cx: 100, cy: 80 }, 200, 160, 14), img = cv.img, at = (x, y) => img.data[(y * 200 + x) * 4 + 3];
  // (the middle of the screen looks at the origin: inside the star's hole, clear; a pixel through the zone's middle is lit)
  assert.equal(at(100, 80 - 14), 0);
  let lit = 0, green = true;
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] > 0) { lit++; if (!(img.data[i + 1] > img.data[i] && img.data[i + 1] > img.data[i + 2])) green = false; if (img.data[i + 3] > 0.25 * 255) green = false; }
  assert.ok(lit > 500 && green, 'a translucent green band');
  assert.equal(paintZone(null, { C, r, u, f, foc: 150, cx: 100, cy: 80 }, 200, 160, 14), null);
});

const s = fresh('sysmap-star'), seed = s.space.galaxySeed;
const busy = [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 300, data.space)].find((c) => stationsIn(seed, c.id, data.space).length >= 1 && basesIn(seed, c.id, data.space).length >= 1);
const size = { w: 640, h: 360 }, mapOf = (scene) => ({ scene, texSeed: scene.texSeed, t: 2, marks: [], ship: { p: v3.add(scene.station ? scene.station.c : [1e5, 0, 0], [5, 0, 0]), f: [1, 0, 0], v: [0, 2, 1] }, bookmarked: new Set(), describe: (it) => [String(it.name || it.id), 'x'], charted: {} });

test('the 3D orrery draws every kind of star at its own place, with a companion, with and without the zone', () => {
  const kinds = { BH: { cls: 'BH', lum: 0, tempK: 0, color: '#000000', radiusSun: 3e-5 }, N: { cls: 'N', lum: 0.001, tempK: 3e5, radiusSun: 1.5e-5 }, PSR: { cls: 'N', variant: 'PSR', lum: 0.001, tempK: 3e5, radiusSun: 1.5e-5, spinS: 0.3 }, D: { cls: 'D', lum: 0.01, tempK: 14000, radiusSun: 0.012 }, WR: { cls: 'O', variant: 'WR', lum: 3e5, tempK: 8e4, radiusSun: 2 }, M: { cls: 'M', lum: 0.003, tempK: 3200, radiusSun: 0.3 }, L: { cls: 'L', lum: 1e-4, tempK: 1800, radiusSun: 0.1 } };
  for (const [k, over] of Object.entries(kinds)) {
    const scene = systemScene(seed, busy.id, data.space, 5e6);
    Object.assign(scene.star.b, over); scene.star.R = over.radiusSun * 695700;
    for (const hz of [true, false]) {
      const ui = { sel: 0 }, items = drawOrrery3d(fakeCtx(), { ...mapOf(scene), hz }, ui, null, size);
      assert.equal(items[0].kind, 'star', k);
      // close in on the star as far as it goes
      ui.o3.dist = 1; ui.o3.at = scene.star.c.slice();
      drawOrrery3d(fakeCtx(), { ...mapOf(scene), hz }, ui, 'star', size);
    }
  }
  // a companion is an item of its own, out in the plane at its separation
  const scene = systemScene(seed, busy.id, data.space, 5e6);
  scene.sys.star.companion = { cls: 'M', sepAU: 80, angle: 1, mass: 0.2, radiusSun: 0.3 };
  const ui = { sel: 0 }, items = drawOrrery3d(fakeCtx(), mapOf(scene), ui, null, size), ci = items.find((it) => it.kind === 'companion');
  assert.ok(ci && Math.abs(v3.len(ci.p) / 149597870.7 - 80) < 1e-6 && ci.p[2] === 0);
  assert.equal(companionOf(scene, 1).name, `${scene.sys.name} B`);
  ui.sel = items.indexOf(ci);
  drawOrrery3d(fakeCtx(), mapOf(scene), ui, null, size);
});

test('the look-at point stays where a pan put it (the camera is not pulled back to the pick), and the middle is the one fixed place', () => {
  const scene = systemScene(seed, busy.id, data.space, 5e6), map = mapOf(scene), ui = { sel: 0 };
  drawOrrery3d(fakeCtx(), map, ui, null, size);
  const there = [3e6, -2e6, 0];
  ui.o3.at = there.slice(); ui.follow = false; ui.sel = 1;
  for (let i = 0; i < 20; i++) drawOrrery3d(fakeCtx(), { ...map, t: map.t + i * 0.1 }, ui, null, size);
  assert.ok(v3.len(v3.sub(ui.o3.at, there)) < 1, 'held');
  ui.follow = true;
  for (let i = 0; i < 80; i++) drawOrrery3d(fakeCtx(), { ...map, t: map.t + 3 + i * 0.1 }, ui, null, size);
  assert.ok(v3.len(v3.sub(ui.o3.at, drawOrrery3d(fakeCtx(), map, ui, null, size)[ui.sel].p)) < 1e4, 'following again, it comes round to the pick');
  assert.deepEqual(orreryCenter(640, 360), [266, 181]);
});

test('a world\'s view slides under the locked middle when it is panned, and what it frames is let go of', () => {
  const scene = systemScene(seed, busy.id, data.space, 5e6), map = mapOf(scene), w = scene.bodies.find((b) => b.kind === 'planet');
  const ui = { focus: worldFocus(scene, w.id) };
  let things = drawWorldFocus(fakeCtx(), map, ui, null, size);
  const [cx, cy] = orreryCenter(size.w, size.h), at0 = things[0].at.slice();
  assert.ok(Math.abs(at0[0] - cx) < 1.5 && Math.abs(at0[1] - cy) < 1.5, 'the world is at the middle');
  const F = ui.focus, cp = Math.cos(F.pitch), f = v3.mul([cp * Math.sin(F.yaw), -cp * Math.cos(F.yaw), Math.sin(F.pitch)], -1), r = v3.norm(v3.cross(f, [0, 0, 1]));
  F.pan = v3.mul(r, 1.5); // (the middle slid 1.5 radii to the right: the world goes left)
  things = drawWorldFocus(fakeCtx(), map, ui, null, size);
  assert.ok(things[0].at[0] < at0[0] - 10, `the world moved left: ${at0[0]} to ${things[0].at[0]}`);
  assert.ok(Math.abs(things[0].at[0] - (cx - 1.5 * F.rpx)) < 2, 'by the slide in radii');
});
