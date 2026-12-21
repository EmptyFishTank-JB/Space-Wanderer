// GPU stage 5g: the last processor-drawn parts of the flight frame on the card (dev/gpu-parity.html's `last` section, run by node tools/gpu-parity.mjs last): the explosions, a streak bent by a black hole's lens, the specks and far
// points (and a creature's dots and glow), the herds, the cockpits (the racer's, the orb's, the saucer's, a shipyard ship's), the struts, the visor and the rover's cab. Each scene is drawn by the flight renderer from the same
// scene, camera and time three ways, at render scales 1 and 2:
//   cpu     RENDERER on SOFTWARE: the processor's frame
//   before  the one GPU frame with this stage's parts left to the processor (o.post.last false): the canvases, the blend list, the opaque layer, the page's canvas after the frame
//   after   the one GPU frame with them on the card (the records in the world, the models' pass, the cab's triangles)
// The card's frame is judged against the processor's (the cheap parity: it catches a card bug) and against the frame before, and on its own: present (taking the scene's input away changes the picture where it should),
// and the frame's trips: syncs, readbacks, readPixels, the KB uploaded and the processor's own milliseconds in the layers and overlays.
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { gpuWorlds, setGpuWorldsForTest } from '../src/flight/gpu-worlds-draw.js';
import { gpuGiant, setGpuGiantForTest } from '../src/flight/gpu-giant-draw.js';
import { gpuOcean, setGpuOceanForTest } from '../src/flight/gpu-ocean-draw.js';
import { setGpuRingsForTest } from '../src/flight/gpu-rings-draw.js';
import { gpuModels } from '../src/flight/gpu-models-draw.js';
import { allowSoftwareHoleForTest, setGpuHoleForTest } from '../src/flight/gpu-hole-draw.js';
import { COST } from '../src/flight/gpu-worlds.js';
import { COST_GIANT } from '../src/flight/gpu-giant.js';
import { COST_OCEAN, OCEAN_LIMITS } from '../src/flight/gpu-ocean.js';
import { COST as MODEL_COST } from '../src/flight/gpu-models.js';
import { EQUAL_TUNE } from '../src/flight/gpu-track.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { FOCAL } from '../src/render/celestial.js';
import { skyFor } from '../src/render/sky.js';
import { v3, systemScene, advance, rotate } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { MW1_SEED } from '../src/space/world.js';
import { holeGas } from '../src/flight/accretion.js';
import { modelShots } from './gpu-models-shots.js';
import { groundShots } from './gpu-ground-shots.js';
import { tap } from './benchmark-gpu.js';
import { raceShots, place, IDLE } from './gpu-races-shots.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { RaceSession } from '../src/flight/racesession.js';
import { cockpitMesh } from '../src/flight/cockpit.js';
import { visorArt, strutsArt } from '../src/flight/cab-art.js';
import { drawRoverCab } from '../src/flight/rover-cab.js';
import { makeCanvas } from '../src/render/celestial.js';
import { rect, text } from '../src/render/gfx.js';

