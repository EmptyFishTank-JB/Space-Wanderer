// The near world's ball on the graphics card (GPU stage 4b: src/flight/gpu-worlds.js canDraw's meshed ball, render-post.js worlds()), against the processor and against the card as it was before
// (dev/gpu-parity.html's ball section, run by node tools/gpu-parity.mjs ball). Each scene is a frame of the flight renderer from the same scene, camera and time, three ways:
//   cpu     RENDERER on SOFTWARE: the processor draws the ball and the ground
//   before  the one GPU frame (post.frame) with the ground on the card and the ball the processor's (post.ball false: stage 4's frame, a trip back for the ball)
//   after   the one GPU frame with the ball on the card too (post.ball), the ground drawn over it by depth
// compared as the page's canvas holds them (colors; the depths are the card's own), the frames' syncs (what brought the frame back to the processor) and trips counted, and the frames timed on whatever
// card the page has (SwiftShader here: the processor standing in for one).
// A scene: { name, kind, why, t, opts(gpu) -> frame options without post, body (the ground's world), alt (km) }.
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
import { groundShots, lookFrom, findSun } from './gpu-ground-shots.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, advance, standOf } from '../src/flight/world3d.js';
import { skyFor } from '../src/render/sky.js';
import { tap } from './benchmark-gpu.js';
import { stageOf, driftCam } from '../src/flight/menustages.js';

const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };

/** The scenes: the ground shots the ball is behind (a race, the terminator, the handover), and the ones whose ball shows (50 km, 270 km, the seam, a moon's surface). */
export async function ballShots(data) {
  const base = await groundShots(data), by = Object.fromEntries(base.map((s) => [s.name, s])), out = [];
  const sol = getSystem(MW1_SEED, 'real:sol', data.space), sc = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt);
  advance(sc, sol.startMt);
  const sky = skyFor(MW1_SEED, sc.sys, data.space), mars = sc.byId.mars, luna = sc.byId.luna;
  const still = (name, kind, why, body, alt, cam, t = 12.5, models = []) => {
    const s = { name, kind, why, t, body, alt, opts: () => ({ scene: sc, sky, cam, t, orbits: false, models, rocks: [], lamps: [], figures: false }) };
    out.push(s); return s;
  };
  // (the race on Mars, the camera behind the rider: the ball is what the deck's ground and the sky leave)
  if (by.groundRace) out.push({ ...by.groundRace, name: 'ballRace', kind: 'race', why: 'a race at Mars on the built raceway, the camera behind the rider: the ball past the rings drawn first, the ground, the deck and the rivals over it', body: 'mars', alt: 0.003 });
  if (by.groundSunset) out.push({ ...by.groundSunset, name: 'ballTerminator', kind: 'low', why: 'low flight at the terminator on Mars (the star 4 degrees over the horizon, looking toward it from 2 m up): the ball\'s dusk past the rings, the long dark sides', body: 'mars', alt: 0.002 });
  // 50 km up over Mars, the horizon ahead: the rings end short of the limb and the ball is the band between them and the sky
  const mid = findSun(mars, 45, 50000, () => true, 0.2);
  if (mid) still('ball50', 'high', 'Mars 50 km up, the horizon ahead and the star well up: the rings out to their last, the ball from there to the limb with its air', 'mars', 50, lookFrom(mars, mid, 80, -6));
  const high = findSun(mars, 50, 262000, () => true, 0.2); // (262 km over the ground's own height: under 271 km over the sphere with the relief to spare)
  if (high) {
    // 270 km: just under where the ground's own world hands over to the world as a sphere (271 km: 8% of the radius), the horizon high in the view
    still('ball270', 'high', 'Mars 266 km up (under the 271 km where the ground\'s world hands over to the sphere), looking 10 degrees below the horizon: the coarse rings and the ball past them to the limb', 'mars', 266, lookFrom(mars, high, 80, -14));
  }
  // the seam: where the last ring ends and the ball goes on, from 100 km up, looking toward the star so the haze and the light on both are in the view
  const seam = findSun(mars, 20, 100000, () => true, 0.25);
  if (seam) still('ballSeam', 'seam', 'Mars 100 km up looking toward the star (20 degrees up): the last ring against the ball past it, the haze toward the star over both', 'mars', 100, lookFrom(mars, seam, 0, -8));
  // a moon seen from its own surface: Luna, 2 m up, no air, the star low; the ball is its horizon
  const lp = findSun(luna, 12, 2, () => true, 0.1);
  if (lp) still('ballMoon', 'moon', 'Luna from its surface, 2 m up with the star 12 degrees over the horizon: the ground of a world with no air, the ball past the rings, Earth over the limb', 'luna', 0.002, lookFrom(luna, lp, 20, 3));
  // the storm on Mavis 1102 (menu scene 19, the leftovers' lightsStorm): the ship lands on a moon (p4m0) with its giant over it; the frame had a trip back for the moon's ball
  try {
    const S = stageOf(18, data.space), sky0 = skyFor(S.seed, S.scene.sys, data.space), skyM = S.skyOf ? S.skyOf(sky0) : sky0, own = S.camAt, t = 20;
    const camAt = (tt) => (own ? own.call(S, tt) : driftCam(S, tt));
    out.push({ name: 'ballStorm', kind: 'moon', why: 'the storm on Mavis 1102 (menu 19): a moon\'s ground (p4m0) with the giant over it; the frame had a trip back for the moon\'s ball', t, body: 'p4m0', alt: 0.01, opts: () => {
      const cam = camAt(t); if (S.update) S.update(t, cam);
      return { scene: S.scene, sky: skyM, cam, t, wt: (S.mt0 || 0) + t * (S.wtRate ?? 40), craft: null, models: S.models ? S.models(t, cam) : [], lamps: S.lamps ? S.lamps(t, cam) : [], spots: S.spots ? S.spots(t, cam) : [], rocks: S.rocks ? S.rocks(t, cam) : [], beams: S.beams ? S.beams(t, cam) : [], cockpit: null, orbits: false, figures: false, rounds: [], impacts: [], booms: [], frameXf: S.frameXf, frameToWorld: (d) => d };
    } });
  } catch { /* no such scene here */ }
  return out;
}

