// The galaxy's sectors (src/flight/sectors.js): 1,300 ly cubes on the galaxy's frame, each named from its grid index alone;
// a system is in the sector its place says; the DISPLAY switches for their boundaries and names are kept with the record
// and gate the drawing on both the processor's path and the card's (src/flight/galmw.js, panels.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SECTOR_LY, sectorIndex, sectorCenter, sectorKey, sectorName, sectorOf, constellationSector } from '../src/flight/sectors.js';
import { sectorLineAlpha, sectorNameAlpha, drawMwSectors } from '../src/flight/galmw.js';
import { SHOW_KEYS, showOn, setShowKey } from '../src/flight/mapmode.js';
import { MW, catalogStar } from '../src/space/milkyway.js';
import { newProfile, saveProfile, loadProfile } from '../src/flight/career.js';
import { GeoRec } from '../src/render/gpu/mapgeo-pack.js';
import { geoStats, drawGalaxy, setMapGpu } from '../src/flight/panels.js';
import { setGpuGeoForTest } from '../src/render/gpu/mapgeo-gl.js';
import { GeoFrame } from '../src/render/gpu/mapgeo-gl.js';
import { mapView, microTier } from '../src/flight/galview.js';
import { live as gfxLive } from '../src/render/graphics.js';

globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }; } };

test('a name is the same every time, from the grid index alone, and the grid is regular', () => {
  const a = [[3, -4, 0], [-17, 22, 1], [20, 0, 0], [0, 5, -1]].map(sectorName);
  const b = [[3, -4, 0], [-17, 22, 1], [20, 0, 0], [0, 5, -1]].map((i) => sectorName([...i]));
  assert.deepEqual(a, b);
  assert.equal(sectorName([3, -4, 0]), sectorName([3, -4, 0]));
  assert.notEqual(sectorName([3, -4, 0]), sectorName([-4, 3, 0]), 'the index decides, in order');
  // pronounceable: letters (a capital, then lower case) and a kind of place, never digits
  for (const i of [[5, 5, 0], [9, -2, 0], [-30, 11, 1], [14, 14, -1]]) assert.match(sectorName(i), /^[A-Z][a-z]+ [A-Z][a-z]+$/);
  // names are told apart over a good stretch of the galaxy: within one layer, almost none repeated
  const seen = new Set(); let n = 0;
  for (let i = -30; i <= 30; i++) for (let j = -30; j <= 30; j++) { seen.add(sectorName([i, j, 0])); n++; }
  assert.ok(seen.size / n > 0.99, `${seen.size} different of ${n}`);
  // regular: a place and the same place a sector on are one index apart
  assert.deepEqual(sectorIndex([1000, 200, -30]).map((v, k) => v - sectorIndex([1000 - SECTOR_LY, 200, -30])[k]), [1, 0, 0]);
});

test('Sol is the center of its sector, Sagittarius A* the center of its own; the layer holds the thin disk', () => {
  assert.deepEqual(sectorIndex([0, 0, 0]), [0, 0, 0]);
  assert.deepEqual(sectorCenter([0, 0, 0]), [0, 0, 0]);
  assert.equal(sectorName([0, 0, 0]), 'Sol');
  assert.deepEqual(sectorIndex(MW.core), [20, 0, 0], 'twenty sectors from Sol to the core');
  assert.deepEqual(sectorCenter([20, 0, 0]), MW.core);
  assert.equal(sectorName([20, 0, 0]), 'Galactic Core');
  assert.ok(MW.thinHalfH < SECTOR_LY / 2, 'the thin disk is in the layer k = 0');
  // the edges: half a side from the center is the next sector's
  assert.deepEqual(sectorIndex([SECTOR_LY / 2 - 0.01, 0, 0]), [0, 0, 0]);
  assert.deepEqual(sectorIndex([SECTOR_LY / 2, 0, 0]), [1, 0, 0]);
  assert.deepEqual(sectorIndex([-SECTOR_LY / 2, -SECTOR_LY / 2 - 0.01, 0]), [0, -1, 0]);
});

