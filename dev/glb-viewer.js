// The .glb loader's dev page (dev/glb-viewer.html; shots and numbers by node tools/glb-shots.mjs): a set of .glb files (exports/glb-test/<set>/, made
// by node tools/glb-export.mjs) drawn by the game's own flight renderer on the card, in the one GPU frame, at render scale 1 (320 x 180) unless ?scale=.
// Fly round it, or walk its zones (src/walk/glb-walk.js on its col_* floors and walls), and read what the streaming does on the panel.
//   ?set=stress|drum|ship (default stress)   ?dir=<a folder with a manifest.json, from the repository's root>   ?scene=space (Sol, beside Earth: the default) | mavis (in Mavis 1102's air where Sagan Spire floats: its
//   light per pixel and lightning)   ?scale=1..4   ?budget=<MB a frame of first uploads>   ?zonemb=<MB of zones kept>
// Keys: W/S A/D fly or walk, Q/E down/up (flying), arrows or mouse drag look, Shift fast, G walk/fly, 1-6 the set views, O open/shut the doors, L the
// lightning (mavis). window.glbView: { ready, set, views, view(name), frame(n, opts), step(...), stats(), shot(), walk(on), walker, fly } for the tool.
import { loadData } from '../src/load.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { gpuModels } from '../src/flight/gpu-models-draw.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, advance, v3 } from '../src/flight/world3d.js';
import { skyFor } from '../src/render/sky.js';
import { GlbSet, GLB_BUDGET } from '../src/models/glb/view.js';
import { GlbWalker } from '../src/walk/glb-walk.js';

const Q = new URLSearchParams(location.search), SET = Q.get('set') || 'stress', SCENE = Q.get('scene') || 'space', SCALE = +(Q.get('scale') || 1);
if (Q.get('budget')) GLB_BUDGET.uploadBytes = +Q.get('budget') * 1048576;
const status = document.getElementById('status'), panel = document.getElementById('panel');
const say = (s) => { status.textContent = s; };
const ortho = (f, u) => { f = v3.norm(f); const r = v3.norm(v3.cross(f, u)); return { f, r, u: v3.cross(r, f) }; };

const data = await loadData();
// ── the scene, and where the set stands in it (its frame: f fore, r starboard, u up) ──
let scene, sky, P, fr, post, mavisG = null;
if (SCENE === 'mavis') {
  const { stageOf } = await import('../src/flight/menustages.js');
  const { spireOf, spireWorld } = await import('../src/flight/aerostat.js');
  const S = stageOf(4, data.space), sky0 = skyFor(S.seed, S.scene.sys, data.space);
  scene = S.scene; sky = S.skyOf ? S.skyOf(sky0) : sky0;
  const sp = spireOf(scene), w = spireWorld(scene, sp);
  P = w.p; fr = { f: w.f, r: w.r, u: w.u }; mavisG = { b: sp.body, wt: S.mt0 || 0 };
  post = { gpu: true, frame: true, air: true, leftovers: true, airLight: true, fog: false, shafts: true, dof: 0, shadows: true, detail: true, tone: 'filmic' };
} else {
  const sys = getSystem(MW1_SEED, 'real:sol', data.space);
  scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt); advance(scene, sys.startMt);
  sky = skyFor(MW1_SEED, scene.sys, data.space);
  const e = scene.byId.earth, Ld = v3.norm(v3.mul(e.c, -1)), side = v3.norm(v3.cross(Ld, [0, 0, 1]));
  P = v3.add(e.c, v3.mul(v3.norm(v3.add(Ld, v3.mul(side, 0.8))), e.R * 3)); // (three radii out, the star to one side: the faces lit and shaded)
  fr = ortho(v3.norm(v3.cross([0, 0, 1], v3.norm(v3.sub(P, e.c)))), v3.norm(v3.sub(P, e.c))); // (its up away from Earth)
  post = { gpu: true, frame: true, fog: false, shafts: false, dof: 0, shadows: true, detail: true };
}
const local = (x, y, z) => v3.add(P, v3.mul(v3.add(v3.add(v3.mul(fr.f, x), v3.mul(fr.r, y)), v3.mul(fr.u, z)), 0.001));
const dirW = (d) => v3.norm(v3.add(v3.add(v3.mul(fr.f, d[0]), v3.mul(fr.r, d[1])), v3.mul(fr.u, d[2])));

// ── the set ──
const base = Q.get('dir') ? `../${Q.get('dir').replace(/^\/+|\/+$/g, '')}/` : `../exports/glb-test/${SET}/`; // (?dir=assets/stations/sagan-spire: any folder with a manifest.json)
const set = new GlbSet({ manifestUrl: `${base}manifest.json`, base, budget: Q.get('zonemb') ? { zoneBytes: +Q.get('zonemb') * 1048576 } : undefined });
const model = { id: 'glbset', mesh: 'glb', glb: set, p: P, ...fr, fr: null };
try { await set.ready; } catch (e) { say(`no set at ${base}: run node tools/glb-export.mjs (${e.message})`); throw e; }

