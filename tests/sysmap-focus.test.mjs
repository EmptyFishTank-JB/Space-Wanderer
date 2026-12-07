// The system map's world view and the ports' own views: the cursor never picks the world in focus by where it is,
// only what's round it; a pick round the world is framed (the view's middle glides onto it, a step closer) and
// followed as the world turns and the pick goes round, the world picked again bringing the view back; zooming into a
// moon or a port opens its own view, and going back walks the same way out; a port's view draws its model; the
// shipyard's preview, now one use of the mesh preview, draws exactly as it did; and a ball or a ring sheet painted
// through a window (what shows of one bigger than the view) is the same as painted whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, advance, v3, stationsOf, stationKey } from '../src/flight/world3d.js';
import { drawWorldFocus, drawPortFocus, cursorPick, frameStep, worldFocus, focusInto, focusBack, portIn, FRAME_ZOOM, paintBall, paintRings } from '../src/flight/sysmap.js';
import { previewShip, previewMesh } from '../src/flight/preview.js';
import { shipTypeMesh, stationMesh } from '../src/flight/models.js';
import { Raster, pack } from '../src/walk/raster.js';
import { FOCAL, ringGeom } from '../src/render/celestial.js';

// a 2D context that takes every call; image data of the size asked for, and what's put of it kept
const puts = [];
const fakeCtx = () => new Proxy({}, {
  get(o, k) {
    if (k === 'createImageData') return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'getImageData') return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'putImageData') return (img) => { puts.push(img); if (puts.length > 8) puts.shift(); };
    if (k === 'measureText') return () => ({ width: 1 });
    if (k in o) return o[k];
    return () => {};
  },
  set(o, k, v) { o[k] = v; return true; },
});
globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return fakeCtx(); } };

const size = { w: 640, h: 360 }, MW = size.w - 108, CX = Math.round(MW / 2), CY = Math.round((size.h - 14) / 2) + 8;
const sp = data.space, solSys = getSystem(MW1_SEED, 'real:sol', sp);
const sol = () => systemScene(MW1_SEED, 'real:sol', sp, solSys.startMt);
const mapOf = (scene, t = 0) => ({ scene, texSeed: scene.texSeed, t, marks: [], ship: null, bookmarked: new Set(), describe: (it) => [String(it.name || it.id), 'x'], charted: {} });
/** Draw a world's view once at time t; its things. */
const draw = (scene, ui, t) => drawWorldFocus(fakeCtx(), mapOf(scene, t), ui, null, size);
const near = (a, b, tol) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;

test('in a world\'s view the cursor picks only what\'s round the world, never the world by where it is', () => {
  const scene = sol();
  for (const id of ['earth', 'jupiter', 'saturn', 'mars']) {
    const ui = { focus: worldFocus(scene, id) }, things = draw(scene, ui, 0), world = things[0];
    assert.equal(world.kind, 'world');
    // over the ball's middle: the world for the chart's kind of pick, but not in the world's view
    assert.equal(cursorPick(things.filter((th) => th.kind === 'world'), world.at[0], world.at[1], false), world);
    assert.notEqual(cursorPick(things, world.at[0], world.at[1], true), world, `${id}: the ball's middle`);
    // anywhere on the view
    for (let x = 0; x < MW; x += 3) for (let y = 14; y < size.h - 18; y += 3) {
      const p = cursorPick(things, x, y, true);
      assert.ok(!p || (p.kind !== 'world' && !p.hidden), `${id} at ${x},${y}: ${p && p.kind}`);
    }
    // on something round it that's in view (and nothing else near): that
    for (const th of things.slice(1)) {
      if (th.hidden || things.some((o) => o !== th && o.kind !== 'world' && !o.hidden && Math.hypot(o.at[0] - th.at[0], o.at[1] - th.at[1]) < 16)) continue;
      assert.equal(cursorPick(things, th.at[0] + 1, th.at[1], true), th, `${id}: ${th.name}`);
    }
  }
});

