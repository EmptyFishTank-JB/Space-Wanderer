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
import { cityOf, siteHour } from '../src/city/site.js';
import { worldLights } from '../src/city/site.js';
import { FLAG } from '../src/city/gen.js';
import { lifeOf, pedestrians, railAt, trainAt, blimpAt, shipAt, LIFE } from '../src/city/life.js';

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
/** Turn the world to a local hour (0..24) of the port's day: scanned over one spin (the day is 25.2 h long). */
function timeForHour(h) {
  let best = null;
  for (let mt = 0; mt < 90720; mt += 120) { advance(scene, mt); const d = Math.abs(((siteHour(body, site) - h + 36) % 24) - 12); const e = d; if (!best || e < best.e) best = { mt, e }; }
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
  rend.render(ctx, { scene, sky, cam, t: opts.t ?? 12.5, orbits: false, translate: !!opts.translate, fov: opts.fov, post: { ...POST, ...(opts.post || {}), ...(window.cityShotsPost || {}) } }, 1);
  const ms = performance.now() - t0, s = rend.stats;
  return { ms: +ms.toFixed(1), city: s.gpuCity, life: s.gpuCityLife, hour: +siteHour(body, site).toFixed(2), frame: s.gpuFrame && { readbacks: s.gpuFrame.readbacks, uploads: s.gpuFrame.uploads, passes: s.gpuFrame.passes, tail: s.gpuFrame.tail }, ground: s.gpuGround && { ok: s.gpuGround.ok, reason: s.gpuGround.reason }, sunEl: +sunEl().toFixed(3), lights: s.gpuLights, smog: s.gpuSmog, syncs: s.gpuFrame && s.gpuFrame.syncs };
}
/** The first sign in the plan of a kind near the middle (to look at close up): { x, y, z, yaw, w, alien }. */
function signNear(pred) {
  return plan.signs.filter(pred).sort((a, b) => Math.hypot(a.x - 700, a.y - 100) - Math.hypot(b.x - 700, b.y - 100))[0];
}
/** Eye and target in front of a sign, d m off it, looking at it. */
const faceSign = (s, d) => ({ from: [s.x - Math.sin(s.yaw) * d, s.y + Math.cos(s.yaw) * d, s.z + 0.5], to: [s.x, s.y, s.z] });
// (the signs face along their local +y turned by yaw: outward = (-sin yaw, cos yaw); x north, y east)

