// GPU stage 5e: the flight frame's remaining processor-drawn layers on the card (dev/gpu-parity.html's overlays section, run by node tools/gpu-parity.mjs overlays): the gravity drive streaks, the creatures' shapes,
// the lamps' halos, the orbit lines and wells, the beams and tracers, the dust and the burns' glow, the star's glare, the flashes and the tints. Each scene is drawn by the flight renderer from the same
// scene, camera and time three ways, at render scales 1 and 2:
//   cpu     RENDERER on SOFTWARE: the processor's frame
//   before  the one GPU frame with the overlays kept as stage 5d left them (o.post.overlays and o.post.creatures false: canvases uploaded each frame, the blend list's pixels, the creatures drawn by the
//           processor into a layer)
//   after   the one GPU frame with them on the card (the records in the world, the passes of gpu-overlays*.js, gpu-fx*.js, the models' pass)
// The card's frame is judged against the processor's (the cheap parity: it catches a card bug) and against the frame before, and on its own: present (the effect changes the picture where it should: the same frame with its
// input taken away), placed right and depth-correct (a hidden streak shows nothing), and the frame's trips: syncs, readbacks, readPixels, the KB uploaded and the processor's own milliseconds in the layers.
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
import { EQUAL_TUNE } from '../src/flight/gpu-track.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { stageOf, driftCam, ortho } from '../src/flight/menustages.js';
import { skyFor } from '../src/render/sky.js';
import { v3 } from '../src/flight/world3d.js';
import { modelShots } from './gpu-models-shots.js';
import { tap } from './benchmark-gpu.js';
import { raceShots, place, IDLE } from './gpu-races-shots.js';
import { groundShots } from './gpu-ground-shots.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { RaceSession } from '../src/flight/racesession.js';

const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };
const GO = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false };
/**
 * What a frame sends to the card, in bytes, as the card counts it (benchmark-gpu.js tap counts the calls and a typed array's whole length, and nothing for a canvas): every texImage2D and texSubImage2D by its
 * rectangle and format (a canvas included), every bufferData and bufferSubData by its data. Made once a context; `bytes` is read and zeroed by the frame.
 */
const meters = new WeakMap();
function meter(gl) {
  if (meters.has(gl)) return meters.get(gl);
  const m = { bytes: 0, calls: 0 }, bpp = (fmt, type) => (type === gl.FLOAT ? (fmt === gl.RED ? 4 : fmt === gl.RGBA ? 16 : 12) : type === gl.UNSIGNED_BYTE ? (fmt === gl.RGBA ? 4 : fmt === gl.RGB ? 3 : 1) : 4);
  const wrap = (name, f) => { const o = gl[name]; if (typeof o === 'function') gl[name] = function (...a) { m.calls++; m.bytes += f(a); return o.apply(gl, a); }; };
  wrap('texSubImage2D', (a) => (a.length >= 9 ? a[4] * a[5] * bpp(a[6], a[7]) : a[2] * a[3] * 4)); // (the 9- and 10-argument form: width, height, format, type; the 7-argument form: format, type, source)
  wrap('texImage2D', (a) => (a.length >= 9 && a[8] ? a[3] * a[4] * bpp(a[6], a[7]) : 0));
  wrap('bufferData', (a) => (a[1] && a[1].byteLength != null ? a[1].byteLength : typeof a[1] === 'number' ? 0 : 0));
  wrap('bufferSubData', (a) => (a[2] && a[2].byteLength != null ? a[2].byteLength : 0));
  meters.set(gl, m);
  return m;
}
const ahead = (cam, r, u, f) => v3.add(cam.p, v3.mul(v3.add(v3.add(v3.mul(cam.r, r), v3.mul(cam.u, u)), v3.mul(cam.f, f)), 0.001)); // (m: right, up, ahead, as world km)