test('the frame: easing a step on toward an aim and following it exactly once there; with no aim, back to the middle', () => {
  const F = {};
  frameStep(F, 'm', [2, 0, 0], 0.05);
  assert.ok(F.mid[0] > 0 && F.mid[0] < 2 && F.fz > 1 && F.fz < FRAME_ZOOM, 'a step toward it');
  for (let i = 0; i < 80; i++) frameStep(F, 'm', [2, 0, 0], 0.05);
  assert.ok(Math.abs(F.mid[0] - 2) < 1e-4 && Math.abs(F.fz - FRAME_ZOOM) < 1e-4, 'there');
  // the aim moving (a moon on its orbit): followed exactly, no lag
  frameStep(F, 'm', [2, 0.5, 0.1], 0.05);
  assert.ok(v3.len(v3.sub(F.mid, [2, 0.5, 0.1])) < 1e-4);
  // a new aim: glided to from where the middle is, no jump
  const was = F.mid.slice();
  frameStep(F, 'n', [-1, 1, 0], 0.016);
  assert.ok(v3.len(v3.sub(F.mid, was)) < 0.25, 'no jump');
  // none: back to the world's middle
  for (let i = 0; i < 80; i++) frameStep(F, null, null, 0.05);
  assert.ok(v3.len(F.mid) < 1e-4 && Math.abs(F.fz - 1) < 1e-4);
});

test('a pick round the world is framed: brought toward the middle a step closer, held there as the world turns and the moon goes round', () => {
  const scene = sol(), ui = { focus: worldFocus(scene, 'earth') };
  let t = 0, things = draw(scene, ui, t);
  const r0 = things[0].r, moon0 = things.find((th) => th.id === 'luna');
  assert.ok(!moon0.hidden && !near(moon0.at, [CX, CY], 20), 'the moon off to one side at first');
  ui.focus.pick = 'luna';
  // the view's middle glides onto it: nearer the middle each frame, and a step closer
  let d = Infinity;
  for (let i = 0; i < 10; i++) { t += 0.05; things = draw(scene, ui, t); const m = things.find((th) => th.id === 'luna'), dd = Math.hypot(m.at[0] - CX, m.at[1] - CY); assert.ok(dd < d, 'nearer'); d = dd; }
  for (let i = 0; i < 50; i++) { t += 0.05; things = draw(scene, ui, t); }
  let m = things.find((th) => th.id === 'luna');
  assert.ok(near(m.at, [CX, CY], 0.5), `on the middle: ${m.at}`);
  assert.ok(things[0].r >= Math.round(r0 * FRAME_ZOOM) - 1 && things[0].r <= Math.round(r0 * FRAME_ZOOM) + 1, `a step closer: ${r0} to ${things[0].r}`);
  assert.ok(!near(things[0].at, [CX, CY], 10), 'the world off the middle');
  // the world turned (the yaw, the pitch): the moon stays put, the world swings round it
  const w0 = things[0].at.slice();
  for (const [dy, dp] of [[0.2, 0], [0.2, 0.1], [-0.5, -0.2], [0.1, 0]]) {
    ui.focus.yaw += dy; ui.focus.pitch += dp; t += 0.016;
    things = draw(scene, ui, t); m = things.find((th) => th.id === 'luna');
    assert.ok(!m.hidden && near(m.at, [CX, CY], 0.5), `held at yaw ${ui.focus.yaw.toFixed(2)}: ${m.at}`);
  }
  assert.ok(!near(things[0].at, w0, 2), 'the world moved round it');
  // time on: the moon goes round its world (and the world turns on its axis), still held
  const before = v3.sub(scene.byId.luna.c, scene.byId.earth.c);
  advance(scene, scene.mt + 6 * 3600); t += 0.016;
  things = draw(scene, ui, t); m = things.find((th) => th.id === 'luna');
  assert.ok(v3.len(v3.sub(v3.sub(scene.byId.luna.c, scene.byId.earth.c), before)) > 1000, 'it moved');
  assert.ok(near(m.at, [CX, CY], 0.5), `held as it goes round: ${m.at}`);
  // the cursor off everything: the pick falls back to the world, the view left as it is
  ui.focus.pick = 'earth'; ui.focus.loose = true;
  for (let i = 0; i < 20; i++) { t += 0.05; things = draw(scene, ui, t); }
  assert.ok(near(things.find((th) => th.id === 'luna').at, [CX, CY], 0.5), 'still on the moon');
  // the world picked again (stepped to): back to it centered, as close as it was
  ui.focus.pick = 'luna'; t += 0.05; draw(scene, ui, t);
  ui.focus.pick = 'earth';
  for (let i = 0; i < 60; i++) { t += 0.05; things = draw(scene, ui, t); }
  assert.ok(near(things[0].at, [CX, CY], 0.5) && Math.abs(things[0].r - r0) <= 1, `centered again: ${things[0].at}, ${things[0].r}`);
});

