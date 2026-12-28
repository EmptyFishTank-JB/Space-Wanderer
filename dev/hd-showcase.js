// The HD showcase (tools/hd-showcase.mjs runs it; docs/hd-showcase/README.md): Mavis 1102's storm drawn by the game's own flight renderer at any render scale, the giant's
// air either the game's own (mode 'game') or the HD drawer's (mode 'hd': gpu-air-hd.js, a ray for every pixel, offline quality), averaged over jittered sub-frames.
// Nothing of the game's own path changes: the HD drawer is put in place of the game's air drawer on this page only (gpu-air-draw.js setGpuAirForTest), with no palette or dither.
// window.hdShow: { VIEWS, frame(o) }.
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { stageOf } from '../src/flight/menustages.js';
import { skyFor } from '../src/render/sky.js';
import { rotate, v3 } from '../src/flight/world3d.js';
import { weatherOf } from '../src/flight/atmosphere.js';
import { setGpuAirForTest } from '../src/flight/gpu-air-draw.js';
import { GpuAirHD } from '../src/flight/gpu-air-hd.js';

const data = await loadData();
const S = stageOf(4, data.space), sky0 = skyFor(S.seed, S.scene.sys, data.space);
const G = { scene: S.scene, sky: S.skyOf ? S.skyOf(sky0) : sky0, b: S.giant, wt: (S.mt0 || 0) };

/** The world direction of a place on the giant (lat, lon on its turning face). */
function dirAt(lat, lon) {
  const b = G.b, [e1, e2, ax] = b.basis, T0 = rotate(e1, ax, b.spin), T1 = rotate(e2, ax, b.spin);
  return v3.norm(v3.add(v3.add(v3.mul(T0, Math.cos(lat) * Math.cos(lon)), v3.mul(T1, Math.cos(lat) * Math.sin(lon))), v3.mul(ax, Math.sin(lat))));
}
/** The view's up (the giant's normal under the eye): over its storm (dlat, dlon in storm widths) or where the star stands mu high (as dev/giant-shots.js camAt). */
function normalOf(o) {
  const b = G.b, Ld = v3.norm(v3.mul(b.c, -1)), ax = b.basis[2], side = v3.norm(v3.cross(ax, Ld));
  if (o.storm) {
    const St = weatherOf(b).storm, mt = G.scene.mt ?? 0;
    return dirAt(St.latitude + (o.dlat || 0) * St.width, St.longitude + St.driftRadS * mt + (o.dlon || 0) * St.width);
  }
  const mu = o.mu ?? 0.6, sn = Math.sqrt(1 - mu * mu);
  return v3.norm(v3.add(v3.mul(Ld, mu), v3.mul(side, sn)));
}
/** A camera alt km over the normal n, looking pitch rad down, turned yaw from across the star's way (dev/giant-shots.js camAt); roll rad about the view. */
function camFrom(n, alt, yaw, pitch, roll = 0) {
  const b = G.b, Ld = v3.norm(v3.mul(b.c, -1));
  const toSun = v3.norm(v3.sub(Ld, v3.mul(n, v3.dot(Ld, n)))), fw0 = v3.norm(v3.cross(n, toSun));
  const fw = v3.norm(v3.add(v3.mul(fw0, Math.cos(yaw)), v3.mul(toSun, Math.sin(yaw))));
  const f = v3.norm(v3.add(v3.mul(fw, Math.cos(pitch)), v3.mul(n, -Math.sin(pitch))));
  let r = v3.norm(v3.cross(f, n)), u = v3.cross(r, f);
  if (roll) { const c = Math.cos(roll), s = Math.sin(roll), r2 = v3.add(v3.mul(r, c), v3.mul(u, s)); u = v3.sub(v3.mul(u, c), v3.mul(r, s)); r = r2; }
  return { p: v3.add(b.c, v3.mul(n, b.R + alt)), f, r, u, n, fw };
}
/** The six views (the coordinator's: storm tower, rings, low sun). */
const VIEWS = {
  rA: { alt: 8, storm: true, dlat: 1.3, pitch: -0.25, yaw: 1.4 },
  sD: { alt: 8, storm: true, dlat: 1.3, pitch: 0.03, yaw: 1.4 },
  rC: { alt: 10, storm: true, dlat: 1.5, pitch: -0.18, yaw: 2.0 },
  lA: { alt: 10, mu: 0.12, pitch: -0.03, yaw: 1.57 },
  lC: { alt: 15, mu: 0.25, pitch: -0.08, yaw: 1.3 },
  sB: { alt: 18, storm: true, dlat: 0.8, pitch: 0.1, yaw: -0.6 },
};
/**
 * The flythrough's camera at u (0..1): from beside the storm's tower (view sD) gliding past it, rising a little and turning up toward the rings (view rC's heading), km km along
 * the way at the start's heading (the great circle under it).
 */
