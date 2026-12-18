// A race's effects on the graphics card (dev/gpu-parity.html's fx section, run by node tools/gpu-parity.mjs fx): the lamps' pools and the clouds' shadows on the ground, the dust, sprays, streaks and
// burns as particles, the racers' shadows on the ground and the water, the belt haze (src/flight/gpu-fx*.js, gpu-clouds.js, post-gl.js shadows/belt). The effects are the CARD'S ONLY (the user's call: new
// effects go on the card; the processor draws none of them), so each scene is drawn three ways at render scales 1 and 2:
//   cpu       RENDERER on SOFTWARE (the processor's frame: none of the effects)
//   off       the card's one frame with the effects off (o.post.raceFx false: the stage before)  -- against cpu: the cheap parity, which catches card bugs in everything but the effects
//   on        the card's one frame with the effects on (o.post.raceFx)                        -- against off: where the effects are (changed pixels), and the frame's trips (syncs, readbacks)
// and each effect is also checked on its own: the same scene with that effect's input taken away (no lamps, no cues, no rocks) and the pixels it changes counted.
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice, gpuFxWanted } from '../src/render/gpu/context.js';
import { gpuModels } from '../src/flight/gpu-models-draw.js';
import { COST } from '../src/flight/gpu-models.js';
import { EQUAL_TUNE } from '../src/flight/gpu-track.js';
import { gpuFx } from '../src/flight/gpu-fx-draw.js';
import { FxList, beltGain } from '../src/flight/gpu-fx.js';
import { gpuPost } from '../src/render/gpu/post-gl.js';
import { drawPicture } from '../src/render/film.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { raceShots, place, IDLE, framed } from './gpu-races-shots.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { RaceSession } from '../src/flight/racesession.js';
import { groundShots, groundPoint, lookFrom, wetAround } from './gpu-ground-shots.js';
import { cloudShadeField } from '../src/flight/gpu-clouds.js';
import { bodyTexture } from '../src/render/celestial.js';
import { rotate, v3, relief } from '../src/flight/world3d.js';
import { frameOf } from '../src/render/gpu/frame.js';

const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const tick = () => new Promise((ok) => setTimeout(ok, 0));
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };
const GO = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false };

