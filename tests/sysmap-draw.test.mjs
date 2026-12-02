// Every view of the system map draws without an error, on a stand-in canvas: the chart, the orrery, the 3D view (out
// at the whole system and in close on each pick) and each world's own close-up, in a busy system (stations and
// settlements on several worlds, moons, rings). A view that throws freezes the map, so each is drawn here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { stationsIn, basesIn } from '../src/space/ports.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { drawSystemMap, drawWorldFocus, drawOrrery, drawOrrery3d } from '../src/flight/sysmap.js';

// a 2D context that takes every call and remembers what's set on it; image data of the size asked for
const fakeCtx = () => {
  const t = {};
  return new Proxy(t, {
    get(o, k) {
      if (k === 'createImageData') return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'getImageData') return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'measureText') return () => ({ width: 1 });
      if (k in o) return o[k];
      return () => {};
    },
    set(o, k, v) { o[k] = v; return true; },
  });
};
globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return fakeCtx(); } };

const s = fresh('sysmap-draw'), seed = s.space.galaxySeed;
const busy = [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 300, data.space)].find((c) => stationsIn(seed, c.id, data.space).length >= 2 && basesIn(seed, c.id, data.space).length >= 2);
const ringed = [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 300, data.space)].find((c) => systemScene(seed, c.id, data.space, 0).bodies.some((b) => b.rings));
const mapOf = (scene) => ({ scene, texSeed: scene.texSeed, t: 2, marks: [], ship: { p: v3.add(scene.station ? scene.station.c : [1e5, 0, 0], [5, 0, 0]), f: [1, 0, 0] }, bookmarked: new Set(), describe: (it) => [String(it.name || it.id), 'x'], charted: {} });
const size = { w: 640, h: 360 };

for (const [what, sys] of [['a busy system', busy], ['a system with rings', ringed]]) {
  test(`${what}: the chart, the orrery and the 3D view draw, and every world's close-up`, () => {
    assert.ok(sys, what);
    const scene = systemScene(seed, sys.id, data.space, 5e6), map = mapOf(scene);
    const items = drawSystemMap(fakeCtx(), map, { sel: 0 }, 'station', size);
    assert.ok(items.length > 2);
    assert.ok(drawOrrery(fakeCtx(), map, { sel: 0 }, 'station', size).length > 2);
    // the 3D view: out at the whole system, then in close on each pick in turn
    const ui = { sel: 0 };
    const all = drawOrrery3d(fakeCtx(), map, ui, 'station', size);
    for (let i = 0; i < all.length; i++) {
      ui.sel = i; ui.o3.at = all[i].p.slice(); ui.o3.dist = 1;
      drawOrrery3d(fakeCtx(), { ...map, t: map.t + i }, ui, all[i].id, size);
      assert.ok(ui.o3.dist >= ui.o3.minD, 'no closer than it comes');
    }
    // each world's and moon's own close-up, turned two ways, its picks stepped through
    for (const b of scene.bodies.filter((x) => x.kind !== 'star')) {
      for (const [yaw, pitch] of [[0.35, 0.32], [2.4, -0.9]]) {
        const fui = { focus: { id: b.id, yaw, pitch, zoom: 1 } };
        const things = drawWorldFocus(fakeCtx(), map, fui, 'station', size);
        assert.ok(things.length >= 1 && things[0].id === b.id, b.name);
        for (const th of things) { fui.focus.pick = th.id; drawWorldFocus(fakeCtx(), map, fui, th.id, size); }
      }
    }
  });
}