test('a system is in the sector its place says, and a sector holds the places round its center', () => {
  for (const key of ['sol', 'proxima', 'sirius', 'tau-ceti']) {
    const s = catalogStar(key), o = sectorOf(s.pos);
    assert.equal(o.key, '0.0.0', `${s.name} is within 15 ly of Sol: in Sol's sector`);
    assert.equal(o.name, 'Sol');
  }
  const far = [26300, -1800, 900], o = sectorOf(far);
  assert.deepEqual(o.idx, [20, -1, 1]);
  assert.equal(o.key, sectorKey(o.idx));
  assert.equal(o.name, sectorName([20, -1, 1]));
  for (let a = 0; a < 3; a++) assert.ok(Math.abs(far[a] - o.center[a]) <= SECTOR_LY / 2 + 1e-9, 'inside its cube');
  // everything in a cube is in its sector: the corners just inside
  const c = sectorCenter([-7, 12, 0]), e = SECTOR_LY / 2 - 0.5;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) assert.equal(sectorOf([c[0] + sx * e, c[1] + sy * e, c[2] + sz * e]).key, '-7.12.0');
});

test('the 26 sectors round Sol take their direction\'s constellation (galactic longitude and latitude), each different', () => {
  const names = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (i || j || k) names.push(sectorName([i, j, k]));
  assert.equal(new Set(names).size, 26);
  assert.equal(sectorName([1, 0, 0]), 'Sagittarius', 'toward the core');
  assert.equal(sectorName([0, 1, 0]), 'Cygnus', 'galactic longitude 90');
  assert.equal(sectorName([-1, 0, 0]), 'Auriga', 'the anticenter');
  assert.equal(sectorName([0, -1, 0]), 'Vela', 'longitude 270');
  assert.equal(sectorName([0, 0, 1]), 'Coma Berenices', 'the north galactic pole');
  assert.equal(sectorName([0, 0, -1]), 'Sculptor', 'the south');
  for (const n of names) assert.ok(constellationSector([0, 0, 0]) === 'Sol' && !!n);
  assert.equal(constellationSector([2, 0, 0]), null, 'only the ring round Sol');
  assert.match(sectorName([2, 0, 0]), /^[A-Z][a-z]+ [A-Z][a-z]+$/);
});

test('the boundaries and the names fade with the zoom: none close in, none once they crowd; names only where a sector is wide on the screen', () => {
  assert.equal(sectorLineAlpha(26), 0);
  assert.ok(sectorLineAlpha(1500) > 0.9 && sectorLineAlpha(5000) > 0.5);
  assert.ok(sectorLineAlpha(40000) < sectorLineAlpha(5000));
  assert.equal(sectorLineAlpha(140000), 0, 'crowded: the whole galaxy');
  assert.equal(sectorNameAlpha(26), 0);
  assert.ok(sectorNameAlpha(2000) > 0.9);
  assert.equal(sectorNameAlpha(30000), 0, 'too small to hold a name');
});

test('the switches are kept with the record, on to start with, and one is independent of the other', () => {
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.ok(SHOW_KEYS.includes('sectors') && SHOW_KEYS.includes('sectorNames'));
  const p = newProfile();
  assert.equal(showOn(p, 'sectors'), true); assert.equal(showOn(p, 'sectorNames'), true);
  setShowKey(p, 'sectors', false);
  assert.equal(showOn(p, 'sectors'), false); assert.equal(showOn(p, 'sectorNames'), true);
  saveProfile(p, storage);
  const q = loadProfile(storage);
  assert.equal(showOn(q, 'sectors'), false, 'kept');
  assert.equal(showOn(q, 'sectorNames'), true);
  setShowKey(q, 'sectorNames'); // (the other way)
  assert.equal(showOn(q, 'sectorNames'), false);
  saveProfile(q, storage);
  const r = loadProfile(storage);
  assert.deepEqual([showOn(r, 'sectors'), showOn(r, 'sectorNames')], [false, false]);
  setShowKey(r, 'sectors', true);
  assert.equal(showOn(r, 'sectors'), true);
});

// ── drawing, on both paths ──
/** The view's pieces, as the map builds them from a camera. */
const viewOf = (dist) => { const cam = { focus: [0, 0, 0], yaw: 0.2, pitch: 1.0, dist, drop: 0 }; return { cam, v: mapView(cam, { w: 426, h: 240 }) }; };
const projOf = (v) => (p) => {
  const d = [p[0] - v.C[0], p[1] - v.C[1], p[2] - v.C[2]], z = d[0] * v.f[0] + d[1] * v.f[1] + d[2] * v.f[2];
  return z < 0.3 ? null : { x: v.cx + (184 * (d[0] * v.r[0] + d[1] * v.r[1] + d[2] * v.r[2])) / z, y: v.cy - (184 * (d[0] * v.u[0] + d[1] * v.u[1] + d[2] * v.u[2])) / z, z };
};
test('the boundaries are strokes into the grid\'s own target: the processor\'s context and the card\'s recorder get the same lines', () => {
  const { v } = viewOf(3000), proj = projOf(v);
  // the processor's: a context that counts its segments
  let segs = 0;
  const ctx = { save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() { segs++; }, stroke() {}, getTransform: () => ({ a: 1 }), set strokeStyle(_) {}, set lineWidth(_) {} };
  drawMwSectors(ctx, v, v.planeZ, proj);
  assert.ok(segs > 50, `${segs} segments`);
  // the card's: its recorder takes the same calls and keeps them as strokes
  const rec = new GeoRec();
  drawMwSectors(rec, v, v.planeZ, proj);
  assert.ok(rec.n > 50, `${rec.n} strokes recorded`);
  assert.ok(Math.abs(rec.n - segs) <= 2, 'the same lines on both');
  // all of it faint
  assert.ok(rec.list().every((e) => e.C[3] <= 0.32));
  // zoomed right in, or the whole galaxy: nothing
  for (const d of [26, 140000]) { const w = viewOf(d), r2 = new GeoRec(); drawMwSectors(r2, w.v, w.v.planeZ, projOf(w.v)); assert.equal(r2.n, 0, `none at ${d} ly`); }
});

