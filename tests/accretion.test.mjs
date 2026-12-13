// A black hole's accretion disk, traced through the bent light (src/flight/accretion.js, drawn by render.js blackHole):
// the photon paths' table, the disk's crossings (an edge-on view sees the band and the lensed far side), the beaming,
// the swirl, which holes have a disk (a lone one none, one with a companion a bright one, Sagittarius A* a faint ring), and
// the picture the renderer makes of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { bendTable, deflection, uAt, planeCrossings, makeView, traceRay, holeGas, halfHeight, gasParams, reachB, QUIET, B_CRIT, SWIRL, RS_ISCO } from '../src/flight/accretion.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { starsInCube } from '../src/space/milkyway.js';
import { getSystem } from '../src/space/system.js';
import { skyFor } from '../src/render/sky.js';
import { MW1_SEED } from '../src/space/world.js';
import { FOCAL } from '../src/render/celestial.js';
import { MENU_SCENES, stageOf } from '../src/flight/menustages.js';
import { stageSgrA } from '../src/flight/menustages2.js'; // (scene 6 is the pulsar now: its old painted stage is called by name, scenes 16 to 18 are built on it)

/** A view with the disk's normal up (z) and the eye `el` degrees above the plane, the picture's right along y, up in the x-z plane. */
const viewAt = (el, activity = 0.9, t = 5, spin = 1) => {
  const e = (el * Math.PI) / 180, c = [Math.cos(e), 0, Math.sin(e)], ex = [0, 1, 0], ey = [-Math.sin(e), 0, Math.cos(e)];
  return makeView({ activity, n: [0, 0, 1], spin, seed: 5 }, c, ex, ey, t);
};
const ray = (V, b, ux, uy) => { const o = [0, 0, 0, 1]; traceRay(V, b, ux, uy, o); return o; };
const lum = (o) => o[0] + o[1] + o[2];

test('the photon paths: the table reproduces the shadow, the weak-field bending and the closest approach', () => {
  const T = bendTable();
  assert.ok(Math.abs(B_CRIT - 2.598) < 0.001);
  assert.equal(deflection(2.5), Infinity, 'inside the shadow the ray falls in');
  assert.ok(Number.isFinite(deflection(2.7)) && deflection(2.7) > 2, 'just outside it winds round the hole');
  let prev = Infinity;
  for (const b of [2.7, 3, 4, 6, 10, 20, 40]) { const d = deflection(b); assert.ok(d < prev, `bending falls with b at ${b}`); prev = d; }
  // far out the bending is 2 rs/b (a little more: + 15π/16 / b²): b = 40 rs
  assert.ok(Math.abs(deflection(40) - (2 / 40 + (15 * Math.PI) / 16 / 1600)) < 0.003, `${deflection(40)}`);
  // the closest approach of the ray of b = 6: the top of u(φ) is where 1/b² = u² − u³
  let top = 0; for (let j = 0; j < 600; j++) top = Math.max(top, uAt(6, j * 0.0125));
  assert.ok(Math.abs(1 / 36 - (top * top - top ** 3)) < 2e-4, `u at closest ${top}`);
  assert.equal(uAt(6, 0), 0, 'starts at the eye (u = 0)');
  assert.ok(T.U.length === T.nb * (T.U.length / T.nb));
});

test('the disk\'s crossings: seen edge-on, a ray over the shadow reaches the far side of the disk, near-critical ones cross again', () => {
  // face-on: one crossing, at the ray's closest part
  const face = planeCrossings(10, 1, 0);
  assert.equal(face.length, 1); assert.ok(Math.abs(face[0].phi - Math.PI / 2) < 0.02 && face[0].r > 8 && face[0].r < 11);
  // edge-on (the eye in the disk's plane), a ray passing over the hole: the plane is crossed behind it, at φ = π, nearer the hole than b
  const edge = planeCrossings(4, 0, 1);
  assert.ok(edge.some((c) => Math.abs(c.phi - Math.PI) < 0.02 && c.r > RS_ISCO && c.r < 6), JSON.stringify(edge));
  // one just outside the shadow turns past 2π: a further crossing (the thin ring hugging the shadow)
  const ring = planeCrossings(2.62, 0, 1);
  assert.ok(ring.length >= 2 && ring.every((c) => c.r >= 1), JSON.stringify(ring));
  // inside the shadow they fall in before the far side
  assert.ok(planeCrossings(2.2, 0, 1).every((c) => c.r < 1.9 || c.phi < 3));
});