const D2R = Math.PI / 180;
const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };
const GO = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false };
const NOLOOK = { x: 0, y: 0, behind: false };
const ahead = (cam, r, u, f) => v3.add(cam.p, v3.mul(v3.add(v3.add(v3.mul(cam.r, r), v3.mul(cam.u, u)), v3.mul(cam.f, f)), 0.001)); // (m: right, up, ahead, as world km)
const hash = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** What a frame sends to the card, in bytes, as the card counts it (every texImage, texSubImage and bufferData by its data; a canvas by its size). */
const meters = new WeakMap();
function meter(gl) {
  if (meters.has(gl)) return meters.get(gl);
  const m = { bytes: 0, calls: 0 }, bpp = (fmt, type) => (type === gl.FLOAT ? (fmt === gl.RED ? 4 : fmt === gl.RGBA ? 16 : 12) : type === gl.UNSIGNED_BYTE ? (fmt === gl.RGBA ? 4 : fmt === gl.RGB ? 3 : 1) : 4);
  const wrap = (name, f) => { const o = gl[name]; if (typeof o === 'function') gl[name] = function (...a) { m.calls++; m.bytes += f(a); return o.apply(gl, a); }; };
  wrap('texSubImage2D', (a) => (a.length >= 9 ? a[4] * a[5] * bpp(a[6], a[7]) : (a[6] && a[6].width ? a[6].width * a[6].height * 4 : 0))); // (the 9- and 10-argument form: width, height, format, type; the 7-argument form: a canvas)
  wrap('texImage2D', (a) => (a.length >= 9 && a[8] ? a[3] * a[4] * bpp(a[6], a[7]) : a.length === 6 && a[5] && a[5].width ? a[5].width * a[5].height * 4 : 0)); // (the 6-argument form: a canvas or an image)
  wrap('bufferData', (a) => (a[1] && a[1].byteLength != null ? a[1].byteLength : 0));
  wrap('bufferSubData', (a) => (a[2] && a[2].byteLength != null ? a[2].byteLength : 0));
  meters.set(gl, m);
  return m;
}