export async function installFxParity() {
  const data = await loadData();
  const race = await raceShots(data), ground = await groundShots(data);
  const by = (n) => race.find((x) => x.name === n) || ground.find((x) => x.name === n);
  // the clouds' scene: a high dry plateau on Earth, the star well up, under a deck of cloud (found by the cloud field's own shadow nodes: a place where a good share of the picture is shaded)
  const cloudy = (() => {
    const sc = by('groundPlants'), earth = sc && sc.scene.byId.venus; // (a dry world under cloud: Earth's ground is wet nearly everywhere, which the card hands back)
    if (!earth) return null;
    let best = { dark: 0, cam: null };
    const tex = bodyTexture(earth.b, sc.scene.texSeed), D2R = Math.PI / 180, out = new Uint8Array(49 * 28);
    for (let la = -60; la <= 60; la += 4) for (let ln = 0; ln < 360; ln += 4) {
      const pt = groundPoint(earth, la * D2R, ln * D2R, 3);
      if (pt.sun < 40 || pt.sun > 65) continue;
      const cam = lookFrom(earth, pt, 60, 12), rot = (v) => rotate(v, earth.axis, -earth.spin);
      const c = { body: earth, tex, eyeB: rot(v3.sub(cam.p, earth.c)), fB: rot(cam.f), rB: rot(cam.r), uB: rot(cam.u), Lb: rot(v3.norm(v3.mul(earth.c, -1))), overG: 0.003, cloudOff: ((earth.spin * 0.35) / (Math.PI * 2)) * 384 };
      cloudShadeField(c, { W: 320, H: 180, focal: 222 }, out);
      let dark = 0; for (const v of out) if (v < 200) dark++;
      if (dark > best.dark && dark > 40 && !wetAround(earth, pt, 0.003)) best = { dark, cam };
    }
    return best.cam ? { ...sc, name: 'fxClouds', opts: () => ({ ...sc.opts(true), cam: best.cam }) } : null;
  })();
  // a ground circuit where it is night (the star under the horizon): the racers' lamps are the only light but the stars'
  const nightCircuit = (() => {
    const base = by('groundCircuit');
    if (!base) return null;
    const { scene, sky } = base;
    for (const b of scene.bases) {
      const tr = trackFromSpec(scene, { kind: 'circuit', seed: 'g1', baseId: b.id });
      if (!tr) continue;
      const S = new RaceSession({ lead: 0, scene, body: scene.byId[b.bodyId], track: tr, name: 'You', rivals: 3, seed: 'v', craft: 'hover-racer', camLag: 0 });
      if (!S.nightNow()) continue;
      const at = tr.pts[Math.floor(tr.pts.length * 0.04)];
      place(S, at); S.step(0.016, IDLE); place(S, at);
      const shot = { name: 'fxNight', kind: 'race', t: 20, scene, sky, session: S };
      shot.opts = (gpu, tune) => {
        S.gpuTrack = !!gpu; S.gpuTune = gpu ? tune : undefined; S.lastDt = 0;
        const v = S.view();
        return { scene, sky, cam: v.cam, fov: v.fov, t: shot.t, wt: 0, craft: null, models: v.models, track: v.track, rocks: v.rocks, lamps: v.lamps || [], orbits: false, figures: false, speedCues: v.speedCues, vel: [0, 0, 0] };
      };
      return shot;
    }
    return null;
  })();
  // the scenes: a race's own session driven for a second and a half first (dust, wakes and burns exist only once it moves)
  const drive = (shot, n = 70) => {
    const S = shot.session;
    if (S) { for (let i = 0; i < 900 && S.race.phase === 'grid'; i++) S.step(1 / 60, GO); for (let i = 0; i < n; i++) S.step(1 / 60, GO); } // (the grid's countdown first, then the run)
    shot.cues = true; return shot;
  };
  // the smoke's scenes (race-smoke.js): the same driven sessions looked at from another way: back (the look-around's yaw round), or close (the cockpit's eye, looking back through the trail)
  // (a fresh session of the base's own track, driven `secs` seconds from the grid, so the smoke scenes leave the others' sessions as they were)
  const fresh = (base, name, secs) => {
    const B = base && base.session;
    if (!B || !B.track || B.track.tube) return null;
    const S = new RaceSession({ lead: 0, scene: B.scene, body: B.body, track: B.track, name: 'You', rivals: 3, seed: 'v', craft: 'hover-racer', camLag: 0 });
    for (let i = 0; i < 900 && S.race.phase === 'grid'; i++) S.step(1 / 60, GO);
    for (let i = 0; i < secs * 60; i++) S.step(1 / 60, GO);
    const o = { ...base, name, session: S }; o.opts = (gpu, tune) => { const L = S.look, was = [L.yaw, L.pitch, S.viewName, S.showCam]; L.yaw = o.yaw ?? Math.PI; L.pitch = o.pitch ?? 0; if (o.cam) { S.viewName = 'show'; S.showCam = o.cam; } try { return framed(o, S, gpu, tune); } finally { [L.yaw, L.pitch, S.viewName, S.showCam] = was; } };
    return o;
  };
  const lookBack = (base, name) => { const S = base && base.session; if (!S) return null; const o = { ...base, name }; o.opts = (...a) => { const L = S.look, was = L.yaw; L.yaw = Math.PI; try { return base.opts(...a); } finally { L.yaw = was; } }; return o; };
  const scenes = [
    { name: 'fxDay', base: 'groundCircuit', kind: 'day', parts: ['particles', 'shadows'], why: 'a ground circuit by day, the racer driven for 1.5 s: the dust and streaks as particles, the racers\' shadows on the ground, the burns, the belt haze among the rocks; no trip back' },
    { name: 'fxWater', base: 'waterRace', kind: 'water', parts: ['particles', 'shadows'], why: 'a water race round the ocean station: the spray, the wakes and the streaks over the card\'s sea, the racers\' shadows on the water, the burns; the ball drawn first, so no trip back' },
    { name: 'fxNight', base: 'groundNight', kind: 'night', parts: ['lamps', 'particles'], override: 'night', why: 'a ground circuit at night, the racers driven for 1.2 s: their lamps (underglow, headlamp) pooled per pixel on the ground, the dust and burns in their light' },
    { name: 'fxClouds', base: 'groundPlants', kind: 'clouds', parts: ['clouds'], override: true, why: 'Venus under its cloud deck by day, 3 m up: the clouds\' shadows on the ground (the sky\'s and the sea\'s cloud field, softened)' },
    { name: 'fxBuilt', base: 'builtRaceway', kind: 'built', parts: ['particles'], why: 'the built raceway by day: every drawer on the card, the belt haze and the shadows included: syncs empty, no readback' },
    { name: 'fxSmokeBack', base: 'groundCircuit', kind: 'smoke', parts: ['particles'], again: 'back', why: 'a dusty ground circuit looked back at (the look-around turned right round): the pack\'s dust and exhaust as lit, alpha-blended smoke, the picture through the thick of it blocky and shimmering' },
    { name: 'fxSmokeClose', base: 'groundCircuit', kind: 'smoke', parts: ['particles'], again: 'close', why: 'a close pass through the trail: the cockpit\'s eye looking back, the smoke within a few meters' },
    { name: 'fxSmokeWater', base: 'waterRace', kind: 'water', parts: ['particles'], again: 'back', why: 'a water race looked back at: the white spray and the exhaust over the card\'s sea' },
    { name: 'fxSmokeNight', base: 'groundNight', kind: 'smoke', parts: ['particles'], again: 'back', why: 'a ground circuit at night looked back at: the pack\'s dust and exhaust lit by the racers\' headlamp and underglow (cone and range as the ground\'s pools), glowing in the beams; the star is down' },
    { name: 'fxSmokeTube', base: 'tubeFloor', kind: 'smoke', parts: ['particles'], again: 'back', why: 'the tube looked back along the line: the exhaust of the racers in the closed tube' },
  ].map((c) => {
    if (c.again) {
      const b = c.base === 'groundNight' ? (nightCircuit || by('groundCircuit')) : by(c.base); let v = null;
      if (c.name === 'fxSmokeTube') v = b && lookBack(drive(b, 90), c.name);
      else { v = fresh(b, c.name, c.again === 'close' ? 5 : 6); if (v && c.again === 'close') v.cam = { eye: [-4.2, 0.5, 0.8], look: [-30, -0.5, 1.4] }; }
      return v ? { ...c, shot: v } : null;
    }
    const b = c.override === 'night' ? (nightCircuit || by(c.base)) : c.override ? cloudy : by(c.base); return b ? { ...c, shot: c.kind === 'clouds' ? b : drive(b) } : null;
  }).filter(Boolean);
  const canvases = {};
  const canvasAt = (s, key) => canvases[`${key}:${s}`] || (canvases[`${key}:${s}`] = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * s), height: Math.round(H0 * s) }));
  const sw = new GraphicsRenderer(), gp = new GraphicsRenderer();
  /** One frame: how 'cpu' (RENDERER on SOFTWARE), 'off' (the card, effects not asked for) or 'on'; mod edits the options (an input taken away). */
  function frame(r, shot, s, how, key, mod = null, skip = null) {
    const gpu = how !== 'cpu', G = gpu ? gpuModels() : null, cost = G && G.cost;
    if (G) G.cost = COST.always;
    try {
      const c = canvasAt(s, key);
      let o = shot.session ? shot.opts(gpu, EQUAL_TUNE) : shot.opts(gpu);
      if (mod) o = mod(o);
      const t0 = performance.now();
      r.render(c.getContext('2d'), { ...o, post: { ...POST, gpu, ...(gpu ? { frame: true, ground: true, sea: true } : {}), raceFx: how === 'on', ...(how === 'on' && /smokeold/.test(location.search) ? { smokeOld: true } : {}), ...(skip ? { fxSkip: skip } : {}) } }, s);
      return performance.now() - t0;
    } finally { if (G) G.cost = cost; }
  }
  const snap = (r) => { const cap = r.capture(); return { bytes: cap || r.R.bytes.slice(), w: r.R.w, h: r.R.h, onCard: !!cap, frame: r.stats.gpuFrame ? { ...r.stats.gpuFrame } : null, ground: r.stats.gpuGround, sea: r.stats.gpuSea, fx: r.fxLast ? { ...r.fxLast } : null }; };
  /** Two pictures compared: the share of pixels within 8 levels, the mean error, and how many differ by more than `over`. */
  function compare(A, B, over = 8) {
    const n = A.w * A.h; let o8 = 0, sum = 0, ch = 0;
    for (let k = 0; k < n; k++) {
      const o = k * 4, d = Math.max(Math.abs(A.bytes[o] - B.bytes[o]), Math.abs(A.bytes[o + 1] - B.bytes[o + 1]), Math.abs(A.bytes[o + 2] - B.bytes[o + 2]));
      if (d <= 8) o8++; if (d > over) ch++; sum += (Math.abs(A.bytes[o] - B.bytes[o]) + Math.abs(A.bytes[o + 1] - B.bytes[o + 1]) + Math.abs(A.bytes[o + 2] - B.bytes[o + 2])) / 3;
    }
    return { n, le8: (100 * o8) / n, mean: sum / n, changed: ch, changedPct: (100 * ch) / n };
  }
  const warm = (r, sc, s, how, key, mod, skip) => { frame(r, sc.shot, s, how, key, mod, skip); frame(r, sc.shot, s, how, key, mod, skip); return snap(r); };
  /** One scene at one scale. */
  async function sceneAt(sc, s, reps) {
    const cpu = warm(sw, sc, s, 'cpu', 'cpu'), off = warm(gp, sc, s, 'off', 'off'), on = warm(gp, sc, s, 'on', 'on');
    const out = { scene: sc.name, kind: sc.kind, why: sc.why, s, w: on.w, h: on.h, onCard: on.onCard, cpuVsOff: compare(cpu, off), offVsOn: compare(off, on), on: { frame: on.frame, ground: on.ground, sea: on.sea, fx: on.fx }, off: { frame: off.frame } };
    // each effect on its own: the frame with that one effect left out (o.post.fxSkip) against the full one: the pixels it adds or changes
    out.parts = {};
    for (const part of sc.parts) { const m = (sc.mods || {})[part] || null, full = m ? warm(gp, sc, s, 'on', 'on3', m) : on, x = warm(gp, sc, s, 'on', 'on2', m, [part]); out.parts[part] = { ...compare(x, full, 4), frame: x.frame && { syncs: x.frame.syncs, readbacks: x.frame.readbacks } }; }
    if (sc.kind === 'clouds') { frame(gp, sc.shot, s, 'on', 'on'); out.cloudFx = gp.stats.gpuGround ? gp.stats.gpuGround.fx : null; }
    const t = { off: [], on: [] };
    for (let i = 0; i < reps; i++) { t.off.push(frame(gp, sc.shot, s, 'off', 'off')); t.on.push(frame(gp, sc.shot, s, 'on', 'on')); await tick(); }
    out.ms = { cpu: median([frame(sw, sc.shot, s, 'cpu', 'cpu'), frame(sw, sc.shot, s, 'cpu', 'cpu'), frame(sw, sc.shot, s, 'cpu', 'cpu')]), off: median(t.off), on: median(t.on) };
    return out;
  }
  async function run({ scales = [1, 2], reps = 3, only = null } = {}) {
    const decision = gpuDecide('gpu', location.search), results = [];
    if (decision.path !== 'gpu') return { decision, results };
    for (const sc of scenes) { if (only && !only.includes(sc.name)) continue; for (const s of scales) results.push(await sceneAt(sc, s, reps)); }
    return { decision, renderer: gpuDevice() && gpuDevice().probe.renderer, results };
  }
  /** A scene alone on the page, k times up: its id (which: 'cpu' the processor's, 'gp' the card's with the effects). */
  function picture(name, s, which, k = 1) {
    gpuDecide('gpu', location.search);
    const sc = scenes.find((x) => x.name === name), how = which === 'sw' ? 'cpu' : 'on';
    for (let i = 0; i < 2; i++) frame(how === 'cpu' ? sw : gp, sc.shot, s, how, which);
    const c = canvasAt(s, which), b = Object.assign(document.createElement('canvas'), { width: c.width * k, height: c.height * k });
    drawPicture(b.getContext('2d'), c, b.width, b.height, 0, 0, 'pixel');
    b.id = `fx-${name}-${which}-${s}-${k}`; b.style.width = `${c.width / s}px`; b.style.height = `${c.height / s}px`;
    let host = document.getElementById('xshots'); if (!host) { host = document.createElement('div'); host.id = 'xshots'; document.body.append(host); }
    host.append(b);
    return b.id;
  }
  function showAlone(id) {
    for (const c of document.querySelectorAll('#xshots > canvas')) c.style.display = c.id === id ? 'block' : 'none';
    const c = document.getElementById(id);
    Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: '9999' });
    return { w: parseFloat(c.style.width), h: parseFloat(c.style.height) };
  }
  /**
   * The particles' depth and place, on a frame of its own: a 64 x 36 picture, its left half a wall 5 m away, its right half far; a disc 2 m across 10 m ahead (behind the wall, in front of the far half), a line across.
   * The card must add the light on the far half only, and the disc's middle must be where the camera's axes put it (the pixel at the middle of the picture).
   */
  function depthCheck() {
    gpuDecide('gpu', location.search);
    const D = gpuFx(), dev = gpuDevice();
    if (!D) return null;
    const Fr = frameOf(dev), w = 64, h = 36;
    Fr.size(w, h);
    const R = { w, h, focal: 64, buf: new ArrayBuffer(w * h * 4), depth: new Float32Array(w * h) };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { R.depth[y * w + x] = x < w / 2 ? 1 / 5 : 1 / 100; new Uint8Array(R.buf).set([20, 20, 20, 255], (y * w + x) * 4); }
    Fr.where = 'cpu'; Fr.deferred = true; Fr.upload(R);
    const L = new FxList();
    L.begin({ p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] }, w, h, 64);
    L.disc([0, 0, 0.01], 3, [200, 200, 200], 1);
    L.line([-0.002, 0.008, 0.01], [0.002, 0.008, 0.01], [255, 255, 255], 1, false);
    const ok = D.particles(L), px = Fr.capture(), at = (x, y) => px[(y * w + x) * 4];
    Fr.deferred = false;
    let near = 0, far = 0, mid = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (at(x, y) > 21) { if (x < w / 2) near++; else far++; } }
    mid = at(w / 2, h / 2) + at(w / 2 - 1, h / 2 - 1) + at(w / 2 + 1, h / 2 + 1);
    // (the disc's middle straddles the wall at x = 32: the far half lit, the near half not; the line's pixels on the far side only)
    return { ok, near, far, mid, brightFar: at(w / 2 + 1, h / 2), darkNear: at(w / 2 - 2, h / 2), last: D.last };
  }
  /**
   * The smoke's own checks on a 64 x 36 frame of known pixels: the left half a wall 5 m away (the puff at 20 m is behind it), the right half far. A dark puff over a bright picture darkens it (alpha, not additive);
   * thin smoke leaves a dark picture dark; the wall's half is untouched; and over a one-pixel checker the thick haze snaps the picture to blocks (fewer neighbors differ), none where there is no smoke.
   */
  function smokeCheck() {
    gpuDecide('gpu', location.search);
    const D = gpuFx(), dev = gpuDevice();
    if (!D) return null;
    const Fr = frameOf(dev), w = 64, h = 36, S = 4;
    const run = (bg, puffs) => {
      Fr.size(w, h);
      const R = { w, h, focal: 64, buf: new ArrayBuffer(w * h * 4), depth: new Float32Array(w * h) };
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { R.depth[y * w + x] = x < w / 2 ? 1 / 5 : 1 / 100; new Uint8Array(R.buf).set([...bg(x, y), 255], (y * w + x) * 4); }
      Fr.where = 'cpu'; Fr.deferred = true; Fr.upload(R);
      const L = new FxList();
      L.begin({ p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] }, w, h, 64, 1);
      for (const q of puffs) L.smoke([0.0036, 0, 0.02], q.r, q.c, q.dens, q.seed ?? 0.3, 0.2, q.hot ?? 0, 0);
      const ok = D.particles(L), px = Fr.capture(); Fr.deferred = false;
      return { ok, px, at: (x, y) => px[(y * w + x) * 4], last: D.last };
    };
    const many = (n, c, dens) => Array.from({ length: n }, (_, i) => ({ r: 6, c, dens, seed: 0.1 + i * 0.37 }));
    const bright = () => [200, 200, 200], dark = () => [10, 10, 10], checker = (x, y) => ((x + y) & 1 ? [220, 220, 220] : [30, 30, 30]);
    const a = run(bright, many(6, [20, 20, 20], 1)), t = run(dark, many(1, [200, 200, 200], 0.08)), c0 = run(checker, []), c1 = run(checker, many(8, [120, 120, 120], 1));
    const diff = (r, x0, x1) => { let n = 0; for (let y = 12; y < 24; y++) for (let x = x0; x < x1; x++) if (Math.abs(r.at(x, y) - r.at(x + 1, y)) > 40) n++; return n; };
    let nearChanged = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w / 2 - 1; x++) if (Math.abs(a.at(x, y) - 200) > 1) nearChanged++;
    return { ok: a.ok && t.ok && c1.ok, darkened: 200 - a.at(w / 2 + 6, h / 2), thinMax: Math.max(...[...Array(w * h).keys()].map((k) => t.px[k * 4])), nearChanged, checkerPlain: diff(c0, 36, 56), checkerHaze: diff(c1, 36, 56), checkerFar: diff(c1, 58, 62), last: c1.last, S };
  }
  /**
   * The belt haze's pass against the processor's own loop (gpu-fx.js beltGain, render.js beltHaze's arithmetic) on a frame of known depths: the star ahead, a ramp of depths, the haze's numbers made strong; every pixel
   * within a level or two of the loop's, and the pixels where the loop adds light changed.
   */
  function beltCheck() {
    gpuDecide('gpu', location.search);
    const X = gpuPost(), dev = gpuDevice();
    if (!X) return null;
    const Fr = frameOf(dev), w = 96, h = 54, focal = 96;
    Fr.size(w, h);
    const R = { w, h, focal, buf: new ArrayBuffer(w * h * 4), depth: new Float32Array(w * h) };
    const B = { dens: 1, Lf: 0.95, Lr: 0.2, Lu: 0.2, c: [255, 240, 220], g: 0.6, ga: 1.36, K: 0.5, reach: 40, focal };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { R.depth[y * w + x] = x < 24 ? 0 : 1 / (3 + x * 0.5); new Uint8Array(R.buf).set([30, 40, 50, 255], (y * w + x) * 4); }
    Fr.where = 'cpu'; Fr.deferred = true; Fr.upload(R);
    X.beltHaze(Fr, B, focal);
    const px = Fr.capture(); Fr.deferred = false;
    let maxd = 0, changed = 0, bad = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const g = beltGain(B, (x + 0.5 - w / 2) / focal, -(y + 0.5 - h / 2) / focal, R.depth[y * w + x]), o = (y * w + x) * 4;
      for (let q = 0; q < 3; q++) { const want = Math.max(0, Math.min(255, Math.round([30, 40, 50][q] + B.c[q] * g))), d = Math.abs(px[o + q] - want); maxd = Math.max(maxd, d); if (d > 1) bad++; }
      if (g > 0) changed++;
    }
    return { maxd, bad, changed };
  }
  /** The ways back: the card lost under a frame that asked for the effects (the processor draws that frame: the same bytes as SOFTWARE's), and the gate (a software card does not ask for them unless ?gpufx=1). */
  async function lost() {
    const sc = scenes.find((x) => x.name === 'fxDay') || scenes[0];
    const diff = (A, B) => { let d = 0; for (let k = 0; k < A.bytes.length; k++) if (A.bytes[k] !== B.bytes[k]) d++; return d; };
    const same = () => { frame(sw, sc.shot, 1, 'cpu', 'cpu'); frame(gp, sc.shot, 1, 'on', 'on'); const A = snap(sw), G = snap(gp); return { diff: diff(A, { bytes: gp.R.bytes }), onCard: G.onCard, lostFlag: gp.stats.gpuFrame && gp.stats.gpuFrame.lost }; };
    const d0 = gpuDecide('gpu', ''), before = same(), dev = gpuDevice(), ext = dev.gl.getExtension('WEBGL_lose_context');
    ext.loseContext();
    const under = same();
    await new Promise((ok) => setTimeout(ok, 100));
    const d1 = gpuDecide('gpu', ''), between = same();
    ext.restoreContext();
    await new Promise((ok) => setTimeout(ok, 300));
    const d3 = gpuDecide('gpu', '');
    for (let i = 0; i < 2; i++) same();
    const after = same();
    return { d0: d0.path, before, under, between, decisionLost: d1, decisionRestored: d3, after, wanted: { real: gpuFxWanted({ path: 'gpu', softwareGpu: false }, ''), software: gpuFxWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu'), softwareAsked: gpuFxWanted({ path: 'gpu', softwareGpu: true }, '?renderer=gpu&gpufx=1'), onSoftware: gpuFxWanted({ path: 'software' }, '?gpufx=1') } };
  }
  window.parityFx = { smokeCheck, beltCheck, shotOf: (n) => scenes.find((x) => x.name === n).shot, run, picture, showAlone, depthCheck, beltCheck, lost, SCENES: scenes.map((s) => s.name), why: Object.fromEntries(scenes.map((s) => [s.name, s.why])) };
  window.parityFxReady = true;
}