// ── the city's life (job 2): the clock t (seconds) and the local hour pick what is out; each shot runs a few frames first so the cars settle ──
const life = lifeOf(plan);
const settle = (n, from, to, opts) => { for (let i = 0; i < n; i++) frame(from, to, { ...opts, t: opts.t - (n - i) * 1.5 }); return frame(from, to, opts); };
/** The first time from t0 on when train k's head is within `r` m of (x, y). */
function trainTime(k, x, y, r, t0 = 100) { for (let t = t0; t < t0 + 1200; t += 0.5) { const st = trainAt(life.rail, k, t), p = railAt(life.rail, st.s - 30); if (st.state === 'run' && Math.hypot(p.x - x, p.y - y) < r) return t; } return t0; }
function shipTime(pad, state, minLen, t0 = 0) { for (let t = t0; t < t0 + 4000; t += 2) { const s = shipAt(plan, plan.pads[pad], pad, t); if (s && s.state === state && s.cls.len >= minLen) return t + 6; } return t0; }
/** The clock time (from t0, a minute apart) at which the most cars stand in the view from `eye` along +x: a reset seeds the traffic from the minute. */
function bestMoment(eye, hour, t0) { let best = { t: t0, n: -1 }; for (let i = 0; i < 12; i++) { const t = t0 + i * 60; life.traffic.started = false; life.frame(t, hour, eye); const n = life.traffic.cars.filter((c) => { const q = c.a === 0 ? [c.u, 48 + c.d * 4.5] : [48 - c.d * 4.5, c.u]; return q[0] > eye[0] + 12 && q[0] < eye[0] + 190 && Math.abs(q[1] - eye[1]) < 14; }).length; if (n > best.n) best = { t, n }; } return best.t; }
const SHOTS = {
  lifeStreet: () => {
    timeForHour(19.0); const hr = siteHour(body, site), all = pedestrians(plan, hr, [560, 48, 2]).filter((q) => q.moving && Math.abs(q.y - 48) < 9 && q.x > 520 && q.x < 640);
    const q = all.sort((a, b) => a.x - b.x)[0] || { x: 580 }, eye = [q.x - 22, 48, 2.6];
    return settle(0, eye, [q.x + 60, 48, 6], { fov: 1.3, t: bestMoment(eye, hr, 1000) });
  },
  lifeJam: () => { timeForHour(8.2); return settle(0, [520, 48 + 96, 7], [1000, 48 + 96, 14], { fov: 1.2, t: 2000 }); },
  lifeAir: () => { timeForHour(20.2); return settle(0, [-120, -60, 430], [620, 120, 150], { t: 3000, fov: 1.5 }); },
  lifeRail: () => { timeForHour(19.6); const t = trainTime(0, 144, -300, 14, 3000), h = railAt(life.rail, trainAt(life.rail, 0, t).s); return settle(0, [h.x + 3, h.y + 46, 26], [h.x, h.y - 6, 14], { fov: 1.2, t }); },
  lifeBlimp: () => { timeForHour(20.4); const b = blimpAt(plan, 0, 4000); return settle(0, [b.x - 130, b.y - 130, b.z - 20], [b.x, b.y, b.z + 4], { fov: 1.0, t: 4000 }); },
  lifePort: () => { timeForHour(20.0); const t = shipTime(1, 'landed', 40, 0), p = plan.pads[1]; return settle(0, [p.x - 150, p.y - 100, 30], [p.x, p.y, 10], { t, fov: 1.3 }); },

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
  /** The same shot with the city's life left out (the city itself drawn): its frame numbers. */
  withoutLife: (name, n = 5) => { window.cityShotsPost = { cityLife: false }; try { SHOTS[name](); const a = []; let r; for (let i = 0; i < n; i++) { r = SHOTS[name](); a.push(r.ms); } a.sort((x, y) => x - y); return { median: a[a.length >> 1], frame: r.frame, city: r.city }; } finally { window.cityShotsPost = null; } },
  /** The same shot with the lights, the haze and the smoke left out (the city itself drawn): its frame numbers, for their own cost. */
  withoutLights: (name, n = 5) => { window.cityShotsPost = { lights: false, smog: false }; try { SHOTS[name](); const a = []; let r; for (let i = 0; i < n; i++) { r = SHOTS[name](); a.push(r.ms); } a.sort((x, y) => x - y); return { median: a[a.length >> 1], frame: r.frame }; } finally { window.cityShotsPost = null; } },
  without: (name, n = 5) => { const keep = scene.bases; scene.bases = []; try { SHOTS[name](); const a = []; let r; for (let i = 0; i < n; i++) { r = SHOTS[name](); a.push(r.ms); } a.sort((x, y) => x - y); return { median: a[a.length >> 1], frame: r.frame }; } finally { scene.bases = keep; } },
  /** Frame time, median of n draws of a shot (ms, SwiftShader). */
  time: (name, n = 5) => { SHOTS[name](); const a = []; for (let i = 0; i < n; i++) a.push(SHOTS[name]().ms); a.sort((x, y) => x - y); return a[a.length >> 1]; },
};

