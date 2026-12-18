// The city generator's shots and checks (dev/city-shots.html, tools/city-shots.mjs): Port Merrow on Tamsin, drawn by the flight renderer on the card (one GPU frame),
// at a chosen time of day (the world turned until the star stands where the shot wants it), from a chosen place in the port's frame (x north, y east, z up, m).
import { loadData } from '../src/load.js';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, advance, v3, fromBody } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { skyFor } from '../src/render/sky.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { gpuDecide, gpuDevice } from '../src/render/gpu/context.js';
import { cityOf } from '../src/city/site.js';

const data = await loadData();
const at = mavisAt(MW1_SEED, data.space);
const scene = systemScene(MW1_SEED, at.systemId, data.space, 0);
const sky = skyFor(MW1_SEED, scene.sys, data.space);
const body = scene.byId.pw, site = scene.bases.find((b) => b.city);
const plan = cityOf(body, site);
const canvas = document.getElementById('c'), ctx = canvas.getContext('2d');
const decision = gpuDecide('gpu', location.search);
const rend = new GraphicsRenderer();

/** The star's sine of elevation over the port right now. */
const sunEl = () => v3.dot(fromBody(body, site.nb), v3.norm(v3.mul(body.c, -1)));
/** Turn the world to a time when the star is `want` (sine of elevation), falling (dusk) or rising: scanned over three days. */
function timeFor(want, falling) {
  let best = null;
  for (let mt = 0; mt < 3 * 86400; mt += 240) {
    advance(scene, mt);
    const a = sunEl(); advance(scene, mt + 240); const b = sunEl();
    if ((b < a) !== falling) continue;
    const err = Math.abs(a - want);
    if (!best || err < best.err) best = { mt, err };
  }
  advance(scene, best.mt);
  return best;
}
/** A point of the port's frame as world km. */
function world(x, y, z) {
  const up = fromBody(body, site.nb), f = fromBody(body, site.f), r = fromBody(body, site.r), P0 = v3.add(body.c, v3.mul(up, body.R + site.h));
  return v3.add(P0, v3.mul(v3.add(v3.add(v3.mul(f, x), v3.mul(r, y)), v3.mul(up, z)), 0.001));
}
const upW = () => fromBody(body, site.nb);
const POST = { fog: false, shafts: false, dof: 0, shadows: false, detail: true, gpu: true, frame: true, ground: true };

/** One frame: the eye at `from` looking at `to` (port frame, m); returns the card's numbers. opts: { translate, fov }. */
function frame(from, to, opts = {}) {
  const p = world(...from), d = v3.norm(v3.sub(world(...to), p)), cam = { p, ...ortho(d, upW()) };
  const t0 = performance.now();
  rend.render(ctx, { scene, sky, cam, t: opts.t ?? 12.5, orbits: false, translate: !!opts.translate, fov: opts.fov, post: { ...POST } }, 1);
  const ms = performance.now() - t0, s = rend.stats;
  return { ms: +ms.toFixed(1), city: s.gpuCity, frame: s.gpuFrame && { readbacks: s.gpuFrame.readbacks, uploads: s.gpuFrame.uploads, passes: s.gpuFrame.passes, tail: s.gpuFrame.tail }, ground: s.gpuGround && { ok: s.gpuGround.ok, reason: s.gpuGround.reason }, sunEl: +sunEl().toFixed(3) };
}
/** The first sign in the plan of a kind near the middle (to look at close up): { x, y, z, yaw, w, alien }. */
function signNear(pred) {
  return plan.signs.filter(pred).sort((a, b) => Math.hypot(a.x - 700, a.y - 100) - Math.hypot(b.x - 700, b.y - 100))[0];
}
/** Eye and target in front of a sign, d m off it, looking at it. */
const faceSign = (s, d) => ({ from: [s.x - Math.sin(s.yaw) * d, s.y + Math.cos(s.yaw) * d, s.z + 0.5], to: [s.x, s.y, s.z] });
// (the signs face along their local +y turned by yaw: outward = (-sin yaw, cos yaw); x north, y east)

const SHOTS = {
  night: () => { timeFor(-0.5, true); return frame([-3000, -900, 150], [500, 100, 100]); },
  dusk: () => { timeFor(-0.03, true); return frame([-3000, -900, 150], [500, 100, 100]); },
  day: () => { timeFor(0.55, true); return frame([-3000, -900, 150], [500, 100, 100]); },
  street: () => { timeFor(-0.5, true); return frame([100, 48, 2.6], [900, 48, 20], { fov: 1.3 }); },
  sign: () => { timeFor(-0.5, true); const s = signNear((q) => !q.alien && q.w < 14 && q.z < 8); const v = faceSign(s, 20); return frame(v.from, v.to, { fov: 0.9 }); },
  signAlien: () => { timeFor(-0.5, true); const s = signNear((q) => q.alien && q.z < 8); const v = faceSign(s, 16); return frame(v.from, v.to, { fov: 0.9 }); },
  signAlienTranslated: () => { timeFor(-0.5, true); const s = signNear((q) => q.alien && q.z < 8); const v = faceSign(s, 16); return frame(v.from, v.to, { fov: 0.9, translate: true }); },
  orbit: () => { timeFor(0.4, true); const up = upW(); const p = v3.add(body.c, v3.mul(up, body.R * 3.2)); const cam = { p, ...ortho(v3.mul(up, -1), [0, 0, 1]) }; rend.render(ctx, { scene, sky, cam, t: 12.5, orbits: false, post: { ...POST } }, 1); return { ms: 0, city: rend.stats.gpuCity }; },
};
window.cityShots = {
  decision, renderer: gpuDevice() && gpuDevice().probe.renderer, names: Object.keys(SHOTS), plan: { stats: plan.stats, districts: plan.districts, radius: plan.radius, signTexts: plan.signTexts.length },
  run: (name) => SHOTS[name](),
  /** The same shot with the city left out (the port's bases taken from the scene for the frame): its frame numbers, for the city's own cost. */
  without: (name, n = 5) => { const keep = scene.bases; scene.bases = []; try { SHOTS[name](); const a = []; let r; for (let i = 0; i < n; i++) { r = SHOTS[name](); a.push(r.ms); } a.sort((x, y) => x - y); return { median: a[a.length >> 1], frame: r.frame }; } finally { scene.bases = keep; } },
  /** Frame time, median of n draws of a shot (ms, SwiftShader). */
  time: (name, n = 5) => { SHOTS[name](); const a = []; for (let i = 0; i < n; i++) a.push(SHOTS[name]().ms); a.sort((x, y) => x - y); return a[a.length >> 1]; },
};
window.cityShotsReady = true;
