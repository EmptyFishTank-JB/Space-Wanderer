// The Blender-built models (src/models/) next to the hand-coded ones, drawn by the flight renderer on the card (run by node tools/hd-model-shots.mjs):
// each shot a function from the clock to the frame options, drawn with ?models=classic and ?models=hd (setModelsMode), at a render scale, and timed.
// window.hdShots: { SHOTS, draw(name, mode, scale) -> { png (data URL), ms, stats }, preview(id, w, h, yaw) -> data URL, ready }.
import { loadData } from '../src/load.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, advance, v3, groundUnder } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { skyFor } from '../src/render/sky.js';
import { CLASSES } from '../src/flight/traffic.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { gpuModels } from '../src/flight/gpu-models-draw.js';
import { COST } from '../src/flight/gpu-models.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { setModelsMode, loadHdModel, hdPolys, hdPreviewFaces, resetLodMemory } from '../src/models/index.js';
import { lodSettings } from '../src/models/hdm.js';
import { shipTypeMesh } from '../src/flight/models.js';
import { previewShip } from '../src/flight/preview.js';

const D2R = Math.PI / 180, cls = (id) => CLASSES.find((c) => c.id === id);
const POST = { fog: false, shafts: false, dof: 0, shadows: true, detail: true };
const data = await loadData();
await loadHdModel('courser');
await loadHdModel('control-tower').catch(() => null);
const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
advance(scene, sys.startMt);
const sky = skyFor(MW1_SEED, scene.sys, data.space), B = scene.byId;
function far(id, k, phase, nudge = 0.15) {
  const b = B[id], Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(Ld, [0, 0, 1]));
  const dir = v3.norm(v3.add(v3.mul(Ld, Math.cos(phase * D2R)), v3.mul(side, Math.sin(phase * D2R))));
  const p = v3.add(b.c, v3.mul(dir, b.R * k)), fr = ortho(v3.mul(dir, -1), [0, 0, 1]);
  return { p, ...ortho(v3.norm(v3.add(fr.f, v3.mul(fr.r, -nudge))), [0, 0, 1]) };
}
const ahead = (cam, r, u, f) => v3.add(cam.p, v3.mul(v3.add(v3.add(v3.mul(cam.r, r), v3.mul(cam.u, u)), v3.mul(cam.f, f)), 0.001));
const ship = (id, cam, r, u, f, yaw, pitch, extra = {}) => {
  // the ship's nose: toward the camera's right, turned by yaw (degrees) about up and pitch about the right
  const a = yaw * D2R, e = pitch * D2R;
  const dir = v3.norm(v3.add(v3.add(v3.mul(cam.r, Math.cos(a) * Math.cos(e)), v3.mul(cam.f, Math.sin(a) * Math.cos(e))), v3.mul(cam.u, Math.sin(e))));
  return { id, mesh: 'courser', p: ahead(cam, r, u, f), ...ortho(dir, cam.u), thrust: 0.8, fr: null, ...extra };
};
const shots = [];
{
  const cam = far('earth', 3.6, 55);
  shots.push({ name: 'chase', t: 12.5, opts: (t) => ({ scene, sky, cam, t, models: [ship('c', cam, 0, 4, 70, 35, 8)], orbits: false }) });
  shots.push({ name: 'chase-aft', t: 12.5, opts: (t) => ({ scene, sky, cam, t, models: [ship('c', cam, 0, 6, 62, -50, 12)], orbits: false }) });
  shots.push({ name: 'close', t: 12.5, opts: (t) => ({ scene, sky, cam, t, models: [ship('c', cam, 2, 5, 38, 28, 22)], orbits: false }) });
  shots.push({ name: 'far', t: 12.5, opts: (t) => ({ scene, sky, cam, t, models: [ship('c', cam, 0, 2, 260, 40, 5), ship('d', cam, 30, 9, 600, -30, 5)], orbits: false }) });
  const camH = far('earth', 3.6, 12); // (lit from behind the camera, as the concept render is)
  // the concept's own angle: the ship's nose toward the lower left of the picture, seen from above and ahead, near
  shots.push({ name: 'hero', t: 12.5, opts: (t) => ({ scene, sky, cam: camH, t, models: [ship('c', camH, 0, 1, 52, -145, -25, { gearDown: true })], orbits: false }) });
  shots.push({ name: 'hero-side', t: 12.5, opts: (t) => ({ scene, sky, cam: camH, t, models: [ship('c', camH, 0, 0, 56, -95, -8, { gearDown: true })], orbits: false }) });
  shots.push({ name: 'hero-rear', t: 12.5, opts: (t) => ({ scene, sky, cam: camH, t, models: [ship('c', camH, 0, 2, 52, 35, -20, { gearDown: true })], orbits: false }) });
  // a hover racer (assets/models/hover-racer, the quality bar) beside the Courser, the same distance, the same light
  shots.push({ name: 'with-racer', t: 12.5, opts: (t) => ({ scene, sky, cam: camH, t, models: [ship('c', camH, -9, 1, 74, -145, -22, { gearDown: true }), { id: 'rc', mesh: 'speeder', craft: 'hover-racer', p: ahead(camH, 17, -5, 72), ...ortho(v3.norm(v3.add(v3.mul(camH.r, -0.9), v3.mul(camH.f, -0.35))), camH.u), thrust: 0.5, fr: null }], orbits: false }) });
  // (the mirror fix: each flank square on and close, the stenciled MDW-04 must read left to right on both; the nose toward the camera's right shows the starboard side, turned half round the port)
  shots.push({ name: 'flank-stbd', t: 12.5, opts: (t) => ({ scene, sky, cam: camH, t, models: [ship('c', camH, 0, 0, 15, 0, 0, { gearDown: true })], orbits: false }) });
  shots.push({ name: 'flank-port', t: 12.5, opts: (t) => ({ scene, sky, cam: camH, t, models: [ship('c', camH, 0, 0, 15, 180, 0, { gearDown: true })], orbits: false }) });
  shots.push({ name: 'under', t: 12.5, opts: (t) => ({ scene, sky, cam, t, models: [ship('c', cam, 0, 7, 55, 20, -35, { gearDown: true })], orbits: false }) });
}
{
  // landed on Mars: gear down, on the ground, its feet at the surface
  const b = B.mars, up = v3.norm([0.3, 0.5, 0.8]), east = v3.norm(v3.cross([0, 0, 1], up)), at = v3.add(b.c, v3.mul(up, b.R)), g = groundUnder(scene, at);
  const surf = v3.add(b.c, v3.mul(up, b.R + g.h + 0.004)), fr = ortho(east, up);
  const eye = v3.add(v3.add(surf, v3.mul(up, 0.012)), v3.add(v3.mul(fr.f, -0.055), v3.mul(fr.r, 0.03)));
  const cam = { p: eye, ...ortho(v3.norm(v3.sub(v3.add(surf, v3.mul(up, 0.002)), eye)), up) };
  const m = { id: 'c', mesh: 'courser', p: surf, ...fr, gearDown: true, landed: true, thrust: 0, fr: { kind: 'spin', id: 'mars' } };
  shots.push({ name: 'landed', t: 12.5, opts: (t) => ({ scene, sky, cam, t, models: [m], lamps: [], orbits: false }) });
}
{
  // the settlement's control tower on Mars (the base's frame: x north, the tower at x 0..18, the pads behind it at x -180): near and from a distance
  const b = B.mars, up = v3.norm([0.3, 0.5, 0.8]), east = v3.norm(v3.cross([0, 0, 1], up)), at = v3.add(b.c, v3.mul(up, b.R)), g = groundUnder(scene, at);
  const surf = v3.add(b.c, v3.mul(up, b.R + g.h)), fr = ortho(east, up), base = { id: 'base', mesh: 'base', p: surf, ...fr, fr: { kind: 'spin', id: 'mars' } };
  const place = (fx, fy, fz, tx, ty, tz) => {
    const w = (x, y, z) => v3.add(surf, v3.mul(v3.add(v3.add(v3.mul(fr.f, x), v3.mul(fr.r, y)), v3.mul(up, z)), 0.001));
    const eye = w(fx, fy, fz);
    return { p: eye, ...ortho(v3.norm(v3.sub(w(tx, ty, tz), eye)), up) };
  };
  const c1 = place(-70, -55, 40, 9, 0, 55), c2 = place(-1400, -300, 120, 9, 0, 45), c3 = place(-30, -26, 6, 9, 0, 28);
  shots.push({ name: 'tower', t: 12.5, opts: (t) => ({ scene, sky, cam: c1, t, models: [base], lamps: [], orbits: false }) });
  shots.push({ name: 'tower-far', t: 12.5, opts: (t) => ({ scene, sky, cam: c2, t, models: [base], lamps: [], orbits: false }) });
  shots.push({ name: 'tower-foot', t: 12.5, opts: (t) => ({ scene, sky, cam: c3, t, models: [base], lamps: [], orbits: false }) });
}
const canv = {};
const rend = { classic: new GraphicsRenderer(), hd: new GraphicsRenderer() };
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
function frame(mode, shot, scale) {
  setModelsMode(mode);
  const G = gpuModels(), cost = G && G.cost;
  if (G) G.cost = COST.always;
  try {
    const key = `${scale}`;
    const c = canv[key] || (canv[key] = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * scale), height: Math.round(H0 * scale) }));
    const t0 = performance.now();
    rend[mode].render(c.getContext('2d'), { ...shot.opts(shot.t), post: { ...POST, gpu: true } }, scale);
    return { c, ms: performance.now() - t0, stats: rend[mode].stats };
  } finally { if (G) G.cost = cost; }
}
function draw(name, mode, scale = 3, reps = 5) {
  gpuDecide('gpu', location.search);
  const shot = shots.find((s) => s.name === name);
  let r = frame(mode, shot, scale); // (the first frame uploads the mesh)
  const ms = [];
  for (let i = 0; i < reps; i++) { r = frame(mode, shot, scale); ms.push(r.ms); }
  const st = r.stats, G = gpuModels(), S = G && G.store;
  const meshes = S ? [...S.meshes.values()].map((e) => ({ id: e.id, polys: e.nPolys, tris: e.tris, verts: e.nVerts, bytes: e.verts.byteLength + e.table.byteLength })) : [];
  return { png: r.c.toDataURL('image/png'), ms: median(ms), gpuScene: st && st.gpuScene ? { polys: st.gpuScene.polys, px: st.gpuScene.px, instances: st.gpuScene.instances, ok: st.gpuScene.ok } : null, gpuModels: st && st.gpuModels ? st.gpuModels : null,
    meshes, atlas: S ? S.atlas.entries.length : 0 };
}
/** A ship type turning in the shipyard's window (previewShip, 96 x 54 as the game's), classic or HD, k times up. */
function preview(id, mode, yaw, k = 6) {
  setModelsMode(mode);
  const faces = mode === 'hd' ? hdPreviewFaces(id) : shipTypeMesh(id);
  const w = 96, h = 54, t0 = performance.now(), bytes = previewShip(faces, w, h, yaw), ms = performance.now() - t0;
  const c = Object.assign(document.createElement('canvas'), { width: w * k, height: h * k }), s = Object.assign(document.createElement('canvas'), { width: w, height: h });
  s.getContext('2d').putImageData(new ImageData(bytes, w, h), 0, 0);
  const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(s, 0, 0, w * k, h * k);
  return { png: c.toDataURL('image/png'), ms, faces: faces.length };
}
/** Every mesh the card holds now: its polygons, triangles and bytes (the vertices and the poly records; the atlas is 4 bytes a texel besides). */
function meshes() { const G = gpuModels(), S = G && G.store; return S ? [...S.meshes.values()].map((e) => ({ id: e.id, tris: e.tris, bytes: e.verts.byteLength + e.table.byteLength })).concat([]) : []; }
/**
 * A fly-away: the ship at n distances (log spaced, from d0 to d1 m) along the view, its nose turned the same way, drawn with the world and without it; the ship's pixels are
 * what differs. Returns per frame the distance, the ship's length in pixels, the LOD plan, and the mean change of the ship's pixels from the last frame (luminance, 0..255).
 * cfg: { band, scale } = the crossfade band and the LOD size scale (band 0: a hard switch; scale 3.5: about the old policy's sizes).
 */
