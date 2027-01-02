// The oceans pack's page (dev/ocean-pack.html, driven by tools/ocean-pack-shots.mjs): the flight renderer's frames of sea scenes on the card (the one GPU frame), as PNGs, with the frame's trips
// (syncs and readbacks: none wanted near the sea) and times; and the card's wave transform read out and held to the processor's (a debug read, never in a frame).
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { drawPicture } from '../src/render/film.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { seaShots } from './gpu-sea-shots.js';
import { coastShots } from './gpu-coast-shots.js';
import { gpuSea, GpuSea } from '../src/flight/gpu-sea-draw.js';
import { gridTwin, assembleTexel } from '../src/flight/sea-gfft.js';
import { seaTakesFrame } from '../src/flight/gpu-sea.js';
import { advance, v3, rotate, wetAt, relief } from '../src/flight/world3d.js';
import { ortho, makeCraft, toWorld, dirToWorld, waterDepthM } from '../src/flight/craft.js';
import { floatStep, newFloat } from '../src/flight/float.js';
import { emitSplash, stepSplash } from '../src/flight/splash.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { bedAt, seaSample } from '../src/flight/sea.js';
import { reworkViews } from './ocean-rework-views.js';

const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true, gpu: true, sea: true, ground: true, frame: true };

export async function install() {
  const data = await loadData();
  const list = [...await coastShots(data), ...await seaShots(data)];
  const byName = (n) => list.find((s) => s.name === n);
  const gp = new GraphicsRenderer();
  gpuDecide('gpu', location.search);
  GpuSea.shoreNow = true; // (the shore's square made whole in the first frame: a picture wants it now)
  const canvas = (s) => Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) });
  /** A shot drawn n times at render scale s; the picture k times up. */
  function render(name, { s = 1, k = 3, n = 3, opts = {}, shot = null, post = {} } = {}) {
    const S = shot || byName(name), c = canvas(s);
    let ms = 0;
    for (let i = 0; i < n; i++) { const t0 = performance.now(); gp.render(c.getContext('2d'), { ...S.opts(true), ...opts, post: { ...POST, ...post } }, s); ms = performance.now() - t0; }
    const big = Object.assign(document.createElement('canvas'), { width: c.width * k, height: c.height * k });
    drawPicture(big.getContext('2d'), c, big.width, big.height, 0, 0, 'pixel');
    const F = gp.stats.gpuFrame || {};
    return { url: big.toDataURL('image/png'), ms, syncs: F.syncs || [], readbacks: F.readbacks ?? null, sea: gp.stats.gpuSea, ground: gp.stats.gpuGround, wx: gp.stats.wx, under: gp.stats.gpuUnder };
  }
  /** Frame times of a shot at scale s: the median of reps frames after two warm ones, the mission clock moving a step each (so the sea's foam and transforms run as in flight). */
  function time(name, { s = 1, reps = 5, post = {} } = {}) {
    const S = byName(name), c = canvas(s), ms = [];
    for (let i = -2; i < reps; i++) {
      const o = S.opts(true);
      if (o.scene && o.scene.mt != null) o.scene.mt += 0.05;
      const t0 = performance.now();
      gp.render(c.getContext('2d'), { ...o, post: { ...POST, ...post } }, s);
      gpuDevice().gl.finish();
      if (i >= 0) ms.push(performance.now() - t0);
    }
    ms.sort((a, b) => a - b);
    return { ms: ms[ms.length >> 1], sea: gp.stats.gpuSea && gp.stats.gpuSea.ms, syncs: (gp.stats.gpuFrame || {}).syncs };
  }
  /** The card's assembled grids of the last frame against the processor's (a JS twin of the passes on the same cascade): the worst differences. */
  function waves(name) {
    render(name, { n: 2 });
    const G = gpuSea(), X = G.fft, out = [];
    for (let layer = 0; layer < X.tiles.length; layer++) {
      const c = X.tiles[layer];
      if (!c) continue;
      const card = G.debugWaves(layer, 0), extra = G.debugWaves(layer, 1), f = gridTwin(c, X.t, true), sd = Math.sqrt(c.variance);
      let eh = 0, es = 0, ed = 0, ej = 0;
      for (let o = 0; o < c.N * c.N; o++) {
        const a = assembleTexel(f, o);
        eh = Math.max(eh, Math.abs(card[o * 4] - a.h)); es = Math.max(es, Math.abs(card[o * 4 + 1] - a.sx), Math.abs(card[o * 4 + 2] - a.sy));
        ed = Math.max(ed, Math.abs(extra[o * 4 + 1] - a.dx), Math.abs(extra[o * 4 + 2] - a.dy)); ej = Math.max(ej, Math.abs(extra[o * 4 + 3] - a.jac));
      }
      out.push({ layer, N: c.N, sd: +sd.toFixed(3), height: eh, slope: es, sway: ed, jacobian: ej });
    }
    return out;
  }
  // ── the pack's own scenes, from the sea day's scene (Earth, the star well up) ──
  const day = byName('seaDay'), base = day.opts(true), sc = base.scene;
  const earth = sc.bodies.filter((b) => b.seas).map((b) => [b, v3.len(v3.sub(base.cam.p, b.c)) - b.R]).sort((a, b) => a[1] - b[1])[0][0];
  const mt0 = sc.mt ?? 0;
  const bodyOf = () => earth; // (advance moves the same records)
  const toB = (p) => rotate(v3.sub(p, bodyOf().c), bodyOf().axis, -bodyOf().spin);
  const eyeN = v3.norm(toB(base.cam.p));
  const fr = () => ({ kind: 'spin', id: earth.id });
  const at = (n, east, north) => { const e = v3.norm(v3.cross(earth.basis[2], n)), nn = v3.cross(n, e); return v3.norm(v3.add(v3.mul(n, earth.R), v3.mul(v3.add(v3.mul(e, east), v3.mul(nn, north)), 0.001))); };
  const eastN = (n) => { const e = v3.norm(v3.cross(earth.basis[2], n)); return [e, v3.cross(n, e)]; };
  const camera = (nAim, hAim, east, north, height) => {
    const [e, nn] = eastN(nAim), P = v3.add(v3.mul(nAim, earth.R + hAim / 1000), v3.mul(v3.add(v3.add(v3.mul(e, east), v3.mul(nn, north)), v3.mul(nAim, height)), 0.001)), T = v3.mul(nAim, earth.R + hAim / 1000);
    const P_ = toWorld(sc, fr(), P), f = v3.norm(v3.sub(toWorld(sc, fr(), T), P_)), u = dirToWorld(sc, fr(), nAim);
    return { p: P_, ...ortho(f, u) };
  };
  const world = (c, mesh) => { const P = toWorld(sc, fr(), c.p); return { mesh, p: P, f: dirToWorld(sc, fr(), c.f), r: dirToWorld(sc, fr(), c.r), u: dirToWorld(sc, fr(), c.u), thrust: 0, gearDown: true, amb: 0.35, sun: 1 }; };
  const clock = (mt) => { sc.mt = mt; advance(sc, mt); };
  const open = () => at(eyeN, 0, 0);
  /** A Courser settled on the swell, then six frames a second and a half apart: { urls, rows (heave m, tilt deg) }. */
  function floating() {
    clock(mt0);
    const n = open(), [e] = eastN(n), c = makeCraft('ship', v3.mul(n, earth.R + 0.001), e, n, fr());
    c.spec = SHIP_TYPES.courser.spec; c.hull = 1; c.float = newFloat(); c.gear = true;
    for (let t = -40; t < 0; t += 1 / 20) floatStep(earth, c, 1 / 20, mt0 + t);
    const urls = [], rows = [], h0 = v3.len(c.p);
    let t = 0;
    for (let k = 0; k < 6; k++) {
      for (let q = 0; q < 30; q++, t += 1 / 20) floatStep(earth, c, 1 / 20, mt0 + t);
      clock(mt0 + t);
      const cam = camera(n, 3, -40, -26, 7);
      const r = render('seaDay', { n: 2, shot: { opts: () => ({ ...base, cam, models: [world(c, 'courser')], t: day.t }) } });
      urls.push(r.url); rows.push({ heave: +((v3.len(c.p) - h0) * 1000).toFixed(2), tilt: +(Math.acos(Math.min(1, v3.dot(c.u, v3.norm(c.p)))) * 57.3).toFixed(2), syncs: r.syncs, readbacks: r.readbacks });
    }
    return { urls, rows };
  }
  /** The same ship coming down onto the water at speed: its splash. */
  function splash() {
    clock(mt0);
    const n = open(), [e] = eastN(n), c = makeCraft('ship', v3.mul(n, earth.R + 0.001), e, n, fr());
    c.spec = SHIP_TYPES.courser.spec; c.float = newFloat(-6); c.gear = true;
    for (let t = -20; t < 0; t += 1 / 20) floatStep(earth, c, 1 / 20, mt0 + t);
    for (let q = 0; q < 8; q++) { floatStep(earth, c, 1 / 20, mt0 + q / 20); if (q === 0) { emitSplash(c, earth, v3.norm(c.p), 9, c.spec.box[1]); emitSplash(c, earth, v3.norm(c.p), 7, c.spec.box[1] * 0.6); } stepSplash(c, 1 / 20); }
    clock(mt0 + 0.4);
    const cam = camera(n, 3, -40, -26, 8);
    return render('seaDay', { n: 2, post: { raceFx: true }, shot: { opts: () => ({ ...base, cam, craft: c, models: [world(c, 'courser')] }) } });
  }
  /** A felt coast near the eye (walked from the sea day's point): { n (the contour), out (unit east, north toward the sea) }. */
  function findShore() {
    const D = Math.PI / 180, latlon = (lat, lon) => { const [e1, e2, ax] = earth.basis, c = Math.cos(lat); return v3.norm(v3.add(v3.add(v3.mul(e1, c * Math.cos(lon)), v3.mul(e2, c * Math.sin(lon))), v3.mul(ax, Math.sin(lat)))); };
    const [e1, e2, ax] = earth.basis, lat0 = Math.asin(v3.dot(eyeN, ax)), lon0 = Math.atan2(v3.dot(eyeN, e2), v3.dot(eyeN, e1));
    for (let ring = 1; ring < 400; ring++) for (let q = 0; q < 8 * ring; q++) {
      const a = (q / (8 * ring)) * Math.PI * 2, lat = lat0 + ring * 0.3 * D * Math.sin(a), lon = lon0 + ring * 0.3 * D * Math.cos(a);
      if (Math.abs(lat) > 1.1 || wetAt(earth, latlon(lat, lon))) continue;
      for (const [dl, dm] of [[0.004, 0], [-0.004, 0], [0, 0.004], [0, -0.004]]) {
        if (!wetAt(earth, latlon(lat + dm, lon + dl))) continue;
        let lo = 0, hi = 1;
        for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; (wetAt(earth, latlon(lat + dm * m, lon + dl * m)) ? (hi = m) : (lo = m)); }
        const n = latlon(lat + dm * hi, lon + dl * hi), far = latlon(lat + dm * (hi + 0.2), lon + dl * (hi + 0.2)), [e, nn] = eastN(n), d = v3.sub(far, n);
        const out = [v3.dot(d, e), v3.dot(d, nn)], l = Math.hypot(...out);
        return { n, out: [out[0] / l, out[1] / l] };
      }
    }
    return null;
  }
  const shore = findShore();
  /** From 350 m over the coast, looking offshore: the sea's shore depth from the coarse map (before) or the drawn coast (after). */
  function shoreShot(before) {
    clock(mt0);
    GpuSea.coarseShore = before;
    const [ox, oy] = shore.out, n = at(shore.n, ox * 350, oy * 350);
    const cam = camera(n, 0, -ox * 700, -oy * 700, 320);
    const r = render('seaDay', { n: 3, shot: { opts: () => ({ ...base, cam, models: [], t: day.t }) } });
    GpuSea.coarseShore = false;
    return { ...r, depthAt: [100, 300, 700].map((m) => +(-bedAt(earth, at(shore.n, ox * m, oy * m))).toFixed(1)) };
  }
  /** The Beetle wading in the shallows off the shore, driving out (spray at its wheels). */
  function beetle(extra = 0) {
    clock(mt0);
    const [ox, oy] = shore.out;
    let m = 0, n = shore.n;
    for (; m < 400; m += 1) { n = at(shore.n, ox * m, oy * m); if (waterDepthM(earth, n) > 1.0) break; }
    const [e, nn] = eastN(n), fwd = v3.norm(v3.add(v3.mul(e, ox), v3.mul(nn, oy)));
    const d = waterDepthM(earth, n), c = makeCraft('rover', v3.mul(n, earth.R - (d + extra) / 1000), fwd, n, fr());
    emitSplash(c, earth, n, 5, 2.2); for (let q = 0; q < 4; q++) stepSplash(c, 0.05);
    const side = [-oy, ox], cam = camera(n, 0.8, side[0] * 13 - ox * 6, side[1] * 13 - oy * 6, 3.5);
    const r = render('seaDay', { n: 3, post: { raceFx: true }, shot: { opts: () => ({ ...base, cam, craft: c, models: [{ ...world(c, 'rover'), lights: false }] }) } });
    const s = seaSample(earth, n, sc.mt);
    return { ...r, depth: +d.toFixed(2), offshore: m, surface: +s.h.toFixed(2), bed: +s.bed.toFixed(2), pos: +((v3.len(c.p) - earth.R) * 1000).toFixed(2) };
  }
  // ── the rework's views (dev/ocean-rework-views.js): each with its weather forced (window.__wx) ──
  const views = reworkViews(list, data);
  const viewOf = (n) => views.find((v) => v.name === n);
  const withView = (V, fn) => { clock(mt0); const was = window.__wx; window.__wx = V.wx || undefined; try { return fn(); } finally { window.__wx = was; } };
  /** A rework view's picture: { url, syncs, readbacks, wx, under, ... }. */
  function look(name, { n = 3, post = {} } = {}) { const V = viewOf(name); if (!V) return null; return withView(V, () => render(null, { n, post: { seabed: true, ...post }, shot: { opts: V.opts } })); }
  /** The views' list with their strips (the surface crossed). */
  /** A rework view's frame time (the median of reps frames, the clock moving): as time() for the pack's shots. */
  function lookTime(name, { reps = 5, post = {} } = {}) {
    const V = viewOf(name); if (!V) return null;
    return withView(V, () => {
      let reusedN = 0; // (frames the last frame's reflected view stood for)
      const c = canvas(1), ms = [], cpu = [], rfl = []; // (cpu: the processor's time before the card is waited for; rfl: the water reflection's own, stats.reflect.ms: docs/water-reflect/README.md)
      for (let i = -2; i < reps; i++) {
        const o = V.opts();
        const t0 = performance.now();
        gp.render(c.getContext('2d'), { ...o, t: (o.t ?? 0) + 0.05 * i, post: { ...POST, ...post } }, 1);
        const t1 = performance.now();
        gpuDevice().gl.finish();
        if (i >= 0) { ms.push(performance.now() - t0); cpu.push(t1 - t0); rfl.push(gp.stats.reflect ? gp.stats.reflect.ms || 0 : 0); if (gp.stats.reflect && gp.stats.reflect.reused) reusedN++; }
      }
      cpu.sort((a, b) => a - b);
      ms.sort((a, b) => a - b);
      const at = (q) => +ms[Math.min(ms.length - 1, Math.floor(q * ms.length))].toFixed(2); // (the pacing: p90, p99, the worst, frames over 16.7 ms)
      return { ms: +ms[ms.length >> 1].toFixed(2), p90: at(0.9), p99: at(0.99), worst: +ms[ms.length - 1].toFixed(2), over16: ms.filter((x) => x > 16.7).length, n: ms.length, cpu: +cpu[cpu.length >> 1].toFixed(2), reflectMs: +(rfl.reduce((a, b) => a + b, 0) / rfl.length).toFixed(2), reflectReused: reusedN, reflect: gp.stats.reflect, sea: gp.stats.gpuSea && gp.stats.gpuSea.ms, syncs: (gp.stats.gpuFrame || {}).syncs, readbacks: (gp.stats.gpuFrame || {}).readbacks };
    });
  }
  window.oceanPack = { look, lookTime, views: views.map((v) => ({ name: v.name, why: v.why, strip: v.strip || null })), floating, splash, shoreShot, beetle, render, time, waves, names: list.map((s) => s.name), seaTakesFrame };
  window.oceanPackReady = true;
}
