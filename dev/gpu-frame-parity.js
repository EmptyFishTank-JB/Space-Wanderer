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
import { quantizePass, PALETTES } from '../src/render/post.js';
import { frameOf, GpuFrame } from '../src/render/gpu/frame.js';
import { gpuCompose } from '../src/render/gpu/compose-gl.js';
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
  function frame(c, s, how, on, i = 0, key = null) {
    const k = key || `${c.name}:${how}`, r = rendererOf(k), cv = canvasAt(s, k), ctx = cv.getContext('2d', { willReadFrequently: true });
    const dev = gpuDevice(), st = how !== 'cpu' && dev ? tap(dev.gl) : null;
    if (st) { for (const x of Object.keys(st.counts)) st.counts[x] = 0; }
    const post = { ...(on ? POST_ON : POST_OFF), ...c.post, gpu: how !== 'cpu', frame: how === 'frame', quant: how === 'frame' && on ? QUANT : null };
    frameState.quantDone = false;
    const t0 = performance.now();
    r.render(ctx, { ...c.opts(i), post }, s);
    const ms = performance.now() - t0;
    const counts = st ? { ...st.counts } : null;
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    // (the palette where the game puts it: the card's frame did it itself (frameState), else over the finished picture)
    if (on && !frameState.quantDone) quantizePass(img.data, cv.width, cv.height, QUANT, {});
    return { data: img.data, w: cv.width, h: cv.height, stats: r.stats, ms, counts, quantOnCard: frameState.quantDone };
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
  async function caseAt(c, s, on, reps) {
    const undo = forced();
    try {
      // (drawn twice first: the card has its meshes, tables and shaders; the camera sways a little each frame as a flown one does)
      for (let i = 0; i < 2; i++) { frame(c, s, 'cpu', on, i); frame(c, s, 'passes', on, i); frame(c, s, 'frame', on, i); }
      const A = frame(c, s, 'cpu', on, 2), P = frame(c, s, 'passes', on, 2), F = frame(c, s, 'frame', on, 2);
      const t = { cpu: [], passes: [], frame: [] };
      for (let i = 0; i < reps; i++) {
        t.cpu.push(frame(c, s, 'cpu', on, 3 + i).ms); t.passes.push(frame(c, s, 'passes', on, 3 + i).ms); t.frame.push(frame(c, s, 'frame', on, 3 + i).ms);
        await tick();
      }
      return {
        shot: c.name, s, on, w: A.w, h: A.h,
        passes: compare(A, P), frame: compare(A, F), frameVsPasses: compare(P, F),
        trips: { passes: trips(P), frame: trips(F) }, quantOnCard: F.quantOnCard,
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
    if (!r.on) v.push(['no readback in a frame that ends on the card', r.trips.frame.readbacks === 0 || r.stats.gpuFrame && r.stats.gpuFrame.tail === false]);
    return v;
  }
  async function run({ scales = [1, 2], reps = 3, only = null, on = [false, true] } = {}) {
    const decision = gpuDecide('gpu', location.search), results = [];
    if (decision.path !== 'gpu') return { decision, results };
    for (const c of cases) {
      if (only && !only.some((o) => c.name.toLowerCase().includes(o.toLowerCase()))) continue;
      for (const s of scales) for (const e of on) { const r = await caseAt(c, s, e, reps); r.verdicts = verdicts(r); results.push(r); }
    }
    return { decision, renderer: gpuDevice() && gpuDevice().probe.renderer, zMode: gpuDevice() && gpuDevice().zMode, results };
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
  window.parityFrame = { tiles, run, quantExact, lost, pair, SHOTS: cases.map((c) => c.name), why: Object.fromEntries(cases.map((c) => [c.name, c.why])), frameOf, takeFrame };
  window.parityFrameReady = true;
}