test('a pick going round the far side lets the view ease back to the world; a settlement and a station framed the same way', () => {
  const scene = sol(), ui = { focus: worldFocus(scene, 'earth', 'luna') };
  let t = 0, things;
  for (let i = 0; i < 60; i++) { t += 0.05; things = draw(scene, ui, t); }
  assert.ok(near(things.find((th) => th.id === 'luna').at, [CX, CY], 0.5));
  // turned to look at it from beyond the world: behind the ball
  const d = v3.norm(v3.sub(scene.byId.luna.c, scene.byId.earth.c));
  ui.focus.yaw = Math.atan2(-d[0], d[1]); ui.focus.pitch = Math.asin(-d[2]);
  for (let i = 0; i < 60; i++) { t += 0.05; things = draw(scene, ui, t); }
  assert.ok(things.find((th) => th.id === 'luna').hidden, 'round the far side');
  assert.ok(near(things[0].at, [CX, CY], 0.5), `the world centered: ${things[0].at}`);
  // a settlement (on Mars) and a station: each brought to the middle
  for (const [w, id] of [['mars', scene.bases.find((b) => b.bodyId === 'mars').id], ['earth', 'station']]) {
    const u2 = { focus: worldFocus(scene, w) };
    draw(scene, u2, 0);
    const th0 = draw(scene, u2, 0).find((th) => th.id === id);
    // (turned to face it first, as stepping to it would)
    const dir = th0.dir; u2.focus.yaw = Math.atan2(dir[0], -dir[1]); u2.focus.pitch = Math.max(-1.2, Math.min(1.2, Math.asin(dir[2])));
    u2.focus.pick = id;
    let tt = 0, th2;
    for (let i = 0; i < 60; i++) { tt += 0.05; th2 = draw(scene, u2, tt); }
    const th = th2.find((x) => x.id === id);
    assert.ok(!th.hidden && near(th.at, [CX, CY], 0.5), `${id} on the middle: ${th.at}`);
  }
});

test('zooming in: a moon becomes the world in focus, a station, a settlement or an aerostat opens its own view; back walks the same way out', () => {
  const scene = sol(), E = worldFocus(scene, 'earth');
  assert.equal(E.back, null, 'a planet: back to the whole system');
  // a moon
  const L = focusInto(scene, E, 'luna');
  assert.equal(L.id, 'luna'); assert.equal(L.kind, undefined); assert.equal(L.back, E); assert.equal(E.pick, 'luna');
  assert.equal(L.yaw, E.yaw, 'turned as its planet\'s view was');
  // a station round it
  const S = focusInto(scene, E, 'station');
  assert.deepEqual([S.kind, S.port, S.id, S.host, S.pick], ['port', 'station', 'station', 'earth', 'station']);
  assert.equal(S.back, E); assert.equal(E.pick, 'station');
  // a settlement on a moon: port, moon, planet, system
  const base = scene.bases.find((b) => b.bodyId === 'luna');
  const B = focusInto(scene, L, base.id);
  assert.deepEqual([B.kind, B.port, B.host], ['port', 'settlement', 'luna']);
  const chain = [];
  for (let f = B; f; f = focusBack(f)) chain.push(f.kind === 'port' ? `port:${f.id}` : f.id);
  assert.deepEqual(chain, [`port:${base.id}`, 'luna', 'earth']);
  assert.equal(focusBack(E), null);
  // a moon's view opened straight from the chart goes back to its planet's, the moon picked there
  const L2 = worldFocus(scene, 'luna');
  assert.equal(L2.back.id, 'earth'); assert.equal(L2.back.pick, 'luna'); assert.equal(L2.back.back, null);
  // each of Sol's stations from its world's view
  for (const st of stationsOf(scene)) {
    const W = worldFocus(scene, st.host), P = focusInto(scene, W, stationKey(scene, st));
    assert.ok(P && P.kind === 'port' && P.port === 'station' && P.host === st.host && P.back === W, st.name);
    assert.ok(Number.isFinite(P.yaw) && Number.isFinite(P.pitch));
  }
  // an aerostat, at Mavis 1102
  const s = fresh('focus-mavis'), at = mavisAt(s.space.galaxySeed, sp), ms = systemScene(s.space.galaxySeed, at.systemId, sp, 0);
  const mavis = ms.bodies.find((b) => b.b && b.b.authored === 'mavis'), M = worldFocus(ms, mavis.id);
  const A = focusInto(ms, M, 'spire:sagan');
  assert.deepEqual([A.kind, A.port, A.id, A.host], ['port', 'aerostat', 'spire:sagan', mavis.id]);
  assert.equal(focusBack(A), M); assert.equal(M.pick, 'spire:sagan');
  // nothing to go into: the world itself, something not round it, or from a port's view
  assert.equal(focusInto(scene, E, 'earth'), null);
  assert.equal(focusInto(scene, E, 'phobos'), null);
  assert.equal(focusInto(scene, E, base.id), null, 'the Moon\'s settlement isn\'t round Earth');
  assert.equal(focusInto(scene, S, 'luna'), null);
});

