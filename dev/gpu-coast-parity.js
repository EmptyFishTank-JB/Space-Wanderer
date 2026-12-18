// The coasts on the graphics card against the processor (dev/gpu-parity.html's coast section, run by node tools/gpu-parity.mjs coast): GPU stage 3b, job 1. Each scene of dev/gpu-coast-shots.js is drawn
// by the flight renderer from the same scene, camera and time on SOFTWARE (render.js ground() and SeaPass) and on GPU with the ground and the sea asked for (`?gpuground=1&gpusea=1`), at render scales
// 1 and 2, compared pixel by pixel (the cheap check: where the card's water look is its own, a river's water and a shore's wet sand, the difference is what it adds), and then in the one GPU frame
// (post.frame, with the card's own effects on, the game's race frame: raceFx; the ships' shadows over water, a known leftover, are off), where the trips are counted: syncs, readbacks, bytes sent, the card's own times.
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { drawPicture } from '../src/render/film.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { coastShots } from './gpu-coast-shots.js';
import { gpuModels } from '../src/flight/gpu-models-draw.js';
import { COST } from '../src/flight/gpu-models.js';
import { gpuWorlds } from '../src/flight/gpu-worlds-draw.js';
import { gpuGiant } from '../src/flight/gpu-giant-draw.js';
import { gpuOcean } from '../src/flight/gpu-ocean-draw.js';
import { COST as COST_WORLDS } from '../src/flight/gpu-worlds.js';
import { COST_GIANT } from '../src/flight/gpu-giant.js';
import { COST_OCEAN } from '../src/flight/gpu-ocean.js';

const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };

export async function installCoastParity() {
  const data = await loadData();
  const shots = await coastShots(data);
  const canvases = {};
  const canvasAt = (s, key) => canvases[`${key}:${s}`] || (canvases[`${key}:${s}`] = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) }));
  const sw = new GraphicsRenderer(), gp = new GraphicsRenderer(), one = new GraphicsRenderer();
  function frame(r, shot, s, gpu, key, frameOne = false) {
    const G = gpu ? gpuModels() : null, cost = G && G.cost;
    if (G) G.cost = COST.always;
    // (the storm's frames have the gas giant in the sky: its pass is sent to the card whatever its cost, as the other parity frames do, so the frame's trips are the storm's own)
    const forceBalls = gpu && shot.kind === 'storm', W = forceBalls ? gpuWorlds() : null, GG = forceBalls ? gpuGiant() : null, OO = forceBalls ? gpuOcean() : null, saved = [W && W.cost, GG && GG.cost, OO && OO.cost];
    if (W) W.cost = COST_WORLDS.always; if (GG) GG.cost = COST_GIANT.always; if (OO) OO.cost = COST_OCEAN.always;
    try {
      const c = canvasAt(s, key), o = shot.opts(gpu), t0 = performance.now();
      r.render(c.getContext('2d'), { ...o, post: { ...POST, gpu, ground: gpu, sea: gpu, ...(frameOne ? { frame: true, raceFx: true, shadows: false } : {}) } }, s);
      return performance.now() - t0;
    } finally { if (G) G.cost = cost; if (W) W.cost = saved[0]; if (GG) GG.cost = saved[1]; if (OO) OO.cost = saved[2]; }
  }
  const snap = (r) => ({ bytes: r.R.bytes.slice(), depth: r.R.depth.slice(), w: r.R.w, h: r.R.h, ground: r.stats.gpuGround, sea: r.stats.gpuSea, groundMs: r.stats.ground, seaMs: r.stats.sea });
  /** The two rasters compared: per pixel (within 8 and 24 levels, the mean error, the coverage) and per 8 x 8 tile (the means: texture averaged out). */
  function compare(A, G) {
    const n = A.w * A.h, T = 8, tw = Math.ceil(A.w / T), th = Math.ceil(A.h / T), sa = new Float64Array(tw * th * 3), sg = new Float64Array(tw * th * 3), cn = new Float64Array(tw * th);
    let o8 = 0, o24 = 0, sum = 0, cov = 0, diff24 = 0, low = 0, la = 0, lg = 0;
    for (let k = 0; k < n; k++) {
      const o = k * 4, x = k % A.w, y = (k / A.w) | 0, d = Math.max(Math.abs(A.bytes[o] - G.bytes[o]), Math.abs(A.bytes[o + 1] - G.bytes[o + 1]), Math.abs(A.bytes[o + 2] - G.bytes[o + 2]));
      la += A.bytes[o] + A.bytes[o + 1] + A.bytes[o + 2]; lg += G.bytes[o] + G.bytes[o + 1] + G.bytes[o + 2];
      if (d <= 8) o8++; if (d <= 24) o24++; else diff24++; sum += d / 3;
      if (y >= A.h * 0.6) { low++; if ((A.depth[k] > 0) !== (G.depth[k] > 0)) cov++; } // (the water and the ground, the lower part of the picture: the sky's cloud edges the processor works in blocks)
      const ti = ((y / T) | 0) * tw + ((x / T) | 0);
      for (let q = 0; q < 3; q++) { sa[ti * 3 + q] += A.bytes[o + q]; sg[ti * 3 + q] += G.bytes[o + q]; }
      cn[ti]++;
    }
    let tOk = 0;
    for (let i = 0; i < tw * th; i++) { let m = 0; for (let q = 0; q < 3; q++) m = Math.max(m, Math.abs(sa[i * 3 + q] - sg[i * 3 + q]) / cn[i]); if (m <= 12) tOk++; }
    const pct = (v) => (100 * v) / n;
    return { n, lumCpu: la / (3 * n), lumGpu: lg / (3 * n), le8: pct(o8), le24: pct(o24), over24: pct(diff24), mean: sum / n, covXorPct: low ? (100 * cov) / low : 0, tileOk: (100 * tOk) / (tw * th) };
  }
  async function shotAt(shot, s, reps) {
    for (let i = 0; i < 2; i++) { frame(sw, shot, s, false, 'sw'); frame(gp, shot, s, true, 'gp'); }
    const A = snap(sw), G = snap(gp), cmp = compare(A, G);
    const t = { swFrame: [], gpFrame: [], swGround: [], swSea: [], gpGround: [], gpSea: [], oneFrame: [] };
    for (let i = 0; i < reps; i++) {
      t.swFrame.push(frame(sw, shot, s, false, 'sw')); t.swGround.push(sw.stats.ground); t.swSea.push(sw.stats.sea);
      t.gpFrame.push(frame(gp, shot, s, true, 'gp')); t.gpGround.push(gp.stats.gpuGround && gp.stats.gpuGround.ok ? gp.stats.gpuGround.ms : null); t.gpSea.push(gp.stats.gpuSea && gp.stats.gpuSea.ok ? gp.stats.gpuSea.ms : null);
      await tick();
    }
    // the one GPU frame: the trips
    for (let i = 0; i < 2; i++) frame(one, shot, s, true, 'one', true);
    for (let i = 0; i < reps; i++) { t.oneFrame.push(frame(one, shot, s, true, 'one', true)); await tick(); }
    const st = one.stats.gpuFrame, og = one.stats.gpuGround, os = one.stats.gpuSea;
    const ms = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, median(v)]));
    return { shot: shot.name, kind: shot.kind, why: shot.why, s, w: A.w, h: A.h, cmp, ground: G.ground || null, sea: G.sea || null, ms, frame: st ? { readbacks: st.readbacks, uploads: st.uploads, syncs: st.syncs || [], passes: st.passes } : null, oneGround: og && { ok: og.ok, reason: og.reason, bytes: og.bytes, tris: og.tris }, oneSea: os && { ok: os.ok, reason: os.reason, bytes: os.bytes, levels: os.levels }, cpuMs: { ground: A.groundMs, sea: A.seaMs } };
  }
  /**
   * The verdicts. The card draws the processor's own rings and sea, so what differs is its own water look and where the floor's depth is the card's own (the shore's beach profile is the map's, a
   * pixel at a time, the processor's a grid of coarse nodes): coverage (what is drawn, where) and the tiles' means are the bars, loose where the water is the card's own; the frame's trips are exact.
   *   rivers   the rivers' water is the card's own: the picture differs where a river is
   *   beach    the shallows' colors, the wash and the wet sand: the card's, by the floor's depth at every pixel
   *   reef     the swell turned over the reef and the surf: the processor's own function (the card's table of it)
   *   station  open deep water: as in stage 2
   *   corner   (stage 3b, job 2) a cube's corner, three patches' open sea: as the station's, the three summed by the sea field's weights
   *   seam     (stage 3b, job 2) a beach inside a seam's blend band: as the beach, the floor read across the patches
   *   storm    (stage 3b, job 3) Blackwater: the storm's sea, towers, rain and lightning are the card's own (the processor draws the towers, not the rain or the bolt), so the bars are loose; the pass's own draws are checked
   */
  const TOL = { rivers: { cov: 0.5, tile: 70, le24: 80 }, beach: { cov: 1.5, tile: 60, le24: 75 }, reef: { cov: 0.5, tile: 70, le24: 80 }, station: { cov: 0.2, tile: 90, le24: 95 }, corner: { cov: 0.2, tile: 90, le24: 95 }, seam: { cov: 1.5, tile: 60, le24: 75 }, storm: { cov: 1.0, tile: 50, le24: 55 } };
  const verdicts = (r) => {
    const c = r.cmp, t = TOL[r.kind] || TOL.station;
    // (the night's stroke: the processor has none, so the pictures are not the same by design; the card's is brighter by the flash, the sea's pass and the storm's drew, and the frame's trips are the bars)
    const night = r.shot === 'stormNight';
    return [
      ['the near ground and the sea went through on the card', !!(r.ground && r.ground.ok) && (r.kind === 'station' || !!(r.sea && r.sea.ok))],
      ...(night ? [[`the stroke lights the card's picture (mean level ${c.lumGpu.toFixed(1)} against the processor's ${c.lumCpu.toFixed(1)}, which has none)`, c.lumGpu > c.lumCpu * 1.5]] : [
      [`coverage ${t.cov}% at most`, c.covXorPct <= t.cov],
      [`${t.tile}% of the tiles within 12 levels`, c.tileOk >= t.tile],
      [`${t.le24}% of the pixels within 24 levels`, c.le24 >= t.le24]]),
      ...(r.kind === 'storm' ? [['the storm\'s pass drew (the towers, the rain, the bolt: two draws) and the sea\'s own storm patch is in (two patches or more)', !!(r.sea && r.sea.storm && r.sea.patches >= 2)]] : []),
      // (the reef: Damian's own ball, a water world's (the ground's own world, a pass of its own: not this job's), brings the frame back once at 2x in this cost model: named, allowed here, not hidden)
      ['the one GPU frame: syncs [] and 0 readbacks' + ((r.kind === 'reef' || r.kind === 'storm') ? ' (a water world\'s own ball allowed one)' : ''), !!r.frame && ((r.kind === 'reef' || r.kind === 'storm') ? r.frame.readbacks <= 1 && r.frame.syncs.every((x) => /^worlds .*\(cpu\)$/.test(x)) : r.frame.readbacks === 0 && r.frame.syncs.length === 0)],
    ];
  };
  async function run({ scales = [1, 2], reps = 3, only = null } = {}) {
    const decision = gpuDecide('gpu', location.search), results = [];
    if (decision.path !== 'gpu') return { decision, results };
    for (const shot of shots) {
      if (only && !only.includes(shot.name)) continue;
      for (const s of scales) { const r = await shotAt(shot, s, reps); r.verdicts = verdicts(r); results.push(r); }
    }
    return { decision, renderer: gpuDevice() && gpuDevice().probe.renderer, results };
  }
  function picture(name, s, which, k = 1) {
    gpuDecide('gpu', location.search);
    const shot = shots.find((x) => x.name === name), onCard = which === 'gp';
    for (let i = 0; i < 2; i++) frame(onCard ? gp : sw, shot, s, onCard, which);
    const c = canvasAt(s, which), b = Object.assign(document.createElement('canvas'), { width: c.width * k, height: c.height * k });
    drawPicture(b.getContext('2d'), c, b.width, b.height, 0, 0, 'pixel');
    b.id = `coast-${name}-${which}-${s}-${k}`; b.style.width = `${c.width / s}px`; b.style.height = `${c.height / s}px`;
    let host = document.getElementById('cshots'); if (!host) { host = document.createElement('div'); host.id = 'cshots'; document.body.append(host); }
    host.append(b);
    return b.id;
  }
  function showAlone(id) {
    for (const c of document.querySelectorAll('#cshots > canvas')) c.style.display = c.id === id ? 'block' : 'none';
    const c = document.getElementById(id);
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: '9999' });
    return { w: parseFloat(c.style.width), h: parseFloat(c.style.height) };
  }
  window.parityCoast = { run, picture, showAlone, SHOTS: shots.map((s) => s.name), why: Object.fromEntries(shots.map((s) => [s.name, s.why])) };
  window.parityCoastReady = true;
}
