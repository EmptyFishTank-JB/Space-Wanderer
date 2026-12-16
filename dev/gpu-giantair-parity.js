// GPU stage 5d: a gas giant's air and its lightning on the card (dev/gpu-parity.html's giantair section, run by node tools/gpu-parity.mjs giantair). Each scene is Mavis 1102's air,
// drawn by the flight renderer from the same scene, camera and time three ways: the processor's frame (RENDERER on SOFTWARE), the one GPU frame with the air kept on the processor
// (post.air false: how stage 5c did it, the frame brought back for the air, the tail and the bolts), and the one GPU frame with the air on the card (nothing read back). The card's air is
// a new march of the same volume (haze.js on the card: the same layers, the same noise, the same light) with its steps' own jitter and the pixel's own rays, so it is judged against the
// processor's on the picture's means and on how much of it is within a few levels, and on its own: the air present, depth-correct (a ship in the cloud fogged by the cloud before it),
// the frame's syncs and readbacks counted. The lightning is checked by ablation (the same frame without the bolt).
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { gpuWorlds, setGpuWorldsForTest } from '../src/flight/gpu-worlds-draw.js';
import { gpuGiant, setGpuGiantForTest } from '../src/flight/gpu-giant-draw.js';
import { gpuOcean, setGpuOceanForTest } from '../src/flight/gpu-ocean-draw.js';
import { setGpuRingsForTest } from '../src/flight/gpu-rings-draw.js';
import { gpuModels } from '../src/flight/gpu-models-draw.js';
import { COST } from '../src/flight/gpu-worlds.js';
import { COST_GIANT } from '../src/flight/gpu-giant.js';
import { COST_OCEAN, OCEAN_LIMITS } from '../src/flight/gpu-ocean.js';
import { COST as MODEL_COST } from '../src/flight/gpu-models.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { stageOf, driftCam, ortho } from '../src/flight/menustages.js';
import { skyFor } from '../src/render/sky.js';
import { v3 } from '../src/flight/world3d.js';
import { boltGrow } from '../src/flight/lightning.js';
import { tap } from './benchmark-gpu.js';

const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };

export async function installGiantAirParity() {
  const data = await loadData();
  // Mavis 1102's air at the aerostat (menu scene 5): the scene, its ships and creatures, the sky; its giant
  const S = stageOf(4, data.space), sky0 = skyFor(S.seed, S.scene.sys, data.space), sky = S.skyOf ? S.skyOf(sky0) : sky0, giant = S.giant;
  const own = S.camAt;
  S.camAt = (tt) => (own ? own.call(S, tt) : driftCam(S, tt));
  const base = (tt, cam, models) => {
    if (S.update) S.update(tt, cam);
    return { scene: S.scene, sky, cam, t: tt, wt: (S.mt0 || 0) + tt * (S.wtRate ?? 40), craft: null, models, lamps: [], spots: [], rocks: [], beams: [], cockpit: null, orbits: false, halos: false, figures: false, rounds: [], impacts: [], booms: [], frameXf: S.frameXf, frameToWorld: (d) => d };
  };
  // a camera alt km over the giant where the star stands mu high, looking across the star's way pitch rad down (tests/haze-descent.test.mjs)
  const Ld = v3.norm(v3.mul(giant.c, -1)), side = v3.norm(v3.cross(giant.basis[2], Ld));
  function camAt(mu, alt, pitch, yaw = 0) {
    const sn = Math.sqrt(1 - mu * mu), n = v3.norm(v3.add(v3.mul(Ld, mu), v3.mul(side, sn)));
    const toSun = v3.norm(v3.sub(Ld, v3.mul(n, v3.dot(Ld, n)))), fw0 = v3.norm(v3.cross(n, toSun)), fw = v3.norm(v3.add(v3.mul(fw0, Math.cos(yaw)), v3.mul(toSun, Math.sin(yaw))));
    const f = v3.norm(v3.add(v3.mul(fw, Math.cos(pitch)), v3.mul(n, -Math.sin(pitch)))), r = v3.norm(v3.cross(f, n)), u = v3.cross(r, f);
    return { p: v3.add(giant.c, v3.mul(n, giant.R + alt)), f, r, u, n, fw };
  }
  /** A bolt in the storm round you, grown whole and struck now: injected as render.js spawnBolt makes one, then its leader's growth taken in one go. */
  function strike(r, t, kind = 'down') {
    r.bolts = []; r.thunder = [];
    for (let tick = 3000; tick < 3200; tick++) {
      r.bolts = [];
      r.spawnBolt(tick, giant.seed, t);
      const q = r.bolts[0];
      if (q && q.st && ((kind === 'down' && q.st.w === 32) || (kind === 'crawl' && q.st.w === 56))) { boltGrow(q.st, 5000); q.st.done = true; q.doneAt = t - 0.03; return; }
    }
    throw new Error('no bolt of that kind');
  }
  const shots = [
    { name: 'airDescent', why: 'descending into Mavis 1102\'s air: 300 km up, the decks ahead and below, 20 degrees down, the star 0.6 high', t: 40, opts: (t) => base(t, camAt(0.6, 300, 0.35), []), post: {} },
    { name: 'airHigh', why: 'high in the air (520 km), over the haze\'s top: the painted sphere crossfading with the air under it', t: 40, opts: (t) => base(t, camAt(0.6, 520, 0.5), []), post: {} },
    { name: 'airDeep', why: 'deep in the cloud with a ship nearby: the aerostat Sagan Spire\'s pads, a hauler on its approach, the creatures, all fogged by the cloud before them (menu scene 5)', t: 6, opts: (t) => { const cam = S.camAt(t); return base(t, cam, S.models(t, cam)); }, post: {}, ship: true },
    { name: 'airFlash', why: 'a lightning flash in the storm: a bolt struck in the cloud, its flash lighting the cloud from inside', t: 6, opts: (t) => { const cam = S.camAt(t); return base(t, cam, S.models(t, cam)); }, post: {}, bolt: 'down' },
    { name: 'airCrawl', why: 'a crawler bolt webbing across the cloud, seen through it', t: 6, opts: (t) => base(t, camAt(0.5, 22, 0.05), []), post: {}, bolt: 'crawl' },
    { name: 'airInside', why: 'at the main deck\'s ragged top (1.5 km up): the cloud all round, the light from above through it', t: 40, opts: (t) => base(t, camAt(0.6, 1.5, 0.05), []), post: {} },
    { name: 'airShip', why: 'a hull in the cloud: a courser 60 and 400 m ahead of the eye in the deck\'s top (2 km up), the nearer one barely fogged, the farther one in the cloud before it', t: 40, opts: (t) => {
      const c = camAt(0.6, 2, 0.0), at = (d, side) => v3.add(v3.add(c.p, v3.mul(c.f, d / 1000)), v3.mul(c.r, side / 1000));
      return base(t, c, [{ mesh: 'courser', p: at(60, -12), f: c.f, r: c.r, u: c.u, fit: {} }, { mesh: 'courser', p: at(400, 30), f: c.f, r: c.r, u: c.u, fit: {} }]);
    }, post: {}, ship: true },
    { name: 'airUp', why: 'looking up and out of the air from 40 km: the haze thinning to the sky, the star above', t: 40, opts: (t) => base(t, camAt(0.5, 40, -0.9), []), post: {} },
    { name: 'airDusk', why: 'the star low (0.05 high) at 60 km: the cloud\'s red underside, the sun\'s aureole through the haze', t: 40, opts: (t) => base(t, camAt(0.05, 60, 0.1), []), post: {} },
  ];
  const canvases = {};
  const canvasAt = (s, key) => canvases[`${key}:${s}`] || (canvases[`${key}:${s}`] = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) }));
  const renderers = {};
  const rendererOf = (k) => renderers[k] || (renderers[k] = new GraphicsRenderer());
  /** Every pass sent to the card whatever its cost (these frames' own routing, not the game's). */
  function forced() {
    for (const f of [setGpuWorldsForTest, setGpuGiantForTest, setGpuRingsForTest, setGpuOceanForTest]) f(undefined);
    const W = gpuWorlds(), G = gpuGiant(), O = gpuOcean(), M = gpuModels(), saved = [W && W.cost, G && G.cost, O && O.cost, M && M.cost, OCEAN_LIMITS.minPx];
    OCEAN_LIMITS.minPx = 0;
    if (W) W.cost = COST.always; if (G) G.cost = COST_GIANT.always; if (O) O.cost = COST_OCEAN.always; if (M) M.cost = MODEL_COST.always;
    return () => { if (W) W.cost = saved[0]; if (G) G.cost = saved[1]; if (O) O.cost = saved[2]; if (M) M.cost = saved[3]; OCEAN_LIMITS.minPx = saved[4]; setGpuWorldsForTest(undefined); };
  }
  /** One frame: how = 'cpu' (the processor), 'before' (the one GPU frame, the air on the processor) or 'after' (the air on the card); noBolt: the scene's bolt left out. */
  function frame(c, s, how, i = 0, noBolt = false) {
    const k = `${c.name}:${how}`, r = rendererOf(k), cv = canvasAt(s, k), ctx = cv.getContext('2d', { willReadFrequently: true });
    const dev = gpuDevice(), tp = how !== 'cpu' && dev ? tap(dev.gl) : null;
    if (tp) for (const x of Object.keys(tp.counts)) tp.counts[x] = 0;
    const post = { ...POST, ...c.post, gpu: how !== 'cpu', frame: how !== 'cpu', leftovers: how === 'after', air: how === 'after' };
    const t = c.t + i / 30;
    if (c.bolt && !noBolt) strike(r, t, c.bolt); else r.bolts = [];
    const t0 = performance.now();
    r.render(ctx, { ...c.opts(t), post }, s);
    const ms = performance.now() - t0, counts = tp ? { ...tp.counts } : null;
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    return { data: img.data, w: cv.width, h: cv.height, stats: { ...r.stats }, ms, counts, air: !!r.airFrame, airCard: !!r.airCard };
  }
  function compare(A, B) {
    const n = A.w * A.h;
    let eq = 0, o2 = 0, o8 = 0, o24 = 0, max = 0, sum = 0, changed = 0;
    const ma = [0, 0, 0], mb = [0, 0, 0];
    for (let k = 0; k < n; k++) {
      const o = k * 4, d = Math.max(Math.abs(A.data[o] - B.data[o]), Math.abs(A.data[o + 1] - B.data[o + 1]), Math.abs(A.data[o + 2] - B.data[o + 2]));
      if (d === 0) eq++; if (d <= 2) o2++; if (d <= 8) o8++; if (d <= 24) o24++; if (d > max) max = d; sum += d; if (d > 0) changed++;
      for (let c = 0; c < 3; c++) { ma[c] += A.data[o + c]; mb[c] += B.data[o + c]; }
    }
    const pct = (v) => (100 * v) / n;
    return { eqPct: pct(eq), le2: pct(o2), le8: pct(o8), le24: pct(o24), max, mae: sum / n, differPct: pct(changed), meanA: ma.map((x) => x / n), meanB: mb.map((x) => x / n) };
  }
  const trips = (r) => { const f = r.stats.gpuFrame; return f ? { syncs: f.syncs, readbacks: f.readbacks, uploads: f.uploads, passes: f.passes, tail: f.tail, leftovers: f.leftovers, readPixels: r.counts ? r.counts.readPixels : null, air: r.air, airCard: r.airCard } : null; };
  async function shotAt(c, s, reps) {
    const undo = forced();
    try {
      for (let i = 0; i < 2; i++) { frame(c, s, 'cpu', i); frame(c, s, 'before', i); frame(c, s, 'after', i); }
      const A = frame(c, s, 'cpu', 2), B = frame(c, s, 'before', 2), F = frame(c, s, 'after', 2);
      const noBolt = c.bolt ? compare(frame(c, s, 'after', 2, true), F) : null;
      const t = { cpu: [], before: [], after: [] };
      for (let i = 0; i < reps; i++) { t.cpu.push(frame(c, s, 'cpu', 3 + i).ms); t.before.push(frame(c, s, 'before', 3 + i).ms); t.after.push(frame(c, s, 'after', 3 + i).ms); await tick(); }
      return { shot: c.name, s, w: A.w, h: A.h, vsCpu: compare(A, F), beforeVsCpu: compare(A, B), vsBefore: compare(B, F), noBolt, trips: { before: trips(B), after: trips(F) }, ms: { cpu: median(t.cpu), before: median(t.before), after: median(t.after) } };
    } finally { undo(); }
  }
  /** What a result must meet: the air is the card's (airCard), nothing came back (no syncs, no readbacks), the card's picture is the processor's in the means and mostly within a few levels. */
  function verdicts(r) {
    const a = r.trips.after, b = r.trips.before, v = [];
    v.push(['the air was marched on the card', !!a.airCard]);
    v.push([`no sync (before: ${b.syncs.length}: ${b.syncs.join(', ') || '-'}; now: ${a.syncs.length})`, a.syncs.length === 0]);
    v.push([`no readback (${a.readbacks}) and no readPixels (${a.readPixels})`, a.readbacks === 0 && a.readPixels === 0]);
    v.push([`the frame ends on the card`, !!a.tail]);
    const dm = Math.max(...[0, 1, 2].map((q) => Math.abs(r.vsCpu.meanA[q] - r.vsCpu.meanB[q])));
    v.push([`the mean color within 6 levels of the processor's (${dm.toFixed(1)}: ${r.vsCpu.meanA.map(Math.round)} / ${r.vsCpu.meanB.map(Math.round)})`, dm <= 6]);
    v.push([`within 24 levels of the processor's at 90% of the picture (${r.vsCpu.le24.toFixed(1)}%)`, r.vsCpu.le24 >= 90]);
    if (r.noBolt) v.push([`the bolt is there: it changes ${r.noBolt.differPct.toFixed(2)}% of the picture, up to ${r.noBolt.max} levels`, r.noBolt.differPct > 0.05 && r.noBolt.max > 20]);
    return v;
  }
  async function run({ scales = [1, 2], reps = 2, only = null } = {}) {
    const decision = gpuDecide('gpu', location.search), results = [];
    if (decision.path !== 'gpu') return { decision, results };
    for (const c of shots) {
      if (only && !only.includes(c.name)) continue;
      for (const s of (c.scales || scales)) { const r = await shotAt(c, s, reps); r.verdicts = verdicts(r); results.push(r); }
    }
    return { decision, renderer: gpuDevice() && gpuDevice().probe.renderer, results };
  }
  /** The card lost under a frame in the air: the processor's frame, the same bytes as SOFTWARE's; restored, the card's again. */
  async function lost() {
    const c = shots.find((x) => x.name === 'airDescent'), undo = forced();
    try {
      for (let i = 0; i < 2; i++) frame(c, 1, 'after', i);
      const cpu = frame(c, 1, 'cpu', 2), dev = gpuDevice(), ext = dev.gl.getExtension('WEBGL_lose_context');
      if (!ext) return { skipped: 'no WEBGL_lose_context' };
      ext.loseContext();
      await new Promise((ok) => setTimeout(ok, 50));
      const gone = frame(c, 1, 'after', 2), same = compare(cpu, gone);
      ext.restoreContext();
      await new Promise((ok) => setTimeout(ok, 300));
      gpuDecide('gpu', location.search);
      const undo2 = forced();
      for (let i = 0; i < 2; i++) frame(c, 1, 'after', i);
      const back = frame(c, 1, 'after', 2), b = compare(cpu, back);
      undo2();
      return { whileLost: { eqPct: same.eqPct }, restored: { le24: b.le24, airCard: back.airCard } };
    } finally { undo(); }
  }
  /** A shot's pictures (the processor's, the card's) for the screenshots: the id of a canvas k times up. */
  function picture(name, s, which, k = 1) {
    gpuDecide('gpu', location.search);
    const c = shots.find((x) => x.name === name), undo = forced();
    try {
      for (let i = 0; i < 2; i++) frame(c, s, which === 'cpu' ? 'cpu' : 'after', i);
      const P = frame(c, s, which === 'cpu' ? 'cpu' : 'after', 2);
      const cv = document.createElement('canvas'); cv.width = P.w; cv.height = P.h;
      cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(P.data), P.w, P.h), 0, 0);
      cv.id = `ga-${name}-${which}-${s}-${k}`; cv.style.width = `${(P.w * k) / s}px`; cv.style.height = `${(P.h * k) / s}px`; cv.style.imageRendering = 'pixelated';
      let host = document.getElementById('gashots'); if (!host) { host = document.createElement('div'); host.id = 'gashots'; document.body.append(host); }
      host.append(cv);
      return cv.id;
    } finally { undo(); }
  }
  function showAlone(id) {
    for (const c of document.querySelectorAll('#gashots > canvas')) c.style.display = c.id === id ? 'block' : 'none';
    const c = document.getElementById(id);
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: '9999' });
    return { w: parseFloat(c.style.width), h: parseFloat(c.style.height) };
  }
  window.parityGiantAir = { run, lost, picture, showAlone, SHOTS: shots.map((x) => x.name), frameRaw: (name, s, how) => { const c = shots.find((x) => x.name === name), undo = forced(); try { for (let i = 0; i < 2; i++) frame(c, s, how, i); const P = frame(c, s, how, 2); return { stats: { ...P.stats }, trips: trips(P), gf: P.stats.gpuFrame, ms: P.ms }; } finally { undo(); } } };
  window.parityGiantAirReady = true;
}
