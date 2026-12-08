// The system map's chart zooms as a map does: the point under the pointer (or the cursor, or the pick) stays where it
// is on the screen, the whole chart scales alike across and down (no column wider or narrower than the zoom makes it),
// and a notch in then a notch out comes back to the same view. The names keep their size and never run into one
// another at any zoom; Sol's worlds, dwarf planets and moons go by their whole names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { neighbors } from '../src/space/galaxy.js';
import { systemScene } from '../src/flight/world3d.js';
import { drawSystemMap, systemTree, zoomNotch, panAbout, CHART_ZLO, CHART_ZHI } from '../src/flight/sysmap.js';

const fakeCtx = () => new Proxy({}, {
  get(o, k) {
    if (k === 'createImageData' || k === 'getImageData') return (a, b, w = a, h = b) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(4, w * h * 4)) });
    if (k in o) return o[k];
    return () => {};
  },
  set(o, k, v) { o[k] = v; return true; },
});
globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return fakeCtx(); } };

const sol = systemScene(MW1_SEED, 'real:sol', data.space, 0);
const mapOf = (scene) => ({ scene, texSeed: scene.texSeed, t: 1, marks: [], ship: null, bookmarked: new Set(), describe: (it) => [String(it.name), 'x'], tree: systemTree(scene) });
const size = { w: 426, h: 240 }; // (the UI layer at the default UI size on a 1280 × 720 screen)
const draw = (map, ui, sz = size) => drawSystemMap(fakeCtx(), map, ui, null, sz);
/** A notch of the wheel about the screen point `at`, as the pilot's mapZoom does it. */
const notch = (ui, dir, at) => {
  const z0 = ui.czoom, z1 = zoomNotch(z0, dir, CHART_ZLO, CHART_ZHI);
  ui.scroll = panAbout(ui.scroll, at[0], z0, z1); ui.panY = panAbout(ui.panY, at[1], z0, z1); ui.czoom = z1; ui.follow = false;
};

test('the notches: powers of 1.25 between the ends, in and out again back where they were', () => {
  const zs = [CHART_ZLO];
  while (zs[zs.length - 1] < CHART_ZHI) zs.push(zoomNotch(zs[zs.length - 1], 1, CHART_ZLO, CHART_ZHI));
  assert.deepEqual(zs.map((z) => +z.toFixed(4)), [0.6, 0.64, 0.8, 1, 1.25, 1.5625, 1.9531, 2.4414, 3]);
  for (const z of zs) {
    if (z < CHART_ZHI) assert.equal(zoomNotch(zoomNotch(z, 1, CHART_ZLO, CHART_ZHI), -1, CHART_ZLO, CHART_ZHI), z);
    if (z > CHART_ZLO) assert.equal(zoomNotch(zoomNotch(z, -1, CHART_ZLO, CHART_ZHI), 1, CHART_ZLO, CHART_ZHI), z);
  }
  assert.equal(zoomNotch(1.1, 1, 0.6, 3), 1.25, 'from between two notches, to the next');
  assert.equal(zoomNotch(1.1, -1, 0.6, 3), 1);
});

for (const [what, scene, ids] of [
  ["Sol's", sol, ['earth', 'luna', 'stn:real:sol:luna', 'pluto', 'charon', 'io', 'star', 'eris']],
  ['a generated system\'s', (() => { const s = fresh('sysmap-zoom'), seed = s.space.galaxySeed; for (const c of neighbors(seed, s.space.pos, 200, data.space)) { const sc = systemScene(seed, c.id, data.space, 0); if (sc.stations.length && sc.bodies.filter((b) => b.kind === 'moon').length > 3) return sc; } return null; })(), null],
]) {
  test(`${what} chart: what's under the pointer stays within a pixel, zoomed in and out; scaled alike across and down; back where it was`, () => {
    assert.ok(scene, what);
    const map = mapOf(scene);
    const all = map.tree.items.filter((i) => i.b || i.kind === 'star' || i.port);
    const pickIds = ids || [all[1].id, all.find((i) => i.kind === 'moon').id, all.find((i) => i.port).id, all[all.length - 1].id];
    for (const id of pickIds) {
      // the chart moved so it's in view, off the middle
      const ui = { sel: map.tree.items.findIndex((i) => i.id === id), czoom: 1 };
      draw(map, ui); draw(map, ui); // (opened, then the pick brought into view, as the keys bring it)
      const it = map.tree.items.find((i) => i.id === id);
      assert.ok(it && it.at && it.at[0] >= 0 && it.at[0] <= size.w - 108, `${id} in view`);
      const at = it.at.slice(), pan0 = [ui.scroll, ui.panY];
      // two neighbors of it to measure spacing by: across (another column) and down (another row)
      const across = map.tree.items.find((i) => i.at && i.col !== it.col && i.row === 0 && i.kind !== 'star' && i.kind !== 'companion'), down = map.tree.items.find((i) => i.col === it.col && i.row !== it.row && i.side === 0 && i.b);
      const gap = () => [across ? across.at[0] - it.at[0] : null, down ? down.at[1] - it.at[1] : null];
      let g0 = gap(), z0 = ui.czoom;
      const steps = [1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 1, 1, 1];
      for (const dir of steps) {
        notch(ui, dir, at);
        draw(map, ui);
        assert.ok(Math.abs(it.at[0] - at[0]) <= 1 && Math.abs(it.at[1] - at[1]) <= 1, `${id} stays under the pointer at ${ui.czoom}: ${it.at} vs ${at}`);
        const g = gap(), k = ui.czoom / z0;
        // (each place is rounded to a pixel: a gap is within 2 of the scaled one)
        if (g[0] != null) assert.ok(Math.abs(g[0] - g0[0] * k) <= 2, `across scales by the zoom: ${g[0]} vs ${g0[0] * k}`);
        if (g[1] != null) assert.ok(Math.abs(g[1] - g0[1] * k) <= 2, `down scales by the zoom: ${g[1]} vs ${g0[1] * k}`);
        g0 = g; z0 = ui.czoom;
      }
      assert.equal(ui.czoom, 1);
      assert.ok(Math.abs(ui.scroll - pan0[0]) < 1e-6 && Math.abs(ui.panY - pan0[1]) < 1e-6, `${id}: in and out again, back to the same pan`);
      assert.deepEqual(it.at, at);
    }
  });
}