function flyaway(cfg, n = 40, d0 = 20, d1 = 20000, scale = 2, keep = false) {
  gpuDecide('gpu', location.search);
  setModelsMode('hd'); resetLodMemory();
  Object.assign(lodSettings, { band: 0.25, scale: 1 }, cfg);
  const cam = far('earth', 3.6, 55), rows = [], frames = [];
  let prev = null;
  for (let i = 0; i < n; i++) {
    const dm = d0 * Math.pow(d1 / d0, i / (n - 1)), mk = (ms) => ({ scene, sky, cam, t: 12.5, models: ms, orbits: false });
    const m = [{ ...ship('c', cam, 0, 0, dm, 35, 12), thrust: 0 }];
    const a = frameOf(mk(m), scale), b = frameOf(mk([]), scale);
    // the same frame with the finest LOD at every size (the oracle): how far the policy's picture is from it is the LOD's own doing, and a pop is a step in that
    const keepCfg = { band: lodSettings.band, scale: lodSettings.scale };
    Object.assign(lodSettings, { band: 0, scale: 1e-6 }); resetLodMemory();
    const o = frameOf(mk(m), scale);
    Object.assign(lodSettings, keepCfg); resetLodMemory();
    const lum = (d, k) => 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2];
    const mask = new Uint8Array(a.length / 4);
    let px = 0, x0 = 1e9, x1 = -1, ySum = 0;
    for (let k = 0; k < mask.length; k++) if (a[k * 4] !== b[k * 4] || a[k * 4 + 1] !== b[k * 4 + 1] || a[k * 4 + 2] !== b[k * 4 + 2]) { mask[k] = 1; px++; const x = k % Math.round(W0 * scale); ySum += Math.floor(k / Math.round(W0 * scale)); if (x < x0) x0 = x; if (x > x1) x1 = x; }
    let diff = null, dev = 0, cd = 0;
    for (let k = 0; k < mask.length; k++) if (mask[k] || (o[k * 4] !== b[k * 4] || o[k * 4 + 1] !== b[k * 4 + 1])) { dev += Math.abs(lum(a, k * 4) - lum(o, k * 4)); cd++; }
    dev = cd ? dev / cd : 0;
    if (prev) { let s = 0, c = 0; for (let k = 0; k < mask.length; k++) if (mask[k] || prev.mask[k]) { s += Math.abs(lum(a, k * 4) - lum(prev.a, k * 4)); c++; } diff = c ? s / c : 0; }
    rows.push({ dm: +dm.toFixed(1), shipPx: px, widthPx: x1 - x0 + 1, diff, dev });
    if (keep) frames.push({ dm, png: pngOf(a, scale), cx: px ? (x0 + x1) / 2 : 0, cy: px ? ySum / px : 0 });
    prev = { a, mask };
  }
  Object.assign(lodSettings, { band: 0.25, scale: 1 });
  return { rows, frames };
}
function frameOf(opts, scale) {
  const c = canv[`fl${scale}`] || (canv[`fl${scale}`] = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * scale), height: Math.round(H0 * scale) }));
  const ctx = c.getContext('2d');
  const G = gpuModels(), cost = G && G.cost;
  if (G) G.cost = COST.always;
  try { rend.hd.render(ctx, { ...opts, post: { ...POST, gpu: true } }, scale); } finally { if (G) G.cost = cost; }
  return ctx.getImageData(0, 0, c.width, c.height).data.slice();
}
function pngOf(data, scale) {
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * scale), height: Math.round(H0 * scale) });
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), c.width, c.height), 0, 0);
  return c.toDataURL('image/png');
}
window.hdShots = { flyaway, SHOTS: shots.map((s) => s.name), draw, preview, meshes, ready: true };
document.getElementById('status').textContent = 'ready';