test('a port\'s own view draws its model against its world, its ground or its clouds, and hands back the port to plot to', () => {
  const scene = sol();
  const s = fresh('focus-mavis'), at = mavisAt(s.space.galaxySeed, sp), ms = systemScene(s.space.galaxySeed, at.systemId, sp, 0);
  const mavis = ms.bodies.find((b) => b.b && b.b.authored === 'mavis');
  const cases = [
    ...stationsOf(scene).map((st) => [scene, st.host, stationKey(scene, st)]),
    ...scene.bases.map((b) => [scene, b.bodyId, b.id]),
    [ms, mavis.id, 'spire:sagan'], [ms, mavis.id, 'spire:huygens'],
  ];
  const kinds = new Set();
  for (const [sc, host, id] of cases) {
    const P = portIn(sc, id), ui = { focus: focusInto(sc, worldFocus(sc, host), id) };
    assert.ok(P && ui.focus, id);
    for (const [yaw, pitch, zoom, t] of [[ui.focus.yaw, ui.focus.pitch, 1, 3], [2.5, -0.8, 2.6, 40]]) {
      Object.assign(ui.focus, { yaw, pitch, zoom });
      puts.length = 0;
      const th = drawPortFocus(fakeCtx(), mapOf(sc, t), ui, id, size);
      assert.equal(th.length, 1, id);
      assert.deepEqual([th[0].id, th[0].kind, th[0].item.id], [P.id, P.kind, P.id]);
      assert.equal(ui.focus.pick, P.id);
      if (P.kind === 'settlement') assert.ok(ui.focus.pitch > 0, 'never under its ground');
      // the picture laid over the view (the last of the view's size: a station's world behind it is painted first)
      const pic = puts.filter((img) => img.width === MW && img.height === size.h - 32).pop();
      assert.ok(pic, `${id}: its picture`);
      let shown = 0;
      for (let i = 3; i < pic.data.length; i += 4) if (pic.data[i]) shown++;
      assert.ok(shown > 2000, `${id}: ${shown} pixels drawn`);
    }
    kinds.add(P.kind);
  }
  assert.deepEqual([...kinds].sort(), ['aerostat', 'settlement', 'station']);
  // a port that isn't there: nothing
  assert.deepEqual(drawPortFocus(fakeCtx(), mapOf(scene), { focus: { kind: 'port', id: 'nowhere', yaw: 0, pitch: 0, zoom: 1 } }, null, size), []);
});

test('the mesh preview: a model seen from a camera of the caller\'s, the background clear', () => {
  const faces = stationMesh('wheel'), w = 120, h = 80, D = 9000, eye = [D * 0.8, D * 0.5, D * 0.33], f = v3.norm(v3.mul(eye, -1));
  const r = v3.norm(v3.cross(f, [0, 0, 1])), u = v3.cross(r, f);
  const a = previewMesh(faces, w, h, { eye, f, r, u, L: [0.3, 0.5, 0.8], focal: 90 });
  let shown = 0;
  for (let i = 3; i < a.length; i += 4) if (a[i]) shown++;
  assert.ok(shown > 500 && shown < w * h, `${shown} pixels of station`);
  assert.equal(a[3], 0, 'a clear corner');
  const mid = ((h / 2) * w + w / 2) * 4 + 3;
  assert.ok(a[mid] > 0, 'its middle drawn');
});

