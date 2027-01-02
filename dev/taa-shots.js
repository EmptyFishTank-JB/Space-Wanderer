// TAA and temporal upscaling, measured (dev/taa-shots.html, run by node tools/taa-shots.mjs; docs/taa/README.md): the game's own flight renderer on the
// card through short flown paths (the camera moving and turning, ships and the rover moving in the world, the station turning, the clouds of a giant's
// air ahead), each drawn with the anti-aliasing off, FXAA, TAA, the 1X still mode, the upscale, and a reference drawn twice as fine and averaged down.
// window.taaShots: { SHOTS, run(shot, mode, o), time(shot, mode, o) }.
//   run   every frame's picture and three numbers: res (the change the motion does not explain: each pixel's point, from the reference's depth, found in
//         the last frame through its camera and its color there read; ripple-sweep.mjs's measure, over the pixels whose motion the reference itself
//         explains: shimmer, crawling edges, swimming noise), err (the mean difference from the reference: blur, ghosts and aliasing together), ghost
//         (the share of pixels more than 32 levels off the reference: trails and smears). The reference frame (and its depth) is read back: a measurement's.
//   time  the frame's time (median), each frame waited for (one pixel read back: the measurement's, not the game's).
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { frameOf } from '../src/render/gpu/frame.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { rotate, v3 } from '../src/flight/world3d.js';
import { taaPlan, upScaleOf } from '../src/render/taa.js';
import { fovRad } from '../src/render/fov.js';
import { groundShots } from './gpu-ground-shots.js';
import { modelShots } from './gpu-models-shots.js';
import { stageOf } from '../src/flight/menustages.js';
import { skyFor } from '../src/render/sky.js';
import { ortho } from '../src/flight/craft.js';

const data = await loadData();
const ground = await groundShots(data), models = await modelShots(data);
const POST = { gpu: true, frame: true, air: true, leftovers: true, airLight: true, fog: false, shafts: false, dof: 0, shadows: true, detail: true, tone: 'filmic' };

/** A camera moved v km/s along its own (fwd, right, up) and turned yaw rad/s about its up, s seconds on. */
function flown(cam, s, v = [0, 0, 0], yaw = 0) {
  const p = v3.add(cam.p, v3.add(v3.add(v3.mul(cam.f, v[0] * s), v3.mul(cam.r, v[1] * s)), v3.mul(cam.u, v[2] * s)));
  const a = yaw * s;
  return { ...cam, p, f: rotate(cam.f, cam.u, a), r: rotate(cam.r, cam.u, a), u: cam.u };
}
const byName = (list, n) => list.find((s) => s.name === n);
/** The shots: name -> { why, at(i) (frame i's options, 60 frames a second), post }. */
const SHOTS = {};
{
  const s = byName(ground, 'groundPlants');
  if (s) SHOTS.plants = { why: 'Earth\'s plateau, the plants and trees 3 m below: the camera sliding sideways 2 m/s and turning slowly (fine detail crawling)', post: {}, at: (i) => { const o = s.opts(); return { ...o, cam: flown(o.cam, i / 60, [0, 0.002, 0], 0.03), t: s.t + i / 60 }; } };
}
{
  const s = byName(ground, 'groundRover');
  if (s) SHOTS.rover = { why: 'the rover driving 5 m/s among boulders, the camera following it (a model moving with the camera, the ground streaming past)', post: {}, at: (i) => { const o = s.opts(); const d = (5 / 1000) * (i / 60), m = o.models[0]; return { ...o, cam: { ...o.cam, p: v3.add(o.cam.p, v3.mul(m.f, d)) }, models: [{ ...m, p: v3.add(m.p, v3.mul(m.f, d)) }], t: s.t + i / 60 }; } };
}
{
  const s = byName(models, 'stationApproach');
  if (s) SHOTS.station = { why: 'a drum station turning, its traffic moving, the camera drifting (menu scene 14)', post: s.post || {}, at: (i) => s.opts(s.t + i / 60) };
}
{
  const s = byName(models, 'dogfight');
  if (s) SHOTS.dogfight = { why: 'seven ships flying 80 m/s each along its nose over Earth, the camera flying 60 m/s and turning (fast models, edges against the sky)', post: s.post || {}, at: (i) => { const o = s.opts(s.t); const k = i / 60; return { ...o, cam: flown(o.cam, k, [0.06, 0, 0], 0.05), models: o.models.map((m) => ({ ...m, p: v3.add(m.p, v3.mul(m.f, 0.08 * k)) })), t: s.t + k }; } };
}
{
  // (Mavis 1102 alone, as dev/giant-shots.js builds it (that page builds six giants: too much memory beside the measurements): 25 km over its cloud tops where the star stands 0.3 high, looking 0.12 rad down)
  const S4 = stageOf(4, data.space), sky0 = skyFor(S4.seed, S4.scene.sys, data.space), b = S4.giant;
  const G = { scene: S4.scene, sky: S4.skyOf ? S4.skyOf(sky0) : sky0, wt: S4.mt0 || 0 };
  const Ld = v3.norm(v3.mul(b.c, -1)), ax = b.basis[2], side = v3.norm(v3.cross(ax, Ld)), n = v3.norm(v3.add(v3.mul(Ld, 0.3), v3.mul(side, Math.sqrt(1 - 0.09))));
  const east = v3.norm(v3.cross(ax, n)), fwd = v3.norm(v3.sub(v3.mul(east, Math.cos(0.12)), v3.mul(n, Math.sin(0.12))));
  const cam0 = { p: v3.add(b.c, v3.mul(n, b.R + 25)), ...ortho(fwd, n) };
  SHOTS.giant = { why: 'Mavis 1102\'s cloud tops 25 km below, flying 300 m/s over them (the air\'s ray march, its noise)', post: {}, at: (i) => ({ scene: G.scene, sky: G.sky, cam: flown(cam0, i / 60, [0.3, 0, 0], 0.01), t: 40 + i / 60, wt: G.wt + 40 * 40, craft: null, models: [], lamps: [], spots: [], rocks: [], beams: [], cockpit: null, orbits: false, halos: false, figures: false, rounds: [], impacts: [], booms: [], vel: [0, 0, 0] }) };
}

