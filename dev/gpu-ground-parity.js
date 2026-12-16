// The near ground on the graphics card against the processor (dev/gpu-parity.html's ground section, run by node tools/gpu-parity.mjs ground): each scene of dev/gpu-ground-shots.js drawn
// twice by the flight renderer from the same scene, camera and time: RENDERER on SOFTWARE (render.js ground() and detail()) and on GPU with the near ground asked for (`?gpuground=1`:
// gpu-ground.js), at render scales 1 and 2, compared pixel by pixel (colors, depths, what is covered) and tile by tile; the card's draw calls and the bytes it sent counted; the frame timed
// each way; and the card lost, which hands the same frame back to the processor.
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice, gpuGroundWanted } from '../src/render/gpu/context.js';
import { drawPicture } from '../src/render/film.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { groundShots } from './gpu-ground-shots.js';
import { gpuModels } from '../src/flight/gpu-models-draw.js';
import { COST } from '../src/flight/gpu-models.js';

const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };

export async function installGroundParity() {
  const data = await loadData();
  const shots = await groundShots(data);
  const canvases = {};
  const canvasAt = (s, key) => canvases[`${key}:${s}`] || (canvases[`${key}:${s}`] = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) }));
  const sw = new GraphicsRenderer(), gp = new GraphicsRenderer();
  /** One frame of a shot: gpu false is the processor's, true the card's (the near ground asked for; with `one`, the one GPU frame with the models' cost made always worth it). Its time (ms). */
  function frame(r, shot, s, gpu, key, ground = gpu, one = false, opts = null) {
    const G = gpu && one ? gpuModels() : null, cost = G && G.cost; // (the models pass on the card only in the one-frame check: the ground alone differs in the others)
    if (G) G.cost = COST.always;
    try {
      const c = canvasAt(s, key), o = opts || shot.opts(gpu), t0 = performance.now();
      r.render(c.getContext('2d'), { ...o, post: { ...POST, gpu, ground, ...(one ? { frame: true } : {}) } }, s);
      return performance.now() - t0;
    } finally { if (G) G.cost = cost; }
  }
  const snap = (r) => ({ bytes: r.R.bytes.slice(), depth: r.R.depth.slice(), w: r.R.w, h: r.R.h, ground: r.stats.gpuGround, groundMs: r.stats.ground, tris: r.stats.groundTris });
  /** The two rasters compared: per pixel (the share within 0, 8 and 24 levels of 255, the mean error, the coverage and the depths), and per 8 x 8 tile (the means: the grain's own texture averaged out). */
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
  async function shotAt(shot, s, reps) {
    for (let i = 0; i < 2; i++) { frame(sw, shot, s, false, 'sw'); frame(gp, shot, s, true, 'gp'); }
    const A = snap(sw), G = snap(gp), cmp = compare(A, G);
    const t = { swFrame: [], gpFrame: [], swGround: [], gpGround: [] };
    for (let i = 0; i < reps; i++) {
      t.swFrame.push(frame(sw, shot, s, false, 'sw')); t.swGround.push(sw.stats.ground);
      t.gpFrame.push(frame(gp, shot, s, true, 'gp')); t.gpGround.push(gp.stats.gpuGround && gp.stats.gpuGround.ok ? gp.stats.gpuGround.ms : null);
      await tick();
    }
    const ms = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, median(v)]));
    const st = gp.stats.gpuFrame;
    return { shot: shot.name, kind: shot.kind, why: shot.why, s, w: A.w, h: A.h, cmp, ground: G.ground || null, cpuTris: A.tris, ms, readbacks: st ? st.readbacks : null };
  }
  /**
   * The tolerances, per kind of scene. The card shades every pixel of the same triangles the processor does, so 96 to 99% of the pixels are the same byte for byte and 99% within 8 levels: what
   * differs is the pixel centers' rule at a triangle's edge (the processor's barycentric epsilon), the float32 of the card's grain against the processor's float64 (a texel at a seam), a
   * rounding of a light. Coverage (what is drawn, where) and the pixel shares are the verdicts.
   *   coast        the card hands it back: the picture is the processor's, byte for byte
   *   high         the coarse rings (and the ball past them): the grain at the horizon is a texel in a hundred
   */
  const TOL = { race: { cov: 0.1, le8: 98.5, mean: 0.5 }, sunset: { cov: 0.1, le8: 98.5, mean: 0.5 }, night: { cov: 0.1, le8: 98.5, mean: 0.5 }, living: { cov: 0.1, le8: 97, mean: 1 }, base: { cov: 0.1, le8: 98.5, mean: 0.5 }, rover: { cov: 0.1, le8: 98.5, mean: 0.5 }, high: { cov: 0.1, le8: 98.5, mean: 0.5 } };
  const verdicts = (r) => {
    const c = r.cmp;
    if (r.kind === 'coast') return [['the coast stays the processor\'s (the card declines it, the picture the processor\'s own)', !!r.ground && r.ground.ok === false && c.eqPct === 100]];
    const t = TOL[r.kind] || TOL.race;
    return [
      ['the near ground went through on the card', !!(r.ground && r.ground.ok)],
      [`coverage ${t.cov}% at most`, c.covXorPct <= t.cov],
      [`${t.le8}% of the pixels within 8 levels`, c.le8 >= t.le8],
      [`mean error ${t.mean} levels at most`, c.mean <= t.mean],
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
    for (let i = 0; i < 2; i++) frame(onCard ? gp : sw, shot, s, onCard, which, onCard);
    const c = canvasAt(s, which), b = Object.assign(document.createElement('canvas'), { width: c.width * k, height: c.height * k });
    drawPicture(b.getContext('2d'), c, b.width, b.height, 0, 0, 'pixel');
    b.id = `ground-${name}-${which}-${s}-${k}`; b.style.width = `${c.width / s}px`; b.style.height = `${c.height / s}px`;
    let host = document.getElementById('gshots'); if (!host) { host = document.createElement('div'); host.id = 'gshots'; document.body.append(host); }
    host.append(b);
    return b.id;
  }
  function showAlone(id) {
    for (const c of document.querySelectorAll('#gshots > canvas')) c.style.display = c.id === id ? 'block' : 'none';
    const c = document.getElementById(id);
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: '9999' });
    return { w: parseFloat(c.style.width), h: parseFloat(c.style.height) };
  }
  /**
   * The ways back: (a) the page's address does not ask for the near ground on a software card (gpuGroundWanted false): the card's frame is drawn with the ground not asked for and is the
   * processor's, byte for byte; (b) the card lost UNDER a frame that asked for the near ground: the same frame by the processor, the same bytes as SOFTWARE; (c) lost between frames;
   * (d) restored, the ground on the card again.
   */
  async function lost() {
    const shot = shots.find((x) => x.name === 'groundRace') || shots[0];
    const diffOf = (A, G) => { let d = 0; for (let k = 0; k < A.bytes.length; k++) if (A.bytes[k] !== G.bytes[k]) d++; return d; };
    const same = (gpu, ground) => { frame(sw, shot, 1, false, 'sw'); frame(gp, shot, 1, gpu, 'gp', ground); const A = snap(sw), G = snap(gp); return { diff: diffOf(A, G), ok: !!(G.ground && G.ground.ok), reason: G.ground && G.ground.reason, le8: compare(A, G).le8 }; };
    const d0 = gpuDecide('gpu', ''), before = same(d0.path === 'gpu', d0.path === 'gpu');
    const notAsked = same(true, false); // (the card draws the rest of the frame; the near ground not asked for: the processor's ground)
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
    return { before, notAsked, under, between, decisionLost: d1, decisionRestored: d3, after, wanted: { real: gpuGroundWanted({ path: 'gpu', softwareGpu: false }, ''), software: gpuGroundWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu'), softwareAsked: gpuGroundWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu&gpuground=1') } };
  }
  /** The same shot at two render scales: what the card was handed and drew (nothing in it is the picture's size). */
  function planAt(name) {
    const shot = shots.find((x) => x.name === name), out = {};
    for (const s of [1, 2]) { frame(gp, shot, s, true, 'gp'); frame(gp, shot, s, true, 'gp'); out[s] = { w: gp.R.w, h: gp.R.h, focal: gp.R.focal, ground: gp.stats.gpuGround }; }
    return out;
  }
  /**
   * The near ground in the one GPU frame (post.frame: the picture kept on the card from pass to pass, nothing read back until the frame's end): the same picture as the pass drawn alone (the
   * card's own rasters compared: the frame's end read back by capture()), the frame's trips (uploads, readbacks) and what had to bring it back to the processor.
   */
  function oneFrame(name, s = 1) {
    gpuDecide('gpu', location.search);
    const shot = shots.find((x) => x.name === name);
    for (let i = 0; i < 2; i++) frame(gp, shot, s, true, 'gp');
    const alone = snap(gp), c1 = { ...gp.stats.gpuGround };
    for (let i = 0; i < 2; i++) frame(gp, shot, s, true, 'one', true, true);
    const st = gp.stats.gpuFrame, cap = gp.capture(), out = { ok: !!(gp.stats.gpuGround && gp.stats.gpuGround.ok), alone: !!c1.ok, frame: st ? { ...st } : null, captured: !!cap };
    if (cap) {
      let o8 = 0; const n = alone.w * alone.h;
      for (let k = 0; k < n; k++) { const o = k * 4; if (Math.max(Math.abs(alone.bytes[o] - cap[o]), Math.abs(alone.bytes[o + 1] - cap[o + 1]), Math.abs(alone.bytes[o + 2] - cap[o + 2])) <= 8) o8++; }
      out.le8 = (100 * o8) / n;
    }
    return out;
  }
  /**
   * The handover: Mars just under the altitude where the ground's own world hands over to the world as a sphere (270 km over the sphere, the limit 271 km: render.js groundBody: 8% of the
   * radius) and just over it (272 km: the sphere alone), the same eye looking 22 degrees below the horizon. The picture's step there is the processor's own (its ground against the ball); the
   * card's must be no worse, and its mesh no farther than the processor's (the same rings: the same distance).
   */
  function handoff() {
    gpuDecide('gpu', location.search);
    const h = shots.find((x) => x.name === 'groundHandoff');
    if (!h) return null;
    const at = (alt) => ({ ...h, opts: () => ({ ...h.opts(), cam: h.camAt(alt) }) });
    const near = at(270), far = at(272);
    for (let i = 0; i < 2; i++) frame(gp, near, 1, true, 'hn');
    const N = snap(gp), nearRun = gp.stats.gpuGround;
    for (let i = 0; i < 2; i++) frame(gp, far, 1, true, 'hf');
    const Fq = snap(gp), farRun = gp.stats.gpuGround;
    for (let i = 0; i < 2; i++) frame(sw, near, 1, false, 'hs');
    const C = snap(sw);
    for (let i = 0; i < 2; i++) frame(sw, far, 1, false, 'hs2');
    const Cf = snap(sw);
    return { near: nearRun, far: farRun, limit: h.limit, nearVsFar: compare(Fq, N), cpuNearVsFar: compare(Cf, C), nearVsCpu: compare(C, N), farVsCpu: compare(Cf, Fq) };
  }
  /** For debugging: the two frames' colors over a window of the picture. */
  function window_(name, x, y, w, h, s = 1) {
    gpuDecide('gpu', location.search);
    const shot = shots.find((q) => q.name === name);
    for (let i = 0; i < 2; i++) { frame(sw, shot, s, false, 'sw'); frame(gp, shot, s, true, 'gp'); }
    const A = snap(sw), G = snap(gp), row = (S, f) => { const o = []; for (let j = y; j < y + h; j++) { const r = []; for (let i = x; i < x + w; i++) r.push(f(S, j * S.w + i)); o.push(r.join(' ')); } return o; };
    const px = (S, k) => `${S.bytes[k * 4]},${S.bytes[k * 4 + 1]},${S.bytes[k * 4 + 2]}`, z = (S, k) => (S.depth[k] ? (1 / S.depth[k]).toFixed(1) : '0');
    return { cpuZ: row(A, z), gpuZ: row(G, z), cpuC: row(A, px), gpuC: row(G, px), w: gp.R.w, scale: gp.R.scale, focal: gp.R.focal };
  }
  window.parityGround = { window_, oneFrame, handoff, run, picture, showAlone, lost, planAt, SHOTS: shots.map((s) => s.name), why: Object.fromEntries(shots.map((s) => [s.name, s.why])) };
  window.parityGroundReady = true;
}