test('the shipyard\'s preview draws exactly as it did before the mesh preview was drawn out of it', () => {
  // (the preview as it was, kept here to compare against)
  const old = (faces, w, h, yaw) => {
    const vv = { sub: (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]], dot: (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], cross: (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], norm: (p) => { const l = Math.hypot(p[0], p[1], p[2]) || 1; return [p[0] / l, p[1] / l, p[2] / l]; } };
    const R = new Raster(w, h);
    let rb = 1; for (const q of faces) for (const p of q.pts) rb = Math.max(rb, Math.hypot(p[0], p[1], p[2]));
    const D = (rb * FOCAL) / (Math.min(w, h * 1.7) * 0.46), eye = [D * Math.cos(yaw), D * Math.sin(yaw), D * 0.34];
    const f = vv.norm(vv.sub([0, 0, 0], eye)), r = vv.norm(vv.cross([0, 0, 1], f)), u = vv.cross(f, r);
    R.beginBasis(eye, f, r, u);
    const L = vv.norm([-f[0] * 0.5 - r[0] * 0.45 + u[0] * 0.75, -f[1] * 0.5 - r[1] * 0.45 + u[1] * 0.75, -f[2] * 0.5 - r[2] * 0.45 + u[2] * 0.75]);
    for (const q of faces) {
      const n = q.n;
      if (n && !q.noCull && vv.dot(n, vv.sub(eye, q.pts[0])) <= 0) continue;
      if (q.tex && q.uv && q.kind === 'ext') { const ln = q.ln || n || [0, 0, 1], lam = n ? Math.max(0, vv.dot(n, L)) : Math.abs(vv.dot(ln, L)); R.poly(q.pts, q.uv, { tex: q.tex, shade: (0.32 + 0.8 * lam) * (q.sh || 1) }); continue; }
      let c;
      if (q.kind === 'lamp') c = q.c; else if (q.kind === 'glass') c = [44, 70, 92]; else { const lam = n ? Math.max(0, vv.dot(n, L)) : 0.6; c = q.c.map((x) => x * (0.32 + 0.8 * lam)); }
      R.poly(q.pts, null, { color: pack(c) });
    }
    return new Uint8ClampedArray(R.bytes);
  };
  for (const [id, w, h, yaw] of [['kestrel', 96, 54, 0], ['kestrel', 96, 54, 1.2], ['courser', 96, 54, 2.5], ['linnet', 120, 70, 4]]) {
    const faces = shipTypeMesh(id), a = previewShip(faces, w, h, yaw), b = old(faces, w, h, yaw);
    assert.equal(a.length, b.length);
    let diff = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
    assert.equal(diff, 0, `${id} at ${yaw}: ${diff} bytes differ`);
  }
});

test('a ball, and a ring sheet, painted through a window are the same pixels as painted whole', () => {
  const scene = sol(), cam = { r: [0.94, 0.34, 0], u: [-0.1, 0.28, 0.95], f: [0.32, -0.9, 0.29] };
  cam.u = v3.norm(v3.cross(cam.r, cam.f)); // (a right-handed basis, as the map's)
  const last = () => puts[puts.length - 1];
  const same = (whole, n, part, win, what) => {
    let shown = 0;
    for (let j = 0; j < win.h; j++) for (let i = 0; i < win.w; i++) {
      const x = win.x + i, y = win.y + j, o = (j * win.w + i) * 4;
      const want = x >= 0 && y >= 0 && x < n && y < n ? whole.data.slice((y * n + x) * 4, (y * n + x) * 4 + 4) : [0, 0, 0, 0];
      assert.deepEqual([...part.data.slice(o, o + 4)], [...want], `${what} at ${x},${y}`);
      if (want[3]) shown++;
    }
    assert.ok(shown > 50, `${what}: ${shown} pixels of it in the window`);
  };
  // the ball: a window over its edge, part of it past the ball's own square
  const b = scene.byId.earth, r = 40;
  paintBall(b, scene.texSeed, r, cam, [1, 0, 0], 0.38, 'whole');
  const whole = last();
  for (const win of [{ x: 30, y: -6, w: 50, h: 30 }, { x: -10, y: 20, w: 120, h: 50 }]) {
    paintBall(b, scene.texSeed, r, cam, [1, 0, 0], 0.38, 'part', win);
    same(whole, 2 * r + 1, last(), win, `ball window ${win.x},${win.y}`);
  }
  // Saturn's rings, the near half and the far
  const sat = scene.byId.saturn, G = ringGeom(sat.b || sat, scene.texSeed), one = (k) => k, R = 30, ext = Math.ceil(R * G.outer) + 1;
  for (const front of [true, false]) {
    paintRings(sat, scene.texSeed, R, cam, [1, 0, 0], one, one, front, 'whole');
    const wr = last();
    const win = { x: 5, y: ext - 20, w: 60, h: 45 };
    paintRings(sat, scene.texSeed, R, cam, [1, 0, 0], one, one, front, 'part', win);
    same(wr, 2 * ext + 1, last(), win, `rings (${front ? 'near' : 'far'}) window`);
  }
});
