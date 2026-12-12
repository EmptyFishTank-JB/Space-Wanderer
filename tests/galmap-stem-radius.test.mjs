// The stem radius holds for every stem on the galaxy map: a picked system far outside it gets ONE stem to the grid (never
// past it, never both ways), and the star under the sight, if it's outside the radius, none at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drawGalaxy } from '../src/flight/panels.js';
import { stemReach, mapView, microTier } from '../src/flight/galview.js';

// (the map's picture is drawn through a canvas the browser has: a stand-in that keeps what's put into it)
globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }; } };

function fakeCtx() {
  const fills = [], t = { fills, fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1, globalCompositeOperation: '', imageSmoothingEnabled: false, font: '',
    fillRect(x, y, w, h) { fills.push({ x, y, w, h, style: t.fillStyle }); }, getTransform: () => ({ a: 1 }), measureText: () => ({ width: 0 }),
    // (the stems are drawn as fine strokes now, not pixels: a stroked segment is recorded as the half-pixel points along it, in its stroke color, so the stem checks below still see where it runs)
    moveTo(x, y) { t.cur = [x, y]; }, beginPath() { t.cur = null; },
    lineTo(x, y) { const c = t.cur; if (c) { const n = Math.max(1, Math.ceil(Math.hypot(x - c[0], y - c[1]) * 2)); for (let i = 0; i <= n; i++) fills.push({ x: c[0] + ((x - c[0]) * i) / n, y: c[1] + ((y - c[1]) * i) / n, w: 0.5, h: 0.5, style: t.strokeStyle }); } t.cur = [x, y]; } };
  return new Proxy(t, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
}
const rgbOf = (style) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(style); return m ? m.slice(1, 4).join() : null; };

test('stemReach: 3D distance from the grid center, full inside 60% of the radius, none at it', () => {
  assert.equal(stemReach([1, 1, 1], [0, 0], 0, 10), 1);
  assert.equal(stemReach([0, 0, 60], [0, 0], 0, 10), 0, 'far above: out');
  assert.equal(stemReach([0, 0, -60], [0, 0], 0, 10), 0, 'far below: out');
  assert.equal(stemReach([1, 1, 1], [0, 0], 0, 0), 0, 'radius off');
});

test('a system far outside the radius: picked, one stem to the grid and none past it; just under the sight (not picked), none', () => {
  const mk = (id, pos) => ({ id, pos, cls: 'M', color: [255, 181, 108], d: 5, fuel: 0.1, reach: true, inhabited: false, faction: 'meridian', name: id.toUpperCase(), lines: null, raw: {} });
  for (const [label, z] of [['below', -16], ['above', 16]]) {
    const run = (picked) => {
      const stars = [mk('near', [-3, 3, 1]), mk('far', [2, -2, z])];
      const gal = { here: { name: 'Home', pos: [-6, 6, 0] }, stars, range: 8, fuelRange: 6, filter: '', shown: 2, route: null, lanes: null, preview: null, t: 1, marks: [], stemR: 10 };
      const ui = { cam: { focus: [2, -2, 0], yaw: 0.45, pitch: 0.05, dist: 60 }, sel: picked ? 1 : 0 };
      const view = mapView(ui.cam, { w: 426, h: 240 });
      gal.mw = { view, tier: microTier(ui.cam.dist), planeZ: view.planeZ, macro: 0, stems: 1, stemR: 10, marker: 'foot', laneA: 0, marks: [], loading: false }; // (the Milky Way's map, the one there is)
      for (const s of stars) s.vis = 1;
      const ctx = fakeCtx();
      for (let i = 0; i < 40; i++) { if (i) ui.cam.sightT -= 50; drawGalaxy(ctx, gal, ui, null, null, { w: 426, h: 240 }); ctx.fills.length = 0; }
      drawGalaxy(ctx, gal, ui, null, null, { w: 426, h: 240 });
      return { ctx, gal, far: stars[1] };
    };
    const col = z < 0 ? '226,108,92' : '96,214,150', hi = z < 0 ? '230,130,100' : '110,230,160';
    const stemPx = (r) => r.ctx.fills.filter((f) => [col, hi].includes(rgbOf(f.style)) && Math.abs(f.x - r.far.foot[0]) < 3);
    const idle = run(false);
    assert.equal(idle.gal.over, idle.far, `${label}: the sight is over it`);
    assert.ok(idle.far.at && idle.far.foot, `${label}: on the screen`);
    assert.equal(stemPx(idle).length, 0, `${label}: not picked, outside the radius: no stem`);
    const on = run(true), pts = stemPx(on);
    assert.ok(pts.length > 10, `${label}: picked: a stem (${pts.length})`);
    const lo = Math.min(on.far.at[1], on.far.foot[1]) - 1.5, hiY = Math.max(on.far.at[1], on.far.foot[1]) + 1.5;
    assert.equal(pts.filter((f) => f.y < lo || f.y > hiY).length, 0, `${label}: nothing past the grid`);
  }
});
