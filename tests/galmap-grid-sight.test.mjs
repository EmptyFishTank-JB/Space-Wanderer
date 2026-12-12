// The galaxy map's sight lies in the grid and nowhere else: over a star it closes round the star's stem foot, on the
// grid, whether the star is high above it or far below, from the first frame and all the way as it slides from one
// foot to the next; the controller's and the keys' picks go by the stem's foot, a mouse click by the star itself too.
// And the realistic view: no faction rings turning round the settled stars, each star a glint in its own light's color
// with a cross flare by its brightness, kept with the record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sightStep, flatSight, drawGalaxy, MAP_PICK_R } from '../src/flight/panels.js';
import { drawMwStars } from '../src/flight/galmw.js';
import { GLINT, starGlint, starLook, glintPixels, galViewOf, GAL_VIEWS, pickAt } from '../src/flight/galview.js';
import { newProfile, saveProfile, loadProfile } from '../src/flight/career.js';

const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
/** A canvas that draws nothing and keeps every filled rectangle: { x, y, w, h, style }. */
function fakeCtx() {
  const fills = [], t = { fills, fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1, globalCompositeOperation: '', imageSmoothingEnabled: false, font: '',
    fillRect(x, y, w, h) { fills.push({ x, y, w, h, style: t.fillStyle }); }, getTransform: () => ({ a: 1 }), measureText: () => ({ width: 0 }) };
  return new Proxy(t, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
}
const rgbOf = (style) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(style); return m ? [+m[1], +m[2], +m[3]] : null; };

test('the sight never leaves the grid: on a star high above or far below, it closes round its stem foot', () => {
  for (const star of [{ pos: [3, 4, 40] }, { pos: [-5, 2, -30] }]) {
    const cam = { dist: 26 }, z0 = 6;
    let s = sightStep(cam, null, [0, 0, 6], z0, 0);
    assert.equal(s.P[2], z0, 'on the grid from the first frame');
    for (let t = 16; t <= 2000; t += 16) {
      s = sightStep(cam, star, [0, 0, 6], z0, t);
      assert.equal(s.P[2], z0, `at ${t} ms: in the grid, never at the star's height`);
    }
    assert.ok(Math.hypot(s.P[0] - star.pos[0], s.P[1] - star.pos[1]) < 1e-3 && s.k > 0.99, 'round the foot, split into brackets');
    // (drawn: every point of it in the grid's plane, its brackets' middle on the foot)
    const pts = [];
    flatSight(fakeCtx(), (p) => { pts.push(p); return { x: p[0], y: p[1] }; }, s.P, 0.5, 0.8, 1, [255, 255, 255]);
    assert.ok(pts.length > 0 && pts.every((p) => p[2] === z0), 'flat in the grid');
    const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    assert.ok(near(mx, star.pos[0], 1e-3) && near(my, star.pos[1], 1e-3), `middle (${mx}, ${my}) on the foot`);
  }
});

test('from one foot to the next it slides along the grid, the grid gliding up or down under it', () => {
  const cam = { dist: 26 }, a = { pos: [0, 0, 20] }, b = { pos: [6, -3, -15] };
  for (let t = 0; t <= 1000; t += 16) sightStep(cam, a, [0, 0, 0], 19, t);
  for (let t = 1016, i = 0; t <= 3000; t += 16, i++) {
    const z0 = 19 + (-16 - 19) * Math.min(1, i / 60); // (the grid easing down to 1 ly under the next pick)
    const s = sightStep(cam, b, [0, 0, 0], z0, t);
    assert.equal(s.P[2], z0, 'always in the grid as it is that frame');
  }
  assert.ok(Math.hypot(cam.sightP[0] - 6, cam.sightP[1] + 3) < 1e-3);
});