test('edge-on the disk is a bright band across, plus the lensed far side arched over and under the shadow; a flat sheet would vanish', () => {
  const V = viewAt(0.5);
  const band = lum(ray(V, 7, 1, 0)), bandL = lum(ray(V, 7, -1, 0));
  assert.ok(band > 0.3 && bandL > 0.1, `band ${band} ${bandL}`);
  const above = lum(ray(V, 4.2, 0, 1)), below = lum(ray(V, 4.2, 0, -1));
  assert.ok(above > 0.2 && below > 0.2, `far side over ${above} and under ${below} the shadow`);
  assert.ok(Math.abs(above - below) / (above + below) < 0.25, 'both about alike');
  assert.equal(ray(V, 4.2, 0, 1)[3] > 0 && ray(V, 4.2, 0, 1)[3] < 1, true, 'seen through its own gas, partly dimmed');
  assert.ok(lum(ray(V, reachB(0.9) + 2, 0, 1)) === 0, 'nothing out past the disk');
  // the shadow's middle: gas has not got in front of it, the ray ends in the horizon (its light all gas's own)
  assert.equal(ray(V, 1, 0, 1)[3], 0);
  // and from any angle there is a disk: tilted to 60° and face-on it is lit (a texture edge-on would show nothing)
  for (const el of [0.5, 15, 60, 88]) { const W = viewAt(el); let m = 0; for (let b = 3; b < 14; b += 0.5) for (const [ux, uy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) m = Math.max(m, lum(ray(W, b, ux, uy))); assert.ok(m > 0.5, `${el}°: ${m}`); }
});

test('the gas has thickness: it flares outward and is soft top and bottom', () => {
  // real thickness (more than a hair of a rs even at the inner edge), and flaring: thicker in proportion farther out
  assert.ok(halfHeight(0.9, 3) > 0.05, `${halfHeight(0.9, 3)}`);
  assert.ok(halfHeight(0.9, 15) / 15 > (halfHeight(0.9, 3) / 3) * 1.5, 'flares');
  assert.ok(halfHeight(QUIET, 5) / 5 > (halfHeight(0.9, 5) / 5) * 2, 'a quiet flow is thick');
  // soft: the light of rays running along the band falls off smoothly from the plane, with no step
  const V = viewAt(0.0001);
  const ys = []; for (let y = 0; y <= 2.4; y += 0.1) { const b = Math.hypot(8, y); ys.push(lum(ray(V, b, 8 / b, y / b))); }
  assert.ok(ys[0] > 0.2 && ys[ys.length - 1] < ys[0] * 0.3, 'bright in the plane, dim well off it');
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] > ys[i - 1] * 0.25 - 1e-6, `no hard edge at ${i}: ${ys[i - 1]} to ${ys[i]}`);
});

test('the side coming toward us is brighter and bluer (beaming), and both spin ways swap the sides', () => {
  for (const spin of [1, -1]) {
    const V = viewAt(60, 0.9, 5, spin), s = Math.hypot(V.sx, V.sy), tow = [(V.sx / s) * spin, (V.sy / s) * spin], away = [-tow[0], -tow[1]];
    let a = [0, 0, 0], r = [0, 0, 0];
    for (const b of [4, 5, 6, 8]) { const x = ray(V, b, ...tow), y = ray(V, b, ...away); for (let i = 0; i < 3; i++) { a[i] += x[i]; r[i] += y[i]; } }
    assert.ok(lum(a) > lum(r) * 1.4, `spin ${spin}: toward ${lum(a)}, away ${lum(r)}`);
    assert.ok(a[2] / lum(a) > r[2] / lum(r), 'and bluer');
  }
});

test('the streaks and clumps orbit at Keplerian rates: faster inward, so it slowly swirls', () => {
  assert.ok(SWIRL * 3 ** -1.5 > SWIRL * 6 ** -1.5 * 2.5, 'the inner gas turns more than twice as fast at half the radius');
  // the picture changes with time, the same view a few seconds on, and returns exactly for the same time
  const sum = (t) => { const V = viewAt(40, 0.9, t); let s = 0; for (let b = 3.2; b < 8; b += 0.4) for (let k = 0; k < 8; k++) s += ray(V, b, Math.cos(k), Math.sin(k))[0] * (1 + 0.1 * k); return s; };
  assert.ok(Math.abs(sum(5) - sum(8)) > 0.02 * sum(5), 'it moves');
  assert.equal(sum(5), sum(5));
  // (the shear is let go every 40 s: the pattern does not wind up for good)
  assert.ok(Math.abs(sum(5) - sum(45)) < 0.5 * sum(5));
});

