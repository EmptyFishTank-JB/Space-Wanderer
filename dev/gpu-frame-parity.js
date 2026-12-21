// The whole frame on the card against the processor (dev/gpu-parity.html's frame section, run by node tools/gpu-parity.mjs frame):
// each case of dev/gpu-frame-cases below drawn three ways by the flight renderer from the same scene, camera and time: the
// processor's frame (RENDERER on SOFTWARE), the card's passes each reading its box back (the stage before this one, frame off),
// and the one GPU frame (every pass on the card, the processor's layers laid in, the frame's end on the card, nothing read back).
// Compared as the page's canvas holds them (the picture the game would show), with the post effects off and with them all on (the
// haze, the light shafts, the depth of field, the palette and dither), at render scales 1 and 2. And what each way does to the card
// counted per frame: draw calls, uploads, readbacks (the frame's own count and the GL calls).
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice, frameState } from '../src/render/gpu/context.js';
import { gpuWorlds, setGpuWorldsForTest } from '../src/flight/gpu-worlds-draw.js';
import { gpuGiant, setGpuGiantForTest } from '../src/flight/gpu-giant-draw.js';
import { gpuOcean, setGpuOceanForTest } from '../src/flight/gpu-ocean-draw.js';
import { setGpuRingsForTest } from '../src/flight/gpu-rings-draw.js';
import { gpuModels } from '../src/flight/gpu-models-draw.js';
import { GpuHole, setGpuHoleForTest } from '../src/flight/gpu-hole-draw.js';
import { COST } from '../src/flight/gpu-worlds.js';
import { COST_GIANT } from '../src/flight/gpu-giant.js';
import { COST_OCEAN, OCEAN_LIMITS } from '../src/flight/gpu-ocean.js';
import { COST as MODEL_COST } from '../src/flight/gpu-models.js';
import { quantizePass, PALETTES, fogPass, shaftsPass, dofPass, aoPass, bloomPass, fxaaPass, sharpenPass } from '../src/render/post.js';
import { bloomOptions, SHARPEN_OPTIONS } from '../src/render/picture-fx.js';
import { gpuPost, setGpuPostOff } from '../src/render/gpu/post-gl.js';
import { frameOf, GpuFrame } from '../src/render/gpu/frame.js';
import { gpuCompose } from '../src/render/gpu/compose-gl.js';
import { drawPicture, filmPlan } from '../src/render/film.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { Raster } from '../src/walk/raster.js';
import { modelShots } from './gpu-models-shots.js';
import { build } from './benchmark-scenes.js';
import { tap, takeFrame } from './benchmark-gpu.js';

const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const POST_OFF = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };
/** Every depth effect on (the haze, the shafts, the depth of field at 20 m), and the palette with its dither: what the HIGH/ULTRA presets and the PALETTE rows ask. */
const POST_ON = { fog: true, shafts: true, dof: 20, shadows: true, detail: true };
const QUANT = { palette: 'c16', dither: 4 };
/**
 * The effect levels a case is drawn at. off: none. on: the depth effects and the palette (stage 5a's own 'effects on'). high: on, with the HIGH preset's
 * bloom, FXAA and (the matters of taste) sharpening, the picture's own effects after the frame. ultra: ULTRA's: SSAA 2x (the frame drawn twice as fine and
 * averaged down) in place of FXAA, bloom and sharpening. The picture's effects are the app's (picturePasses: the same post.js passes and numbers) on the processor's
 * way and the frame's tail's on the card's.
 */
const LEVELS = {
  off: { post: POST_OFF, fx: null, quant: false, ss: 1 },
  on: { post: POST_ON, fx: null, quant: true, ss: 1 },
  high: { post: POST_ON, fx: { bloom: 2, fxaa: true, sharpen: true }, quant: true, ss: 1 },
  ultra: { post: POST_ON, fx: { bloom: 2, fxaa: false, sharpen: true }, quant: true, ss: 2 },
};
/** Stage 5a's own match of the frame (share within 8 levels) with the effects on, at render scale 1 and 2: the target the card's effects may not fall 1% under. */
const postScratch = {};
const BASE_5A = { stationApproach: [99.86, 99.88], saturnRings: [99.10, 98.90], earthOrbit: [98.42, 97.41], feedingHole: [81.62, 81.58], hangar: [97.60, 98.06], dogfight: [99.36, 98.82] };