test("the sight and the controller pick by the stem's foot; the mouse by the star where it is too", () => {
  // (a star high over the grid: its dot at the middle, its foot well down the screen)
  const high = { id: 'h', at: [100, 100], foot: [100, 160] }, low = { id: 'l', at: [140, 60], foot: [104, 104] }, gone = { id: 'x', hidden: true, at: [100, 100], foot: [100, 100] };
  const stars = [gone, high, low];
  assert.equal(pickAt(stars, 100, 100, MAP_PICK_R), low, 'the foot near the sight, not the dot');
  assert.equal(pickAt(stars, 100, 100, MAP_PICK_R, true), high, 'a click on the star itself, off the grid');
  assert.equal(pickAt(stars, 100, 158, MAP_PICK_R, true), high, 'or on its foot');
  assert.equal(pickAt([high], 100, 100, MAP_PICK_R), null, 'nothing but feet for the sight');
});

/** An old-galaxy map frame: a star above the grid and one below, both settled, the camera over the picked one's foot. */
function oldMap(realistic, focusOn) {
  const mk = (id, pos, cls) => ({ id, pos, cls, color: [255, 181, 108], d: 5, fuel: 0.1, reach: true, inhabited: true, faction: 'meridian', station: true, scoop: true, name: id.toUpperCase(), lines: null, raw: {} });
  const stars = [mk('up', [2, 1, 4], 'M'), mk('down', [-3, -2, -5], 'B')];
  const gal = { here: { name: 'Home', pos: [0, 0, 0] }, stars, range: 8, fuelRange: 6, far: false, regions: null, haze: null, filter: '', shown: 2, route: null, lanes: null, preview: null, t: 1, marks: [], realistic };
  const pick = stars.findIndex((s) => s.id === focusOn);
  const ui = { cam: { focus: [stars[pick].pos[0], stars[pick].pos[1], 0], yaw: 0.45, pitch: 0.55, dist: 14 }, sel: pick };
  return { gal, ui };
}
test('drawn: the sight snaps to the foot under the camera, in the grid, for a star above it and one below', () => {
  for (const id of ['up', 'down']) {
    const { gal, ui } = oldMap(false, id);
    for (let i = 0; i < 40; i++) { if (i) ui.cam.sightT -= 50; drawGalaxy(fakeCtx(), gal, ui, null, null, { w: 426, h: 240 }); }
    const s = gal.stars[ui.sel];
    assert.equal(gal.over, s, `the sight on ${id}'s foot`);
    assert.ok(near(ui.cam.sightP[2], 0) && near(ui.cam.sightP[0], s.pos[0], 1e-3) && near(ui.cam.sightP[1], s.pos[1], 1e-3), JSON.stringify(ui.cam.sightP));
    assert.ok(s.at && s.foot && Math.abs(s.at[1] - s.foot[1]) > 3, 'the star itself off the grid, on its stem');
  }
});

test("the realistic view: no rings turning round the settled stars, each star in its own light's color", () => {
  const look = (realistic) => {
    const ctx = fakeCtx(), { gal, ui } = oldMap(realistic, 'up');
    gal.marker = 'dots'; // (the default mark is the colored footprint now; this test is of the turning dots)
    drawGalaxy(ctx, gal, ui, null, null, { w: 426, h: 240 });
    const s = gal.stars[0], r = (f) => Math.hypot(f.x - s.at[0], (f.y - s.at[1]) / 0.8);
    const ring = ctx.fills.filter((f) => f.w === 1 && f.h === 1 && r(f) > 1.8 && r(f) < 4.6 && (rgbOf(f.style) || []).join() === '120,200,255');
    const mid = ctx.fills.filter((f) => f.x === Math.round(s.at[0]) && f.y === Math.round(s.at[1])).map((f) => (rgbOf(f.style) || []).join());
    return { ring: ring.length, mid };
  };
  const std = look(false), real = look(true);
  assert.ok(std.ring >= 3, `the standard view's ring (${std.ring})`);
  assert.equal(real.ring, 0, 'no ring in the realistic view');
  assert.ok(real.mid.includes(GLINT.M.c.join()), `the red dwarf red: ${JSON.stringify(real.mid)}`);
});

