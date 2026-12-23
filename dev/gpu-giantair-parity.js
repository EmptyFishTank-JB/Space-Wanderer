// GPU stage 5d: a gas giant's air and its lightning on the card (dev/gpu-parity.html's giantair section, run by node tools/gpu-parity.mjs giantair). Each scene is Mavis 1102's air,
// drawn by the flight renderer from the same scene, camera and time three ways: the processor's frame (RENDERER on SOFTWARE), the one GPU frame with the air kept on the processor
// (post.air false: how stage 5c did it, the frame brought back for the air, the tail and the bolts), and the one GPU frame with the air on the card (nothing read back). The card's air is
// a new march of the same volume (haze.js on the card: the same layers, the same noise, the same light) with its steps' own jitter and the pixel's own rays, so it is judged against the
// processor's on the picture's means and on how much of it is within a few levels, and on its own: the air present, depth-correct (a ship in the cloud fogged by the cloud before it),
// the frame's syncs and readbacks counted. The lightning is checked by ablation (the same frame without the bolt).
// GPU stage 5f (the hulls lit by the air pixel by pixel): the same frame a fourth way, 'pre' (the air on the card, the models' light the one sample at each hull's middle: post.airLight false, stage 5e's frame), and for the
// scenes with a hull (hull: true) what the per-pixel light does on its own: where the hull is (the pixels that change when it is left out), how much its light varies across it (the processor's one sample is flat to a face; here
// the top, the sides under a lump, the nearer side of a flash), and what the flash does to it (the same frame without the bolt).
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
  /** A bolt in the storm round you, grown whole and struck now: injected as render.js spawnBolt makes one, then its leader's growth taken in one go. near: { dist (km), x (its middle, the share of the picture's width) } puts it where the scene wants it. */
  function strike(r, t, kind = 'down', near = null) {
    r.bolts = []; r.thunder = [];
    for (let tick = 3000; tick < 3200; tick++) {
      r.bolts = [];
      r.spawnBolt(tick, giant.seed, t);
      const q = r.bolts[0];
      if (q && q.st && ((kind === 'down' && q.st.w === 32) || (kind === 'crawl' && q.st.w === 56))) {
        boltGrow(q.st, 5000); q.st.done = true; q.doneAt = t - 0.03;
        if (near) { q.snd.distKm = near.dist; q.rx = near.x * W0 * scaleNow - (q.cw * q.st.w) / 2; }
        return;
      }
    }
    throw new Error('no bolt of that kind');
  }
  let scaleNow = 1; // (the picture's scale in this frame, for a bolt placed by the share of its width)
  const hullAt = (alt, ahead, side, mu = 0.6) => (t) => {
    const c = camAt(mu, alt, 0.0), at = (d, sd) => v3.add(v3.add(c.p, v3.mul(c.f, d / 1000)), v3.mul(c.r, sd / 1000));
    return base(t, c, [{ mesh: 'courser', p: at(ahead, side), f: c.f, r: c.r, u: c.u, fit: {} }]);
  };
  const shots = [
    { name: 'airDescent', why: 'descending into Mavis 1102\'s air: 300 km up, the decks ahead and below, 20 degrees down, the star 0.6 high', t: 40, opts: (t) => base(t, camAt(0.6, 300, 0.35), []), post: {} },
    { name: 'airHigh', why: 'high in the air (520 km), over the haze\'s top: the painted sphere crossfading with the air under it', t: 40, opts: (t) => base(t, camAt(0.6, 520, 0.5), []), post: {} },
    { name: 'airDeep', why: 'deep in the cloud with a ship nearby: the aerostat Sagan Spire\'s pads, a hauler on its approach, the creatures, all fogged by the cloud before them (menu scene 5)', t: 6, opts: (t) => { const cam = S.camAt(t); return base(t, cam, S.models(t, cam)); }, post: {}, ship: true, hull: true },
    { name: 'airFlash', why: 'a lightning flash in the storm: a bolt struck in the cloud, its flash lighting the cloud from inside', t: 6, opts: (t) => { const cam = S.camAt(t); return base(t, cam, S.models(t, cam)); }, post: {}, bolt: 'down', hull: true, le24: 85 }, // (85: the hulls are lit by the bolt's own distance now, brighter than the processor's flash at the eye wherever the air round a hull is thin)
    { name: 'airCrawl', why: 'a crawler bolt webbing across the cloud, seen through it', t: 6, opts: (t) => base(t, camAt(0.5, 22, 0.05), []), post: {}, bolt: 'crawl' },
    { name: 'airInside', why: 'at the main deck\'s ragged top (1.5 km up): the cloud all round, the light from above through it', t: 40, opts: (t) => base(t, camAt(0.6, 1.5, 0.05), []), post: {} },
    { name: 'airShip', why: 'a hull in the cloud: a courser 60 and 400 m ahead of the eye in the deck\'s top (2 km up), the nearer one barely fogged, the farther one in the cloud before it', t: 40, opts: (t) => {
      const c = camAt(0.6, 2, 0.0), at = (d, side) => v3.add(v3.add(c.p, v3.mul(c.f, d / 1000)), v3.mul(c.r, side / 1000));
      return base(t, c, [{ mesh: 'courser', p: at(60, -12), f: c.f, r: c.r, u: c.u, fit: {} }, { mesh: 'courser', p: at(400, 30), f: c.f, r: c.r, u: c.u, fit: {} }]);
    }, post: {}, ship: true },
    { name: 'airHull', why: 'a hull half in a cloud band: a courser 45 m ahead of the eye at the main deck\'s ragged top (2 km up), lit pixel by pixel by the air round it (the sun through the cloud over each part, the cloud\'s glow)', t: 40, opts: hullAt(2, 45, -6), post: {}, ship: true, hull: true, varies: true },
    { name: 'airHullFlash', why: 'the same hull with a bolt struck 250 m off in the cloud beside it: the flash lights the side toward it, falling off with distance from the bolt', t: 40, opts: hullAt(2, 45, -6), post: {}, ship: true, hull: true, bolt: 'down', near: { dist: 0.25, x: 0.2 } },
    { name: 'airHullDeep', why: 'a hull deep in the deck (the camera 0.3 km up, the hull 45 m ahead): lit by the glow of the cloud round it, shadowed under what is over it', t: 40, opts: hullAt(0.3, 45, -6), post: {}, ship: true, hull: true },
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
    const post = { ...POST, ...c.post, gpu: how !== 'cpu', frame: how !== 'cpu', leftovers: how === 'after' || how === 'pre', air: how === 'after' || how === 'pre', airLight: how === 'after', giantAir2: false }; // (giantAir2 off: parity is against the ported march; stages 2 to 5 are card-only and are pictured by tools/giant-stages-shots.mjs)
    const t = c.t + i / 30;
    scaleNow = s;
    if (c.bolt && !noBolt) strike(r, t, c.bolt, c.near); else r.bolts = [];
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
      for (let i = 0; i < 2; i++) frame(c, s, 'pre', i);
      const A = frame(c, s, 'cpu', 2), B = frame(c, s, 'before', 2), F = frame(c, s, 'after', 2), Pr = frame(c, s, 'pre', 2);
      const hull = c.hull ? hullStats(c, s, F, Pr) : null;
      const noBolt = c.bolt ? compare(frame(c, s, 'after', 2, true), F) : null;
      const t = { cpu: [], before: [], pre: [], after: [], preModels: [], afterModels: [] };
      for (let i = 0; i < reps; i++) {
        t.cpu.push(frame(c, s, 'cpu', 3 + i).ms); t.before.push(frame(c, s, 'before', 3 + i).ms);
        const p = frame(c, s, 'pre', 3 + i), f = frame(c, s, 'after', 3 + i);
        t.pre.push(p.ms); t.after.push(f.ms); t.preModels.push(p.stats.gpuModels); t.afterModels.push(f.stats.gpuModels);
        await tick();
      }
      return { shot: c.name, s, w: A.w, h: A.h, vsCpu: compare(A, F), beforeVsCpu: compare(A, B), vsBefore: compare(B, F), vsPre: compare(Pr, F), preVsCpu: compare(A, Pr), hull, noBolt, trips: { before: trips(B), after: trips(F), pre: trips(Pr) }, ms: { cpu: median(t.cpu), before: median(t.before), pre: median(t.pre), after: median(t.after), preModels: median(t.preModels), afterModels: median(t.afterModels) } };
    } finally { undo(); }
  }
  /**
   * What the per-pixel light does on its own, for a scene with a hull: where the hull is (the pixels that change when it is left out of the frame), its luma ratio against stage 5e's one-sample frame
   * (top third and bottom third of the hull's box, and how far the ratio spreads across the hull's pixels), and what the bolt does to it (the same frame without the bolt: more light, more on the side toward it).
   */
  function hullStats(c, s, A, P) {
    const none = { ...c, opts: (t) => ({ ...c.opts(t), models: [] }) }, N = frame(none, s, 'after', 2), n = A.w * A.h;
    const lum = (d, k) => 0.3 * d[k * 4] + 0.5 * d[k * 4 + 1] + 0.2 * d[k * 4 + 2];
    let x0 = A.w, x1 = -1, y0 = A.h, y1 = -1, cnt = 0;
    const mask = new Uint8Array(n);
    for (let k = 0; k < n; k++) { if (Math.abs(lum(A.data, k) - lum(N.data, k)) > 10) { mask[k] = 1; cnt++; const x = k % A.w, y = (k / A.w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (cnt < 20) return { px: cnt };
    const rs = [], third = (y1 - y0 + 1) / 3, top = [], bot = [], left = [], right = [], mid = (x0 + x1) / 2;
    for (let k = 0; k < n; k++) {
      if (!mask[k]) continue;
      const la = lum(A.data, k), lp = lum(P.data, k);
      if (lp < 4) continue;
      const r = la / lp, x = k % A.w, y = (k / A.w) | 0;
      rs.push(r); if (y < y0 + third) top.push(r); else if (y >= y1 + 1 - third) bot.push(r);
      if (x < mid) left.push(r); else right.push(r);
    }
    const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null), sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((p, q) => p + (q - m) ** 2, 0) / a.length); }, pc = (a, q) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * q)];
    const out = { px: cnt, box: [x0, y0, x1, y1], ratioMean: mean(rs), ratioSd: sd(rs), ratioP10: pc(rs, 0.1), ratioP90: pc(rs, 0.9), top: mean(top), bottom: mean(bot), left: mean(left), right: mean(right) };
    if (c.bolt) {
      // (the bolt's own light on the hull: with it against without, the card's per-pixel light against the one-sample frame's; the difference of the two is what the per-pixel light adds)
      const F0 = frame(c, s, 'after', 2, true), P0 = frame(c, s, 'pre', 2, true), gain = [], extra = [], el = [], er = [];
      for (let k = 0; k < n; k++) {
        if (!mask[k]) continue;
        const gA = lum(A.data, k) - lum(F0.data, k), gP = lum(P.data, k) - lum(P0.data, k);
        gain.push(gA); extra.push(gA - gP); if ((k % A.w) < mid) el.push(gA - gP); else er.push(gA - gP);
      }
      out.flash = { mean: mean(gain), extra: mean(extra), extraLeft: mean(el), extraRight: mean(er), max: Math.max(...gain), changedPx: gain.filter((g) => Math.abs(g) > 1).length };
    }
    return out;
  }
  /**
   * The flash's falloff on the hull: the same hull with a bolt struck at 0.25 to 12 km (its own place on the picture, near the hull's side), the light it adds to the hull's pixels with the per-pixel light and with the one sample
   * (the processor's number: the flash at the eye, whatever the bolt's distance). The per-pixel one must fall with the distance; the one sample does not.
   */
  async function falloff(s = 1) {
    const undo = forced();
    try {
      const c0 = shots.find((x) => x.name === 'airHullFlash'), none = { ...c0, opts: (t) => ({ ...c0.opts(t), models: [] }), bolt: null };
      for (let i = 0; i < 2; i++) { frame(c0, s, 'after', i); frame(c0, s, 'pre', i); }
      const Hs = frame({ ...c0, bolt: null }, s, 'after', 2), Ns = frame(none, s, 'after', 2), n = Hs.w * Hs.h, lum = (d, k) => 0.3 * d[k * 4] + 0.5 * d[k * 4 + 1] + 0.2 * d[k * 4 + 2];
      const mask = []; for (let k = 0; k < n; k++) if (Math.abs(lum(Hs.data, k) - lum(Ns.data, k)) > 10) mask.push(k);
      const base = { after: Hs, pre: frame({ ...c0, bolt: null }, s, 'pre', 2) };
      const rows = [];
      for (const dist of [0.25, 2, 4, 8, 12]) {
        const c = { ...c0, near: { dist, x: 0.2 } }, row = { dist };
        for (const how of ['pre', 'after']) { const F = frame(c, s, how, 2); let g = 0; for (const k of mask) g += lum(F.data, k) - lum(base[how].data, k); row[how] = g / mask.length; }
        rows.push(row);
      }
      return { px: mask.length, rows };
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
    v.push([`within 24 levels of the processor's at ${r.le24min}% of the picture (${r.vsCpu.le24.toFixed(1)}%)`, r.vsCpu.le24 >= r.le24min]);
    if (r.hull) {
      const h = r.hull;
      v.push([`the hull is there (${h.px} pixels)`, h.px >= 20]);
      if (h.px >= 20) {
        if (r.varies) v.push([`its light varies across it: the ratio to the one-sample frame spreads (sd ${h.ratioSd.toFixed(3)}, p10 ${h.ratioP10.toFixed(2)}, p90 ${h.ratioP90.toFixed(2)})`, h.ratioSd > 0.01]);
        v.push([`nothing read back by the per-pixel light (syncs ${a.syncs.length}, readbacks ${a.readbacks})`, a.syncs.length === 0 && a.readbacks === 0]);
        if (h.flash) v.push([`the flash lights the hull (mean +${h.flash.mean.toFixed(1)} levels in all, ${h.flash.changedPx} pixels; the per-pixel light adds ${h.flash.extra.toFixed(1)}, the half toward the bolt ${h.flash.extraLeft.toFixed(1)} against ${h.flash.extraRight.toFixed(1)})`, h.flash.mean > 0.5 && h.flash.changedPx > 20]);
      }
    }
    if (r.noBolt) v.push([`the bolt is there: it changes ${r.noBolt.differPct.toFixed(2)}% of the picture, up to ${r.noBolt.max} levels`, r.noBolt.differPct > 0.05 && r.noBolt.max > 20]);
    return v;
  }
  async function run({ scales = [1, 2], reps = 2, only = null } = {}) {
    const decision = gpuDecide('gpu', location.search), results = [];
    if (decision.path !== 'gpu') return { decision, results };
    for (const c of shots) {
      if (only && !only.includes(c.name)) continue;
      for (const s of (c.scales || scales)) { const r = await shotAt(c, s, reps); r.varies = !!c.varies; r.le24min = c.le24 || 90; r.verdicts = verdicts(r); results.push(r); }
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
      const how = which === 'cpu' ? 'cpu' : which === 'pre' ? 'pre' : 'after';
      for (let i = 0; i < 2; i++) frame(c, s, how, i);
      const P = frame(c, s, how, 2);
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
  window.parityGiantAir = { run, lost, falloff, picture, showAlone, SHOTS: shots.map((x) => x.name), frameRaw: (name, s, how) => { const c = shots.find((x) => x.name === name), undo = forced(); try { for (let i = 0; i < 2; i++) frame(c, s, how, i); const P = frame(c, s, how, 2); return { stats: { ...P.stats }, trips: trips(P), gf: P.stats.gpuFrame, ms: P.ms }; } finally { undo(); } } };
  window.parityGiantAirReady = true;
}