export async function installFrameParity() {
  const data = await loadData();
  const models = await modelShots(data);
  const named = (n) => models.find((m) => m.name === n);
  // the cases: the six the report asks for (a station approach, Saturn with its rings, Earth from orbit, a feeding black hole, the hangar, a dogfight)
  const worldCase = async (id) => { const b = await build(id); return { opts: (i) => b.opts(i), post: {} }; };
  const cases = [
    { name: 'stationApproach', why: 'a drum station and its traffic, a planet behind', ...(() => { const s = named('stationApproach'); return { opts: (i) => s.opts(s.t + i / 30), post: s.post || {} }; })() },
    { name: 'saturnRings', why: 'Saturn with its rings: the ball and the rings on the card', ...(await worldCase('ringed')) },
    { name: 'earthOrbit', why: 'Earth from orbit: seas, glint, clouds and air', ...(await worldCase('water-orbit')) },
    { name: 'feedingHole', why: 'a feeding black hole close up, its companion star', hole: true, ...(await worldCase('feed-close')) },
    { name: 'hangar', why: 'docked inside the hangar', ...(() => { const s = named('hangar'); return { opts: (i) => s.opts(s.t + i / 30), post: s.post || {} }; })() },
    { name: 'dogfight', why: 'a dogfight over Earth: seven ships under thrust, rounds and a flash', ...(() => { const s = named('dogfight'); return { opts: (i) => s.opts(s.t + i / 30), post: s.post || {} }; })() },
    // ships in gravitational cruise (their streaks are canvas overlays the card lays on where nothing nearer stands at their heads), over the dogfight's frame
    { name: 'gravityDrive', why: 'the dogfight with three ships in gravitational cruise: their streaks on the card, tested against the frame\'s depth', ...(() => {
      const s = named('dogfight'), V = (a, k) => a.map((x) => x * k), add = (a, b) => a.map((x, i) => x + b[i]);
      return { opts: (i) => { const o = s.opts(s.t + i / 30), c = o.cam, mk = (d, side, up) => ({ p: add(c.p, add(add(V(c.f, d), V(c.r, side)), V(c.u, up))), dir: c.f, speed: 3e6 }); return { ...o, scShips: [mk(3000, 500, 200), mk(9000, -1500, 600), mk(60, 0.01, 0.005)] }; }, post: s.post || {} };
    })() },
  ];
  const canvases = {};
  const canvasAt = (s, key) => canvases[`${key}:${s}`] || (canvases[`${key}:${s}`] = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) }));
  const renderers = {};
  const rendererOf = (key) => renderers[key] || (renderers[key] = new GraphicsRenderer());

  /** Every pass sent to the card whatever its cost (the parity frames, not the game's routing), the hole's pass too even on a software card. */
  function forced() {
    // (the page's other sections leave stand-ins in the drawers: the real ones for these frames)
    for (const f of [setGpuWorldsForTest, setGpuGiantForTest, setGpuRingsForTest, setGpuOceanForTest]) f(undefined);
    const dev = gpuDevice(), W = gpuWorlds(), G = gpuGiant(), O = gpuOcean(), M = gpuModels(), saved = [W && W.cost, G && G.cost, O && O.cost, M && M.cost, OCEAN_LIMITS.minPx];
    OCEAN_LIMITS.minPx = 0;
    if (W) W.cost = COST.always; if (G) G.cost = COST_GIANT.always; if (O) O.cost = COST_OCEAN.always; if (M) M.cost = MODEL_COST.always;
    let H = null;
    try { H = new GpuHole(dev); H.warm(); setGpuHoleForTest(H); } catch { setGpuHoleForTest(undefined); }
    return () => { if (W) W.cost = saved[0]; if (G) G.cost = saved[1]; if (O) O.cost = saved[2]; if (M) M.cost = saved[3]; OCEAN_LIMITS.minPx = saved[4]; setGpuHoleForTest(undefined); setGpuWorldsForTest(undefined); };
  }
  /**
   * One frame of a case: how = 'cpu' (the processor), 'passes' (the card, each pass reading its box back: frame off) or 'frame' (the
   * one GPU frame). on: the post effects and the palette. Returns the picture as the page's canvas holds it (after the palette,
   * done where the game does it: on the card at the frame's end, else by the processor over the picture), the renderer's stats,
   * the time, and the GL calls the frame made.
   */
  function frame(c, s, how, lv, i = 0, key = null) {
    const L = LEVELS[lv === true ? 'on' : lv === false ? 'off' : lv] || LEVELS.off, k = key || `${c.name}:${how}`, r = rendererOf(k), ss = L.ss, cv = canvasAt(s * ss, k), ctx = cv.getContext('2d', { willReadFrequently: true });
    const dev = gpuDevice(), st = how !== 'cpu' && dev ? tap(dev.gl) : null;
    if (st) { for (const x of Object.keys(st.counts)) st.counts[x] = 0; }
    // (the render scale's canvas the SSAA average goes into: the tail draws into it on the card's way, the processor's way averages the finer canvas into it)
    const out = ss > 1 ? canvasAt(s, `${k}:out`) : null, octx = out ? out.getContext('2d', { willReadFrequently: true }) : null;
    const fx = how === 'frame' && L.fx ? { ...L.fx, quant: L.quant ? QUANT : null, scale: s, ssaa: out ? { w: out.width, h: out.height, ctx: octx } : null } : (how === 'frame' && L.quant ? null : null);
    const post = { ...L.post, ...c.post, gpu: how !== 'cpu', frame: how === 'frame', quant: how === 'frame' && L.quant && !L.fx ? QUANT : null, fx };
    frameState.quantDone = false; frameState.fxDone = null; frameState.fx = fx;
    const t0 = performance.now();
    r.render(ctx, { ...c.opts(i), post }, s * ss);
    const done = frameState.fxDone, ms0 = performance.now() - t0;
    const counts = st ? { ...st.counts } : null;
    // (the picture's own effects where the card's frame didn't do them: the app's picturePasses, on the finished picture, and the processor's SSAA average)
    let img, W = cv.width, H = cv.height, appReads = 0;
    if (out && !(done && done.ssaa)) { octx.save(); octx.setTransform(1, 0, 0, 1, 0, 0); octx.imageSmoothingEnabled = true; octx.imageSmoothingQuality = 'high'; octx.drawImage(cv, 0, 0, out.width, out.height); octx.restore(); }
    const pc = out || cv, px = out ? octx : ctx;
    W = pc.width; H = pc.height;
    img = px.getImageData(0, 0, W, H);
    const S = postScratch;
    const todo = L.fx ? { bloom: L.fx.bloom && !(done && done.bloom), fxaa: L.fx.fxaa && !(done && done.fxaa), sharpen: L.fx.sharpen && !(done && done.sharpen) } : {};
    if (todo.bloom) bloomPass(img.data, W, H, bloomOptions(L.fx.bloom, s), S);
    if (todo.fxaa) fxaaPass(img.data, W, H, S);
    if (todo.sharpen) sharpenPass(img.data, W, H, SHARPEN_OPTIONS, S);
    if (todo.bloom || todo.fxaa || todo.sharpen) appReads = 1; // (the app's getImageData and putImageData of the picture: a readback the frame's own count doesn't see)
    // (the palette where the game puts it: the card's frame did it itself (frameState), else over the finished picture)
    if (L.quant && !frameState.quantDone) quantizePass(img.data, W, H, QUANT, S);
    const ms = performance.now() - t0;
    frameState.fx = null;
    return { data: img.data, w: W, h: H, stats: { ...r.stats }, ms, counts, quantOnCard: frameState.quantDone, done, appReads, ms0 };
  }
  /** Two pictures compared: exact, within 2 and 8 levels, the largest difference, the mean, and the first pixel off by more than 8. */
  function compare(A, B) {
    const n = A.w * A.h;
    let eq = 0, o2 = 0, o8 = 0, max = 0, sum = 0, first = null;
    for (let k = 0; k < n; k++) {
      const o = k * 4, d = Math.max(Math.abs(A.data[o] - B.data[o]), Math.abs(A.data[o + 1] - B.data[o + 1]), Math.abs(A.data[o + 2] - B.data[o + 2]));
      if (d === 0) eq++; if (d <= 2) o2++; if (d <= 8) o8++; if (d > max) max = d; sum += d;
      if (d > 8 && !first) first = [k % A.w, (k / A.w) | 0, [...A.data.slice(o, o + 4)], [...B.data.slice(o, o + 4)]];
    }
    const pct = (v) => (100 * v) / n;
    return { n, eqPct: pct(eq), le2: pct(o2), le8: pct(o8), max, mae: sum / n, first };
  }
  /** The frame's trips from its own counts and the GL's: what the report calls rb (readbacks), up (uploads), dc (draw calls), rp (readPixels). */
  const trips = (r) => {
    const f = r.stats.gpuFrame, c = r.counts;
    return { syncs: f ? f.syncs : null, readbacks: f ? f.readbacks : null, uploads: f ? f.uploads : null, passes: f ? f.passes : null, tail: f ? f.tail : null, draws: c ? c.draws + c.clears : null, readPixels: c ? c.readPixels : null, glUploads: c ? c.uploads : null };
  };
  async function caseAt(c, s, lv, reps) {
    const on = lv;
    const undo = forced();
    try {
      // (drawn twice first: the card has its meshes, tables and shaders; the camera sways a little each frame as a flown one does)
      for (let i = 0; i < 2; i++) { frame(c, s, 'cpu', on, i); frame(c, s, 'passes', on, i); frame(c, s, 'frame', on, i); }
      const A = frame(c, s, 'cpu', on, 2), P = frame(c, s, 'passes', on, 2), F = frame(c, s, 'frame', on, 2);
      // (stage 5a's way for the same frame: the post passes off, so the haze, the depth of field and the picture's effects are the processor's: its counts, for before and after)
      let B = null;
      if (on !== 'off') {
        setGpuPostOff(true);
        try { B = frame(c, s, 'frame', on, 2); } finally { setGpuPostOff(false); } // (the same renderer, warm: the frame again, only the post passes off)
      }
      const t = { cpu: [], passes: [], frame: [] };
      for (let i = 0; i < reps; i++) {
        t.cpu.push(frame(c, s, 'cpu', on, 3 + i).ms); t.passes.push(frame(c, s, 'passes', on, 3 + i).ms); t.frame.push(frame(c, s, 'frame', on, 3 + i).ms);
        await tick();
      }
      return {
        shot: c.name, s, on: lv !== 'off', fx: lv, w: A.w, h: A.h,
        passes: compare(A, P), frame: compare(A, F), frameVsPasses: compare(P, F),
        trips: { passes: trips(P), frame: trips(F), before: B ? trips(B) : null }, before: B ? { le8: compare(A, B).le8, appReads: B.appReads, tail: B.stats.gpuFrame && B.stats.gpuFrame.tail } : null, quantOnCard: F.quantOnCard, appReads: { passes: P.appReads, frame: F.appReads }, done: F.done,
        ms: { cpu: median(t.cpu), passes: median(t.passes), frame: median(t.frame) },
        stats: { gpuFrame: F.stats.gpuFrame, gpuWorlds: F.stats.gpuWorlds, gpuHole: F.stats.gpuHole, gpuModels: F.stats.gpuModels },
      };
    } finally { undo(); }
  }
  /** What a result must meet: the frame is no worse than the passes' own (the stage before) by more than a hair, and matches the processor's within the layers' tolerances. */
  function verdicts(r) {
    const v = [];
    // (the stage before's own match is the measure: the water's sea and the hole's rays differ from the processor's grids by design, the hangar's long polygons by the processor's EPS: see their parity sections; the frame must be as near the processor as the passes are)
    v.push([`within 1% of the passes' own match to the processor's frame (${r.passes.le8.toFixed(2)}% within 8)`, r.frame.le8 >= r.passes.le8 - 1]);
    v.push(['at least half the picture within 8 levels', r.frame.le8 >= 50]);
    if (r.fx === 'off') v.push(['no readback in a frame that ends on the card', r.trips.frame.readbacks === 0 || r.stats.gpuFrame && r.stats.gpuFrame.tail === false]);
    else {
      // stage 5b: no readback either, with the effects on, where nothing is left that reads the picture on the processor (the cases that do say so in their syncs)
      const syncs = r.trips.frame.syncs || [];
      v.push(['no readback with the effects on (the haze, shafts, depth of field, bloom, FXAA, sharpening, SSAA and the palette are on the card)', r.trips.frame.readbacks === 0 || syncs.some((x) => x !== 'tail' && x !== 'haze')]);
      // and no more than 1% under stage 5a's own match with the effects on
      // (with the picture's own effects too (high, ultra) the same pictures differ more as the processor's own frame with them does: those are measured against the passes' match above)
      const base = r.fx === 'on' && BASE_5A[r.shot] && BASE_5A[r.shot][r.s === 1 ? 0 : 1];
      if (base != null && base !== false) v.push([`no more than 1% under stage 5a's ${base.toFixed(2)}% within 8 with the effects on`, r.frame.le8 >= base - 1]);
    }
    return v;
  }
  async function run({ scales = [1, 2], reps = 3, only = null, on = ['off', 'on', 'high', 'ultra'] } = {}) {
    const decision = gpuDecide('gpu', location.search), results = [];
    if (decision.path !== 'gpu') return { decision, results };
    for (const c of cases) {
      if (only && !only.some((o) => c.name.toLowerCase().includes(o.toLowerCase()))) continue;
      for (const s of scales) for (const e of on) { const r = await caseAt(c, s, e, reps); r.verdicts = verdicts(r); results.push(r); }
    }
    return { decision, renderer: gpuDevice() && gpuDevice().probe.renderer, zMode: gpuDevice() && gpuDevice().zMode, results };
  }

  // ───────── each effect's pass alone: the card's against post.js on the same picture and depth ─────────
  /** Rasters of the processor's own frames (their pictures and depths) to run each effect on. */
  function sourceRaster(name, s) {
    const c = cases.find((x) => x.name === name), undo = forced();
    try {
      frame(c, s, 'cpu', 'off', 2, `${name}:src`);
      const S = rendererOf(`${name}:src`).R, R = new Raster(S.w, S.h, S.focal);
      R.bytes.set(S.bytes); R.depth.set(S.depth);
      return R;
    } finally { undo(); }
  }
  const copyOf = (S) => { const R = new Raster(S.w, S.h, S.focal); R.bytes.set(S.bytes); R.depth.set(S.depth); return R; };
  /** The two pictures (the processor's bytes, the card's capture) compared channel by channel: exact, within 1, 2 and 8, the largest, the mean. */
  function diffOf(want, got) {
    const n = want.length / 4;
    let e = 0, o1 = 0, o2 = 0, o8 = 0, max = 0, sum = 0;
    for (let k = 0; k < n; k++) {
      const o = k * 4, d = Math.max(Math.abs(want[o] - got[o]), Math.abs(want[o + 1] - got[o + 1]), Math.abs(want[o + 2] - got[o + 2]));
      if (d === 0) e++; if (d <= 1) o1++; if (d <= 2) o2++; if (d <= 8) o8++; if (d > max) max = d; sum += d;
    }
    const pct = (v) => (100 * v) / n;
    return { eq: pct(e), le1: pct(o1), le2: pct(o2), le8: pct(o8), max, mae: sum / n };
  }
  /** The depth effects' keep mask: where the raster's depth is still the snapshot's, the worlds (a checker of 16-pixel squares nearer, as ships drawn after would be). */
  const nearer = (R, Z) => { for (let y = 0; y < R.h; y++) for (let x = 0; x < R.w; x++) { const k = y * R.w + x; R.depth[k] = ((x >> 4) + (y >> 4)) & 1 ? Z[k] * 1.25 : Z[k]; } };
  function passParity(s = 1, names = ['dogfight', 'earthOrbit', 'stationApproach']) {
    gpuDecide('gpu', location.search);
    const dev = gpuDevice(), X = gpuPost();
    if (!dev || !X) return { ok: false, why: 'no post passes on this card' };
    const out = [], H = { color: [160, 180, 210], near: 0, far: 600, max: 0.8, power: 1.6 };
    const sh = (R) => ({ x: R.w * 0.62, y: R.h * 0.35, iz: 1e-5, color: [255, 240, 200], k: 0.35, scale: s });
    const specs = [
      { name: 'haze', mod: true, cpu: (R, S, keep) => fogPass(R.bytes, R.depth, R.w, R.h, { ...H, keep }, S), gpu: (F) => X.haze(F, { ...H, keep: true }) },
      { name: 'shafts', cpu: (R, S) => shaftsPass(R.bytes, R.depth, R.w, R.h, sh(R), S), gpu: (F, R) => X.shafts(F, sh(R)) },
      { name: 'dof', mod: true, cpu: (R, S, keep) => dofPass(R.bytes, R.depth, R.w, R.h, { focus: 20, scale: s, near: 30, full: 300, log: true, max: 0.4, sky: false, keep }, S), gpu: (F) => X.dof(F, { focus: 20, scale: s, near: 30, full: 300, log: true, max: 0.4, sky: false, keep: true }) },
      { name: 'dof (linear, sky)', mod: true, cpu: (R, S, keep) => dofPass(R.bytes, R.depth, R.w, R.h, { focus: 40, scale: s, near: 2, full: 8, keep }, S), gpu: (F) => X.dof(F, { focus: 40, scale: s, near: 2, full: 8, keep: true }) },
      { name: 'ao', cpu: (R, S) => aoPass(R.bytes, R.depth, R.w, R.h, { focal: R.focal, scale: s }, S), gpu: (F, R) => X.ao(F, { focal: R.focal, scale: s }) },
      { name: 'bloom low', cpu: (R, S) => bloomPass(R.bytes, R.w, R.h, bloomOptions(1, s), S), gpu: (F) => X.bloom(F, bloomOptions(1, s)) },
      { name: 'bloom high', cpu: (R, S) => bloomPass(R.bytes, R.w, R.h, bloomOptions(2, s), S), gpu: (F) => X.bloom(F, bloomOptions(2, s)) },
      { name: 'fxaa', cpu: (R, S) => fxaaPass(R.bytes, R.w, R.h, S), gpu: (F) => X.fxaa(F) },
      { name: 'night vision', cpu: (R) => { const r = new GraphicsRenderer(); r.use(s); r.R = R; r.nightVision({ t: 1.25 }); }, gpu: (F) => X.nightVision(F, 1.25) },
      { name: 'sharpen', cpu: (R, S) => sharpenPass(R.bytes, R.w, R.h, SHARPEN_OPTIONS, S), gpu: (F) => X.sharpen(F, SHARPEN_OPTIONS) },
    ];
    for (const name of names) {
      const src = sourceRaster(name, s);
      for (const sp of specs) {
        const A = copyOf(src), B = copyOf(src), S = {}, F = new GpuFrame(dev.gl, dev.zMode);
        F.size(B.w, B.h); F.deferred = true; F.where = 'cpu';
        let keep = null;
        if (sp.mod) {
          const Z = A.depth.slice();
          F.upload(B); X.snapshot(F);
          nearer(A, Z); nearer(B, Z);
          keep = new Uint8Array(Z.length); for (let k = 0; k < Z.length; k++) keep[k] = A.depth[k] === Z[k] ? 1 : 0;
          F.where = 'cpu';
        }
        F.upload(B);
        sp.cpu(A, S, keep);
        const c0 = { ...F.counts };
        sp.gpu(F, B);
        const got = F.capture(), changed = (() => { let n = 0; for (let k = 0; k < src.bytes.length; k += 4) if (src.bytes[k] !== A.bytes[k] || src.bytes[k + 1] !== A.bytes[k + 1] || src.bytes[k + 2] !== A.bytes[k + 2]) n++; return (100 * n) / (src.bytes.length / 4); })();
        out.push({ name, s, pass: sp.name, changed, draws: F.counts.passes - c0.passes, ...diffOf(A.bytes, got) });
        F.release();
      }
    }
    return { ok: true, results: out };
  }
  /** The ships' shadows: a synthetic ground (depth a plane, a color gradient) and cast triangles (one on the ground, one off it, two overlapping, two casts) through the renderer's own shadows() against the card's mask and darkening. */
  function shadowParity(s = 1) {
    gpuDecide('gpu', location.search);
    const dev = gpuDevice(), X = gpuPost();
    if (!dev || !X) return { ok: false, why: 'no post passes on this card' };
    const w = Math.round(W0 * s), h = Math.round(H0 * s), mk = () => new Raster(w, h, 222 * s), A = mk(), B = mk();
    const plane = (y) => 1 / (12 + (y / h) * 40);
    for (const R of [A, B]) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x;
      R.bytes[k * 4] = 60 + (x / w) * 150; R.bytes[k * 4 + 1] = 90 + (y / h) * 120; R.bytes[k * 4 + 2] = 70 + ((x + y) & 31) * 3; R.bytes[k * 4 + 3] = 255;
      R.depth[k] = x > w * 0.85 ? 0 : plane(y); // (the sky on the right)
    }
    const V = (x, y, off = 0) => [x * w, y * h, 1 / (1 / plane(y * h) + off)];
    const casts = [
      { k: 0.8, tris: [[V(0.1, 0.5), V(0.4, 0.55), V(0.25, 0.9)], [V(0.2, 0.6), V(0.5, 0.62), V(0.35, 0.95)], [V(0.5, 0.2, 5), V(0.7, 0.25, 5), V(0.6, 0.4, 5)]] },
      { k: 0.5, tris: [[V(0.3, 0.55), V(0.8, 0.6), V(0.5, 0.95)], [V(0.9, 0.3), V(0.97, 0.3), V(0.93, 0.5)]] },
    ];
    const r = new GraphicsRenderer();
    r.use(s); r.R = A; r.seaSun = null; r.shadowCasts = () => casts;
    r.shadows({});
    const F = new GpuFrame(dev.gl, dev.zMode); F.size(w, h); F.deferred = true; F.where = 'cpu'; F.upload(B);
    for (const c of casts) X.shadow(F, c.tris, c.k);
    const got = F.capture(); F.release();
    let changed = 0; for (let k = 0; k < w * h; k++) if (A.color[k] !== B.color[k] || true) { /* counted below */ }
    const base = mk(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x; base.bytes[k * 4] = 60 + (x / w) * 150; base.bytes[k * 4 + 1] = 90 + (y / h) * 120; base.bytes[k * 4 + 2] = 70 + ((x + y) & 31) * 3; }
    for (let k = 0; k < w * h; k++) if (base.bytes[k * 4] !== A.bytes[k * 4] || base.bytes[k * 4 + 1] !== A.bytes[k * 4 + 1]) changed++;
    return { ok: true, s, changedPct: (100 * changed) / (w * h), ...diffOf(A.bytes, got) };
  }
  /** The motion blur's trail: two frames in a row (the second the first shifted 3 pixels over, then a cut to another picture) through the card's pass against the app's own way (the last canvas laid over this at globalAlpha), at both strengths. */
  function motionBlurParity() {
    gpuDecide('gpu', location.search);
    const dev = gpuDevice(), X = gpuPost();
    if (!dev || !X) return { ok: false, why: 'no post passes on this card' };
    const out = [], src = sourceRaster('dogfight', 1), w = src.w, h = src.h;
    const shifted = copyOf(src), cut = copyOf(src);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) shifted.bytes[(y * w + x) * 4 + c] = src.bytes[(y * w + Math.max(0, x - 3)) * 4 + c];
    for (let i = 0; i < cut.bytes.length; i += 4) { cut.bytes[i] = 255 - src.bytes[i]; cut.bytes[i + 1] = 255 - src.bytes[i + 1]; cut.bytes[i + 2] = 255 - src.bytes[i + 2]; }
    const canvasOf = (R) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(new Uint8ClampedArray(R.bytes), w, h), 0, 0); return c; };
    for (const [level, k] of [[1, 0.3], [2, 0.5]]) {
      const F = new GpuFrame(dev.gl, dev.zMode); F.size(w, h); F.deferred = true; F.where = 'cpu';
      X.motionBlurOff();
      F.upload(src); X.motionBlur(F, { k, dt: 1 / 60, frame: 1 });
      const first = F.capture(), c1 = canvasOf(src);
      // (the app's: the previous picture, as it went on screen, over this one at k)
      for (const [name, next, frame, blends] of [['shifted', shifted, 2, true], ['cut', cut, 3, false]]) {
        F.where = 'cpu'; F.upload(next); X.motionBlur(F, { k, dt: 1 / 60, frame });
        const got = F.capture();
        const cur = canvasOf(next), x = cur.getContext('2d', { willReadFrequently: true });
        if (blends) { x.globalAlpha = k; x.drawImage(c1, 0, 0); }
        const want = x.getImageData(0, 0, w, h).data;
        out.push({ level, frame: name, ...diffOf(want, got) });
        // (the next is laid over this, as blended)
        c1.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(got), w, h), 0, 0);
      }
      void first; F.release();
    }
    return { ok: true, results: out };
  }
  /** SSAA's average: the card's downsample of a picture twice as fine against the browser's own drawImage averaging (smoothing quality high), at each ratio the game uses. */
  function ssaaParity(names = ['dogfight', 'earthOrbit']) {
    gpuDecide('gpu', location.search);
    const dev = gpuDevice(), X = gpuPost();
    if (!dev || !X) return { ok: false, why: 'no post passes on this card' };
    const out = [];
    for (const name of names) for (const [fine, coarse] of [[2, 1], [4, 2], [3, 1.5]]) {
      const src = sourceRaster(name, fine), w = src.w, h = src.h, dw = Math.round(W0 * coarse), dh = Math.round(H0 * coarse);
      const a = document.createElement('canvas'); a.width = w; a.height = h;
      a.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(src.bytes), w, h), 0, 0);
      const b = document.createElement('canvas'); b.width = dw; b.height = dh;
      const bx = b.getContext('2d', { willReadFrequently: true });
      bx.imageSmoothingEnabled = true; bx.imageSmoothingQuality = 'high'; bx.drawImage(a, 0, 0, dw, dh);
      const want = bx.getImageData(0, 0, dw, dh).data;
      const F = new GpuFrame(dev.gl, dev.zMode); F.size(w, h); F.deferred = true; F.where = 'cpu'; F.upload(src);
      const G = X.frame2(dw, dh);
      X.downsample(F, G);
      out.push({ name, from: `${w}x${h}`, to: `${dw}x${dh}`, ...diffOf(want, G.capture()) });
      F.release();
    }
    return { ok: true, results: out };
  }
  /** The depth snapshot: copied on the card, the haze leaves what's unchanged since alone, and no readback was made to do it. */
  function snapshotCheck() {
    gpuDecide('gpu', location.search);
    const dev = gpuDevice(), X = gpuPost();
    if (!dev || !X) return { ok: false, why: 'no post passes on this card' };
    const src = sourceRaster('dogfight', 1), R = copyOf(src), F = new GpuFrame(dev.gl, dev.zMode);
    F.size(R.w, R.h); F.deferred = true; F.where = 'cpu'; F.resetCounts();
    F.upload(R); X.snapshot(F);
    const back = X.readSnapshot();
    let bad = 0;
    for (let k = 0; k < back.length; k++) if (back[k] !== R.depth[k]) bad++;
    F.release();
    return { ok: bad === 0, differ: bad, of: back.length, readbacks: F.counts.readbacks };
  }
  /** The film look's shader against film.js's drawPicture: the same picture onto a screen canvas both ways (the grain a constant, the processor's Math.random pinned), at each look and filter. */
  function filmParity() {
    gpuDecide('gpu', location.search);
    const dev = gpuDevice(), X = gpuPost();
    if (!dev || !X) return { ok: false, why: 'no post passes on this card' };
    const src = sourceRaster('dogfight', 1), pic = document.createElement('canvas');
    pic.width = src.w; pic.height = src.h;
    pic.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(src.bytes), src.w, src.h), 0, 0);
    const out = [], rnd = Math.random;
    Math.random = () => 0.5;
    try {
      for (const [w, h] of [[640, 360], [1280, 720]]) for (const look of [1, 2]) for (const filter of ['pixel', 'smooth', 'sharp']) {
        const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingEnabled = false; return x; };
        const a = mk(), b = mk();
        drawPicture(a, pic, w, h, 0, look, filter, null);
        const plan = filmPlan(pic.width, pic.height, w, h, look, filter, null);
        const cv = X.filmLook(pic, { ...plan.P, mw: plan.mw, mh: plan.mh, filter: plan.filter, n: plan.n, t: 0, noise: 128 / 255 });
        b.imageSmoothingEnabled = plan.smoothOut; b.drawImage(cv, 0, 0, w, h);
        const A = a.getImageData(0, 0, w, h), B = b.getImageData(0, 0, w, h);
        out.push({ w, h, look, filter, ...diffOf(A.data, B.data) });
      }
    } finally { Math.random = rnd; }
    return { ok: true, results: out };
  }

  // ───────── the palette and dither, alone: the same bytes through the processor's pass and the card's, exact ─────────
  /** Every palette at every dither over a picture of every color the raster holds (a gradient and noise), CPU quantizePass against the card's pass. */
  function quantExact() {
    gpuDecide('gpu', location.search);
    const dev = gpuDevice(), C = gpuCompose();
    if (!dev || !C) return { ok: false, why: 'no card' };
    const w = 320, h = 180, out = [];
    const R = new Raster(w, h, 1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x, hsh = (Math.imul(k, 2654435761) >>> 8) & 255, band = (x / w) * 255;
      R.bytes[k * 4] = (band + (y & 1 ? hsh : 0)) & 255; R.bytes[k * 4 + 1] = (y / h) * 255 + (hsh >> 3) & 255; R.bytes[k * 4 + 2] = hsh; R.bytes[k * 4 + 3] = 255;
      R.depth[k] = 0.01;
    }
    const F = new GpuFrame(dev.gl, dev.zMode);
    for (const palette of Object.keys(PALETTES)) for (const dither of [0, 2, 4]) {
      F.size(w, h); F.where = 'cpu'; F.upload(R);
      C.quant(F, { palette, dither });
      const got = F.capture(), want = R.bytes.slice();
      quantizePass(want, w, h, { palette, dither }, {});
      let bad = 0, max = 0;
      for (let i = 0; i < want.length; i++) if (want[i] !== got[i]) { bad++; max = Math.max(max, Math.abs(want[i] - got[i])); }
      out.push({ palette, dither, differ: bad, max, of: want.length });
    }
    F.release();
    return { ok: out.every((r) => r.differ === 0), results: out };
  }

  // ───────── the ways back: a card lost under a frame, shaders that won't build, and a lost frame drawn again ─────────
  async function lost() {
    const c = cases[0], s = 1, undo = forced();
    try {
      for (let i = 0; i < 2; i++) frame(c, s, 'frame', false, i);
      const cpu = frame(c, s, 'cpu', false, 2);
      const dev = gpuDevice(), ext = dev.gl.getExtension('WEBGL_lose_context');
      if (!ext) return { skipped: 'no WEBGL_lose_context' };
      ext.loseContext();
      await new Promise((ok) => setTimeout(ok, 50));
      // (the frame asked for while the card is lost: the processor's, the same pixels as SOFTWARE's)
      const gone = frame(c, s, 'frame', false, 2);
      const same = compare(cpu, gone);
      ext.restoreContext();
      await new Promise((ok) => setTimeout(ok, 300));
      gpuDecide('gpu', location.search);
      const undo2 = forced();
      for (let i = 0; i < 2; i++) frame(c, s, 'frame', false, i);
      const back = frame(c, s, 'frame', false, 2), after = compare(cpu, back);
      undo2();
      return { whileLost: { eqPct: same.eqPct, max: same.max, frameStats: gone.stats.gpuFrame }, restored: { le8: after.le8, tail: back.stats.gpuFrame && back.stats.gpuFrame.tail, readbacks: back.stats.gpuFrame && back.stats.gpuFrame.readbacks } };
    } finally { undo(); }
  }

  /** A case's two pictures (the processor's, the card's) side by side on the page, k times up, for the screenshots: the id of the pair's element. */
  function pair(name, s = 1, k = 1, on = false) {
    gpuDecide('gpu', location.search);
    const c = cases.find((x) => x.name === name), undo = forced();
    try {
      for (let i = 0; i < 2; i++) { frame(c, s, 'cpu', on, i); frame(c, s, 'frame', on, i); }
      const A = frame(c, s, 'cpu', on, 2), F = frame(c, s, 'frame', on, 2);
      const id = `fpair-${name}-${s}-${k}`;
      let el = document.getElementById(id);
      if (el) el.remove();
      el = document.createElement('div'); el.id = id; el.className = 'pair'; el.style.width = 'fit-content';
      for (const [lab, P] of [['processor', A], ['card (one GPU frame)', F]]) {
        const fig = document.createElement('figure'), cv = document.createElement('canvas');
        cv.width = P.w; cv.height = P.h;
        cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(P.data), P.w, P.h), 0, 0);
        cv.style.width = `${(P.w * k) / s}px`; cv.style.height = `${(P.h * k) / s}px`; cv.style.imageRendering = 'pixelated';
        fig.append(cv, Object.assign(document.createElement('figcaption'), { textContent: `${name} ${lab}` }));
        el.append(fig);
      }
      document.getElementById('fshots').append(el);
      return id;
    } finally { undo(); }
  }
  /** For debugging: the 16 x 16 tiles where the frame and the processor's picture differ by more than 8 (tile x, tile y, pixels, the worst difference), most first, with the passes' own count. */
  function tiles(name, on = false, s = 1) {
    gpuDecide('gpu', location.search);
    const c = cases.find((x) => x.name === name), undo = forced();
    try {
      for (let i = 0; i < 2; i++) { frame(c, s, 'cpu', on, i); frame(c, s, 'passes', on, i); frame(c, s, 'frame', on, i); }
      const A = frame(c, s, 'cpu', on, 2), P = frame(c, s, 'passes', on, 2), F = frame(c, s, 'frame', on, 2), T = new Map();
      for (let k = 0; k < A.w * A.h; k++) {
        const o = k * 4, x = k % A.w, y = (k / A.w) | 0, key = `${x >> 4},${y >> 4}`, t = T.get(key) || [x >> 4, y >> 4, 0, 0, 0];
        const df = Math.max(Math.abs(A.data[o] - F.data[o]), Math.abs(A.data[o + 1] - F.data[o + 1]), Math.abs(A.data[o + 2] - F.data[o + 2]));
        const dp = Math.max(Math.abs(A.data[o] - P.data[o]), Math.abs(A.data[o + 1] - P.data[o + 1]), Math.abs(A.data[o + 2] - P.data[o + 2]));
        if (df > 8) { t[2]++; t[3] = Math.max(t[3], df); } if (dp > 8) t[4]++;
        T.set(key, t);
      }
      const rows = [...T.values()].filter((t) => t[2] > 0).sort((a, b) => b[2] - a[2]).slice(0, 14), px = [];
      for (let y = rows[0][1] * 16; y < rows[0][1] * 16 + 16 && px.length < 12; y += 3) for (let x = rows[0][0] * 16; x < rows[0][0] * 16 + 16 && px.length < 12; x += 3) { const o = (y * A.w + x) * 4; px.push([`px ${x},${y}`, `cpu ${A.data.slice(o, o + 3).join(',')}`, `frame ${F.data.slice(o, o + 3).join(',')}`, `passes ${P.data.slice(o, o + 3).join(',')}`]); }
      return [...rows, ...px];
    } finally { undo(); }
  }
  window.parityFrame = { tiles, run, quantExact, passParity, motionBlurParity, shadowParity, ssaaParity, snapshotCheck, filmParity, lost, pair, SHOTS: cases.map((c) => c.name), why: Object.fromEntries(cases.map((c) => [c.name, c.why])), frameOf, takeFrame };
  window.parityFrameReady = true;
}