test('which holes have what: a lone hole nothing, a hole with a companion star a bright disk, Sagittarius A* a faint ring', () => {
  const scene = (id) => systemScene(MW1_SEED, id, data.space, 0);
  const sgr = scene('real:sagittarius-a'), g = holeGas(sgr.star, sgr);
  assert.equal(g.activity, QUIET); assert.ok(Math.abs(Math.hypot(...g.n) - 1) < 1e-9);
  assert.ok(QUIET < 0.1);
  // generated holes by their own system: found in the core's cubes
  const lone = [], fed = [];
  for (let x = 1304; x <= 1308 && (lone.length < 3 || fed.length < 3); x++) for (let y = -4; y <= 4; y++) for (let z = -2; z <= 2; z++) for (const s of starsInCube(MW1_SEED, x, y, z, data.space)) if (s.cls === 'BH') { (getSystem(MW1_SEED, s.id, data.space).star.companion ? fed : lone).push(s.id); }
  assert.ok(lone.length >= 3 && fed.length >= 3, `${lone.length} lone, ${fed.length} with a companion`);
  for (const id of lone.slice(0, 10)) { const sc = scene(id); assert.equal(holeGas(sc.star, sc), null, `${id}: no disk`); }
  const acts = fed.slice(0, 10).map((id) => { const sc = scene(id), h = holeGas(sc.star, sc); assert.ok(h && h.activity >= 0.6 && h.activity <= 1, id); assert.deepEqual(h, holeGas(sc.star, sc), 'the same each time'); return h.activity; });
  assert.ok(new Set(acts).size > 1, 'seeded: they differ');
  // not a black hole: nothing; a stage's own activity and plane
  const sol = scene('real:sol'); assert.equal(holeGas(sol.star, sol), null);
  const st = { b: { cls: 'BH' }, activity: 0.95, diskN: [0, 3, 0] }, o = holeGas(st, lone[0] ? scene(lone[0]) : sgr);
  assert.equal(o.activity, 0.95); assert.deepEqual(o.n, [0, 1, 0]);
  // the quiet ring is dimmer, thicker and smaller than a feeding disk
  const q = gasParams(QUIET), f = gasParams(1);
  assert.ok(q.gain < f.gain * 0.25 && q.kh > f.kh * 2 && q.rOut < f.rOut * 0.6 && q.rOut > 5);
  const total = (a) => { const V = viewAt(50, a); let s = 0; for (let b = 3; b < reachB(a); b += 0.5) for (let k = 0; k < 12; k++) s += lum(ray(V, b, Math.cos(k * 0.52), Math.sin(k * 0.52))) * b; return s; };
  assert.ok(total(QUIET) > 0 && total(QUIET) < total(1) * 0.15, `${total(QUIET)} vs ${total(1)}`);
});

test('the renderer lays the traced gas over the lens: a disk lights pixels round a hole that a lone one leaves dark', () => {
  const sc = systemScene(MW1_SEED, 'real:sagittarius-a', data.space, 0); sc.wlead = 0;
  const star = sc.star, sky = skyFor(MW1_SEED, sc.sys, data.space);
  const L = 36, dist = (2.95 * star.b.mass * 3000) / Math.tan(L / FOCAL);
  const pic = (act) => {
    star.activity = act;
    const G = act ? holeGas(star, sc) : null, n = G ? G.n : [0, 0, 1];
    const a = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], p1 = v3.norm(v3.cross(n, a)), e = 0.35, c = v3.add(v3.mul(n, Math.sin(e)), v3.mul(p1, Math.cos(e)));
    const f = v3.mul(c, -1), r = v3.norm(v3.cross(f, n)), u = v3.cross(r, f), R = new SpaceRenderer();
    // (the sky off: only the gas and the lens's black are in the picture)
    const o = { scene: sc, sky: { ...sky, stars: [], nebulae: [], asterisms: [], band: { points: [], field: 0 } }, cam: { p: v3.add(star.c, v3.mul(c, dist)), f, r, u }, t: 3, orbits: false };
    R.render(null, o, 1); R.render(null, o, 1);
    let lit = 0, band = 0; const w = R.R.w, b = R.R.bytes;
    for (let y = 0; y < R.R.h; y++) for (let x = 0; x < w; x++) { const k = (y * w + x) * 4; if (b[k] + b[k + 1] + b[k + 2] > 90) { lit++; if (Math.abs(y - R.lens.cy) < 4) band++; } }
    return { lit, band, R };
  };
  const bright = pic(0.95), quiet = pic(QUIET);
  star.activity = undefined;
  assert.ok(bright.lit > 1500, `bright pixels ${bright.lit}`);
  assert.ok(bright.band > 100, 'the edge-on band across');
  assert.ok(quiet.lit < bright.lit * 0.3, `a quiet one is far dimmer: ${quiet.lit} against ${bright.lit}`);
  // the cost is held to a budget: a pass over the grid is spread over frames when the grid is large
  assert.ok(bright.R.stats.gasK >= 1 && bright.R.stats.gasK <= 8);
});

test('the menu scene 16: Sagittarius A* with the true disk, next to scene 6 with its painted one', () => {
  const i6 = MENU_SCENES.findIndex((s) => s.id === 'pulsar'), i16 = MENU_SCENES.findIndex((s) => s.id === 'sgratrue'); // (was 'sgra': scene 6 is the pulsar now, the old painted look is stageSgrA)
  assert.equal(i6, 5); assert.equal(i16, 15);
  const a = stageSgrA(data.space), b = stageOf(i16, data.space);
  assert.ok(a.scene.star.disk && !a.scene.star.activity, 'scene 6 keeps its painted disk');
  assert.ok(!b.scene.star.disk && b.scene.star.activity > 0.9, 'scene 16 has the flight\'s gas, fed');
  const G = holeGas(b.scene.star, b.scene);
  assert.ok(G && Math.abs(Math.hypot(...G.n) - 1) < 1e-9);
  const cam = b.camAt(0), toCam = v3.norm(v3.sub(cam.p, b.scene.star.c)), incl = Math.asin(Math.abs(v3.dot(G.n, toCam)));
  assert.ok(incl > 0.05 && incl < 0.35, `${(incl * 57.3).toFixed(1)}° off edge-on`);
  assert.equal(b.scene.sys.id, 'real:sagittarius-a');
});