export async function installOverlaysParity() {
  const data = await loadData();
  const models = await modelShots(data), named = (n) => models.find((m) => m.name === n);
  const dog = named('dogfight'), st = named('stationApproach');
  // ── the scenes ──
  const shots = [];
  // eight and more ships in gravitational cruise: heads and tails, one hidden behind a near ship (depth), one far
  shots.push({
    name: 'ovStreaks', kind: 'streaks', t: dog.t, post: dog.post || {}, why: 'a dogfight over Earth with nine ships in gravitational cruise: nine streaks (head, tail fading white to blue, flecks), one head hidden behind a nearer ship',
    opts: (t) => {
      const o = dog.opts(t), c = o.cam, V = (a, k) => a.map((x) => x * k), add = (a, b) => a.map((x, i) => x + b[i]), mk = (d, side, up, sp = 3e6) => ({ p: add(c.p, add(add(V(c.f, d), V(c.r, side)), V(c.u, up))), dir: c.f, speed: sp });
      const sc = [mk(3000, 500, 200), mk(9000, -1500, 600, 6e6), mk(60, 0.01, 0.005), mk(5000, 900, -300), mk(7000, -2500, 100, 1e6), mk(12000, 0, 900), mk(2000, -300, -120, 4.5e6), mk(15000, 2200, 800), mk(4000, 0, -1500, 2e6)];
      return { ...o, scShips: sc };
    },
    ablate: (o) => ({ ...o, scShips: [] }),
  });
  // creatures at Mavis 1102: the aerostat's air with vesper rays, a keelhook and a knockbell near and far, one coming out of the haze
  {
    const S = stageOf(4, data.space), sky0 = skyFor(S.seed, S.scene.sys, data.space), sky = S.skyOf ? S.skyOf(sky0) : sky0, own = S.camAt;
    S.camAt = (tt) => (own ? own.call(S, tt) : driftCam(S, tt));
    const fauna = (cam, sp, r, u, f, frame = 0) => { const dir = v3.norm(v3.add(cam.r, v3.mul(cam.f, 0.6))); return { id: `${sp}:${r}:${f}`, mesh: 'fauna', sp, p: ahead(cam, r, u, f), ...ortho(dir, cam.u), frame, amb: 0.5 }; };
    shots.push({
      name: 'ovCreatures', kind: 'creatures', t: 6, post: { air: true }, why: 'deep in Mavis 1102\'s cloud at the aerostat: vesper rays and a knockbell\'s nodes near, one coming out of the haze (faded), all fogged by the cloud before them',
      opts: (t) => {
        const cam = S.camAt(t);
        if (S.update) S.update(t, cam);
        const ms = S.models(t, cam);
        return { scene: S.scene, sky, cam, t, wt: (S.mt0 || 0) + t * (S.wtRate ?? 40), craft: null, models: [...ms, fauna(cam, 'vesper', -4, 1, 45), fauna(cam, 'vesper', 12, 3, 90, 2), fauna(cam, 'knockbell', 30, -2, 60), fauna(cam, 'knockbell', -20, 4, 140, 1), fauna(cam, 'vesper', 6, 1, 5200, 3)], lamps: [], spots: [], rocks: [], beams: [], cockpit: null, orbits: false, halos: false, figures: false, rounds: [], impacts: [], booms: [], frameXf: S.frameXf, frameToWorld: (d) => d };
      },
      ablate: (o) => ({ ...o, models: o.models.filter((m) => m.mesh !== 'fauna') }),
    });
  }
  // a night race: the racers' lamps and the track's posts, haloed
  {
    const race = await raceShots(data), ground = await groundShots(data), by = (n) => race.find((x) => x.name === n) || ground.find((x) => x.name === n), base = by('groundCircuit');
    let night = null;
    if (base) {
      const { scene, sky } = base;
      for (const b of scene.bases) {
        const tr = trackFromSpec(scene, { kind: 'circuit', seed: 'g1', baseId: b.id });
        if (!tr) continue;
        const S = new RaceSession({ lead: 0, scene, body: scene.byId[b.bodyId], track: tr, name: 'You', rivals: 3, seed: 'v', craft: 'hover-racer', camLag: 0 });
        if (!S.nightNow()) continue;
        const at = tr.pts[Math.floor(tr.pts.length * 0.04)];
        place(S, at); S.step(0.016, IDLE); place(S, at);
        for (let i = 0; i < 900 && S.race.phase === 'grid'; i++) S.step(1 / 60, GO);
        for (let i = 0; i < 40; i++) S.step(1 / 60, GO);
        night = { scene, sky, session: S };
        break;
      }
    }
    if (night) {
      const { scene, sky, session: S } = night;
      shots.push({
        name: 'ovHalos', kind: 'halos', t: 20, post: { ground: true, sea: true }, race: true, why: 'a ground circuit at night: the racers\' headlamps, the posts\' lamps and the hulls\' lights, each in a halo',
        opts: (t, gpu) => {
          S.gpuTrack = !!gpu; S.gpuTune = gpu ? EQUAL_TUNE : undefined; S.lastDt = 0;
          const v = S.view();
          return { scene, sky, cam: v.cam, fov: v.fov, t, wt: 0, craft: null, models: v.models, track: v.track, rocks: v.rocks, lamps: v.lamps || [], orbits: false, figures: false, speedCues: v.speedCues, vel: [0, 0, 0] };
        },
        ablate: (o) => ({ ...o, halos: false }),
      });
    }
  }
  // a beam fight: the dogfight's ships with beams from guns to hulls (three lines each), tracers and hits
  shots.push({
    name: 'ovBeams', kind: 'beams', t: dog.t, post: dog.post || {}, why: 'the dogfight with four laser beams (a bright core between two colored lines), hits flashing at their ends, the rounds\' tracers',
    opts: (t) => {
      const o = dog.opts(t), c = o.cam, P = (r, u, f) => ahead(c, r, u, f);
      const beams = [{ from: P(-8, -4, 12), to: P(22, -4, 120), c: [255, 70, 50], hit: true }, { from: P(10, -5, 10), to: P(-30, 6, 150), c: [90, 200, 255], hit: true }, { from: P(0, -5, 8), to: P(8, 14, 90), c: [120, 255, 120], hit: false }, { from: P(-14, 2, 20), to: P(40, 20, 260), c: [255, 200, 80], hit: true }];
      return { ...o, beams, impacts: [{ p: P(22, -4, 120), k: 0.8, shield: true }, { p: P(-30, 6, 150), k: 0.6 }] };
    },
    ablate: (o) => ({ ...o, beams: [], impacts: [], rounds: [] }),
  });
  // glare toward the star: the station approach with the star in view near the middle, a hit's flash, an explosion (the one that stays a canvas), the tints of a jump
  shots.push({
    name: 'ovGlare', kind: 'glare', t: st.t, post: st.post || {}, why: 'the station approach turned toward the star: its glare (a white core and a colored bloom, shown where nothing stands in front of it), a hit\'s flash, an explosion, a charging drive\'s glow, the gravity drive tint and a jump\'s flash',
    opts: (t) => {
      const o = st.opts(t), star = o.scene.star, d = v3.norm(v3.sub(star.c, o.cam.p)), tilt = v3.norm(v3.add(d, v3.mul(o.cam.r, 0.18))), cam = { p: o.cam.p, ...ortho(tilt, [0, 0, 1]) };
      const craft = { mode: 'gravity', sc: 40, charge: 2.5, scoop: 0.5, heat: 0.4, flash: 0.15, air: null, f: cam.f, r: cam.r, u: cam.u, p: cam.p };
      return { ...o, cam, craft, impacts: [{ p: ahead(cam, 20, 5, 120), k: 0.9, shield: true }], booms: [{ p: ahead(cam, -30, 8, 220), age: 0.4, size: 30, seed: 3 }] };
    },
    ablate: null,
  });
  // orbit lines and gravity wells, from far out over the system
  shots.push({
    name: 'ovOrbits', kind: 'orbits', t: dog.t, post: dog.post || {}, why: 'Sol from 3.5 million km... no: from 4 times Earth\'s orbit up and out: the orbits as lines, the wells\' shells, the target\'s highlighted',
    opts: (t) => {
      const o = dog.opts(t), sc = o.scene, star = sc.star, p = v3.add(star.c, [1.4e8, 5.5e8, 4.5e8]), cam = { p, ...ortho(v3.norm(v3.sub(star.c, p)), [0, 0, 1]) };
      return { ...o, scene: sc, cam, models: [], rounds: [], orbits: true, target: sc.byId.earth ? 'earth' : undefined };
    },
    ablate: (o) => ({ ...o, orbits: false }),
  });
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
  /** One frame: how = 'cpu', 'before' or 'after'; ablate: the scene's input taken away. The picture as the page's canvas holds it, the stats, the GL calls (counts and the bytes uploaded), the time. */
  function frame(c, s, how, i = 0, ablate = false) {
    const k = `${c.name}:${how}${ablate ? ':ab' : ''}`, r = rendererOf(k), cv = canvasAt(s, k), ctx = cv.getContext('2d', { willReadFrequently: true });
    const dev = gpuDevice(), tp = how !== 'cpu' && dev ? tap(dev.gl) : null;
    const mt = dev ? meter(dev.gl) : null;
    if (tp) { for (const x of Object.keys(tp.counts)) tp.counts[x] = 0; mt.bytes = 0; }
    const gpu = how !== 'cpu', on = how === 'after';
    const post = { ...POST, ...c.post, gpu, frame: gpu, leftovers: gpu, overlays: on, creatures: on };
    let o = { ...(c.race ? c.opts(c.t + i / 30, gpu) : c.opts(c.t + i / 30)), post };
    if (ablate && c.ablate) o = c.ablate(o);
    const t0 = performance.now();
    r.render(ctx, o, s);
    const ms = performance.now() - t0, counts = tp ? { ...tp.counts } : null, bytes = tp ? mt.bytes : null;
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    return { data: img.data, w: cv.width, h: cv.height, stats: { ...r.stats }, ms, counts, bytes };
  }
  function compare(A, B) {
    const n = A.w * A.h;
    let eq = 0, o2 = 0, o8 = 0, max = 0, sum = 0, changed = 0;
    for (let k = 0; k < n; k++) {
      const o = k * 4, d = Math.max(Math.abs(A.data[o] - B.data[o]), Math.abs(A.data[o + 1] - B.data[o + 1]), Math.abs(A.data[o + 2] - B.data[o + 2]));
      if (d === 0) eq++; if (d <= 2) o2++; if (d <= 8) o8++; if (d > max) max = d; sum += d; if (d > 2) changed++;
    }
    const pct = (v) => (100 * v) / n;
    return { eqPct: pct(eq), le2: pct(o2), le8: pct(o8), max, mae: sum / n, differPct: pct(changed) };
  }
  /** The frame's trips and what the card took, as stats.gpuFrame has them. */
  const trips = (r) => {
    const f = r.stats.gpuFrame;
    return f ? { syncs: f.syncs, readbacks: f.readbacks, uploads: f.uploads, passes: f.passes, tail: f.tail, leftovers: f.leftovers, overlays: f.overlays, fx: f.fx, layerMs: f.layerMs, readPixels: r.counts ? r.counts.readPixels : null, kb: r.bytes != null ? r.bytes / 1024 : null, glUploads: r.counts ? r.counts.uploads : null } : null;
  };
  /** The processor's own milliseconds in the layers and overlays this frame: the layers' drawers (opaque, blend and particle records) and the overlay canvases and their uploads. */
  const procMs = (T) => (T ? (T.layerMs || 0) + (T.overlays ? T.overlays.ms || 0 : 0) : null);
  async function shotAt(c, s, reps) {
    const undo = forced();
    try {
      for (let i = 0; i < 2; i++) { frame(c, s, 'cpu', i); frame(c, s, 'before', i); frame(c, s, 'after', i); }
      const A = frame(c, s, 'cpu', 2), B = frame(c, s, 'before', 2), F = frame(c, s, 'after', 2);
      const ab = c.ablate ? frame(c, s, 'after', 2, true) : null;
      const t = { cpu: [], before: [], after: [], pBefore: [], pAfter: [], kbBefore: [], kbAfter: [] };
      for (let i = 0; i < reps; i++) {
        t.cpu.push(frame(c, s, 'cpu', 3 + i).ms);
        const b = frame(c, s, 'before', 3 + i), a = frame(c, s, 'after', 3 + i);
        t.before.push(b.ms); t.after.push(a.ms); t.pBefore.push(procMs(trips(b))); t.pAfter.push(procMs(trips(a))); t.kbBefore.push(trips(b).kb); t.kbAfter.push(trips(a).kb);
        await tick();
      }
      return {
        shot: c.name, kind: c.kind, s, w: A.w, h: A.h, vsCpu: compare(A, F), beforeVsCpu: compare(A, B), vsBefore: compare(B, F), effect: ab ? compare(ab, F) : null,
        trips: { before: trips(B), after: trips(F) }, ms: { cpu: median(t.cpu), before: median(t.before), after: median(t.after) }, proc: { before: median(t.pBefore), after: median(t.pAfter) }, kb: { before: median(t.kbBefore), after: median(t.kbAfter) },
      };
    } finally { undo(); }
  }
  /** What a result must meet: the overlay went to the card, the effect is in the picture, the card's frame is the processor's within the cheap parity, nothing came back. */
  function verdicts(r) {
    const a = r.trips.after, b = r.trips.before, v = [];
    const took = { streaks: a.overlays && a.overlays.streaks >= 8, creatures: a.leftovers && a.leftovers.fauna > 0, halos: a.fx && a.fx.discs > 8, beams: a.fx && a.fx.lines >= 12, glare: a.overlays && a.overlays.glows >= 4 && a.overlays.tint, orbits: a.fx && a.fx.rings >= 4 }[r.kind];
    v.push([`the card took it (${JSON.stringify(r.kind === 'creatures' ? { fauna: a.leftovers && a.leftovers.fauna } : r.kind === 'streaks' || r.kind === 'glare' ? a.overlays : a.fx)})`, !!took]);
    if (r.effect) v.push([`the effect is in the picture: taking its input away changes ${r.effect.differPct.toFixed(2)}% of it, up to ${r.effect.max} levels`, r.effect.differPct > 0.02 && r.effect.max > 20]);
    v.push([`the card's frame within 8 levels of the processor's at ${r.vsCpu.le8.toFixed(1)}% (the frame before: ${r.beforeVsCpu.le8.toFixed(1)}%)`, r.vsCpu.le8 >= Math.min(r.beforeVsCpu.le8 - 1.5, 99) || r.vsCpu.le8 >= (r.kind === 'glare' ? 85 : 97)]); // (glare: the processor's edge bands of the tints lose their color to the canvas's 8-bit alpha; the card's are the numbers')
    v.push([`against the frame before it is within 8 levels at ${r.vsBefore.le8.toFixed(2)}%`, r.vsBefore.le8 >= (r.kind === 'glare' ? 85 : 95)]);
    v.push([`no sync it caused (before: ${b.syncs.length}, now ${a.syncs.length}), no readback (${a.readbacks}) and no readPixels (${a.readPixels})`, a.syncs.length <= b.syncs.length && a.readbacks <= b.readbacks && (a.syncs.length > 0 || (a.readbacks === 0 && a.readPixels === 0))]);
    v.push(['the frame ends on the card', !!a.tail]);
    v.push([`the KB uploaded a frame: ${r.kb.before.toFixed(1)} -> ${r.kb.after.toFixed(1)} (no more than a tenth over)`, r.kb.after < r.kb.before * 1.1]);
    return v;
  }
  /**
   * Depth: a ship in gravitational cruise far behind the station's hull (its streak drawn over where the hull stands) must show nothing; the same ship beside the hull shows. The frame with and without the ship, the pixels it
   * changes counted (a streak drawn over the nearer hull would change them).
   */
  function hiddenStreak(s = 1) {
    const undo = forced();
    try {
      const base = (t) => st.opts(t);
      // (where the hull stands: the processor's own frame's depth, the stage's camera)
      const cr = new GraphicsRenderer(), cv = canvasAt(s, 'depth'), o0 = { ...base(st.t), post: { ...POST, ...(st.post || {}), gpu: false, frame: false } };
      cr.render(cv.getContext('2d'), o0, s);
      const R = cr.R, D = R.depth, w = R.w, h = R.h, cam = o0.cam;
      let best = null;
      for (let y = 8; y < h - 8 && !best; y += 3) for (let x = 40; x < w - 90; x += 6) {
        let all = true;
        for (let k = 0; k < 60 && all; k++) for (let j = -6; j <= 6 && all; j++) if (!(D[(y + j) * w + x + k] > 1 / 90000)) all = false; // (a block of 60 x 13 pixels all the hull's: nearer than 90 km)
        if (all) { best = [x + 50, y]; break; }
      }
      if (!best) return { skipped: 'no hull in the picture' };
      const dirAt = (x, y) => v3.norm(v3.add(v3.add(cam.f, v3.mul(cam.r, (x - w / 2) / R.focal)), v3.mul(cam.u, -(y - h / 2) / R.focal)));
      const ship = (x, y) => ({ p: v3.add(cam.p, v3.mul(dirAt(x, y), 400)), dir: cam.r, speed: 3e6 }); // (400 km out: far behind a hull within 90 km)
      const run = (key, sc) => {
        const c2 = { name: key, t: st.t, post: st.post || {}, opts: (t) => ({ ...base(t), scShips: sc }) };
        for (let i = 0; i < 2; i++) frame(c2, s, 'after', i);
        return frame(c2, s, 'after', 2);
      };
      const none = run('hidden0', []), behind = run('hidden1', [ship(best[0], best[1])]), beside = run('hidden2', [ship(w - 50, 12)]);
      const none2 = run('hidden3', []);
      return { behind: compare(none, behind).differPct * w * h / 100, beside: compare(none2, beside).differPct * w * h / 100, at: best };
    } finally { undo(); }
  }
  async function run({ scales = [1, 2], reps = 3, only = null } = {}) {
    const decision = gpuDecide('gpu', location.search), results = [];
    if (decision.path !== 'gpu') return { decision, results };
    for (const c of shots) {
      if (only && !only.includes(c.name)) continue;
      for (const s of (c.scales || scales)) { const r = await shotAt(c, s, reps); r.verdicts = verdicts(r); results.push(r); }
    }
    return { decision, renderer: gpuDevice() && gpuDevice().probe.renderer, results };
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
      cv.id = `ov-${name}-${which}-${s}-${k}`; cv.style.width = `${(P.w * k) / s}px`; cv.style.height = `${(P.h * k) / s}px`; cv.style.imageRendering = 'pixelated';
      let host = document.getElementById('ovshots'); if (!host) { host = document.createElement('div'); host.id = 'ovshots'; document.body.append(host); }
      host.append(cv);
      return cv.id;
    } finally { undo(); }
  }
  function showAlone(id) {
    for (const c of document.querySelectorAll('#ovshots > canvas')) c.style.display = c.id === id ? 'block' : 'none';
    const c = document.getElementById(id);
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: '9999' });
    return { w: parseFloat(c.style.width), h: parseFloat(c.style.height) };
  }
  /** The card lost under a frame with the overlays on: the processor's frame, the same bytes as SOFTWARE's; restored, the card's again. */
  async function lost() {
    const c = shots.find((x) => x.name === 'ovStreaks'), undo = forced();
    try {
      for (const k of Object.keys(renderers)) delete renderers[k]; // (fresh renderers: a thruster's trail is the renderer's own history)
      for (let i = 0; i < 2; i++) { frame(c, 1, 'cpu', i); frame(c, 1, 'after', i); }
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
      return { whileLost: { eqPct: same.eqPct }, restored: { le8: b.le8, streaks: back.stats.gpuFrame && back.stats.gpuFrame.overlays && back.stats.gpuFrame.overlays.streaks } };
    } finally { undo(); }
  }
  window.parityOverlays = { run, lost, hiddenStreak, picture, showAlone, SHOTS: shots.map((x) => x.name) };
  window.parityOverlaysReady = true;
}