// ── city lights, smog and haze (job 3): the world from orbit and down the descent at night, the plumes by day, the dome at dusk, Earth's night ──
const solScene = systemScene(MW1_SEED, 'real:sol', data.space, 0), solSky = skyFor(MW1_SEED, solScene.sys, data.space), earth = solScene.byId.earth;
const star = (b) => v3.norm(v3.mul(b.c, -1));
/** One frame of any scene: the eye at `eye` (world km) looking at `at`, up the north of the body given. */
function shot(sc, skx, eye, at, up, opts = {}) {
  const d = v3.norm(v3.sub(at, eye)), cam = { p: eye, ...ortho(d, up) };
  const t0 = performance.now();
  rend.render(ctx, { scene: sc, sky: skx, cam, t: opts.t ?? 12.5, orbits: false, fov: opts.fov, post: { ...POST, ...(opts.post || {}), ...(window.cityShotsPost || {}) } }, 1);
  const ms = performance.now() - t0, s = rend.stats;
  return { ms: +ms.toFixed(1), lights: s.gpuLights, smog: s.gpuSmog, city: s.gpuCity, frame: s.gpuFrame && { readbacks: s.gpuFrame.readbacks, uploads: s.gpuFrame.uploads, passes: s.gpuFrame.passes }, syncs: s.gpuFrame && s.gpuFrame.syncs, sunEl: sc === scene ? +sunEl().toFixed(3) : null };
}
/** Orbit view of a world: from `dirW` (a world-frame unit direction from its middle) at `k` radii, looking at its middle. */
const orbitOf = (sc, skx, b, dirW, k, opts) => shot(sc, skx, v3.add(b.c, v3.mul(dirW, b.R * k)), b.c, b.axis, opts);
/** The time (mission seconds) when a body-fixed direction of a body in a scene has the star at `want` (sine of elevation), scanned over its day. */
function timeOf(sc, b, nb, want) {
  let best = null;
  for (let mt = 0; mt < 90000; mt += 300) { advance(sc, mt); const e = Math.abs(v3.dot(fromBody(b, nb), star(b)) - want); if (!best || e < best.e) best = { mt, e }; }
  advance(sc, best.mt);
  return best;
}
const stacks = plan.recs.filter((b) => b.flags & FLAG.stack);
const heavy = stacks.map((a) => ({ a, n: stacks.filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < 420).length })).sort((p, q) => q.n - p.n)[0].a;
const DESC = { 50: [[-70000, -22000, 50000], [500, 100, 0]], 10: [[-14000, -4500, 10000], [500, 100, 0]], 3: [[-4600, -1400, 3000], [500, 100, 0]] };
Object.assign(SHOTS, {
  lightsOrbit: () => { timeFor(-0.75, true); return orbitOf(scene, sky, body, upW(), 1.9); },
  lightsTerminator: () => { timeFor(0.0, true); const s = star(body), u = upW(), pr = v3.norm(v3.sub(u, v3.mul(s, v3.dot(u, s)))); return orbitOf(scene, sky, body, v3.norm(v3.add(v3.mul(pr, 0.96), v3.mul(v3.cross(s, [0, 0, 1]), 0.28))), 1.9); },
  lightsDescent50: () => { timeFor(-0.6, true); return frame(...DESC[50], { fov: 1.1 }); },
  lightsDescent10: () => { timeFor(-0.6, true); return frame(...DESC[10], { fov: 1.1 }); },
  lightsDescent3: () => { timeFor(-0.6, true); return frame(...DESC[3], { fov: 1.1 }); },
  smogDay: () => { timeFor(0.55, true); return frame([heavy.x - 520, heavy.y - 380, 150], [heavy.x, heavy.y, heavy.base + heavy.h + 70], { fov: 1.0, t: 400 }); },
  hazeDusk: () => { timeFor(-0.035, true); return frame([-5200, -2200, 900], [500, 100, 80], { fov: 1.0 }); },
  hazeInside: () => { timeFor(-0.03, true); return frame([300, 48, 120], [3400, 900, 40], { fov: 1.2 }); },
  earthNight: () => { const L = worldLights(earth, solScene.bases), top = L.sites[0]; timeOf(solScene, earth, top.dir, -0.7); return orbitOf(solScene, solSky, earth, fromBody(earth, top.dir), 2.7); },
});
/** The descent's light as a number: the sum of the picture's luminance (0..255 mean of the channels) at each distance along the approach (km from the middle), at night; a pop is a step in it. */
function sweep(kms, opts = {}) {
  timeFor(-0.6, true);
  const out = [], dir = [-14000, -4500, 10000], len = Math.hypot(...dir);
  for (const km of kms) {
    const k = (km * 1000) / len;
    frame(dir.map((v) => v * k), [500, 100, 0], { fov: 1.1, post: opts.post });
    const d = ctx.getImageData(0, 0, 320, 180).data;
    let sum = 0, bright = 0;
    for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += l; if (l > 90) bright++; }
    out.push({ km, sum: Math.round(sum), bright });
  }
  return out;
}
Object.assign(window.cityShots, { sweep, names: Object.keys(SHOTS), run: (n) => SHOTS[n](), earthLights: () => { const L = worldLights(earth, solScene.bases); return { sites: L.sites.length, towns: L.towns }; } });
window.cityShotsReady = true;