const cv = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const renderers = {};
/**
 * One frame of a shot in a mode, at an output scale (out): 'off', 'fxaa', 'taa' (TAA, the still mode at 1X), 'up' (drawn at upScaleOf(out, ratio), rebuilt at out),
 * 'ref' (drawn at 2 x out, nothing else: the reference). Returns the canvas holding the picture and the renderer.
 */
function frame(name, mode, i, o) {
  const S = SHOTS[name], out = o.out || 2, key = `${name}:${mode}:${out}:${o.ratio || ''}:${o.tag || ''}`;
  const R = renderers[key] || (renderers[key] = { r: new GraphicsRenderer(), cvs: {} });
  const ri = mode === 'up' ? upScaleOf(out, o.ratio || 0.5) : mode === 'ref' ? out * 2 : out;
  const W = Math.round(W0 * ri), H = Math.round(H0 * ri), Wo = Math.round(W0 * out), Ho = Math.round(H0 * out);
  const draw = R.cvs.draw || (R.cvs.draw = cv(W, H)), outCv = mode === 'up' ? R.cvs.out || (R.cvs.out = cv(Wo, Ho)) : draw;
  const plan = mode === 'taa' || mode === 'up' ? taaPlan({ aa: mode === 'taa' ? 'taa' : 'off', up: mode === 'up' ? out : 0, scale: ri, out, search: o.search || '' }) : null;
  const fx = { bloom: 0, fxaa: mode === 'fxaa', sharpen: false, motionBlur: 0, dt: 1 / 60, frame: (o.frame0 || 0) + i, quant: null, scale: mode === 'ref' ? ri : out, ssaa: null, taa: plan ? { ...plan, out: mode === 'up' ? { w: Wo, h: Ho, ctx: outCv.getContext('2d') } : null } : null };
  const opts = S.at(o.hold ? 0 : i); // (o.hold: the view held still, the jitter alone changing: how far the resolve converges)
  R.r.render(draw.getContext('2d'), { ...opts, post: { ...POST, ...S.post, fx } }, ri);
  return { canvas: outCv, r: R.r, cam: opts.cam, ri };
}
/** The frame's depth (1/z, m) as the card holds it, rows top down: a measurement's readback. */
function depthNow() {
  const dev = gpuDevice(), gl = dev.gl, F = frameOf(dev), s = F.read(), out = new Float32Array(F.w * F.h * 4);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.fb); gl.readBuffer(gl.COLOR_ATTACHMENT1);
  gl.readPixels(0, 0, F.w, F.h, gl.RGBA, gl.FLOAT, out);
  gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const z = new Float32Array(F.w * F.h);
  for (let k = 0; k < z.length; k++) z[k] = out[k * 4];
  return { z, w: F.w, h: F.h };
}
const pixels = (c) => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
/** The reference's picture averaged 2 x 2 down to the output, and its depth (the nearest of each 2 x 2). */
function shrink(d, D, Wo, Ho) {
  const W = Wo * 2, px = new Float32Array(Wo * Ho * 3), z = new Float32Array(Wo * Ho);
  for (let y = 0; y < Ho; y++) for (let x = 0; x < Wo; x++) {
    let r = 0, g = 0, b = 0, zz = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const k = ((2 * y + j) * W + 2 * x + i) * 4; r += d[k]; g += d[k + 1]; b += d[k + 2]; zz = Math.max(zz, D.z[(2 * y + j) * D.w + 2 * x + i]); }
    const o = y * Wo + x; px[o * 3] = r / 4; px[o * 3 + 1] = g / 4; px[o * 3 + 2] = b / 4; z[o] = zz;
  }
  return { px, z };
}
/** A picture's bytes as RGB floats. */
const rgbOf = (d) => { const n = d.length / 4, o = new Float32Array(n * 3); for (let k = 0; k < n; k++) { o[k * 3] = d[k * 4]; o[k * 3 + 1] = d[k * 4 + 1]; o[k * 3 + 2] = d[k * 4 + 2]; } return o; };
/** Each pixel's point (from depth z, camera cam at focal F, size W x H) found in the last frame's camera pc: its position there, or null off the picture. */
function backOf(x, y, iz, cam, pc, F, W, H) {
  const dx = (x + 0.5 - W / 2) / F, dy = -(y + 0.5 - H / 2) / F, D = v3.add(cam.f, v3.add(v3.mul(cam.r, dx), v3.mul(cam.u, dy)));
  const v = iz > 0 ? v3.sub(v3.add(v3.mul(cam.p, 1000), v3.mul(D, 1 / iz)), v3.mul(pc.p, 1000)) : D;
  const zf = v3.dot(v, pc.f);
  if (zf <= 0) return null;
  const px = (v3.dot(v, pc.r) / zf) * F + W / 2 - 0.5, py = -(v3.dot(v, pc.u) / zf) * F + H / 2 - 0.5;
  return px < 0 || py < 0 || px > W - 1.001 || py > H - 1.001 ? null : [px, py];
}
const bil = (img, W, px, py, c) => { const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, q = (iy * W + ix) * 3 + c; return (img[q] * (1 - fx) + img[q + 3] * fx) * (1 - fy) + (img[q + W * 3] * (1 - fx) + img[q + W * 3 + 3] * fx) * fy; };
const urlOf = (c) => c.toDataURL('image/png');

