// The system map's world and port views, from their review: only the framed moon grows as the view comes in (the
// others kept small, so a crowd of them parts rather than piling on the pick); a station is first seen from the
// star's side, its night side or not; the port view's camera stays outside its model however far it's zoomed in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, v3, stationsOf, stationKey } from '../src/flight/world3d.js';
import { drawWorldFocus, drawPortFocus, worldFocus, focusInto, portIn, portFrame, ZOOM_HI } from '../src/flight/sysmap.js';
import { Raster } from '../src/walk/raster.js';

const fake = () => new Proxy({}, {
  get(o, k) {
    if (k === 'createImageData') return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'getImageData') return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'measureText') return () => ({ width: 1 });
    if (k in o) return o[k];
    return () => {};
  },
  set(o, k, v) { o[k] = v; return true; },
});
globalThis.OffscreenCanvas = globalThis.OffscreenCanvas || class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return fake(); } };
const size = { w: 640, h: 360 };
const sp = data.space, solSys = getSystem(MW1_SEED, 'real:sol', sp), sol = () => systemScene(MW1_SEED, 'real:sol', sp, solSys.startMt);
const mapOf = (scene, t = 0) => ({ scene, texSeed: scene.texSeed, t, marks: [], ship: null, bookmarked: new Set(), describe: (it) => [String(it.name || it.id), 'x'], charted: {} });

test('Saturn framed on Mimas, all the way in: Mimas grows, the other moons stay small', () => {
  const scene = sol(), ui = { focus: worldFocus(scene, 'saturn') };
  ui.focus.pick = 'mimas'; ui.focus.zoom = ZOOM_HI;
  let things = [];
  for (let i = 0; i < 40; i++) things = drawWorldFocus(fake(), mapOf(scene, i * 0.1), ui, null, size);
  assert.equal(ui.focus.frame, 'mimas');
  const moons = things.filter((th) => th.kind === 'moon'), mimas = moons.find((m) => m.id === 'mimas');
  assert.ok(mimas && mimas.r > 5, `Mimas ${mimas && mimas.r}`);
  const big = moons.filter((m) => m.id !== 'mimas' && m.r > 5).map((m) => `${m.id}:${m.r}`);
  assert.deepEqual(big, [], 'no other moon past 5 px');
});

test('every station is first seen from the star\'s side, its world\'s night side included', () => {
  const scene = sol();
  for (const st of stationsOf(scene)) {
    const id = stationKey(scene, st), F = focusInto(scene, worldFocus(scene, st.host), id), P = portIn(scene, id);
    const fr = portFrame(scene, P, scene.t || 0), V = fr.view, L = v3.norm(v3.mul(fr.c, -1)), cp = Math.cos(F.pitch);
    const o = v3.add(v3.add(v3.mul(V[0], cp * Math.cos(F.yaw)), v3.mul(V[1], cp * Math.sin(F.yaw))), v3.mul(V[2], Math.sin(F.pitch)));
    assert.ok(v3.dot(o, L) > 0.3, `${st.name}: the camera's on its lit side (${v3.dot(o, L).toFixed(2)})`);
  }
});

test('a port\'s view zoomed all the way in keeps its camera outside the model', () => {
  const scene = sol(), seen = [], begin = Raster.prototype.beginBasis;
  // (the eye and the view's direction, as the port's picture is begun from them: in the model's own frame)
  Raster.prototype.beginBasis = function (eye, f, ...rest) { seen.push([eye, f]); return begin.call(this, eye, f, ...rest); };
  try {
    for (const st of stationsOf(scene)) {
      const id = stationKey(scene, st), ui = { focus: focusInto(scene, worldFocus(scene, st.host), id) }, P = portIn(scene, id);
      const { faces } = portFrame(scene, P, scene.t || 0);
      for (const [yaw, pitch] of [[0, 0], [Math.PI, 0], [1.2, 1.4], [-2, -1.4], [2.6, 0.3]]) {
        Object.assign(ui.focus, { yaw, pitch, zoom: ZOOM_HI });
        seen.length = 0;
        drawPortFocus(fake(), mapOf(scene, 3), ui, id, size);
        const [eye, f] = seen[seen.length - 1], o = v3.mul(f, -1);
        // (outside: farther along the way back to it than any of the model's points)
        let reach = -Infinity;
        for (const q of faces) if (q.kind !== 'lamp') for (const p of q.pts) reach = Math.max(reach, v3.dot(p, o));
        assert.ok(v3.dot(eye, o) > reach, `${st.name} (${st.type}) at yaw ${yaw.toFixed(1)}, pitch ${pitch}: ${(v3.dot(eye, o) - reach).toFixed(1)} m out`);
      }
    }
  } finally { Raster.prototype.beginBasis = begin; }
});
