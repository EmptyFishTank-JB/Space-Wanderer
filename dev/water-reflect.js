// Water reflections (dev/water-reflect.html, driven by tools/water-reflect-shots.mjs; docs/water-reflect/README.md): the flight renderer's frames at fixed viewpoints on the card (the one GPU frame),
// with the reflections at a level (off, low, high), as PNGs, with the frame's trips (syncs, readbacks: none wanted), the reflection's numbers and the frame's time (the card finished each frame).
// All in Mavis 1102's system: Damian 1020's sea (the Pill afloat at its dive site, a ship hovering, the ocean station by day and by night), Tamsin's coast with a port base on its shore (by day and
// at sunset), Nyxar's methane lake with a ship over it.
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice, setWarmLimitsForTest } from '../src/render/gpu/context.js';
import { drawPicture } from '../src/render/film.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, v3, rotate, relief, wetAt } from '../src/flight/world3d.js';
import { ortho, toWorld, dirToWorld } from '../src/flight/craft.js';
import { skyFor } from '../src/render/sky.js';
import { dirOf as geoDir } from '../src/flight/geo.js';
import { regionsOf, dirOf as lakeDir, edgeM } from '../src/flight/lakes.js';
import { diveSite } from '../src/flight/divedev.js';
import { REFLECT_FORCE, reflectCapture, reflectState, gpuReflect } from '../src/flight/water-reflect-view.js';
import { createSectionTimer, summarize } from '../src/bench/section-timer.js';

const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true, gpu: true, sea: true, ground: true, frame: true, raceFx: true, tone: 'filmic', planetshine: true, cloud3d: 'sheet' };
const SYS = 'mw1:-1.0.0.11';

