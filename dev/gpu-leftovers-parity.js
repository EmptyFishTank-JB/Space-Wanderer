// GPU stage 5c: the flight frame's leftovers on the card (dev/gpu-parity.html's leftovers section, run by node tools/gpu-parity.mjs leftovers). Each scene is drawn by the
// flight renderer from the same scene, camera and time three ways: the processor's frame (RENDERER on SOFTWARE), the one GPU frame with the leftovers kept on the processor
// (post.leftovers false: how stage 5b did it, the frame brought back once for each), and the one GPU frame with them on the card (nothing read back). The card's frame is judged
// against the stage-5b frame first (everything else in the two is the same card work, so the difference is the new pass alone) and against the processor's as well, at render
// scales 1 and 2 (3 for the scene that needs it); the frame's syncs and readbacks counted each way.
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
import { modelShots } from './gpu-models-shots.js';
import { tap } from './benchmark-gpu.js';
import { HAZE } from '../src/render/scatter.js';

const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };
const hash = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const ahead = (cam, r, u, f) => v3.add(cam.p, v3.mul(v3.add(v3.add(v3.mul(cam.r, r), v3.mul(cam.u, u)), v3.mul(cam.f, f)), 0.001)); // (m: right, up, ahead, as world km)

export async function installLeftoversParity() {
  const data = await loadData();
  const models = await modelShots(data);
  const named = (n) => models.find((m) => m.name === n);
  /** A menu scene's frame options at its clock (as MenuBackdrop.render builds them). */
  function menu(n, name, why, t, extra = null) {
    const S = stageOf(n - 1, data.space), sky0 = skyFor(S.seed, S.scene.sys, data.space), sky = S.skyOf ? S.skyOf(sky0) : sky0, own = S.camAt;
    S.camAt = (tt) => (own ? own.call(S, tt) : driftCam(S, tt));
    const opts = (tt) => {
      const cam = S.camAt(tt);
      if (S.update) S.update(tt, cam);
      const o = { scene: S.scene, sky, cam, t: tt, wt: (S.mt0 || 0) + tt * (S.wtRate ?? 40), craft: null, models: S.models ? S.models(tt, cam) : [], lamps: S.lamps ? S.lamps(tt, cam) : [], spots: S.spots ? S.spots(tt, cam) : [], rocks: S.rocks ? S.rocks(tt, cam) : [], beams: S.beams ? S.beams(tt, cam) : [], cockpit: null, orbits: false, figures: false, rounds: S.rounds ? S.rounds(tt, cam) : [], impacts: S.impacts ? S.impacts(tt, cam) : [], booms: S.booms ? S.booms(tt, cam) : [], frameXf: S.frameXf, frameToWorld: (d) => d };
      return extra ? extra(o) : o;
    };
    return { name, why, t, opts, post: S.post || {} };
  }
  const st = named('stationApproach'), rock = named('rockField');
  const lamp = (o, k) => ({ p: ahead(o.cam, 3 * k, -1, 5), d: v3.norm(v3.add(o.cam.f, v3.mul(o.cam.r, 0.12 * k))), range: 900 + 300 * k, k: 1.1, inner: 0.15, outer: 0.45 });
  const fauna = (o, sp, r, u, f, frame = 0, extra = {}) => { const dir = v3.norm(v3.add(o.cam.r, v3.mul(o.cam.f, 0.6))); return { id: `${sp}:${r}:${f}`, mesh: 'fauna', sp, p: ahead(o.cam, r, u, f), ...ortho(dir, o.cam.u), frame, amb: 0.5, ...extra }; };
  const shots = [
    { name: 'beltBelt', leftover: 'belt', why: 'the asteroid belt outpost (menu 10): a belt\'s dust glowing toward the sun', ...menu(10, 'beltBelt', '', 6) },
    { name: 'beltRocks', leftover: 'belt', show: true, why: 'a thick rock field (1,600 rocks, a hazardous site\'s) with the eye turned to the sun: the dust glowing round it', t: rock.t, post: rock.post || {}, opts: (t) => {
      const o = rock.opts(t), star = o.scene.star, Ld = v3.norm(v3.sub(star.c, o.cam.p)), cam = { p: o.cam.p, ...ortho(Ld, [0, 0, 1]) }, rocks = [];
      for (let i = 0; i < 1600; i++) {
        const d = 25 + 900 * hash(i) ** 2, a = hash(i + 100) * 6.283, e = (hash(i + 200) - 0.5) * 1.6, r = 0.0006 + 0.012 * hash(i + 300) ** 3;
        rocks.push({ p: ahead(cam, d * Math.cos(e) * Math.sin(a) * 0.7, d * Math.sin(e), d * Math.cos(e) * Math.cos(a) * 0.6 + d * 0.5), r, seed: 1000 + i * 37, spin: (hash(i + 400) - 0.5) * 0.4, tint: [150 + 40 * hash(i + 500), 138 + 20 * hash(i + 600), 124] });
      }
      return { ...o, cam, rocks, models: [] };
    } },
    { name: 'lightsStation', leftover: 'lights', show: true, why: 'a station approach with two craft lights on the hull and the dark side', t: st.t, opts: (t) => { const o = st.opts(t); return { ...o, spots: [lamp(o, 1), lamp(o, -1)] }; }, post: st.post || {} },
    { name: 'lightsStorm', leftover: 'lights', why: 'the storm on Mavis 1102 (menu 19): the ship\'s landing lights and the strike\'s flash on the ground', ...menu(19, 'lightsStorm', '', 20) },
    { name: 'jetsPulsar', leftover: 'jets', why: 'a neutron star seen from 3.5 million km: its two jets sweeping, its glow, its hard point (Sol\'s sun made one, a copy of the scene)', t: 1.3, post: rock.post || {}, opts: (t) => {
      const o = rock.opts(t), sc = o.scene, star = sc.star, star2 = { ...star, axis: [0, 0, 1], b: { ...star.b, cls: 'N', variant: 'PSR', spinS: 0.08 } };
      const scene = { ...sc, star: star2, bodies: sc.bodies.map((b) => (b === star ? star2 : b)), byId: Object.fromEntries(Object.entries(sc.byId).map(([k, b]) => [k, b === star ? star2 : b])) };
      const p = v3.add(star.c, [2.5e6, -2.5e6, 0.6e6]), cam = { p, ...ortho(v3.sub(star.c, p), [0, 0, 1]) };
      return { ...o, scene, cam, models: [], rocks: [] };
    } },
    { name: 'creatures', leftover: 'creatures', show: true, why: 'creatures and specks over Earth: vesper rays near (shapes) and far (dots), a knockbell\'s glow, three glints', t: st.t, opts: (t) => {
      const o = st.opts(t);
      return { ...o, models: [...o.models, fauna(o, 'vesper', -3, 1, 40), fauna(o, 'vesper', 20, 4, 300, 2), fauna(o, 'vesper', 200, 40, 1800), fauna(o, 'knockbell', -90, 20, 900), fauna(o, 'knockbell', 400, 60, 4200), fauna(o, 'glintAdult', -1500, 300, 7000),
        ...[0, 1, 2].map((i) => ({ mesh: 'speck', p: ahead(o.cam, -5 + 6 * i, 1 + i, 60 + 30 * i), glint: i === 1 ? 0.9 : 0.1 }))] };
    }, post: st.post || {} },
    { name: 'creaturesFaded', leftover: 'faded', show: true, scales: [3], why: 'a creature partly out of the haze, at a render scale where its shape is four pixels across (3x): drawn whole, laid over by its share', t: st.t, opts: (t) => { const o = st.opts(t); return { ...o, models: [...o.models, fauna(o, 'glintAdult', 0, 600, 9000), fauna(o, 'glintAdult', -3000, -400, 8200, 1)] }; }, post: st.post || {} },
    { name: 'gravityDrive', leftover: 'streaks', why: 'a dogfight with six ships in gravitational cruise (the card took four)', t: named('dogfight').t, opts: (t) => {
      const o = named('dogfight').opts(t), c = o.cam, V = (a, k) => a.map((x) => x * k), add = (a, b) => a.map((x, i) => x + b[i]), mk = (d, side, up) => ({ p: add(c.p, add(add(V(c.f, d), V(c.r, side)), V(c.u, up))), dir: c.f, speed: 3e6 });
      return { ...o, scShips: [mk(3000, 500, 200), mk(9000, -1500, 600), mk(60, 0.01, 0.005), mk(5000, 900, -300), mk(7000, -2500, 100), mk(12000, 0, 900)] };
    }, post: named('dogfight').post || {} },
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
  /** One frame: how = 'cpu' (the processor), 'before' (the one GPU frame, leftovers on the processor) or 'after' (leftovers on the card). The picture as the page's canvas holds it, the stats, the GL calls, the time. */
  function frame(c, s, how, i = 0, ablate = false) {
    const k = `${c.name}:${how}`, r = rendererOf(k), cv = canvasAt(s, k), ctx = cv.getContext('2d', { willReadFrequently: true });
    const dev = gpuDevice(), tp = how !== 'cpu' && dev ? tap(dev.gl) : null;
    if (tp) for (const x of Object.keys(tp.counts)) tp.counts[x] = 0;
    const post = { ...POST, ...c.post, gpu: how !== 'cpu', frame: how !== 'cpu', leftovers: how === 'after' };
    const t0 = performance.now();
    const K = HAZE.BELT_K;
    if (ablate && c.leftover === 'belt') HAZE.BELT_K = 0;
    try {
      let o = { ...c.opts(c.t + i / 30), post };
      if (ablate && c.leftover === 'lights') o = { ...o, spots: [] };
      if (ablate && (c.leftover === 'creatures' || c.leftover === 'faded')) o = { ...o, models: o.models.filter((m) => m.mesh !== 'fauna' && m.mesh !== 'speck') };
      r.render(ctx, o, s);
    } finally { HAZE.BELT_K = K; }
    const ms = performance.now() - t0, counts = tp ? { ...tp.counts } : null;
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    return { data: img.data, w: cv.width, h: cv.height, stats: { ...r.stats }, ms, counts };
  }
  function compare(A, B) {
    const n = A.w * A.h;
    let eq = 0, o2 = 0, o8 = 0, max = 0, sum = 0, first = null, changed = 0;
    for (let k = 0; k < n; k++) {
      const o = k * 4, d = Math.max(Math.abs(A.data[o] - B.data[o]), Math.abs(A.data[o + 1] - B.data[o + 1]), Math.abs(A.data[o + 2] - B.data[o + 2]));
      if (d === 0) eq++; if (d <= 2) o2++; if (d <= 8) o8++; if (d > max) max = d; sum += d; if (d > 0) changed++;
      if (d > 8 && !first) first = [k % A.w, (k / A.w) | 0, [...A.data.slice(o, o + 4)], [...B.data.slice(o, o + 4)]];
    }
    const pct = (v) => (100 * v) / n;
    return { eqPct: pct(eq), le2: pct(o2), le8: pct(o8), max, mae: sum / n, first, differPct: pct(changed) };
  }
  const trips = (r) => { const f = r.stats.gpuFrame; return f ? { syncs: f.syncs, readbacks: f.readbacks, uploads: f.uploads, passes: f.passes, tail: f.tail, leftovers: f.leftovers, readPixels: r.counts ? r.counts.readPixels : null } : null; };
  async function shotAt(c, s, reps) {
    const undo = forced();
    try {
      for (let i = 0; i < 2; i++) { frame(c, s, 'cpu', i); frame(c, s, 'before', i); frame(c, s, 'after', i); }
      const A = frame(c, s, 'cpu', 2), B = frame(c, s, 'before', 2), F = frame(c, s, 'after', 2);
      // (how much of the picture the leftover touches: the processor's frame with it ablated, for the haze and the lights)
      const effect = c.leftover !== 'jets' && c.leftover !== 'streaks' ? compare(frame(c, s, 'cpu', 2, true), A) : null;
      const t = { cpu: [], before: [], after: [] };
      for (let i = 0; i < reps; i++) { t.cpu.push(frame(c, s, 'cpu', 3 + i).ms); t.before.push(frame(c, s, 'before', 3 + i).ms); t.after.push(frame(c, s, 'after', 3 + i).ms); await tick(); }
      return { shot: c.name, leftover: c.leftover, s, w: A.w, h: A.h, vsBefore: compare(B, F), vsCpu: compare(A, F), beforeVsCpu: compare(A, B), effect, trips: { before: trips(B), after: trips(F) }, ms: { cpu: median(t.cpu), before: median(t.before), after: median(t.after) } };
    } finally { undo(); }
  }
  /** What a result must meet: the new pass alone is the difference (the stage-5b frame and this one agree), the leftover went to the card, and its sync is gone. */
  function verdicts(r) {
    const a = r.trips.after, b = r.trips.before, v = [];
    v.push([`the card's frame within 2 levels of stage 5b's at 99.5% of the picture (${r.vsBefore.le2.toFixed(2)}%)`, r.vsBefore.le2 >= 99.5]);
    v.push([`within 8 levels at 99.9% (${r.vsBefore.le8.toFixed(3)}%)`, r.vsBefore.le8 >= 99.9]);
    v.push([`no worse than 1% under the processor's own match of the stage-5b frame (${r.beforeVsCpu.le8.toFixed(2)}% -> ${r.vsCpu.le8.toFixed(2)}% within 8)`, r.vsCpu.le8 >= r.beforeVsCpu.le8 - 1]);
    const L = a && a.leftovers && a.leftovers[r.leftover === 'lights' ? 'lights' : r.leftover === 'streaks' ? 'none' : r.leftover];
    if (r.leftover !== 'streaks') v.push([`the leftover went to the card (${r.leftover}: ${L})`, !!L]);
    const gone = (x) => !(x && x.syncs && x.syncs.some((q) => /belt haze|lights|neutron|creature/.test(q)));
    if (r.leftover === 'streaks') v.push(['stage 5b\'s frame came back for the streaks, this one ends on the card', !b.tail && !!a.tail]);
    if (r.leftover !== 'streaks') v.push(['no sync for it any more (stage 5b\'s frame had one wherever it was on the card already)', gone(a)]);
    if (r.effect && c0(r).show) v.push([`the scene shows it: the effect changes ${r.effect.differPct.toFixed(1)}% of the picture, up to ${r.effect.max} levels`, r.effect.differPct > 0.5 || (r.leftover === 'faded' && r.effect.max > 8)]); // (a faded creature is a few pixels)
    v.push(['no readback it caused: readbacks no more than before, and none at all where nothing else syncs', a.readbacks <= b.readbacks && (a.syncs.length > 0 || a.readbacks === 0)]);
    return v;
  }
  const c0 = (r) => shots.find((x) => x.name === r.shot);
  async function run({ scales = [1, 2], reps = 3, only = null } = {}) {
    const decision = gpuDecide('gpu', location.search), results = [];
    if (decision.path !== 'gpu') return { decision, results };
    for (const c of shots) {
      if (only && !only.includes(c.name)) continue;
      for (const s of (c.scales || scales)) { const r = await shotAt(c, s, reps); r.verdicts = verdicts(r); results.push(r); }
    }
    return { decision, renderer: gpuDevice() && gpuDevice().probe.renderer, results };
  }
  /** The card lost under a frame that has a leftover: the frame is the processor's, the same bytes as SOFTWARE's; restored, the card again. */
  async function lost() {
    const c = shots.find((x) => x.name === 'beltRocks'), undo = forced();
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
      return { whileLost: { eqPct: same.eqPct }, restored: { le8: b.le8, belt: back.stats.gpuFrame && back.stats.gpuFrame.leftovers && back.stats.gpuFrame.leftovers.belt } };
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
      cv.id = `lo-${name}-${which}-${s}-${k}`; cv.style.width = `${(P.w * k) / s}px`; cv.style.height = `${(P.h * k) / s}px`; cv.style.imageRendering = 'pixelated';
      let host = document.getElementById('loshots'); if (!host) { host = document.createElement('div'); host.id = 'loshots'; document.body.append(host); }
      host.append(cv);
      return cv.id;
    } finally { undo(); }
  }
  function showAlone(id) {
    for (const c of document.querySelectorAll('#loshots > canvas')) c.style.display = c.id === id ? 'block' : 'none';
    const c = document.getElementById(id);
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: '9999' });
    return { w: parseFloat(c.style.width), h: parseFloat(c.style.height) };
  }
  /** For choosing a scene's clock: the jets' clouds on the card at each t. */
  function scan(name, ts, sc = 1) { const c = shots.find((x) => x.name === name), undo = forced(); try { return ts.map((t) => { const r = frame({ ...c, t }, sc, 'after', 0); const f = r.stats.gpuFrame; return [t, f && f.leftovers && f.leftovers.jets]; }); } finally { undo(); } }
  window.parityLeftovers = { scan, run, lost, picture, showAlone, SHOTS: shots.map((x) => x.name) };
  window.parityLeftoversReady = true;
}