export async function installLastParity() {
  const data = await loadData();
  const models = await modelShots(data), named = (n) => models.find((m) => m.name === n);
  const dog = named('dogfight'), st = named('stationApproach');
  allowSoftwareHoleForTest(true); // (a software card: the hole's pass is tried on it as it is on the holes' own section)
  const shots = [];
  // ── explosions ──
  shots.push({
    name: 'lastBoom', kind: 'boom', scaleInv: true, t: dog.t, post: dog.post || {}, why: 'the dogfight over Earth with a ship blowing up at 0.55 s (flash, shockwave ring, fire puffs cooling to smoke, fragments with their embers) and another at 1.4 s, the smoke laid over what is there',
    opts: (t) => {
      const o = dog.opts(t), c = o.cam, ship = o.models[1];
      return { ...o, booms: [{ p: ship.p, age: 0.55, size: 40, seed: 3 }, { p: ahead(c, -70, 12, 200), age: 1.4, size: 25, seed: 7 }, { p: ahead(c, 30, -8, 70), age: 2.2, size: 12, seed: 11 }] };
    },
    ablate: (o) => ({ ...o, booms: [] }),
  });
  // ── a streak bent by a black hole's lens ──
  {
    const LONE = 'mw1:0.0.2.29', sc = systemScene(MW1_SEED, LONE, data.space, 0);
    sc.wlead = 0; sc.stations = []; sc.station = null; sc.bases = [];
    const star = sc.star;
    sc.bodies = [star]; sc.byId = { star };
    const G = holeGas(star, sc), n = G ? G.n : [0, 0, 1], a = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], p1 = v3.norm(v3.cross(n, a)), e = 12 * D2R, L = 60;
    const c = v3.add(v3.mul(p1, Math.cos(e)), v3.mul(n, Math.sin(e))), f = v3.mul(c, -1), r = v3.norm(v3.cross(f, n)), u = v3.cross(r, f);
    const dist = (2.95 * (star.b.mass || 10) * 3000) / Math.tan(L / FOCAL), cam = { p: v3.add(star.c, v3.mul(c, dist)), f, r, u };
    const sky = skyFor(MW1_SEED, sc.sys, data.space);
    const at = (x, y, d) => v3.add(cam.p, v3.mul(v3.norm(v3.add(v3.add(cam.f, v3.mul(cam.r, (x - W0 / 2) / FOCAL)), v3.mul(cam.u, -(y - H0 / 2) / FOCAL))), d));
    shots.push({
      name: 'lastLens', kind: 'lens', t: 6, post: { shadows: false, detail: true }, why: 'a lone black hole (its lens, its shadow, its ring) with five ships in gravitational cruise out in its field and beyond: the streaks bent by the lens, doubled past the shadow (a faint second image), one far to the side not bent',
      opts: (t) => ({ scene: sc, sky, cam, t, orbits: false, scShips: [[200, 70, dist * 1.5], [118, 112, dist * 1.3], [160, 56, dist * 1.8], [230, 140, dist * 1.4], [40, 40, dist * 0.2]].map(([x, y, d]) => ({ p: at(x, y, d), dir: v3.norm(v3.add(cam.r, v3.mul(cam.u, 0.2))), speed: 3e6 })) }),
      ablate: (o) => ({ ...o, scShips: [] }),
    });
  }
  // ── specks and far points, creatures' dots and glow ──
  shots.push({
    name: 'lastSpecks', kind: 'specks', t: st.t, post: st.post || {}, why: 'the station approach with specks of every kind: ships too far to be shapes (points of light), a far station (its beacon blinking), a ring rock field far off (specks), glints, a vesper ray and a knockbell as dots and one with its glow, and a far world\'s point',
    opts: (t) => {
      const o = st.opts(t), cam = o.cam, rocks = [];
      const fauna = (sp, r, u, f, frame = 0) => { const dir = v3.norm(v3.add(cam.r, v3.mul(cam.f, 0.6))); return { id: `${sp}:${r}:${f}`, mesh: 'fauna', sp, p: ahead(cam, r, u, f), ...ortho(dir, cam.u), frame, amb: 0.5 }; };
      const far = (i, r, u, f) => ({ id: `far${i}`, mesh: 'skiff', p: ahead(cam, r, u, f), ...ortho(cam.f, cam.u), thrust: 0.5, fr: null });
      for (let i = 0; i < 60; i++) rocks.push({ p: ahead(cam, (hash(i) - 0.5) * 6e5, (hash(i + 50) - 0.5) * 2.4e5, 9e5 + hash(i + 90) * 4e5), r: 0.0004 + 0.002 * hash(i + 120), seed: 500 + i * 13, spin: 0, tint: [150 + 40 * hash(i + 200), 138 + 20 * hash(i + 300), 124] });
      const station = { ...o.scene.station, c: ahead(cam, 1.2e5, 3e4, 2.5e5) };
      const scene = { ...o.scene, stations: [o.scene.station, station] };
      return { ...o, scene, models: [...o.models, far(1, 40000, 6000, 80000), far(2, -60000, 2000, 150000), far(3, 10000, -9000, 220000),
        fauna('vesper', 200, 40, 1800), fauna('vesper', -300, 20, 2600, 1), fauna('knockbell', -90, 20, 900), fauna('knockbell', 400, 60, 4200), fauna('glintAdult', -1500, 300, 7000),
        ...[0, 1, 2, 3].map((i) => ({ mesh: 'speck', p: ahead(cam, -5 + 6 * i, 1 + i, 60 + 30 * i), glint: i === 1 ? 0.9 : 0.1 }))], rocks };
    },
    ablate: (o) => ({ ...o, models: o.models.filter((m) => !(m.mesh === 'fauna' || m.mesh === 'speck' || (m.id && m.id.startsWith('far')))), rocks: [], scene: { ...o.scene, stations: [o.scene.station] } }),
  });
  // ── the herds ──
  {
    const ground = await groundShots(data), gp = ground.find((x) => x.name === 'groundPlants');
    if (gp) {
      // (the plateau's own camera finds a herd far off: the shot is moved up to the nearest one, 30 m from it and 6 m up, looking at it. Found once by a frame of the card: the herds' places come from the processor's cells)
      let moved = null;
      const approach = (o) => {
        if (moved) return moved;
        const r = new GraphicsRenderer(), cv = canvasAt(1, 'herdprobe');
        r.render(cv.getContext('2d'), { ...o, post: { ...POST, ground: true, sea: true, gpu: true, frame: true, leftovers: true, overlays: true, creatures: true } }, 1);
        const P = r.herdPend, body = o.scene.byId.earth;
        if (!P || !P.herds.length) return (moved = o.cam);
        const near = P.herds.reduce((a, h) => (v3.len(h.rel) < v3.len(a.rel) ? h : a));
        const world = v3.mul(rotate(near.rel, body.axis, body.spin), 0.001), target = v3.add(o.cam.p, world), up = v3.norm(v3.sub(target, body.c));
        const dirH = v3.norm(v3.sub(world, v3.mul(up, v3.dot(world, up)))), pc = v3.add(target, v3.add(v3.mul(up, 0.006), v3.mul(dirH, -0.030)));
        return (moved = { p: pc, ...ortho(v3.norm(v3.sub(v3.add(target, v3.mul(up, 0.0015)), pc)), up) });
      };
      shots.push({
        name: 'lastHerd', kind: 'herd', t: gp.t, post: { ground: true, sea: true }, why: 'Earth on a high dry plateau, the star well up, 30 m from a herd grazing: its beasts (hides, legs going, each its own way) over the ground the card draws, among the plants and rocks',
        opts: () => { const o = gp.opts(true); return { ...o, cam: approach(o) }; }, ablate: null,
      });
    }
  }
  // ── the cockpits of the race craft: the racer's, the orb's, the saucer's, in the cockpit view ──
  {
    const race = await raceShots(data), by = (n) => race.find((x) => x.name === n), base = by('groundCircuit') || race[0];
    let scene = null, sky = null, bodyOf = null;
    if (base) { scene = base.scene; sky = base.sky; }
    const sess = (craft) => {
      for (const b of scene.bases) {
        const tr = trackFromSpec(scene, { kind: 'circuit', seed: 'g1', baseId: b.id });
        if (!tr) continue;
        const S = new RaceSession({ lead: 0, scene, body: scene.byId[b.bodyId], track: tr, name: 'You', rivals: 3, seed: 'v', craft, camLag: 0, view: 'cockpit' });
        const at = tr.pts[Math.floor(tr.pts.length * 0.04)];
        place(S, at); S.step(0.016, IDLE, NOLOOK); place(S, at);
        for (let i = 0; i < 900 && S.race.phase === 'grid'; i++) S.step(1 / 60, GO, NOLOOK);
        for (let i = 0; i < 40; i++) S.step(1 / 60, GO, NOLOOK);
        return S;
      }
      return null;
    };
    void bodyOf;
    for (const [name, craft, why] of [['lastRacer', 'hover-racer', 'the hover racer\'s cockpit view: the Blender-made cockpit and the pilot without a head, the four live screens (speed, boost, the map, the place), the throttle and the hands'], ['lastOrb', 'hover-sphere', 'the orb\'s cockpit view: the sphere\'s cabin and its live screens, the floating things, the controls'], ['lastSaucer', 'hover-saucer', 'the saucer\'s cockpit view: the cabin, the drive ring and the dice, the live screens']]) {
      if (!scene) break;
      const S = sess(craft);
      if (!S) continue;
      shots.push({
        name, kind: 'cockpit', craft, t: 20, post: { ground: true, sea: true }, race: true, why,
        opts: (t, gpu) => {
          S.gpuTrack = !!gpu; S.gpuTune = gpu ? EQUAL_TUNE : undefined; S.lastDt = 0;
          const v = S.view();
          return { scene, sky, cam: v.cam, fov: v.fov, t, wt: 0, craft: null, models: v.models, track: v.track, rocks: v.rocks, lamps: v.lamps || [], orbits: false, figures: false, speedCues: v.speedCues, vel: [0, 0, 0] };
        },
        ablate: null,
      });
    }
  }
  // ── a shipyard ship's cockpit (the Kestrel's: struts, glass, the console, its screens), the skiff's struts, the helmet's visor, the rover's cab ──
  const space = (name, kind, why, extra, ablate = null) => shots.push({
    name, kind, t: dog.t, post: dog.post || {}, why,
    opts: (t) => { const o = dog.opts(t), cam = o.cam; return { ...o, ...extra(o, cam, t) }; }, ablate,
  });
  space('lastKestrel', 'cockpit3d', 'the Kestrel\'s cockpit from its seat over Earth: the canopy\'s struts, the console, the screens glowing, lit by the star through the canopy',
    (o, cam) => ({ cockpit: { mesh: cockpitMesh('kestrel'), f: cam.f, r: cam.r, u: cam.u, off: null, L: v3.norm(v3.mul(cam.p, -1)), lampK: 0.16 } }), (o) => ({ ...o, cockpit: null }));
  space('lastStruts', 'cab', 'a skiff\'s cockpit: the struts and the dash round the view (2D art laid inside the frame by the card)',
    () => ({ cabin: { key: 'frame:skiff', draw: (x) => strutsArt(x, 'skiff') } }), (o) => ({ ...o, cabin: null }));
  space('lastVisor', 'cab', 'an astronaut\'s helmet: the visor\'s dark rim, its rounded edge and the glint',
    () => ({ cabin: { key: 'visor', draw: (x) => visorArt(x, 320, 180) } }), (o) => ({ ...o, cabin: null }));
  {
    const rear = makeCanvas(80, 45), rc = rear.getContext('2d');
    for (let y = 0; y < 45; y++) for (let x = 0; x < 80; x++) rect(rc, [60 + x * 2, 90 + y * 2, 140], x, y, 1, 1);
    rect(rc, [255, 220, 120], 30, 10, 20, 12);
    space('lastRover', 'cab', 'the rover\'s cab from the driver\'s seat: the swept pillars, the dash, the aft camera\'s picture (a live texture), the wave scanner\'s strip with its signals',
      (o, cam, t) => ({ cabin: { draw: (x) => drawRoverCab(x, rear, { roverUtility: 'survey', lights: true }, { distance: 12, bearing: 40 }, 'M', [{ a: 0.4, k: 0.8, c: [255, 120, 80] }, { a: -1.2, k: 0.4, c: [120, 220, 255] }], t) } }), (o) => ({ ...o, cabin: null }));
  }
  const canvases = {};
  const canvasAt = (s, key) => canvases[`${key}:${s}`] || (canvases[`${key}:${s}`] = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) }));
  const renderers = {};
  const rendererOf = (k) => renderers[k] || (renderers[k] = new GraphicsRenderer());
  /** Every pass sent to the card whatever its cost (these frames' own routing, not the game's). */
  function forced() {
    for (const f of [setGpuWorldsForTest, setGpuGiantForTest, setGpuRingsForTest, setGpuOceanForTest, setGpuHoleForTest]) f(undefined);
    const W = gpuWorlds(), G = gpuGiant(), O = gpuOcean(), M = gpuModels(), saved = [W && W.cost, G && G.cost, O && O.cost, M && M.cost, OCEAN_LIMITS.minPx];
    OCEAN_LIMITS.minPx = 0;
    if (W) W.cost = COST.always; if (G) G.cost = COST_GIANT.always; if (O) O.cost = COST_OCEAN.always; if (M) M.cost = MODEL_COST.always;
    return () => { if (W) W.cost = saved[0]; if (G) G.cost = saved[1]; if (O) O.cost = saved[2]; if (M) M.cost = saved[3]; OCEAN_LIMITS.minPx = saved[4]; setGpuWorldsForTest(undefined); };
  }
  /** One frame: how = 'cpu', 'before' or 'after'; ablate: the scene's input taken away. The picture as the page's canvas holds it, the stats, the GL calls (counts and the bytes uploaded), the time. */
  function frame(c, s, how, i = 0, ablate = false, postExtra = null) {
    const k = `${c.name}:${how}${ablate ? ':ab' : ''}`, r = rendererOf(k), cv = canvasAt(s, k), ctx = cv.getContext('2d', { willReadFrequently: true });
    const dev = gpuDevice(), tp = how !== 'cpu' && dev ? tap(dev.gl) : null;
    const mt = dev ? meter(dev.gl) : null;
    if (tp) { for (const x of Object.keys(tp.counts)) tp.counts[x] = 0; mt.bytes = 0; }
    const gpu = how !== 'cpu';
    const post = { ...POST, ...c.post, gpu, frame: gpu, leftovers: gpu, overlays: gpu, creatures: gpu, last: how === 'after', ...(postExtra || {}) };
    let o = { ...(c.race ? c.opts(c.t + i / 30, gpu) : c.opts(c.t + i / 30)), post };
    if (ablate && c.ablate) o = { ...c.ablate(o), post };
    const t0 = performance.now();
    r.cabinDrawn = false;
    r.render(ctx, o, s);
    // (the game's own order: the cab drawn on the canvas after the frame where the card did not draw it inside it)
    let cabMs = 0;
    if (o.cabin && !r.cabinDrawn) { const tc = performance.now(); ctx.save(); ctx.scale(s, s); o.cabin.draw(ctx); ctx.restore(); cabMs = performance.now() - tc; } // (the processor's own time on the canvas after the frame)
    const ms = performance.now() - t0, counts = tp ? { ...tp.counts } : null, bytes = tp ? mt.bytes : null;
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    return { data: img.data, w: cv.width, h: cv.height, stats: { ...r.stats }, ms, counts, bytes, cabinDrawn: !!r.cabinDrawn, cabMs };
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
  /** The 2x picture averaged down to 1x against the 1x picture: how alike a scene is at two render scales (the share of pixels within 8 levels, and the mean error). */
  function compareDown(A, B, k) {
    let o8 = 0, sum = 0;
    for (let y = 0; y < B.h; y++) for (let x = 0; x < B.w; x++) {
      let d = 0;
      for (let ch = 0; ch < 3; ch++) { let a = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) a += A.data[(((y * k + j) * A.w) + x * k + i) * 4 + ch]; d = Math.max(d, Math.abs(a / (k * k) - B.data[(y * B.w + x) * 4 + ch])); }
      if (d <= 8) o8++; sum += d;
    }
    return { le8: (100 * o8) / (B.w * B.h), mae: sum / (B.w * B.h) };
  }
  /** The frame's trips and what the card took, as stats.gpuFrame has them. */
  const trips = (r) => {
    const f = r.stats.gpuFrame;
    return f ? { syncs: f.syncs, readbacks: f.readbacks, uploads: f.uploads, passes: f.passes, tail: f.tail, leftovers: f.leftovers, overlays: f.overlays, fx: f.fx, layerMs: f.layerMs, readPixels: r.counts ? r.counts.readPixels : null, kb: r.bytes != null ? r.bytes / 1024 : null, scene: r.stats.gpuScene || null, cabinDrawn: r.cabinDrawn, cabMs: r.cabMs || 0 } : null;
  };
  /** The processor's own milliseconds in the layers and overlays this frame, plus the 2D canvas drawing after the frame where it was the processor's. */
  const procMs = (T) => (T ? (T.layerMs || 0) + (T.overlays ? T.overlays.ms || 0 : 0) + (T.cabMs || 0) : null);
  async function shotAt(c, s, reps) {
    const undo = forced();
    try {
      for (let i = 0; i < 2; i++) { frame(c, s, 'cpu', i); frame(c, s, 'before', i); frame(c, s, 'after', i); }
      const A = frame(c, s, 'cpu', 2), B = frame(c, s, 'before', 2), F = frame(c, s, 'after', 2);
      const ab = c.ablate ? frame(c, s, 'after', 2, true) : null;
      const down = c.scaleInv && s > 1 ? (frame(c, 1, 'after', 0), frame(c, 1, 'after', 1), compareDown(F, frame(c, 1, 'after', 2), s)) : null; // (a resolution-independent part: the same picture at both scales)
      const t = { cpu: [], before: [], after: [], pBefore: [], pAfter: [], kbBefore: [], kbAfter: [] };
      for (let i = 0; i < reps; i++) {
        t.cpu.push(frame(c, s, 'cpu', 3 + i).ms);
        const b = frame(c, s, 'before', 3 + i), a = frame(c, s, 'after', 3 + i);
        t.before.push(b.ms); t.after.push(a.ms); t.pBefore.push(procMs(trips(b))); t.pAfter.push(procMs(trips(a))); t.kbBefore.push(trips(b).kb); t.kbAfter.push(trips(a).kb);
        await tick();
      }
      return {
        shot: c.name, kind: c.kind, s, w: A.w, h: A.h, scaleLe8: down && down.le8, vsCpu: compare(A, F), beforeVsCpu: compare(A, B), vsBefore: compare(B, F), effect: ab ? compare(ab, F) : null,
        trips: { before: trips(B), after: trips(F) }, ms: { cpu: median(t.cpu), before: median(t.before), after: median(t.after) }, proc: { before: median(t.pBefore), after: median(t.pAfter) }, kb: { before: median(t.kbBefore), after: median(t.kbAfter) },
      };
    } finally { undo(); }
  }
  /** What a result must meet: the part went to the card, it is in the picture, the card's frame is the processor's within the cheap parity, nothing came back. */
  function verdicts(r) {
    const a = r.trips.after, b = r.trips.before, v = [], L = a.leftovers || {}, O = a.overlays || {};
    const took = {
      boom: O.card && O.glows >= 8 && O.sparks >= 48 && O.segs >= 8 && O.canvases === 0,
      lens: O.card && O.bent >= 2 && O.canvases === 0,
      specks: (L.points || 0) >= 12,
      herd: (L.herds || 0) >= 4,
      cockpit: !!(a.scene && a.scene.ok),
      cockpit3d: (L.cockpit || 0) >= 1,
      cab: !!a.cabinDrawn && (L.cab || 0) >= 1,
    }[r.kind];
    const what = { boom: { glows: O.glows, sparks: O.sparks, segs: O.segs, canvases: O.canvases }, lens: { bent: O.bent, streaks: O.streaks, canvases: O.canvases }, specks: { points: L.points }, herd: { beasts: L.herds }, cockpit: a.scene && { instances: a.scene.instances, ok: a.scene.ok }, cockpit3d: { cockpit: L.cockpit }, cab: { cab: L.cab, drawn: a.cabinDrawn } }[r.kind];
    v.push([`the card took it (${JSON.stringify(what)})`, !!took]);
    if (r.effect) v.push([`the effect is in the picture: taking its input away changes ${r.effect.differPct.toFixed(2)}% of it, up to ${r.effect.max} levels`, r.effect.differPct > 0.02 && r.effect.max > 20]);
    // (the card's frame against the processor's, and against the frame before: the explosions at 2x are not the processor's, whose radii the render scale doubles twice: render.js glowS of a radius already in render pixels)
    const lo = r.kind === 'boom' && r.s > 1 ? 85 : r.kind === 'cab' ? 94 : 96;
    if (r.scaleLe8 != null) v.push([`the same picture at both scales: the 2x frame averaged down is within 8 levels of the 1x frame at ${r.scaleLe8.toFixed(1)}% (the processor's own radii double at 2x, render.js glowS of a radius already in render pixels: its 2x frame is ${r.vsCpu.le8.toFixed(1)}% the card's)`, r.scaleLe8 >= 90]);
    else v.push([`the card's frame within 8 levels of the processor's at ${r.vsCpu.le8.toFixed(1)}% (the frame before: ${r.beforeVsCpu.le8.toFixed(1)}%)`, r.vsCpu.le8 >= Math.min(r.beforeVsCpu.le8 - 1.5, 99) || r.vsCpu.le8 >= lo]);
    if (r.scaleLe8 == null) v.push([`against the frame before it is within 8 levels at ${r.vsBefore.le8.toFixed(2)}% (or the card is nearer the processor's than it is)`, r.vsBefore.le8 >= lo - 1 || r.vsCpu.le8 >= r.beforeVsCpu.le8]);
    v.push([`no sync it caused (before: ${b.syncs.length}, now ${a.syncs.length}), no readback (${a.readbacks}) and no readPixels (${a.readPixels})`, a.syncs.length <= b.syncs.length && a.readbacks <= b.readbacks && (a.syncs.length > 0 || (a.readbacks === 0 && a.readPixels === 0))]);
    v.push(['the frame ends on the card', !!a.tail]);
    v.push([`the KB uploaded a frame: ${r.kb.before.toFixed(1)} -> ${r.kb.after.toFixed(1)} (no more than a tenth over)`, r.kb.after < r.kb.before * 1.1]);
    return v;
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
  /** A shot's pictures (the processor's, the frame before, the card's) for the screenshots: the id of a canvas k times up. */
  function picture(name, s, which, k = 1) {
    gpuDecide('gpu', location.search);
    const c = shots.find((x) => x.name === name), undo = forced();
    try {
      const how = which === 'cpu' ? 'cpu' : which === 'before' ? 'before' : 'after';
      for (let i = 0; i < 2; i++) frame(c, s, how, i);
      const P = frame(c, s, how, 2);
      const cv = document.createElement('canvas'); cv.width = P.w; cv.height = P.h;
      cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(P.data), P.w, P.h), 0, 0);
      cv.id = `last-${name}-${which}-${s}-${k}`; cv.style.width = `${(P.w * k) / s}px`; cv.style.height = `${(P.h * k) / s}px`; cv.style.imageRendering = 'pixelated';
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
  /**
   * The gate and its fallback, on the card's own frames: with o.post.last false the same scene comes back to the processor's way (the canvases, the blend list, the 2D art after the frame), the picture the frame before's exactly; a part
   * left out by name (o.post.lastOff) alone is left to the processor and the rest stays on the card.
   */
  function gate(name, s = 1) {
    const c = shots.find((x) => x.name === name), undo = forced();
    try {
      for (let i = 0; i < 2; i++) { frame(c, s, 'before', i); frame(c, s, 'after', i); }
      const B = frame(c, s, 'before', 2), off = frame(c, s, 'after', 2, false, { last: false }), F = frame(c, s, 'after', 2);
      const part = { lastBoom: 'boom', lastLens: 'lens', lastSpecks: 'points', lastHerd: 'herds', lastKestrel: 'cockpit', lastVisor: 'cab', lastStruts: 'cab', lastRover: 'cab' }[name];
      const left = part ? frame(c, s, 'after', 2, false, { lastOff: [part] }) : null;
      return { offSame: compare(B, off).le8, leftSame: left ? compare(B, left).le8 : null, leftVsAfter: left ? compare(F, left).le8 : null, offLeftovers: off.stats.gpuFrame && off.stats.gpuFrame.leftovers, leftLeftovers: left && left.stats.gpuFrame && left.stats.gpuFrame.leftovers };
    } finally { undo(); }
  }
  /** The card lost under a frame with this stage's parts on it: the frame asked for while it is gone is the processor's (the bytes of SOFTWARE's); restored, the card's again. */
  async function lost() {
    const c = shots.find((x) => x.name === 'lastKestrel'), undo = forced();
    try {
      for (const k of Object.keys(renderers)) delete renderers[k];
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
      return { whileLost: { eqPct: same.eqPct }, restored: { le8: b.le8, cockpit: back.stats.gpuFrame && back.stats.gpuFrame.leftovers && back.stats.gpuFrame.leftovers.cockpit } };
    } finally { undo(); }
  }
  window.parityLast = { lost, run, picture, showAlone, gate, SHOTS: shots.map((x) => x.name), frame, shots, forced, compare };
  window.parityLastReady = true;
}