test("the realistic view in the Milky Way's picture: glints by class, a flare by brightness, no rings", () => {
  const w = 200, h = 160;
  const draw = (realistic) => {
    const R = { data: new Float32Array(w * h * 4), w, h, x0: 0, y0: 0 };
    const mk = (id, x, cls) => ({ id, pos: [x, 0, 0], cls, color: [200, 200, 200], reach: true, inhabited: true, faction: 'meridian', vis: 1, exempt: false });
    const gal = { realistic, t: 0, lanes: null, stars: [mk('o', -40, 'O'), mk('g', 0, 'G'), mk('m', 40, 'M')], mw: { view: { MW: w, H: h + 20, center: [0, 0, 0] }, stems: 0, laneA: 0, marker: 'dots' } }; // (marker: the turning dots, no longer the default)
    drawMwStars(R, gal, { cam: { dist: 30 }, sel: -1 }, null, (p) => ({ x: 100 + p[0], y: 80 - p[1], z: 30 }), 0);
    return { R, gal };
  };
  const at = (R, x, y) => { const o = (y * w + x) * 4; return [R.data[o], R.data[o + 1], R.data[o + 2]]; };
  const lit = (R, x, y) => at(R, x, y).some((v) => v > 1);
  // the standard view's turning dots, three pixels out round each settled star (off its own cross); none in the realistic
  const ringLit = (R) => {
    let n = 0;
    for (const cx of [60, 100, 140]) for (let y = 75; y <= 85; y++) for (let x = cx - 5; x <= cx + 5; x++) if (x !== cx && y !== 80 && Math.hypot(x - cx, y - 80) > 2.3 && lit(R, x, y)) n++; // (beyond the star's own disc: the realistic view draws stars by size)
    return n;
  };
  const { R: S } = draw(false), { R: Q, gal } = draw(true);
  assert.ok(ringLit(S) >= 6, `rings in the standard view (${ringLit(S)})`);
  assert.equal(ringLit(Q), 0, 'none in the realistic view');
  for (const s of gal.stars) {
    const x = Math.floor(s.at[0]), y = Math.floor(s.at[1]), c = at(Q, x, y), g = GLINT[s.cls].c;
    assert.ok(c.every((v, i) => near(v / c[0], g[i] / g[0], 1e-3)), `${s.cls} in its own color: ${c} against ${g}`);
    // (the cross: as far out as its brightness says, and no farther; a dim star just a pixel either side)
    const L = starLook(s, 30), n = Math.max(1, Math.floor(L.rad) + L.n); // (the flare starts at the star's disc: src/flight/galview.js starLook)
    for (let i = 1; i <= 4; i++) assert.equal(lit(Q, x + i, y) && lit(Q, x, y - i), i <= n, `${s.cls} flare at ${i}`);
  }
});

test('the glints by class: blue-white hot stars, yellow G, orange K, red M; brighter classes flare farther', () => {
  const blue = (c) => c[2] > c[0], warm = (c) => c[0] > c[2] + 40;
  for (const k of ['O', 'B', 'A']) assert.ok(blue(GLINT[k].c), k);
  assert.ok(GLINT.G.c[0] > GLINT.G.c[2] && GLINT.G.c[1] > GLINT.G.c[2] + 60, 'G yellow');
  assert.ok(warm(GLINT.K.c) && GLINT.K.c[1] > GLINT.M.c[1] && warm(GLINT.M.c), 'K orange, M red');
  assert.ok(GLINT.O.n > GLINT.G.n && GLINT.G.n > GLINT.M.n && GLINT.G.a > GLINT.M.a);
  // (farther from the camera, shorter flares, down to a single pixel)
  assert.ok(starGlint('O', 50).n === GLINT.O.n - 1 && starGlint('O', 100).n === GLINT.O.n - 2 && starGlint('M', 50).n === -1);
  assert.equal(glintPixels(-1).length, 1);
  assert.equal(glintPixels(0).length, 5);
  assert.equal(glintPixels(3).length, 13);
});

test("the map's view is kept with the record: realistic stays realistic between visits", () => {
  assert.deepEqual(GAL_VIEWS, ['standard', 'realistic']);
  assert.equal(galViewOf(undefined), 'standard');
  assert.equal(galViewOf('nonsense'), 'standard');
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const p = newProfile();
  assert.equal(galViewOf(p.galMapView), 'standard', 'a new record: the standard view');
  p.galMapView = 'realistic';
  saveProfile(p, storage);
  assert.equal(galViewOf(loadProfile(storage).galMapView), 'realistic');
});