export async function install() {
  const data = await loadData();
  const gp = new GraphicsRenderer();
  setWarmLimitsForTest(36e5, 9e5, 36e5); // (a software card standing in builds the sea for minutes: never left on the processor for its time here)
  gpuDecide('gpu', location.search);
  const sc = systemScene(MW1_SEED, SYS, data.space, 0), sky = skyFor(MW1_SEED, sc.sys, data.space);
  const canvas = (s) => Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) });
  const sunDir = (body) => rotate(v3.norm(v3.mul(body.c, -1)), body.axis, -body.spin);
  /** The mission time (s) at which the star stands nearest `elev` degrees over a body-fixed point n, over one turn of the world. */
  function timeFor(body, n, elev) {
    let best = null;
    const period = Math.abs(body.period) || 86400;
    for (let k = 0; k < 192; k++) {
      const mt = (k / 192) * period;
      advance(sc, mt);
      const e = (Math.asin(v3.dot(sunDir(body), n)) * 180) / Math.PI;
      if (!best || Math.abs(e - elev) < Math.abs(best.e - elev)) best = { mt, e };
    }
    sc.mt = best.mt; advance(sc, best.mt); // (the scene at that moment: the views and the models are placed in it)
    return best;
  }
  /** A local frame at the body-fixed point n, x along the heading h (a tangent), y to its left: P(x, y, z m over the radius) body-fixed km. */
  function local(body, n, h) {
    const y = v3.norm(v3.cross(n, h)), x = v3.cross(y, n), Rm = body.R * 1000;
    return { n, x, y, P: (a, b, z) => v3.mul(v3.norm(v3.add(n, v3.add(v3.mul(x, a / Rm), v3.mul(y, b / Rm)))), body.R + z / 1000) };
  }
  /** The tangent at n toward the star's bearing turned by `turn` rad (the view's heading: the star to one side). */
  const headTo = (body, n, turn) => { const L = sunDir(body), t = v3.norm(v3.sub(L, v3.mul(n, v3.dot(L, n)))), s = v3.cross(n, t); return v3.norm(v3.add(v3.mul(t, Math.cos(turn)), v3.mul(s, Math.sin(turn)))); };
  const cam = (body, F, from, to) => {
    const fr = { kind: 'spin', id: body.id }, a = toWorld(sc, fr, F.P(...from)), b = toWorld(sc, fr, F.P(...to));
    return { p: a, ...ortho(v3.norm(v3.sub(b, a)), dirToWorld(sc, fr, F.n)) };
  };
  /** A model at local (x, y, z), facing the heading turned by yaw (rad). */
  const model = (body, F, at, yaw, extra) => {
    const fr = { kind: 'spin', id: body.id }, f = v3.norm(v3.add(v3.mul(F.x, Math.cos(yaw)), v3.mul(F.y, Math.sin(yaw))));
    const o = ortho(dirToWorld(sc, fr, f), dirToWorld(sc, fr, F.n));
    return { p: toWorld(sc, fr, F.P(...at)), ...o, thrust: 0, gearDown: false, amb: 0.45, sun: 1, fr, ...extra };
  };
  /** The nearest coast to a point along 24 bearings (land to sea or sea to land), and the way out to sea there: { c, sea } body-fixed. */
  function coastNear(body, n0) {
    const Rm = body.R * 1000, mv = (n, t, m) => v3.norm(v3.add(n, v3.mul(t, m / Rm)));
    const tang = (n, a) => { const e = v3.norm(v3.cross(body.axis ? [0, 0, 1] : [0, 0, 1], n)), no = v3.cross(n, e); return v3.norm(v3.add(v3.mul(e, Math.cos(a)), v3.mul(no, Math.sin(a)))); };
    const wet0 = wetAt(body, n0);
    let best = null;
    for (let a = 0; a < 24; a++) {
      const t = tang(n0, (a / 24) * 2 * Math.PI);
      for (let d = 250; d < 60000; d += 250) { if (wetAt(body, mv(n0, t, d)) === wet0) continue; if (!best || d < best.d) best = { d, t }; break; }
    }
    if (!best) return null;
    let lo = best.d - 250, hi = best.d;
    for (let q = 0; q < 14; q++) { const m = (lo + hi) / 2; if (wetAt(body, mv(n0, best.t, m)) === wet0) lo = m; else hi = m; }
    const c = mv(n0, best.t, (lo + hi) / 2);
    let sea = [0, 0, 0];
    for (let a = 0; a < 16; a++) { const t = tang(c, (a / 16) * 2 * Math.PI); if (wetAt(body, mv(c, t, 600))) sea = v3.add(sea, t); }
    sea = v3.norm(v3.sub(sea, v3.mul(c, v3.dot(sea, c))));
    return { c, sea };
  }
  const W = () => ({ damian: sc.byId.p4d, tamsin: sc.byId.pw, nyxar: sc.byId.pnm });
  const damianSite = (k = 0) => { const body = W().damian, s = diveSite(body), n = s.nb; return { body, n: k ? v3.norm(v3.add(n, v3.mul(v3.norm(v3.cross(n, [0, 0, 1])), k / (body.R * 1000)))) : n }; };
  const coasts = new Map();
  const coastOf = (lat = -19, lon = 127) => { const k = `${lat},${lon}`; if (!coasts.has(k)) coasts.set(k, coastNear(W().tamsin, geoDir(W().tamsin, lat, lon))); return coasts.get(k); };
  const SHOTS = {
    // the Pill afloat on Damian's dive site, the chase camera behind and over it
    pill: () => {
      const { body, n } = damianSite(), t = timeFor(body, n, 32), F = local(body, n, headTo(body, n, 2.2));
      return { body, mt: t.mt, sun: t.e, models: [model(body, F, [0, 0, -0.7], 0, { mesh: 'speeder', craft: 'hover-pill', tint: 0, burn: false })], cam: cam(body, F, [-15, 4, 4.2], [0, 0, 0.6]) };
    },
    // a ship hovering 5 m over Damian's open sea, a low chase camera behind it
    hover: () => {
      const { body, n } = damianSite(4000), t = timeFor(body, n, 30), F = local(body, n, headTo(body, n, 2.0));
      return { body, mt: t.mt, sun: t.e, models: [model(body, F, [0, 0, 5], 0.4, { mesh: 'courser', gearDown: true })], cam: cam(body, F, [-45, 10, 6], [0, 0, 3.5]) };
    },
    // the ocean station on its legs in Damian's sea, a ship by it
    station: () => {
      const { body, n } = damianSite(7000), t = timeFor(body, n, 26), F = local(body, n, headTo(body, n, 2.4));
      return { body, mt: t.mt, sun: t.e, models: [model(body, F, [0, 0, 0], 0.3, { mesh: 'oceanbase', lod: 0 }), model(body, F, [-120, 40, 22], 0.2, { mesh: 'courser' })], cam: cam(body, F, [-330, 70, 6], [0, 0, 22]) };
    },
    // the same by night: the station's lamps and the ship's lights in the water
    'station-night': () => {
      const { body, n } = damianSite(7000), t = timeFor(body, n, -22), F = local(body, n, headTo(body, n, 2.4));
      return { body, mt: t.mt, sun: t.e, models: [model(body, F, [0, 0, 0], 0.3, { mesh: 'oceanbase', lod: 0, lights: true }), model(body, F, [-120, 40, 22], 0.2, { mesh: 'courser', lights: true })], cam: cam(body, F, [-330, 70, 6], [0, 0, 22]) };
    },
    // Tamsin's shore across the water from 1.1 km out, a port base on it 400 m in, a ship over the water
    coast: (elev = 24, lat, lon) => {
      const body = W().tamsin, C = coastOf(lat, lon), out = 1100, n = v3.norm(v3.add(C.c, v3.mul(C.sea, out / (body.R * 1000)))), t = timeFor(body, n, elev);
      const F = local(body, n, v3.mul(C.sea, -1)), g = (m) => Math.max(0, relief(body, v3.norm(F.P(m, 0, 0))) * 1000);
      return { body, mt: t.mt, sun: t.e, models: [model(body, F, [out + 400, 60, g(out + 400)], Math.PI, { mesh: 'base' }), model(body, F, [260, -50, 9], 2.6, { mesh: 'courser' })], cam: cam(body, F, [0, 0, 6], [out, 0, 20]) };
    },
    // the hovering ship at sunset, looking toward the low star over Damian's sea
    sunset: () => {
      const { body, n } = damianSite(4000), t = timeFor(body, n, 2), F = local(body, n, headTo(body, n, 0.25));
      return { body, mt: t.mt, sun: t.e, models: [model(body, F, [0, 0, 5], 0.4, { mesh: 'courser', gearDown: true, lights: true })], cam: cam(body, F, [-45, 10, 6], [0, 0, 3.5]) };
    },
    // Nyxar's lake from its water, the shore 150 m off, a ship over the liquid
    lake: () => {
      const body = W().nyxar, G = regionsOf(body)[0], ox = Math.cos(0.7), oy = Math.sin(0.7);
      let r = 0; while (r < G.reach * 1.2 && edgeM(G, ox * r, oy * r) < 0) r += 100;
      const sx = ox * (r - 150), sy = oy * (r - 150), n = lakeDir(body, G, sx, sy), t = timeFor(body, n, 22);
      const h = v3.norm(v3.add(v3.mul(G.e, ox), v3.mul(G.n, oy))), F = local(body, n, h);
      return { body, mt: t.mt, sun: t.e, models: [model(body, F, [70, 25, 10], 1.2, { mesh: 'courser' })], cam: cam(body, F, [0, 0, 4], [150, 0, 6]) };
    },
  };
  let last = null, timer = null;
  const cardFrames = [];
  /** The section timer (src/bench/section-timer.js: processor and card time per part, the card's read only once ready), made once; the reflection's parts wrapped as they exist. */
  function sections() {
    if (!timer) timer = createSectionTimer({ gl: gpuDevice().gl });
    const own = (obj, m, name) => { if (!obj || typeof obj[m] !== 'function' || (Object.prototype.hasOwnProperty.call(obj, m) && obj[m].__sectionOf)) return; obj[m] = obj[m]; timer.wrap(obj, m, name); }; // (an own copy of the method first: wrap takes own methods only)
    const st = reflectState(), Vw = st.view, G = gpuReflect();
    own(Vw, 'render', 'reflect.other'); own(Vw, 'ground', 'reflect.ground'); own(Vw, 'sceneOnCard', 'reflect.models'); own(Vw, 'wxFrame', 'reflect.other'); own(G, 'resolve', 'reflect.resolve');
    own(gp, 'ground', 'main.ground'); own(gp, 'sceneOnCard', 'main.models');
    return timer;
  }
  const q = (a, p) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))] : 0);
  /** Frame-time numbers of a list (ms): median, p90, p99, worst, and how many past 16.7 ms. */
  const statsOf = (a) => ({ mean: +(a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)).toFixed(2), median: +q(a, 0.5).toFixed(2), p90: +q(a, 0.9).toFixed(2), p99: +q(a, 0.99).toFixed(2), max: +Math.max(0, ...a).toFixed(2), over16: a.filter((x) => x > 16.7).length, n: a.length });
  /**
   * A viewpoint drawn n times at render scale s with the reflections at `level` ('off', 'low', 'high'); the picture k times up. ms: the median of the draws, the card finished each.
   * warm: frames drawn first and not timed (the passes' first draws ask the card for errors and their caches fill: not the steady cost); parts: the section timer on (per part
   * processor times per frame here, the card's later from cardParts()).
   */
  function render(name, { s = 1, k = 3, n = 3, warm = 0, level = 'high', post = {}, debug = false, parts = false } = {}) {
    const V = SHOTS[name](), c = canvas(s);
    sc.mt = V.mt; advance(sc, V.mt);
    REFLECT_FORCE.level = level;
    const T = [], C = [], R = [], P = [];
    let reused = 0;
    const frame = () => gp.render(c.getContext('2d'), { scene: sc, sky, cam: V.cam, t: 12.5, orbits: false, models: V.models, craft: null, rocks: [], lamps: [], figures: false, post: { ...POST, ...post } }, s);
    try {
      for (let i = 0; i < warm; i++) { frame(); gpuDevice().gl.finish(); }
      const Tm = parts ? sections() : null;
      for (let i = 0; i < n; i++) {
        const t0 = performance.now();
        if (Tm) Tm.beginFrame({ name, level, i });
        frame();
        if (Tm) P.push(Tm.endFrame().cpu);
        C.push(performance.now() - t0); // (the processor's time for the frame, before the card is waited for)
        gpuDevice().gl.finish();
        T.push(performance.now() - t0);
        R.push(gp.stats.reflect ? gp.stats.reflect.ms : 0);
        if (gp.stats.reflect && gp.stats.reflect.reused) reused++; // (the last frame's view standing for this one: water-reflect.js REUSE)
      }
    } finally { REFLECT_FORCE.level = undefined; }
    const big = Object.assign(document.createElement('canvas'), { width: c.width * k, height: c.height * k });
    drawPicture(big.getContext('2d'), c, big.width, big.height, 0, 0, 'pixel');
    const F = gp.stats.gpuFrame || {};
    last = { name, level };
    const partsCpu = P.length ? Object.fromEntries(Object.entries(summarize(P)).map(([k2, v]) => [k2, +v.median.toFixed(3)])) : null;
    return { url: big.toDataURL('image/png'), ms: +q(T, 0.5).toFixed(1), frame: statsOf(T), cpuMs: +q(C, 0.5).toFixed(2), cpu: statsOf(C), reflectMs: statsOf(R), reused, partsCpu, main: Object.fromEntries(Object.entries(gp.stats).filter(([, v]) => typeof v === 'number').map(([k2, v]) => [k2, +v.toFixed(2)])), msAll: T.map((x) => +x.toFixed(1)), syncs: F.syncs || [], readbacks: F.readbacks ?? null, uploads: F.uploads ?? null, reflect: gp.stats.reflect, sea: gp.stats.gpuSea && { ok: gp.stats.gpuSea.ok, reason: gp.stats.gpuSea.reason }, lakes: gp.stats.gpuLakes, ground: !!(gp.stats.gpuGround && gp.stats.gpuGround.ok), sunDeg: +V.sun.toFixed(1), debug: debug ? reflectCapture() : null };
  }
  /** The card's times per part (ms, medians) of the frames drawn with parts on whose queries are in, by viewpoint and level; null where the card can't time (no EXT_disjoint_timer_query_webgl2). */
  function cardParts() {
    if (!timer || !timer.available) return null;
    for (const f of timer.poll()) cardFrames.push(f);
    const by = {};
    for (const f of cardFrames) { const key = `${f.tag.name}|${f.tag.level}`; (by[key] ||= []).push({ ...f.card, total: f.total }); }
    cardFrames.length = 0;
    return Object.fromEntries(Object.entries(by).map(([key, L]) => [key, Object.fromEntries(Object.entries(summarize(L)).map(([k2, v]) => [k2, +v.median.toFixed(3)]))]));
  }
  window.waterReflect = { render, cardParts, names: Object.keys(SHOTS), last: () => last };
  window.wrReady = true;
}