// ── the eye: flying (a place and a heading in the set's frame) or walking ──
const fly = { p: [-2500, -1800, 900], yaw: 0.6, pitch: -0.2, speed: 400 };
const walker = new GlbWalker(() => set.collision(), (n) => set.doorOpen(n));
let walking = false;
const R0 = (set.manifest.radius || 300);
const views = {
  far: { p: [-R0 * 18, -R0 * 9, R0 * 3], at: [0, 0, 0] }, mid: { p: [-R0 * 4, -R0 * 2.4, R0 * 0.9], at: [0, 0, 0] }, near: { p: [-R0 * 0.9, -R0 * 0.75, R0 * 0.35], at: [0, 0, 0] },
  pad: { p: [330, 120, 60], at: [250 * Math.cos(Math.PI / 4), 250 * Math.sin(Math.PI / 4), 0] }, deck: { p: [120, -40, 8], at: [250, 0, -10] },
  hangarDoor: { p: [250, 0, -6], at: [250, 0, -40] },
};
function lookAt(v) { const d = v3.sub(v.at, v.p); fly.p = v.p.slice(); fly.yaw = Math.atan2(d[1], d[0]); fly.pitch = Math.atan2(d[2], Math.hypot(d[0], d[1])); walking = false; }
function camNow() {
  const e = walking ? walker.eye : fly.p, yaw = walking ? walker.yaw : fly.yaw, pitch = walking ? walker.pitch : fly.pitch;
  const d = [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)];
  return { p: local(e[0], e[1], e[2]), ...ortho(dirW(d), fr.u) };
}
/** Walk from a zone's spawn marker (yaw, pitch: the look; null keeps the marker's). A zone not loaded yet: the eye is put in its box (so it loads) and false comes back: call again. */
function walk(on, zone = null, yaw = null, pitch = 0) {
  if (!on) { walking = false; return true; }
  const sp = set.markers('spawn'), s = zone ? sp.find((m) => m.base === `spawn_${zone}`) : sp[0];
  if (!s) {
    const z = zone && set.manifest.zones.find((q) => q.name === zone);
    if (z) { fly.p = [(z.lo[0] + z.hi[0]) / 2, (z.lo[1] + z.hi[1]) / 2, z.lo[2] + 1.6]; walking = false; }
    return false;
  }
  walking = walker.place(s.p, yaw ?? s.yaw);
  walker.pitch = pitch;
  return walking;
}

// ── drawing ──
const rend = new GraphicsRenderer();
const cv = Object.assign(document.createElement('canvas'), { width: Math.round(W0 * SCALE), height: Math.round(H0 * SCALE) });
cv.style.width = `${Math.round(W0 * SCALE) * Math.max(1, Math.floor(960 / (W0 * SCALE)))}px`;
document.getElementById('view').appendChild(cv);
const ctx = cv.getContext('2d', { willReadFrequently: true });
let t = 40, last = null, bolts = false;
/** One frame: drawn, timed (sync: wait for the card at its end, which the next frame's numbers count as a stray readback; off for the readback count). */
function frame({ sync = true, dt = 1 / 60 } = {}) {
  const dec = gpuDecide('gpu', location.search);
  if (dec.path !== 'gpu') { say(`no card: ${dec.reason}`); return null; }
  t += dt;
  if (mavisG && !bolts) rend.bolts = [];
  const t0 = performance.now();
  rend.render(ctx, { scene, sky, cam: camNow(), t, wt: (mavisG ? mavisG.wt : 0) + t * 40, craft: null, models: [model], lamps: [], spots: [], rocks: [], beams: [], cockpit: null, orbits: false, halos: false, figures: false, rounds: [], impacts: [], booms: [], post }, SCALE);
  if (sync) ctx.getImageData(0, 0, 1, 1);
  const ms = performance.now() - t0, st = rend.stats, gf = st.gpuFrame, gs = st.gpuScene;
  last = { ms, passMs: st.gpuModels, glb: gs && gs.ok ? { ...(gpuModels().last || {}) } : null, scene: gs ? { instances: gs.instances, polys: gs.polys, draws: gs.draws, uploads: gs.meshUploads, bytesUp: gs.bytesUp } : null,
    frame: gf ? { readbacks: gf.readbacks, strays: gf.strays ? gf.strays.readbacks || 0 : 0, uploads: gf.uploads, tail: gf.tail, lost: gf.lost } : null, set: setStats() };
  return last;
}
function setStats() {
  const zones = [...set.zones.values()].map((z) => ({ name: z.name, state: z.state, mb: z.asset ? +(z.asset.bytes / 1048576).toFixed(1) : 0 }));
  return { cur: set.cur, visible: [...(set.visible || [])], lod: set.lodNow || null, zones, residentMB: +(set.zoneResident() / 1048576).toFixed(1), levels: set.levels.map((L) => L.state), loading: set.loading, errors: set.errors.slice(-3), dropped: set.dropped || 0, eye: set.eye ? set.eye.map((v) => +v.toFixed(1)) : null };
}