test('about any point, not only a world: what was under it is under it after', () => {
  const map = mapOf(sol), ui = { sel: 0, czoom: 1 };
  draw(map, ui);
  for (const at of [[20, 30], [150, 120], [300, 200], [5, 215]]) {
    const z0 = ui.czoom, B = [(at[0] + ui.scroll) / z0, (at[1] + ui.panY) / z0]; // (the chart's own point there)
    for (const dir of [1, 1, -1, -1, -1]) {
      notch(ui, dir, at);
      draw(map, ui);
      const z = ui.czoom;
      assert.ok(Math.abs(B[0] * z - ui.scroll - at[0]) < 1e-6 && Math.abs(B[1] * z - ui.panY - at[1]) < 1e-6, `${at} at ${z}`);
    }
    notch(ui, 1, at); draw(map, ui);
  }
});

test("Sol's names whole at every zoom (MERCURY, not ME.), and no name over another", () => {
  const map = mapOf(sol), wide = { w: 12000, h: 1500 }; // (all of it in view at once)
  for (const z of [0.6, 1, 2, 3]) {
    const ui = { sel: 0, czoom: z };
    draw(map, ui, wide);
    const texts = new Set(ui.labels.map((l) => l.text));
    for (const n of ['MERCURY', 'VENUS', 'EARTH', 'MARS', 'JUPITER', 'SATURN', 'URANUS', 'NEPTUNE', 'CERES', 'PLUTO', 'CHARON', 'HAUMEA', 'MAKEMAKE', 'ERIS', 'MOON', 'PHOBOS', 'GANYMEDE', 'TITAN', 'TRITON', 'VANTH']) assert.ok(texts.has(n), `${n} at ${z}`);
    // every world's, dwarf planet's and moon's on the chart: its own name, whole
    for (const it of map.tree.items) if (it.b && it.kind !== 'star') assert.ok(texts.has(String(it.name).toUpperCase()), `${it.name} whole at ${z}`);
    const L = ui.labels;
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j], over = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      assert.ok(!over, `${a.text} over ${b.text} at ${z}`);
    }
  }
});

test("generated systems' names: none over another at any zoom, none cut short; moons by their numbers", () => {
  const s = fresh('sysmap-names'), seed = s.space.galaxySeed, wide = { w: 12000, h: 1500 };
  let n = 0;
  for (const c of [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 120, data.space)].slice(0, 12)) {
    const sc = systemScene(seed, c.id, data.space, 0), map = mapOf(sc);
    n++;
    for (const z of [0.6, 1, 2, 3]) {
      const ui = { sel: 0, czoom: z };
      draw(map, ui, wide);
      const L = ui.labels;
      assert.ok(!L.some((l) => /\.$/.test(l.text) && l.text.length > 1 && !/\.\w/.test(l.text)), `${sc.sys.name}: a name cut short at ${z}: ${L.filter((l) => /\.$/.test(l.text)).map((l) => l.text)}`);
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        const a = L[i], b = L[j];
        assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h), `${sc.sys.name}: ${a.text} over ${b.text} at ${z}`);
      }
      for (const it of map.tree.items) if (it.kind === 'moon' && !it.mate) assert.ok(L.some((l) => l.id === it.id && /^\d+$/.test(l.text)), `${it.name} by its number`);
    }
  }
  assert.ok(n >= 6);
});