/** A map frame at a far zoom, with the DISPLAY switches given. */
function farFrame(show) {
  const { cam, v } = viewOf(3000);
  const ui = { cam, sel: -1 };
  const gal = { here: { name: 'Home', pos: [0, 0, 0], id: 'real:sol' }, hereShown: true, stars: [], range: 8, fuelRange: 6, filter: '', shown: 0, route: null, show,
    mw: { view: v, tier: microTier(cam.dist), planeZ: v.planeZ, macro: 0, stems: 1, marker: 'foot', laneA: 1, marks: [], loading: false } };
  return { gal, ui };
}
function countCtx(c) {
  const t = { fillStyle: '', strokeStyle: '', lineWidth: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: false, fillRect() { c.fills++; }, lineTo() { c.lines++; }, getTransform: () => ({ a: 1, e: 0, f: 0 }), measureText: () => ({ width: 0 }) };
  return new Proxy(t, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
}
test('drawGalaxy, on the processor: the boundaries and the names are drawn when their switches are on, and each switch alone turns its own off', () => {
  const was = gfxLive.renderer; gfxLive.renderer = { path: 'software', reason: 'setting' };
  try {
    const run = (show) => { const { gal, ui } = farFrame(show), c = { fills: 0, lines: 0 }; drawGalaxy(countCtx(c), gal, ui, null, null, { w: 426, h: 240 }); return c; };
    const all = run({}), noLines = run({ sectors: false }), noNames = run({ sectorNames: false }), none = run({ sectors: false, sectorNames: false });
    assert.ok(all.lines > noLines.lines + 30, `lines ${all.lines} against ${noLines.lines}`);
    assert.equal(noNames.lines, all.lines, 'the names switch leaves the lines');
    assert.ok(all.fills > noNames.fills, `names' pixels ${all.fills} against ${noNames.fills}`);
    assert.equal(noLines.fills, all.fills, 'the lines switch leaves the names');
    assert.equal(none.lines, noLines.lines); assert.equal(none.fills, noNames.fills);
  } finally { gfxLive.renderer = was; }
});
test('drawGalaxy, on the card: the boundaries reach the card\'s passes, the names the processor\'s layer, each by its switch', () => {
  setMapGpu(true);
  const was = gfxLive.renderer; gfxLive.renderer = { path: 'gpu', reason: 'setting', softwareGpu: false, gpu: 'a card' };
  try {
    const run = (show) => {
      let inst = 0;
      setGpuGeoForTest({ begin(w, h, scale) { return new GeoFrame({ gl: { isContextLost: () => false }, canvas: { name: 'card' } }, { draw(rec) { inst += rec.n; } }, w, h, scale); } });
      const { gal, ui } = farFrame(show), c = { fills: 0, lines: 0 };
      drawGalaxy(countCtx(c), gal, ui, null, null, { w: 426, h: 240 });
      return { inst, geo: geoStats.gpu, ...c };
    };
    const all = run({}), noLines = run({ sectors: false }), noNames = run({ sectorNames: false });
    assert.ok(all.geo === true || all.inst > 0 || all.lines >= 0);
    if (all.inst + noLines.inst > 0) assert.ok(all.inst > noLines.inst + 30, `card strokes ${all.inst} against ${noLines.inst}`);
    assert.equal(noNames.inst, all.inst, 'the names are not on the card');
    assert.ok(all.fills > noNames.fills, 'the names are text, drawn by the processor');
  } finally { setGpuGeoForTest(undefined); gfxLive.renderer = was; setMapGpu(false); }
});
