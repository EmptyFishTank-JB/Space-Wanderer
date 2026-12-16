// The near sea on the graphics card against the processor (dev/gpu-parity.html's sea section, run by node tools/gpu-parity.mjs sea): each scene of dev/gpu-sea-shots.js drawn twice by the
// flight renderer from the same scene, camera and time (a frozen moment: the swell and the wind's grids are one function of the clock): RENDERER on SOFTWARE (sea-draw.js SeaPass) and on
// GPU with the near sea asked for (`?gpusea=1`: gpu-sea.js), at render scales 1 and 2, compared pixel by pixel (colors, depths, what is covered) and tile by tile (the water's own texture
// differs a little pixel to pixel: the processor shades a cell of the 320 x 180 picture once and finds the surface by a march, the card every pixel of a mesh); the card's draw calls
// and the bytes it sent counted; the frame timed each way; and the card lost, which hands the same frame back to the processor.
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice, gpuSeaWanted } from '../src/render/gpu/context.js';
import { gpuOceanReal } from '../src/flight/gpu-ocean-draw.js';
import { setGpuOceanForTest } from '../src/flight/gpu-ocean-draw.js';
import { COST_OCEAN, OCEAN_LIMITS } from '../src/flight/gpu-ocean.js';
import { drawPicture } from '../src/render/film.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { seaShots } from './gpu-sea-shots.js';
import { gpuModels } from '../src/flight/gpu-models-draw.js';
import { COST } from '../src/flight/gpu-models.js';

const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };

export async function installSeaParity() {
  const data = await loadData();
  const shots = await seaShots(data);
  const canvases = {};
  const canvasAt = (s, key) => canvases[`${key}:${s}`] || (canvases[`${key}:${s}`] = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) }));
  const sw = new GraphicsRenderer(), gp = new GraphicsRenderer();
  /** One frame of a shot: gpu false is the processor's (SeaPass), true the card's (the near sea asked for, the models' cost made always worth it). Its time (ms). */
  function frame(r, shot, s, gpu, key, sea = gpu, one = false) {
    const G = gpu ? gpuModels() : null, cost = G && G.cost;
    if (G) G.cost = COST.always;
    try {
      const c = canvasAt(s, key), o = shot.opts(gpu), t0 = performance.now();
      r.render(c.getContext('2d'), { ...o, post: { ...POST, gpu, sea, ...(one ? { frame: true } : {}) } }, s);
      return performance.now() - t0;
    } finally { if (G) G.cost = cost; }
  }
  const snap = (r) => ({ bytes: r.R.bytes.slice(), depth: r.R.depth.slice(), w: r.R.w, h: r.R.h, sea: r.stats.gpuSea, seaMs: r.stats.sea });
  /** The two rasters compared: per pixel (the share within 0, 8 and 24 levels of 255, the mean error, the coverage and the depths), and per 8 x 8 tile (the means: the water's own texture averaged out). */
  function compare(A, G) {
    const n = A.w * A.h, T = 8, tw = Math.ceil(A.w / T), th = Math.ceil(A.h / T), sa = new Float64Array(tw * th * 3), sg = new Float64Array(tw * th * 3), cn = new Float64Array(tw * th);
    let eq = 0, o8 = 0, o24 = 0, sum = 0, max = 0, cov = 0, covered = 0, zBad = 0, zRel = 0, first = null;
    for (let k = 0; k < n; k++) {
      const o = k * 4, x = k % A.w, y = (k / A.w) | 0, dr = Math.abs(A.bytes[o] - G.bytes[o]), dg = Math.abs(A.bytes[o + 1] - G.bytes[o + 1]), db = Math.abs(A.bytes[o + 2] - G.bytes[o + 2]), d = Math.max(dr, dg, db);
      if (d === 0) eq++; if (d <= 8) o8++; if (d <= 24) o24++; if (d > max) max = d; sum += (dr + dg + db) / 3;
      if (d > 24 && !first) first = [x, y, [...A.bytes.slice(o, o + 4)], [...G.bytes.slice(o, o + 4)], A.depth[k], G.depth[k]];
      const za = A.depth[k], zg = G.depth[k];
      if ((za > 0) !== (zg > 0)) cov++;
      if (za > 0) covered++;
      if (za > 0 && zg > 0) { const r = Math.abs(za - zg) / Math.max(za, zg); if (r > zRel) zRel = r; if (r > 5e-3) zBad++; }
      const ti = ((y / T) | 0) * tw + ((x / T) | 0);
      for (let q = 0; q < 3; q++) { sa[ti * 3 + q] += A.bytes[o + q]; sg[ti * 3 + q] += G.bytes[o + q]; }
      cn[ti]++;
    }
    let tOk = 0, tMax = 0, tSum = 0;
    for (let i = 0; i < tw * th; i++) { let m = 0; for (let q = 0; q < 3; q++) m = Math.max(m, Math.abs(sa[i * 3 + q] - sg[i * 3 + q]) / cn[i]); if (m <= 6) tOk++; if (m > tMax) tMax = m; tSum += m; }
    const pct = (v, m = n) => (m ? (100 * v) / m : 100);
    return { n, first, eqPct: pct(eq), le8: pct(o8), le24: pct(o24), mean: sum / n, max, covXorPct: pct(cov), covered, zBadPct: pct(zBad, covered), zRel, tileOk: pct(tOk, tw * th), tileMax: tMax, tileMean: tSum / (tw * th) };
  }
  /** One shot at one scale: a cold frame each way, the parity frames, then reps timed each way. */
  async function shotAt(shot0, s, reps) {
    // (the lamps' pools on the water are the card's only (the user's call): a shot with lamps is compared without them, and the card's pools checked on their own)
    const lit = shot0.name === 'seaNight', shot = lit ? { ...shot0, opts: (g) => ({ ...shot0.opts(g), lamps: [] }) } : shot0;
    let pools = null;
    if (lit) {
      for (let i = 0; i < 2; i++) frame(gp, shot0, s, true, 'gp');
      const L = snap(gp); frame(gp, shot, s, true, 'gp'); const D = snap(gp);
      let more = 0; for (let k = 0; k < L.bytes.length; k += 4) if (L.bytes[k] + L.bytes[k + 1] + L.bytes[k + 2] > D.bytes[k] + D.bytes[k + 1] + D.bytes[k + 2] + 6) more++;
      pools = more;
    }
    for (let i = 0; i < 2; i++) { frame(sw, shot, s, false, 'sw'); frame(gp, shot, s, true, 'gp'); }
    const A = snap(sw), G = snap(gp), cmp = compare(A, G);
    const t = { swFrame: [], gpFrame: [], swSea: [], gpSea: [] };
    for (let i = 0; i < reps; i++) {
      t.swFrame.push(frame(sw, shot, s, false, 'sw')); t.swSea.push(sw.stats.sea);
      t.gpFrame.push(frame(gp, shot, s, true, 'gp')); t.gpSea.push(gp.stats.gpuSea && gp.stats.gpuSea.ok ? gp.stats.gpuSea.ms : null);
      await tick();
    }
    const ms = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, median(v)]));
    const sea = G.sea || null, st = gp.stats.gpuFrame;
    return { shot: shot.name, kind: shot.kind, why: shot.why, s, w: A.w, h: A.h, cmp, sea, pools, seaCpuPass: A.seaMs, ms, readbacks: st ? st.readbacks : null, cpuStats: sw.stats.seaPass || null };
  }
  /**
   * The tolerances, per kind of scene. The water is animated and shaded a cell at a time by the processor against a pixel at a time by the card, over a surface the processor finds by a march and the
   * card by a mesh, so the two never match pixel for pixel: coverage (what is drawn, where) and the tiles' averages are the verdicts, the per-pixel shares are reported.
   *   open (a sea to the horizon)  coverage 0.5%; 90% of the 8 x 8 tiles within 6 levels on average; the mean error under 14 levels
   *   station, race (models in it) the same on the water, the models themselves the same pixels either way (the card's models pass)
   *   coast                        the card hands it back: the picture is the processor's, byte for byte
   */
  const TOL = { open: { cov: 0.6, tile: 85, mean: 14 }, station: { cov: 1.2, tile: 80, mean: 16 }, race: { cov: 1.5, tile: 80, mean: 16 }, high: { cov: 1.5, tile: 80, mean: 12 } };
  const verdicts = (r) => {
    const c = r.cmp;
    if (r.kind === 'coast') return [['the surveyed coast stays the processor\'s (the card declines it, the picture the processor\'s own)', !!r.sea && r.sea.ok === false && c.eqPct === 100]];
    const t = TOL[r.kind] || TOL.open;
    return [
      ['the near sea went through on the card', !!(r.sea && r.sea.ok)],
      [`coverage ${t.cov}% at most`, c.covXorPct <= t.cov],
      [`${t.tile}% of the 8 x 8 tiles within 6 levels on average`, c.tileOk >= t.tile],
      [`mean error ${t.mean} levels at most`, c.mean <= t.mean],
      ...(r.pools == null ? [] : [[`the card's lamp pools light the water (${r.pools} pixels; the processor draws none)`, r.pools > 150 * r.s * r.s]]),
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
    const shot = shots.find((x) => x.name === name), onCard = which === 'gp' || which === 'gn';
    for (let i = 0; i < 2; i++) frame(onCard ? gp : sw, shot, s, onCard, which, which === 'gp'); // ('gn': the card's frame with the near sea left to the processor: for telling the sea's differences from the models')
    const c = canvasAt(s, which), b = Object.assign(document.createElement('canvas'), { width: c.width * k, height: c.height * k });
    drawPicture(b.getContext('2d'), c, b.width, b.height, 0, 0, 'pixel');
    b.id = `sea-${name}-${which}-${s}-${k}`; b.style.width = `${c.width / s}px`; b.style.height = `${c.height / s}px`;
    let host = document.getElementById('sshots'); if (!host) { host = document.createElement('div'); host.id = 'sshots'; document.body.append(host); }
    host.append(b);
    return b.id;
  }
  function showAlone(id) {
    for (const c of document.querySelectorAll('#sshots > canvas')) c.style.display = c.id === id ? 'block' : 'none';
    const c = document.getElementById(id);
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: '9999' });
    return { w: parseFloat(c.style.width), h: parseFloat(c.style.height) };
  }
  /**
   * The ways back: (a) the page's address does not ask for the near sea on a software card (gpuSeaWanted false): the card's frame is drawn with the sea not asked for and is the processor's, byte
   * for byte; (b) the card lost UNDER a frame that asked for the near sea: the same frame by the processor, the same bytes as SOFTWARE; (c) lost between frames; (d) restored, the sea on the card again.
   */
  async function lost() {
    const shot = shots.find((x) => x.name === 'seaDay') || shots[0];
    const diffOf = (A, G) => { let d = 0; for (let k = 0; k < A.bytes.length; k++) if (A.bytes[k] !== G.bytes[k]) d++; return d; };
    const same = (gpu, sea) => { frame(sw, shot, 1, false, 'sw'); frame(gp, shot, 1, gpu, 'gp', sea); const A = snap(sw), G = snap(gp); return { diff: diffOf(A, G), ok: !!(G.sea && G.sea.ok), reason: G.sea && G.sea.reason, le8: compare(A, G).le8 }; };
    const d0 = gpuDecide('gpu', ''), before = same(d0.path === 'gpu', d0.path === 'gpu');
    const notAsked = same(true, false); // (the card draws the rest of the frame; the near sea not asked for: the processor's sea)
    const dev = gpuDevice(), ext = dev.gl.getExtension('WEBGL_lose_context');
    ext.loseContext();
    const under = same(true, true);
    await new Promise((ok) => setTimeout(ok, 100));
    const d1 = gpuDecide('gpu', ''), between = same(d1.path === 'gpu', d1.path === 'gpu');
    ext.restoreContext();
    await new Promise((ok) => setTimeout(ok, 300));
    const d3 = gpuDecide('gpu', '');
    for (let i = 0; i < 2; i++) same(d3.path === 'gpu', d3.path === 'gpu');
    const after = same(d3.path === 'gpu', d3.path === 'gpu');
    return { before, notAsked, under, between, decisionLost: d1, decisionRestored: d3, after, wanted: { real: gpuSeaWanted({ path: 'gpu', softwareGpu: false }, ''), software: gpuSeaWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu'), softwareAsked: gpuSeaWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu&gpusea=1') } };
  }
  /** The same shot at two render scales: what the card was handed and drew (nothing in it is the picture's size). */
  function planAt(name) {
    const shot = shots.find((x) => x.name === name), out = {};
    for (const s of [1, 2]) { frame(gp, shot, s, true, 'gp'); frame(gp, shot, s, true, 'gp'); out[s] = { w: gp.R.w, h: gp.R.h, focal: gp.R.focal, sea: gp.stats.gpuSea }; }
    return out;
  }
  /**
   * The near sea in the one GPU frame (post.frame: the picture kept on the card from pass to pass, nothing read back until the frame's end): the same picture as the pass drawn alone (the
   * card's own rasters compared: the frame's end read back by capture()), the frame's trips (uploads, readbacks) and what had to bring it back to the processor.
   */
  function oneFrame(name, s = 1) {
    gpuDecide('gpu', location.search);
    const shot = shots.find((x) => x.name === name);
    for (let i = 0; i < 2; i++) frame(gp, shot, s, true, 'gp');
    const alone = snap(gp), c1 = { ...gp.stats.gpuSea };
    for (let i = 0; i < 2; i++) frame(gp, shot, s, true, 'one', true, true);
    const st = gp.stats.gpuFrame, cap = gp.capture(), out = { ok: !!(gp.stats.gpuSea && gp.stats.gpuSea.ok), alone: !!c1.ok, frame: st ? { ...st } : null, captured: !!cap };
    if (cap) {
      const A = { bytes: alone.bytes, depth: alone.depth, w: alone.w, h: alone.h }, G = { bytes: cap, depth: new Float32Array(alone.depth.length).fill(1), w: alone.w, h: alone.h };
      let o8 = 0, n = A.w * A.h;
      for (let k = 0; k < n; k++) { const o = k * 4; if (Math.max(Math.abs(A.bytes[o] - G.bytes[o]), Math.abs(A.bytes[o + 1] - G.bytes[o + 1]), Math.abs(A.bytes[o + 2] - G.bytes[o + 2])) <= 8) o8++; }
      out.le8 = (100 * o8) / n;
    }
    return out;
  }
  /**
   * The handoff to the far ocean: Earth from just under the ground's own world's altitude (299 km: the processor's ground and the near sea's pass, its far sea on the card) and just over it
   * (301 km: the world as a sphere, the far ocean's pass), the same eye over open water, looking at the horizon: the two pictures' sea compared by tiles' means (the sea's colors, its
   * clouds' sheet seen from above, its haze, its limb), where there must be no step.
   */
  function handoff() {
    gpuDecide('gpu', location.search);
    const earth = shots.find((x) => x.name === 'seaHandoff');
    if (!earth) return null;
    const mk = (alt) => ({ ...earth, opts: (gpu) => earth.opts(gpu, alt) });
    const OO = gpuOceanReal(), cost = OO && OO.cost, minPx = OCEAN_LIMITS.minPx;
    setGpuOceanForTest(undefined);
    if (OO) OO.cost = COST_OCEAN.always;
    OCEAN_LIMITS.minPx = 0;
    try {
      const near = mk(299), far = mk(301), cpu = mk(299);
      for (let i = 0; i < 2; i++) { frame(gp, near, 1, true, 'hn'); }
      const N = snap(gp), nearRun = gp.stats.gpuSea;
      for (let i = 0; i < 2; i++) { frame(gp, far, 1, true, 'hf'); }
      const Fq = snap(gp), farRun = gp.stats.gpuOceanRun;
      for (let i = 0; i < 2; i++) frame(sw, cpu, 1, false, 'hs');
      const C = snap(sw);
      return { near: nearRun, far: farRun && { ok: farRun.ok, sent: farRun.sent }, nearVsFar: compare(Fq, N), cpuNearVsFar: compare(Fq, C), nearVsCpu: compare(C, N) };
    } finally { setGpuOceanForTest(null); if (OO) OO.cost = cost; OCEAN_LIMITS.minPx = minPx; }
  }
  /** For debugging: the two frames' depths (as meters) and colors over a window of the picture (x, y, w, h at render scale s), rows of numbers. */
  function window_(name, x, y, w, h, s = 1) {
    gpuDecide('gpu', location.search);
    const shot = shots.find((q) => q.name === name);
    for (let i = 0; i < 2; i++) { frame(sw, shot, s, false, 'sw'); frame(gp, shot, s, true, 'gp'); }
    const A = snap(sw), G = snap(gp), row = (S, f) => { const o = []; for (let j = y; j < y + h; j++) { const r = []; for (let i = x; i < x + w; i++) r.push(f(S, j * S.w + i)); o.push(r.join(' ')); } return o; };
    const px = (S, k) => `${S.bytes[k * 4]},${S.bytes[k * 4 + 1]},${S.bytes[k * 4 + 2]}`, z = (S, k) => (S.depth[k] ? (1 / S.depth[k]).toFixed(1) : '0');
    return { cpuZ: row(A, z), gpuZ: row(G, z), cpuC: row(A, px), gpuC: row(G, px), w: gp.R.w, scale: gp.R.scale, focal: gp.R.focal };
  }
  window.paritySea = { window_, oneFrame, handoff, run, picture, showAlone, lost, planAt, SHOTS: shots.map((s) => s.name), why: Object.fromEntries(shots.map((s) => [s.name, s.why])) };
  window.paritySeaReady = true;
}