/**
 * A shot flown n frames in a mode at an output scale, each frame measured against the reference (o: { out, n, warm, ratio, search, every }). Returns
 * { rows: [{ i, res, err, ghost }], mean: { res, err, ghost }, urls (every `every`th frame: the picture, and the reference), taa (the last frame's stats.taa), card }.
 */
async function run(name, mode, o = {}) {
  if (!SHOTS[name]) return { error: `no shot ${name}` };
  const dec = gpuDecide('gpu', location.search);
  if (dec.path !== 'gpu') return { error: dec.reason };
  for (const k of Object.keys(renderers)) if (!k.startsWith(`${name}:`)) delete renderers[k]; // (another shot's renderers let go: their rasters and canvases, a page's memory)
  const out = o.out || 2, n = o.n || 40, warm = o.warm ?? 8, every = o.every || 0, Wo = Math.round(W0 * out), Ho = Math.round(H0 * out);
  const rows = [], urls = [];
  let prevT = null, prevR = null, prevCam = null, taa = null, hist = 0;
  for (let i = -warm; i < n; i++) {
    const R = frame(name, 'ref', i + warm, { ...o, out, frame0: 1000 });
    const rd = pixels(R.canvas), D = depthNow(), ref = shrink(rd, D, Wo, Ho);
    const T = frame(name, mode, i + warm, { ...o, out });
    const td = rgbOf(pixels(T.canvas));
    if (T.r.stats.taa) { taa = T.r.stats.taa; if (i >= 0 && taa.history) hist++; }
    const cam = R.cam, F = (160 / Math.tan(fovRad() / 2)) * out;
    if (i >= 0 && prevT) {
      let res = 0, cnt = 0, err = 0, ghost = 0;
      for (let y = 0; y < Ho; y++) for (let x = 0; x < Wo; x++) {
        const k = y * Wo + x;
        let e = 0;
        for (let c = 0; c < 3; c++) e += Math.abs(td[k * 3 + c] - ref.px[k * 3 + c]);
        err += e / 3; if (e / 3 > 32) ghost++;
        const b = backOf(x, y, ref.z[k], cam, prevCam, F, Wo, Ho);
        if (!b) continue;
        let er = 0, et = 0;
        for (let c = 0; c < 3; c++) { er += Math.abs(ref.px[k * 3 + c] - bil(prevR, Wo, b[0], b[1], c)); et += Math.abs(td[k * 3 + c] - bil(prevT, Wo, b[0], b[1], c)); }
        if (er / 3 > 6) continue; // (the reference's own change there is not the camera's: a moving thing, the sea's waves: left out)
        res += et / 3; cnt++;
      }
      rows.push({ i, res: cnt ? res / cnt : 0, err: err / (Wo * Ho), ghost: ghost / (Wo * Ho), explained: cnt / (Wo * Ho) });
    }
    if (every && i >= 0 && (i % every === 0 || i === n - 1)) urls.push({ i, url: urlOf(T.canvas), ref: (() => { const c = cv(Wo, Ho), x = c.getContext('2d'), im = x.createImageData(Wo, Ho); for (let k = 0; k < Wo * Ho; k++) { im.data[k * 4] = ref.px[k * 3]; im.data[k * 4 + 1] = ref.px[k * 3 + 1]; im.data[k * 4 + 2] = ref.px[k * 3 + 2]; im.data[k * 4 + 3] = 255; } x.putImageData(im, 0, 0); return urlOf(c); })() });
    prevT = td; prevR = ref.px; prevCam = cam;
    await new Promise((ok) => setTimeout(ok, 0));
  }
  const mean = (k) => rows.reduce((a, r) => a + r[k], 0) / Math.max(1, rows.length);
  return { rows, mean: { res: +mean('res').toFixed(3), err: +mean('err').toFixed(3), ghost: +(mean('ghost') * 100).toFixed(3), explained: +mean('explained').toFixed(3) }, urls, taa, history: hist, card: dec.probe && dec.probe.renderer };
}
/** The frame's time in a mode at an output scale (median of n after warm), each frame waited for. o: { out, n, warm, ratio, search }. */
async function time(name, mode, o = {}) {
  if (!SHOTS[name]) return { error: `no shot ${name}` };
  const dec = gpuDecide('gpu', location.search);
  if (dec.path !== 'gpu') return { error: dec.reason };
  const n = o.n || 20, warm = o.warm ?? 6, ms = [];
  let last = null;
  for (let i = 0; i < warm + n; i++) {
    const t0 = performance.now();
    const T = frame(name, mode, i, { ...o, tag: 'time' });
    T.canvas.getContext('2d', { willReadFrequently: false }).getImageData(0, 0, 1, 1); // (the card waited for: the time is the whole frame's)
    if (i >= warm) ms.push(performance.now() - t0);
    last = T;
    await new Promise((ok) => setTimeout(ok, 0));
  }
  ms.sort((a, b) => a - b);
  const f = last.r.stats.gpuFrame;
  return { ms: +ms[ms.length >> 1].toFixed(2), p90: +ms[Math.floor(ms.length * 0.9)].toFixed(2), drawn: [last.canvas.width, last.canvas.height, last.ri], taa: last.r.stats.taaMs ?? (last.r.stats.taa && last.r.stats.taa.ms), readbacks: f ? f.readbacks : null, passes: f ? f.passes : null, card: dec.probe && dec.probe.renderer };
}
window.taaShots = { SHOTS: Object.fromEntries(Object.entries(SHOTS).map(([k, v]) => [k, v.why])), run, time };
window.taaShotsReady = true;