function flyCam(u, km = 36) {
  const V = VIEWS.sD, n0 = normalOf(V), c0 = camFrom(n0, V.alt, V.yaw, 0);
  const e = u * u * (3 - 2 * u), s = km * u / G.b.R, side = 6 * e / G.b.R; // (eased turns; the glide at an even speed, drifting 6 km right to pass the tower, not through it)
  const r0 = v3.norm(v3.cross(c0.fw, n0)), n = v3.norm(v3.add(v3.add(v3.mul(n0, Math.cos(s)), v3.mul(c0.fw, Math.sin(s))), v3.mul(r0, side)));
  return camFrom(n, V.alt + 3.5 * e, V.yaw + (2.0 - V.yaw) * e, 0.03 + (-0.2 - 0.03) * e, 0.05 * Math.sin(Math.PI * u));
}
const POST = { gpu: true, frame: true, air: true, leftovers: true, airLight: true, fog: false, shafts: true, dof: 0, shadows: true, detail: true, tone: 'filmic' };
const renderer = new GraphicsRenderer();
let cv = null, hd = null;

/**
 * One picture: o { view (a name of VIEWS) | fly (0..1), scale (render scale: 6 is 1920 x 1080), mode 'hd' | 'game', subs (jittered sub-frames averaged), hd (the HD drawer's
 * settings over its defaults), t (s), warm (frames of the game's own air first, the cloud map and the rest settled) }. Returns { w, h, px (base64 RGBA bytes), star [x, y, in front], ms, stats }.
 */
async function frame(o = {}) {
  const decision = gpuDecide('gpu', location.search);
  if (decision.path !== 'gpu') return { error: decision.reason };
  if (!hd) { hd = new GpuAirHD(gpuDevice()); setGpuAirForTest(hd); }
  const sc = o.scale || 1, w = Math.round(W0 * sc), h = Math.round(H0 * sc);
  if (!cv || cv.width !== w || cv.height !== h) { cv?.remove(); cv = Object.assign(document.createElement('canvas'), { width: w, height: h }); document.body.appendChild(cv); }
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const cam = o.fly != null ? flyCam(o.fly, o.km) : (() => { const V = VIEWS[o.view]; return camFrom(normalOf(V), V.alt, V.yaw, V.pitch); })();
  const t = o.t ?? 40, post = { ...POST, ...(o.post || {}) };
  const draw = (tt) => renderer.render(ctx, { scene: G.scene, sky: G.sky, cam, t: tt, wt: G.wt + tt * 40, craft: null, models: [], lamps: [], spots: [], rocks: [], beams: [], cockpit: null, orbits: false, halos: false, figures: false, rounds: [], impacts: [], booms: [], vel: [0, 0, 0], post }, sc);
  hd.hd = { ...hd.hd, on: false };
  for (let i = 0; i < (o.warm ?? 2); i++) { draw(t - (o.warm ?? 2) + i); ctx.getImageData(0, 0, 1, 1); await new Promise((ok) => setTimeout(ok, 0)); }
  const subs = o.mode === 'hd' ? Math.max(1, o.subs || 1) : 1, acc = new Float32Array(w * h * 4), t0 = performance.now();
  const J = [[0, 0], [0.25, -0.25], [-0.25, 0.25], [0.375, 0.125], [-0.125, -0.375], [0.125, 0.375], [-0.375, -0.125], [0.0, 0.5], [0.5, 0]];
  for (let k = 0; k < subs; k++) {
    if (o.mode === 'hd') hd.hd = { ...hd.hd, ...(o.hd || {}), on: true, jitter: subs > 1 ? J[k % J.length] : [0, 0], seed: k + 1 };
    draw(t);
    const d = ctx.getImageData(0, 0, w, h).data;
    for (let i = 0; i < d.length; i++) acc[i] += d[i];
    await new Promise((ok) => setTimeout(ok, 0));
  }
  const ms = performance.now() - t0, out = new Uint8Array(w * h * 4);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(acc[i] / subs);
  // the star on the picture (for the glare the tool adds after): [x, y, in front]
  const Ld = v3.norm(v3.sub([0, 0, 0], cam.p)), z = v3.dot(Ld, cam.f), focal = renderer.R.focal;
  const star = [w / 2 + focal * v3.dot(Ld, cam.r) / z, h / 2 - focal * v3.dot(Ld, cam.u) / z, z > 0 ? 1 : 0];
  let bin = '';
  for (let i = 0; i < out.length; i += 0x8000) bin += String.fromCharCode.apply(null, out.subarray(i, i + 0x8000));
  return { w, h, px: btoa(bin), star, ms: Math.round(ms), stats: { hd: hd.hdStats, air: renderer.stats.gpuAir }, renderer: decision.probe && decision.probe.renderer };
}
window.hdShow = { VIEWS, frame };
window.hdShowReady = true;
