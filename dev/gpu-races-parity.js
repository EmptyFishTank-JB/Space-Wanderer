// The races' track on the graphics card against the processor (dev/gpu-parity.html's races section, run by node tools/gpu-parity.mjs races): each scene of
// dev/gpu-races-shots.js (a tube's floor and corkscrew, a built raceway by day and night, a ground circuit, a water race) drawn twice by the flight renderer from
// the same session, camera and time: RENDERER on SOFTWARE (the session's own models, the processor's levels and budgets) and on GPU (the track handed to the card:
// src/flight/gpu-track.js, the card's tune made equal to the processor's so the same chunks are drawn at the same levels), at render scales 1 and 2, the rasters compared
// pixel by pixel (colors, depths, what is covered); the track's draw calls and uploaded bytes counted (the first frame, which sends the race's meshes, and a steady one,
// which sends none); the frame timed each way; and the card lost, which hands the same frame back to the processor.
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { gpuModels } from '../src/flight/gpu-models-draw.js';
import { COST } from '../src/flight/gpu-models.js';
import { EQUAL_TUNE, TUNE } from '../src/flight/gpu-track.js';
import { drawPicture } from '../src/render/film.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { raceShots } from './gpu-races-shots.js';

const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };

export async function installRacesParity() {
  const data = await loadData();
  const shots = await raceShots(data);
  const canvases = {};
  const canvasAt = (s, key) => canvases[`${key}:${s}`] || (canvases[`${key}:${s}`] = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) }));
  const sw = new GraphicsRenderer(), gp = new GraphicsRenderer();
  /** One frame of a shot: gpu false is the processor's (the session's own models), true the track handed to the card (tune: EQUAL_TUNE or the card's own). Its time (ms). */
  function frame(r, shot, s, gpu, key, tune = EQUAL_TUNE, handed = gpu) {
    const G = gpu ? gpuModels() : null, cost = G && G.cost;
    if (G) G.cost = COST.always;
    try {
      const c = canvasAt(s, key), o = shot.opts(handed, tune), t0 = performance.now();
      r.render(c.getContext('2d'), { ...o, post: { ...POST, gpu } }, s);
      return performance.now() - t0;
    } finally { if (G) G.cost = cost; }
  }
  const snap = (r) => ({ bytes: r.R.bytes.slice(), depth: r.R.depth.slice(), w: r.R.w, h: r.R.h, scene: r.stats.gpuScene, models: r.stats.gpuModels });
  function compare(A, G, box) {
    const n = A.w * A.h;
    let eq = 0, o2 = 0, o8 = 0, max = 0, cov = 0, zRel = 0, covered = 0, bn = 0, beq = 0, b2 = 0, b8 = 0, alpha = 0, zBad = 0, first = null;
    for (let k = 0; k < n; k++) {
      const o = k * 4, x = k % A.w, y = (k / A.w) | 0;
      const d = Math.max(Math.abs(A.bytes[o] - G.bytes[o]), Math.abs(A.bytes[o + 1] - G.bytes[o + 1]), Math.abs(A.bytes[o + 2] - G.bytes[o + 2]));
      const za = A.depth[k], zg = G.depth[k];
      if (A.bytes[o + 3] !== G.bytes[o + 3]) alpha++;
      if (d > 8 && !first) first = [x, y, [...A.bytes.slice(o, o + 4)], [...G.bytes.slice(o, o + 4)], za, zg];
      if (d === 0) eq++; if (d <= 2) o2++; if (d <= 8) o8++; if (d > max) max = d;
      if ((za > 0) !== (zg > 0)) cov++;
      if (za > 0) covered++;
      if (za > 0 && zg > 0) { const r = Math.abs(za - zg) / Math.max(za, zg); zRel = Math.max(zRel, r); if (r > 1e-3) zBad++; }
      if (box && x >= box[0] && y >= box[1] && x <= box[2] && y <= box[3]) { bn++; if (d === 0) beq++; if (d <= 2) b2++; if (d <= 8) b8++; }
    }
    const pct = (v, m = n) => (m ? (100 * v) / m : 100);
    return { n, alpha, first, zBad, zBadPct: pct(zBad, covered), eqPct: pct(eq), le2: pct(o2), le8: pct(o8), max, covXor: cov, covXorPct: pct(cov), covered, zRel, boxPx: bn, boxEq: pct(beq, bn), boxLe2: pct(b2, bn), boxLe8: pct(b8, bn) };
  }
  /** What the track cost the card in a frame: draw calls, the chunks the plan culled and drew, triangles, the bytes of meshes sent (0 once the race's parts are up). */
  const costOf = (sc) => (sc && sc.track ? { draws: sc.draws, chunks: sc.track.chunks, drawn: sc.track.drawn, cone: sc.track.cone, view: sc.track.view, far: sc.track.far, tris: sc.track.tris, parts: sc.track.parts, outSkipped: sc.track.outSkipped, lod: sc.track.lod, meshUploads: sc.meshUploads, bytesUp: sc.bytesUp, trackBytes: sc.track.bytes } : null);
  /** One shot at one scale: the cold frame (the card gets the race's meshes), the parity frame, then reps timed each way. */
  async function shotAt(shot, s, reps) {
    frame(sw, shot, s, false, 'sw');
    frame(gp, shot, s, true, 'gp'); const cold = costOf(gp.stats.gpuScene);
    frame(sw, shot, s, false, 'sw'); frame(gp, shot, s, true, 'gp');
    const A = snap(sw), G = snap(gp), sc = G.scene, cmp = compare(A, G, sc && sc.ok ? sc.box : null), steady = costOf(sc);
    const t = { swFrame: [], gpFrame: [], swThings: [], gpThings: [], pass: [] };
    for (let i = 0; i < reps; i++) {
      t.swFrame.push(frame(sw, shot, s, false, 'sw')); t.swThings.push(sw.stats.things);
      t.gpFrame.push(frame(gp, shot, s, true, 'gp')); t.gpThings.push(gp.stats.things); if (gp.stats.gpuModels != null) t.pass.push(gp.stats.gpuModels);
      await tick();
    }
    const ms = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, median(v)]));
    // (the card's own reach and budget, not made equal: what the game would draw there)
    frame(gp, shot, s, true, 'gp', TUNE); const own = costOf(gp.stats.gpuScene);
    return { shot: shot.name, kind: shot.kind, why: shot.why, s, w: A.w, h: A.h, scene: sc ? { instances: sc.instances, polys: sc.polys, box: sc.box, px: sc.px, ok: sc.ok } : null, cmp, cold, steady, own, readbacks: sc && sc.ok ? sc.readbacks : null, ms };
  }
  /**
   * The tolerances, per kind of scene (the default: coverage 0.1%, 98% within 8 levels, 1% of covered depths off by 1e-3). A tube's far end is a lattice of single-texel dots of the
   * glass a fraction of a pixel apart: which pixel an alpha-tested dot lands on is the card's and the raster's own (a moire of 128 pixels in 57,600, never a missing polygon). A built
   * deck's markings (the center stripe, the edge strips, the rails' tops) lie a few centimeters over the deck: at 50 m and more their depths differ by less than a part in a thousand and
   * which of two coplanar polygons wins a pixel is the arithmetic's, in either raster.
   */
  const TOL = { tube: { cov: 0.5, le8: 98, zBad: 1.5 }, built: { cov: 0.1, le8: 98, zBad: 2.5 } };
  const verdicts = (r) => {
    const c = r.cmp, st = r.steady, t = { cov: 0.1, le8: 98, zBad: 1, ...(TOL[r.kind] || {}) };
    return [
      ['the scene went through on the card', !!(r.scene && r.scene.ok)],
      ['the track went in as static data (steady frame sends no mesh)', !!st && st.bytesUp === 0 && st.meshUploads === 0],
      r.first ? ['the first frame sent the race\'s meshes', !!r.cold && r.cold.bytesUp > 0] : ['the race stays on the card across render scales (the second scale sends nothing)', !!r.cold && r.cold.bytesUp === 0],
      [`coverage ${t.cov}% at most`, c.covXorPct <= t.cov],
      [`${t.le8}% within 8 levels`, c.le8 >= t.le8],
      [`${t.zBad}% of covered pixels' depths off by 1e-3 at most`, c.zBadPct <= t.zBad],
      ['one readback', r.readbacks === 1],
    ];
  };
  async function run({ scales = [1, 2], reps = 5, only = null } = {}) {
    const decision = gpuDecide('gpu', location.search), results = [];
    if (decision.path !== 'gpu') return { decision, results };
    for (const shot of shots) {
      if (only && !only.includes(shot.name)) continue;
      for (const s of scales) { const r = await shotAt(shot, s, reps); r.first = s === scales[0]; r.verdicts = verdicts(r); results.push(r); }
    }
    return { decision, renderer: gpuDevice() && gpuDevice().probe.renderer, results };
  }
  /** A shot alone on the page (its processor or card picture), k times up, at its own size for a screenshot: its id. */
  function picture(name, s, which, k = 1) {
    gpuDecide('gpu', location.search);
    const shot = shots.find((x) => x.name === name), onCard = which === 'gp';
    for (let i = 0; i < 2; i++) frame(onCard ? gp : sw, shot, s, onCard, which, onCard ? TUNE : EQUAL_TUNE);
    const c = canvasAt(s, which), b = Object.assign(document.createElement('canvas'), { width: c.width * k, height: c.height * k });
    drawPicture(b.getContext('2d'), c, b.width, b.height, 0, 0, 'pixel');
    b.id = `races-${name}-${which}-${s}-${k}`; b.style.width = `${c.width / s}px`; b.style.height = `${c.height / s}px`;
    let host = document.getElementById('rshots'); if (!host) { host = document.createElement('div'); host.id = 'rshots'; document.body.append(host); }
    host.append(b);
    return b.id;
  }
  function showAlone(id) {
    for (const c of document.querySelectorAll('#rshots > canvas')) c.style.display = c.id === id ? 'block' : 'none';
    const c = document.getElementById(id);
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: '9999' });
    return { w: parseFloat(c.style.width), h: parseFloat(c.style.height) };
  }
  /**
   * The card lost: (a) between frames (the decision falls back to the processor: the session is not handing the track over any more); (b) UNDER a frame (the session has handed the track
   * over and the card is gone when the renderer goes to draw: the same frame drawn by the processor from the hand-off's own cpu()); restored, the card again.
   */
  async function lost() {
    const shot = shots.find((x) => x.name === 'tubeFloor');
    const compareWith = (A, G) => { let diff = 0; for (let k = 0; k < A.bytes.length; k++) if (A.bytes[k] !== G.bytes[k]) diff++; return diff; };
    const same = (gpu, handed) => { frame(sw, shot, 1, false, 'sw'); frame(gp, shot, 1, gpu, 'gp', EQUAL_TUNE, handed); const A = snap(sw), G = snap(gp); return { diff: compareWith(A, G), ok: !!(G.scene && G.scene.ok), le8: compare(A, G, null).le8 }; };
    const d0 = gpuDecide('gpu', ''), before = same(d0.path === 'gpu', d0.path === 'gpu'), dev = gpuDevice(), ext = dev.gl.getExtension('WEBGL_lose_context');
    ext.loseContext();
    const under = same(true, true); // (still told to use the card, the track handed over: the renderer finds it gone)
    await new Promise((ok) => setTimeout(ok, 100));
    const d1 = gpuDecide('gpu', ''), between = same(d1.path === 'gpu', d1.path === 'gpu');
    ext.restoreContext();
    await new Promise((ok) => setTimeout(ok, 300));
    const d3 = gpuDecide('gpu', '');
    for (let i = 0; i < 2; i++) same(d3.path === 'gpu', d3.path === 'gpu');
    const after = same(d3.path === 'gpu', d3.path === 'gpu');
    return { before, under, between, decisionLost: d1, decisionRestored: d3, after };
  }
  /** The same shot at two render scales on the card: the track it was handed and what it drew, to see nothing in it is the picture's size. */
  function planAt(name) {
    const shot = shots.find((x) => x.name === name), out = {};
    for (const s of [1, 2]) { frame(gp, shot, s, true, 'gp'); frame(gp, shot, s, true, 'gp'); const sc = gp.stats.gpuScene; out[s] = { w: gp.R.w, h: gp.R.h, focal: gp.R.focal, scene: sc, cost: costOf(sc) }; }
    return out;
  }
  /** For debugging: a shot's two frames compared, and the first n pixels that differ by more than 8: [x, y, cpu, gpu, z cpu, z gpu]. */
  function worst(name, s = 1, n = 12) {
    gpuDecide('gpu', location.search);
    const shot = shots.find((x) => x.name === name);
    for (let i = 0; i < 2; i++) { frame(sw, shot, s, false, 'sw'); frame(gp, shot, s, true, 'gp'); }
    const A = snap(sw), G = snap(gp), out = [], rows = {};
    for (let k = 0; k < A.w * A.h; k++) {
      const o = k * 4, d = Math.max(Math.abs(A.bytes[o] - G.bytes[o]), Math.abs(A.bytes[o + 1] - G.bytes[o + 1]), Math.abs(A.bytes[o + 2] - G.bytes[o + 2]));
      if (d > 8) { const y = (k / A.w) | 0; rows[y] = (rows[y] || 0) + 1; if (out.length < n) out.push([k % A.w, y, [...A.bytes.slice(o, o + 4)], [...G.bytes.slice(o, o + 4)], A.depth[k], G.depth[k]]); }
    }
    // (where the depths disagree: by how far the surface is, and how often the two pictures also differ in color there)
    const hist = { '<50m': [0, 0], '50-200m': [0, 0], '>200m': [0, 0] };
    for (let k = 0; k < A.w * A.h; k++) {
      const za = A.depth[k], zg = G.depth[k];
      if (za > 0 && zg > 0 && Math.abs(za - zg) / Math.max(za, zg) > 1e-3) { const d = 1 / Math.max(za, zg), b = d < 50 ? '<50m' : d < 200 ? '50-200m' : '>200m', o = k * 4; hist[b][0]++; if (Math.max(Math.abs(A.bytes[o] - G.bytes[o]), Math.abs(A.bytes[o + 1] - G.bytes[o + 1]), Math.abs(A.bytes[o + 2] - G.bytes[o + 2])) > 8) hist[b][1]++; }
    }
    return { out, rows, hist, raster: compare(A, G, null) };
  }
  window.parityRaces = { worst, run, picture, showAlone, lost, planAt, SHOTS: shots.map((s) => s.name), why: Object.fromEntries(shots.map((s) => [s.name, s.why])) };
  window.parityRacesReady = true;
}