// ── controls ──
const keys = new Set();
addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if (e.key === 'g') walk(!walking, set.cur && set.cur !== 'outside' ? set.cur : null);
  if (e.key === 'o') for (const L of set.graph.links) if (L.door) set.setDoor(L.door, set.doorOpen(L.door) ? 0 : 1);
  if (e.key === 'l') bolts = !bolts;
  const v = Object.keys(views)[+e.key - 1];
  if (v) lookAt(views[v]);
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
let drag = null;
cv.addEventListener('mousedown', (e) => { drag = [e.clientX, e.clientY]; });
addEventListener('mouseup', () => { drag = null; });
addEventListener('mousemove', (e) => { if (!drag) return; const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; drag = [e.clientX, e.clientY]; const o = walking ? walker : fly; o.yaw += dx * 0.005; o.pitch = Math.max(-1.5, Math.min(1.5, o.pitch - dy * 0.005)); });
function steer(dt) {
  const k = (c) => (keys.has(c) ? 1 : 0), fast = keys.has('shift');
  const fwd = k('w') - k('s'), side = k('d') - k('a'), turn = k('arrowright') - k('arrowleft'), tilt = k('arrowup') - k('arrowdown');
  if (walking) { walker.step(dt, { fwd, side, run: fast, look: [turn * dt * 1.6, tilt * dt * 1.2] }); return; }
  fly.yaw += turn * dt * 1.2; fly.pitch = Math.max(-1.5, Math.min(1.5, fly.pitch + tilt * dt));
  const sp = fly.speed * (fast ? 8 : 1) * dt, d = [Math.cos(fly.yaw) * Math.cos(fly.pitch), Math.sin(fly.yaw) * Math.cos(fly.pitch), Math.sin(fly.pitch)], r = [-Math.sin(fly.yaw), Math.cos(fly.yaw), 0];
  for (let i = 0; i < 3; i++) fly.p[i] += (d[i] * fwd + r[i] * side) * sp;
  fly.p[2] += (k('e') - k('q')) * sp;
  fly.speed = Math.max(2, Math.min(2000, Math.hypot(...fly.p) / 6));
}
let live = !Q.has('tool'), prevT = performance.now();
function loop() {
  if (!live) return;
  const now = performance.now(), dt = Math.min(0.1, (now - prevT) / 1000);
  prevT = now;
  steer(dt);
  const r = frame({ sync: false, dt });
  if (r) panel.textContent = JSON.stringify({ ms: +r.ms.toFixed(1), pass: r.passMs, scene: r.scene, frame: r.frame, set: r.set, walking, walker: walking ? { x: +walker.x.toFixed(2), y: +walker.y.toFixed(2), z: +walker.z.toFixed(2) } : null }, null, 1);
  requestAnimationFrame(loop);
}
lookAt(views.far);
say(`${SET} in ${SCENE}: ${set.manifest.zones.length} zones, ${set.manifest.exterior.length} exterior levels. Keys: WASD QE, arrows, G walk, 1-6 views, O doors`);
window.glbView = {
  ready: true, set, views, walker, fly, SCALE,
  view: (n) => lookAt(views[n]), place: (p, yaw, pitch) => { fly.p = p.slice(); fly.yaw = yaw; fly.pitch = pitch; walking = false; }, walk, walking: () => walking,
  frame, steer: (dt, input) => { if (walking) return walker.step(dt, input); return null; },
  stats: setStats, log: () => set.log.slice(), live: (on) => { live = on; if (on) requestAnimationFrame(loop); },
  shot: () => cv.toDataURL('image/png'), gpu: () => { const d = gpuDevice(); return d && d.probe ? d.probe.renderer : null; },
  memory: () => (performance.memory ? { usedMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), totalMB: +(performance.memory.totalJSHeapSize / 1048576).toFixed(1) } : null),
  card: () => { const G = gpuModels(); if (!G) return null; let n = 0, bytes = 0; for (const [id] of G.meshes) if (id.startsWith('glb')) n++; return { glbMeshes: n, uploads: G.uploads, bytesUpMB: +(G.uploads.bytes / 1048576).toFixed(1), bytes }; },
  bolts: (on) => { bolts = on; },
};
if (live) requestAnimationFrame(loop);