export async function installBallParity() {
  const data = await loadData();
  const shots = await ballShots(data);
  const canvases = {};
  const canvasAt = (s, key) => canvases[`${key}:${s}`] || (canvases[`${key}:${s}`] = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) }));
  const renderers = {};
  const rendererOf = (k) => renderers[k] || (renderers[k] = new GraphicsRenderer());
  /** Every pass sent to the card whatever its cost (these frames' own routing, not the game's); `real` leaves the costs as the card's own. */
  function forced(real = false) {
    for (const f of [setGpuWorldsForTest, setGpuGiantForTest, setGpuRingsForTest, setGpuOceanForTest]) f(undefined);
    if (real) return () => {};
    const W = gpuWorlds(), G = gpuGiant(), O = gpuOcean(), M = gpuModels(), saved = [W && W.cost, G && G.cost, O && O.cost, M && M.cost, OCEAN_LIMITS.minPx];
    OCEAN_LIMITS.minPx = 0;
    if (W) W.cost = COST.always; if (G) G.cost = COST_GIANT.always; if (O) O.cost = COST_OCEAN.always; if (M) M.cost = MODEL_COST.always;
    return () => { if (W) W.cost = saved[0]; if (G) G.cost = saved[1]; if (O) O.cost = saved[2]; if (M) M.cost = saved[3]; OCEAN_LIMITS.minPx = saved[4]; setGpuWorldsForTest(undefined); };
  }
  /** One frame: how = 'cpu', 'before' (the ball the processor's) or 'after' (the ball on the card). The picture as the page's canvas holds it, the renderer's stats, the GL calls, the time. */
  function frame(c, s, how, i = 0, extra = null) {
    const k = `${c.name}:${how}`, r = rendererOf(k), cv = canvasAt(s, k), ctx = cv.getContext('2d', { willReadFrequently: true });
    const dev = gpuDevice(), tp = how !== 'cpu' && dev ? tap(dev.gl) : null;
    if (tp) for (const x of Object.keys(tp.counts)) tp.counts[x] = 0;
    const post = { ...POST, gpu: how !== 'cpu', frame: how !== 'cpu', ground: how !== 'cpu', ball: how === 'after', ...(extra || {}) };
    const t0 = performance.now();
    r.render(ctx, { ...c.opts(how !== 'cpu'), post }, s);
    const ms = performance.now() - t0, counts = tp ? { ...tp.counts } : null;
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    return { data: img.data, w: cv.width, h: cv.height, stats: { ...r.stats }, ms, counts, r };
  }
  function compare(A, B, mask = null) {
    const n = A.w * A.h;
    let eq = 0, o2 = 0, o8 = 0, o24 = 0, max = 0, sum = 0, first = null, changed = 0, m = 0;
    for (let k = 0; k < n; k++) {
      if (mask && !mask[k]) continue;
      m++;
      const o = k * 4, d = Math.max(Math.abs(A.data[o] - B.data[o]), Math.abs(A.data[o + 1] - B.data[o + 1]), Math.abs(A.data[o + 2] - B.data[o + 2]));
      if (d === 0) eq++; if (d <= 2) o2++; if (d <= 8) o8++; if (d <= 24) o24++; if (d > max) max = d; sum += (Math.abs(A.data[o] - B.data[o]) + Math.abs(A.data[o + 1] - B.data[o + 1]) + Math.abs(A.data[o + 2] - B.data[o + 2])) / 3; if (d > 0) changed++;
      if (d > 8 && !first) first = [k % A.w, (k / A.w) | 0, [...A.data.slice(o, o + 4)], [...B.data.slice(o, o + 4)]];
    }
    const pct = (v) => (m ? (100 * v) / m : 100);
    return { n: m, eqPct: pct(eq), le2: pct(o2), le8: pct(o8), le24: pct(o24), max, mean: m ? sum / m : 0, first, differPct: pct(changed) };
  }
  /**
   * The ball's own pixels: those the ball's sphere is the first thing the ray meets (the ground's rings aside: the same ray against the ball alone, `after`'s frame with the ground left out
   * of it), 0/1 over the picture. The picture of the ball alone is the card's frame with no ground (post.ground false): a pixel is the ball's where it differs from the sky behind it... the
   * processor's depth is not in the page's canvas, so the share is read from the renderer's own raster instead: a pixel whose depth is the ball's.
   */
  function ballPixels(c, s) {
    const r = rendererOf(`${c.name}:cpu`), R = r.R, o = c.opts(false), b = o.scene.byId[c.body];
    const cam = o.cam, rad = b.R - standOf(b) * 1.15, w = R.w, h = R.h, F = R.focal, ox = cam.p[0] - b.c[0], oy = cam.p[1] - b.c[1], oz = cam.p[2] - b.c[2];
    const ocf = ox * cam.f[0] + oy * cam.f[1] + oz * cam.f[2], ocr = ox * cam.r[0] + oy * cam.r[1] + oz * cam.r[2], ocu = ox * cam.u[0] + oy * cam.u[1] + oz * cam.u[2];
    const dist = Math.hypot(ox, oy, oz), c2 = (dist - rad) * (dist + rad), mask = new Uint8Array(w * h);
    let n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / F, dy = -(y + 0.5 - h / 2) / F, a = 1 + dx * dx + dy * dy, bq = ocf + ocr * dx + ocu * dy, disc = bq * bq - a * c2;
      if (disc < 0) continue;
      const t = (-bq - Math.sqrt(disc)) / a;
      if (!(t > 0)) continue;
      const iz = 1 / (t * 1000), z = R.depth[y * w + x];
      if (z > 0 && Math.abs(z - iz) <= 2e-5 * iz) { mask[y * w + x] = 1; n++; }
    }
    return { mask, n, pct: (100 * n) / (w * h) };
  }
  /** The seam: pixels within 3 of the boundary between the ball's pixels and the rest (the ring's last triangles, the sky), 0/1. */
  function seamBand(mask, w, h) {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x, m = mask[k];
      let edge = false;
      for (let dy = -3; dy <= 3 && !edge; dy++) for (let dx = -3; dx <= 3; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && mask[yy * w + xx] !== m) { edge = true; break; }
      }
      out[k] = edge ? 1 : 0;
    }
    return out;
  }
  const trips = (f) => { const g = f.stats.gpuFrame; return g ? { syncs: g.syncs, readbacks: g.readbacks, uploads: g.uploads, passes: g.passes, tail: g.tail, readPixels: f.counts ? f.counts.readPixels : null, draws: f.counts ? f.counts.draws : null } : null; };
  async function shotAt(c, s, reps) {
    const undo = forced();
    try {
      for (let i = 0; i < 2; i++) { frame(c, s, 'cpu', i); frame(c, s, 'before', i); frame(c, s, 'after', i); }
      const A = frame(c, s, 'cpu', 2), B = frame(c, s, 'before', 2), F = frame(c, s, 'after', 2);
      const bp = ballPixels(c, s), band = seamBand(bp.mask, A.w, A.h);
      const t = { cpu: [], before: [], after: [] }, ball = { cpu: [], before: [], after: [] }, worlds = { before: [], after: [] };
      const bid = c.body;
      for (let i = 0; i < reps; i++) {
        const a = frame(c, s, 'cpu', 3 + i), b = frame(c, s, 'before', 3 + i), f = frame(c, s, 'after', 3 + i);
        t.cpu.push(a.ms); t.before.push(b.ms); t.after.push(f.ms);
        ball.cpu.push(a.stats[bid]); ball.before.push(b.stats[bid]); ball.after.push(f.stats[bid]);
        worlds.before.push(b.stats.worlds); worlds.after.push(f.stats.worlds);
        await tick();
      }
      const run = F.stats.gpuRun;
      return {
        shot: c.name, kind: c.kind, s, w: A.w, h: A.h, ballPct: bp.pct,
        vsBefore: compare(B, F), vsCpu: compare(A, F), beforeVsCpu: compare(A, B),
        ballVsCpu: bp.n ? compare(A, F, bp.mask) : null, seamVsCpu: compare(A, F, band), seamBeforeVsCpu: compare(A, B, band), seamN: band.reduce((x, y) => x + y, 0),
        trips: { before: trips(B), after: trips(F) }, run: run ? { ball: run.ball, ok: run.ok, sent: run.sent, px: run.px, n: run.n } : null,
        ms: { cpu: median(t.cpu), before: median(t.before), after: median(t.after) },
        ballMs: { cpu: median(ball.cpu), before: median(ball.before), after: median(ball.after) }, worldsMs: { before: median(worlds.before), after: median(worlds.after) },
        ground: F.stats.gpuGround ? { ok: F.stats.gpuGround.ok, tris: F.stats.gpuGround.tris } : null,
      };
    } finally { undo(); }
  }
  /** What a result must meet: the ball went to the card, no sync for it, the picture the same as the card's before it (and the processor's). */
  function verdicts(r) {
    const a = r.trips.after, b = r.trips.before, v = [];
    v.push([`the ball went through on the card (run ${r.run && r.run.ball ? 'with the ball' : 'WITHOUT it'}, ok ${r.run && r.run.ok})`, !!(r.run && r.run.ball && r.run.ok)]);
    v.push([`no sync for the world (before: ${JSON.stringify(b.syncs)}; now: ${JSON.stringify(a.syncs)})`, !(a.syncs || []).some((q) => /world/.test(q))]);
    v.push([`no readback in the frame (${a.readbacks}; before ${b.readbacks})`, a.readbacks <= b.readbacks && a.readbacks === 0]);
    v.push([`the frame's end is the card's (tail ${a.tail})`, !!a.tail]);
    v.push([`within 8 levels of the processor's picture at 98% (${r.vsCpu.le8.toFixed(2)}%; the card before: ${r.beforeVsCpu.le8.toFixed(2)}%)`, r.vsCpu.le8 >= 98]);
    v.push([`no worse than 0.5% under the card's frame with the processor's ball (${r.beforeVsCpu.le8.toFixed(2)}% -> ${r.vsCpu.le8.toFixed(2)}% within 8)`, r.vsCpu.le8 >= r.beforeVsCpu.le8 - 0.5]);
    if (r.ballVsCpu && r.ballPct > 0.5) v.push([`the ball's own pixels (${r.ballPct.toFixed(1)}% of the picture) within 8 levels at 97% (${r.ballVsCpu.le8.toFixed(2)}%), mean error ${r.ballVsCpu.mean.toFixed(2)}`, r.ballVsCpu.le8 >= 97 && r.ballVsCpu.mean <= 1.5]);
    if (r.seamN > 20) v.push([`the seam (${r.seamN} pixels within 3 of the ball's edge): within 8 levels at 96% (${r.seamVsCpu.le8.toFixed(2)}%; before ${r.seamBeforeVsCpu.le8.toFixed(2)}%)`, r.seamVsCpu.le8 >= 96]);
    return v;
  }
  async function run({ scales = [1, 2], reps = 3, only = null } = {}) {
    const decision = gpuDecide('gpu', location.search), results = [];
    if (decision.path !== 'gpu') return { decision, results };
    for (const c of shots) {
      if (only && !only.includes(c.name)) continue;
      for (const s of scales) { const r = await shotAt(c, s, reps); r.verdicts = verdicts(r); results.push(r); }
    }
    return { decision, renderer: gpuDevice() && gpuDevice().probe.renderer, results };
  }
  /** The scenes as the game would route them on this card (the worlds' own cost, not forced): is the ball sent, and the syncs. */
  function routed(name, s = 1) {
    const c = shots.find((x) => x.name === name), undo = forced(true);
    try {
      for (let i = 0; i < 2; i++) { frame(c, s, 'before', i); frame(c, s, 'after', i); }
      const B = frame(c, s, 'before', 2), F = frame(c, s, 'after', 2), run = F.stats.gpuRun;
      return { sent: run ? run.sent : null, ball: run ? run.ball : null, ok: run ? run.ok : null, syncs: { before: B.stats.gpuFrame && B.stats.gpuFrame.syncs, after: F.stats.gpuFrame && F.stats.gpuFrame.syncs } };
    } finally { undo(); }
  }
  /** The same scene at two render scales: what the card was handed (nothing in it is the picture's size). */
  function planAt(name) {
    const c = shots.find((x) => x.name === name), undo = forced(), out = {};
    try {
      for (const s of [1, 2]) { frame(c, s, 'after', 0); const F = frame(c, s, 'after', 1), run = F.stats.gpuRun; out[s] = { w: F.w, h: F.h, run: run ? { ball: run.ball, ok: run.ok, n: run.n } : null, focal: F.r.R.focal }; }
      return out;
    } finally { undo(); }
  }
  /** The card lost under a frame that has the ball on it: the frame is the processor's, the same bytes as SOFTWARE's; restored, the card again. */
  async function lost() {
    const c = shots.find((x) => x.name === 'ball50') || shots[0], undo = forced();
    try {
      for (let i = 0; i < 2; i++) frame(c, 1, 'after', i);
      const before = frame(c, 1, 'after', 2), cpu = frame(c, 1, 'cpu', 2), dev = gpuDevice(), ext = dev.gl.getExtension('WEBGL_lose_context');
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
      return { onCard: !!(before.stats.gpuRun && before.stats.gpuRun.ball && before.stats.gpuRun.ok), whileLost: { eqPct: same.eqPct }, restored: { le8: b.le8, ball: back.stats.gpuRun && back.stats.gpuRun.ball && back.stats.gpuRun.ok } };
    } finally { undo(); }
  }
  /** A card that fails the pass (an error): the processor draws the same frame, ball and ground, the same bytes as the processor's own with the card's other passes. */
  function failing(name = 'ball50') {
    const c = shots.find((x) => x.name === name), undo = forced();
    try {
      for (let i = 0; i < 2; i++) frame(c, 1, 'after', i);
      const W = gpuWorlds(), real = W.drawRun;
      W.drawRun = () => false;
      try { frame(c, 1, 'after', 2); } finally { W.drawRun = real; }
      const f = frame(c, 1, 'after', 3), run = frame(c, 1, 'after', 3);
      let bad;
      W.drawRun = () => false;
      try { bad = frame(c, 1, 'after', 3); } finally { W.drawRun = real; }
      const before = frame(c, 1, 'before', 3);
      return { failedRun: bad.stats.gpuRun, vsBefore: compare(before, bad), syncs: bad.stats.gpuFrame && bad.stats.gpuFrame.syncs, ok: run.stats.gpuRun && run.stats.gpuRun.ok, f: !!f };
    } finally { undo(); }
  }
  /** A shot's pictures (the processor's, the card's) for the screenshots: the id of a canvas k times up. */
  function picture(name, s, which, k = 1) {
    gpuDecide('gpu', location.search);
    const c = shots.find((x) => x.name === name), undo = forced();
    try {
      const how = which === 'cpu' ? 'cpu' : which === 'before' ? 'before' : 'after';
      for (let i = 0; i < 2; i++) frame(c, s, how, i);
      const P = frame(c, s, how, 2);
      const cv = document.createElement('canvas'); cv.width = P.w; cv.height = P.h;
      cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(P.data), P.w, P.h), 0, 0);
      cv.id = `ball-${name}-${which}-${s}-${k}`; cv.style.width = `${(P.w * k) / s}px`; cv.style.height = `${(P.h * k) / s}px`; cv.style.imageRendering = 'pixelated';
      let host = document.getElementById('ballshots'); if (!host) { host = document.createElement('div'); host.id = 'ballshots'; document.body.append(host); }
      host.append(cv);
      return cv.id;
    } finally { undo(); }
  }
  function showAlone(id) {
    for (const c of document.querySelectorAll('#ballshots > canvas')) c.style.display = c.id === id ? 'block' : 'none';
    const c = document.getElementById(id);
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: '9999' });
    return { w: parseFloat(c.style.width), h: parseFloat(c.style.height) };
  }
  /** For debugging: one frame's renderer stats of a scene on the card. */
  function dbg(name, s = 1) {
    gpuDecide('gpu', location.search);
    const c = shots.find((x) => x.name === name), undo = forced();
    try {
      for (let i = 0; i < 2; i++) frame(c, s, 'after', i);
      const r0 = rendererOf(`${c.name}:after`), log = [], ws = r0.worldsSpan.bind(r0);
      r0.worldsSpan = (G, steps, a, b, ...rest) => { log.push({ a, b, n: steps.length, steps: steps.map((x) => [x.b.id, !!x.cpu, !!x.S, !!x.ball]), G: !!G }); return ws(G, steps, a, b, ...rest); };
      const F = frame(c, s, 'after', 2), st = F.stats;
      delete r0.worldsSpan;
      return { log, run: st.gpuRun, worlds: st.gpuWorlds, gpuFrame: st.gpuFrame, ground: st.gpuGround, wc: !!gpuWorlds(), cost: gpuWorlds() && gpuWorlds().cost };
    } finally { undo(); }
  }
  window.parityBall = { dbg, run, routed, planAt, lost, failing, picture, showAlone, SHOTS: shots.map((x) => x.name), why: Object.fromEntries(shots.map((x) => [x.name, x.why])) };
  window.parityBallReady = true;
}
