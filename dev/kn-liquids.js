// Kelvaris's leads and Nyxar's lakes (dev/kn-liquids.html, driven by tools/kn-liquids-shots.mjs): the flight renderer's frames at fixed viewpoints on the card (the one GPU frame), as PNGs, with the
// frame's trips (syncs and readbacks: none wanted) and times. The viewpoints are worked out from the worlds' own liquid (lakes.js), so they hold wherever the shapes go.
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { drawPicture } from '../src/render/film.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, v3, rotate, relief } from '../src/flight/world3d.js';
import { ortho, makeCraft, toWorld, dirToWorld, waterDepthM } from '../src/flight/craft.js';
import { skyFor } from '../src/render/sky.js';
import { floatStep, newFloat } from '../src/flight/float.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { regionsOf, dirOf, edgeM, cracksAt, wiggle, iceMarginM } from '../src/flight/lakes.js';
import { LIQUIDS } from '../src/flight/liquid.js';
import { setGpuLakesForTest } from '../src/flight/gpu-lakes-draw.js';

const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true, gpu: true, sea: true, ground: true, frame: true, raceFx: true };
const SYS = 'mw1:-1.0.0.11';

export async function install() {
  const data = await loadData();
  const gp = new GraphicsRenderer();
  gpuDecide('gpu', location.search);
  const sc = systemScene(MW1_SEED, SYS, data.space, 0), sky = skyFor(MW1_SEED, sc.sys, data.space);
  const canvas = (s) => Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) });
  /** The mission time (s) at which the star stands nearest `elev` degrees over a point, over one turn. */
  function timeFor(body, G, elev) {
    let best = null;
    const period = Math.abs(body.period);
    for (let k = 0; k < 96; k++) {
      const mt = (k / 96) * period;
      advance(sc, mt);
      const L = rotate(v3.norm(v3.mul(body.c, -1)), body.axis, -body.spin), e = (Math.asin(v3.dot(L, G.c)) * 180) / Math.PI;
      if (!best || Math.abs(e - elev) < Math.abs(best.e - elev)) best = { mt, e };
    }
    return best;
  }
  /** A camera at (x, y, h m over the level) on a region's plane looking at (tx, ty, th). */
  function camera(body, G, level, from, to) {
    const P = (p) => v3.mul(dirOf(body, G, p[0], p[1]), body.R + (level + p[2]) / 1000);
    const fr = { kind: 'spin', id: body.id }, a = toWorld(sc, fr, P(from)), b = toWorld(sc, fr, P(to));
    return { p: a, ...ortho(v3.norm(v3.sub(b, a)), dirToWorld(sc, fr, dirOf(body, G, from[0], from[1]))) };
  }
  const model = (body, c, mesh) => { const fr = { kind: 'spin', id: body.id }; return { mesh, p: toWorld(sc, fr, c.p), f: dirToWorld(sc, fr, c.f), r: dirToWorld(sc, fr, c.r), u: dirToWorld(sc, fr, c.u), thrust: 0, gearDown: true, amb: 0.45, sun: 1 }; };
  /** A lake's shore point straight along a heading from its middle: { x, y, ox, oy (unit, out from the lake) }. */
  function shoreOf(G, heading) {
    const ox = Math.cos(heading), oy = Math.sin(heading);
    let r = 0;
    while (r < G.reach * 1.2 && edgeM(G, ox * r, oy * r) < 0) r += 200;
    let lo = r - 200, hi = r;
    for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; (edgeM(G, ox * m, oy * m) < 0 ? (lo = m) : (hi = m)); }
    return { x: ox * lo, y: oy * lo, ox, oy };
  }
  const worlds = () => ({ nyxar: sc.byId.pnm, kelvaris: sc.byId.p4k });
  /** A spot on a field's lead `k`, `s` along it, with its across direction. */
  const onLead = (G, k, s) => { const L = G.leads[k], w = wiggle(L, s); return { x: L.px + L.ux * s - L.uy * w, y: L.py + L.uy * s + L.ux * w, ax: -L.uy, ay: L.ux, ux: L.ux, uy: L.uy }; };
  /** A spot along a lead whose water is open (or frozen over, where `frozen`). */
  function leadSpot(G, k, frozen = false) {
    for (let i = 0; i < 4000; i++) {
      const s = (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 25, P = onLead(G, k, s), c = cracksAt(G, P.x, P.y);
      if (Math.abs(s) < G.leads[k].half * 0.7 && (frozen ? c.open > 20 && c.crack < -3 : c.open < -8)) return { ...P, s };
    }
    return onLead(G, k, 0);
  }
  const SHOTS = {
    'nyxar-shore': () => {
      const body = worlds().nyxar, G = regionsOf(body)[0], S = shoreOf(G, 0.7), t = timeFor(body, G, 28);
      return { body, G, mt: t.mt, level: 0, from: [S.x + S.ox * 55 - S.oy * 60, S.y + S.oy * 55 + S.ox * 60, 16], to: [S.x - S.ox * 15 + S.oy * 40, S.y - S.oy * 15 - S.ox * 40, 0] };
    },
    'nyxar-sea': () => {
      const body = worlds().nyxar, G = regionsOf(body)[0], S = shoreOf(G, 2.6), t = timeFor(body, G, 20);
      return { body, G, mt: t.mt, level: 0, from: [S.x - S.ox * 300, S.y - S.oy * 300, 6], to: [S.x - S.ox * 200 + S.oy * 60, S.y - S.oy * 200 - S.ox * 60, 1] };
    },
    'nyxar-high': () => {
      const body = worlds().nyxar, G = regionsOf(body)[1], S = shoreOf(G, 0.7), t = timeFor(body, G, 35);
      return { body, G, mt: t.mt, level: 0, from: [S.x + S.ox * 700, S.y + S.oy * 700, 420], to: [S.x - S.ox * 600, S.y - S.oy * 600, 0] };
    },
    'nyxar-beetle': () => {
      const body = worlds().nyxar, G = regionsOf(body)[0], S = shoreOf(G, 0.7), t = timeFor(body, G, 30);
      let d = 0, n;
      for (; d < 80; d += 0.5) { n = dirOf(body, G, S.x - S.ox * d, S.y - S.oy * d); if (waterDepthM(body, n) > 1.0) break; }
      const fwd = v3.norm(v3.add(v3.mul(G.e, -S.ox), v3.mul(G.n, -S.oy))), depth = waterDepthM(body, n);
      const c = makeCraft('rover', v3.mul(n, body.R - depth / 1000), fwd, n, { kind: 'spin', id: body.id });
      const x = S.x - S.ox * d, y = S.y - S.oy * d;
      return { body, G, mt: t.mt, level: 0, craft: c, mesh: 'rover', from: [x + S.ox * 8 - S.oy * 16, y + S.oy * 8 + S.ox * 16, 5], to: [x, y, 1] };
    },
    'kelvaris-lead': () => {
      const body = worlds().kelvaris, G = regionsOf(body)[0], P = leadSpot(G, 0), t = timeFor(body, G, 24);
      return { body, G, mt: t.mt, level: 1.2, from: [P.x - P.ux * 45 + P.ax * 28, P.y - P.uy * 45 + P.ay * 28, 14], to: [P.x + P.ux * 30, P.y + P.uy * 30, 0] };
    },
    'kelvaris-lead-close': () => {
      const body = worlds().kelvaris, G = regionsOf(body)[0], H = G.holes[0], t = timeFor(body, G, 30);
      return { body, G, mt: t.mt, level: 1.2, from: [H.x - H.r * 0.95, H.y - H.r * 0.55, 9], to: [H.x - H.r * 0.3, H.y, 0] };
    },
    'kelvaris-thin': () => {
      const body = worlds().kelvaris, G = regionsOf(body)[0], P = leadSpot(G, 1, true), t = timeFor(body, G, 26);
      return { body, G, mt: t.mt, level: 1.2, from: [P.x - P.ux * 30 + P.ax * 26, P.y - P.uy * 30 + P.ay * 26, 11], to: [P.x, P.y, 0] };
    },
    'kelvaris-high': () => {
      const body = worlds().kelvaris, G = regionsOf(body)[0], t = timeFor(body, G, 35);
      return { body, G, mt: t.mt, level: 1.2, from: [-1800, -1500, 1100], to: [300, 200, 0] };
    },
    'kelvaris-ship': () => {
      const body = worlds().kelvaris, G = regionsOf(body)[0], H = G.holes[0], t = timeFor(body, G, 30);
      const n = dirOf(body, G, H.x, H.y), e = v3.norm(G.e), c = makeCraft('ship', v3.mul(n, body.R + 0.001), e, n, { kind: 'spin', id: body.id });
      c.spec = SHIP_TYPES.courser.spec; c.hull = 1; c.float = newFloat(); c.gear = true;
      for (let k = -40 * 20; k < 0; k++) floatStep(body, c, 1 / 20, t.mt + k / 20);
      return { body, G, mt: t.mt, level: 1.2, craft: c, mesh: 'courser', from: [H.x - 95, H.y - 80, 34], to: [H.x, H.y, 2] };
    },
  };
  /** A viewpoint drawn n times at render scale s; the picture k times up. */
  function render(name, { s = 1, k = 3, n = 3, post = {} } = {}) {
    const V = SHOTS[name](), c = canvas(s);
    sc.mt = V.mt; advance(sc, V.mt);
    const cam = camera(V.body, V.G, V.level, V.from, V.to), models = V.craft ? [{ ...model(V.body, V.craft, V.mesh), lights: false }] : [];
    let ms = 0;
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      gp.render(c.getContext('2d'), { scene: sc, sky, cam, t: 12.5, orbits: false, models, craft: V.craft, rocks: [], lamps: [], figures: false, post: { ...POST, ...post } }, s);
      gpuDevice().gl.finish();
      ms = performance.now() - t0;
    }
    const big = Object.assign(document.createElement('canvas'), { width: c.width * k, height: c.height * k });
    drawPicture(big.getContext('2d'), c, big.width, big.height, 0, 0, 'pixel');
    const F = gp.stats.gpuFrame || {};
    return { url: big.toDataURL('image/png'), ms: +ms.toFixed(1), syncs: F.syncs || [], readbacks: F.readbacks ?? null, lakes: gp.stats.gpuLakes, ground: !!(gp.stats.gpuGround && gp.stats.gpuGround.ok), sunDeg: +((Math.asin(v3.dot(rotate(v3.norm(v3.mul(V.body.c, -1)), V.body.axis, -V.body.spin), V.G.c)) * 180) / Math.PI).toFixed(1) };
  }
  /** Median frame times (ms) of a viewpoint with the lakes' pass and without it, the card finished each frame. */
  function time(name, { s = 1, reps = 9 } = {}) {
    const run = () => { const ms = []; for (let i = 0; i < reps + 2; i++) { const r = render(name, { s, k: 1, n: 1 }); if (i >= 2) ms.push(r.ms); } ms.sort((a, b) => a - b); return ms[ms.length >> 1]; };
    const on = run();
    setGpuLakesForTest(null);
    const off = run();
    setGpuLakesForTest(undefined);
    return { on, off };
  }
  window.knLiquids = { time, render, names: Object.keys(SHOTS), methaneRho: LIQUIDS.methane.rho, margin: iceMarginM, relief };
  window.knReady = true;
}
