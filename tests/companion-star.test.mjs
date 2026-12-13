// The companion star a feeding black hole is eating (accretion.js companionSpec, companionView, streamShape; traceRay draws it,
// the card's shader the same: gpu-hole-glsl.js uCp): the star filling its Roche lobe, the gas stream from its inner tip (L1)
// curving into the disk's outer edge, all of it lensed with the gas. Where the stream starts and ends, that it is a function of
// the clock alone, that the lens bends it, that in flight it points at the real companion's own direction, and the numbers the
// card is handed. (The card against the processor, pixel by pixel, is tools/gpu-parity.mjs: holeFeedingStream, holeMenuFeeding.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { starsInCube } from '../src/space/milkyway.js';
import { getSystem } from '../src/space/system.js';
import { MW1_SEED } from '../src/space/world.js';
import { MENU_SCENES, stageOf } from '../src/flight/menustages.js';
import { FEEDING_SHOT } from '../src/flight/menustages2.js';
import { planetAt } from '../src/flight/menurender.js'; // (the planet is back in scene 18)
import {
  holeGas, makeView, traceRay, gasParams, planeBasis, companionSpec, companionView, streamShape, streamEdge, starRadius, reachOf, jetImages, bendTable,
  COMP_NS, COMP_VEC4, COMP_A, COMP_TIP, COMP_TILT, STREAM_EDGE, B_CRIT, SWIRL,
} from '../src/flight/accretion.js';
import { HOLE_FS, HOLE_FLOATS, HOLE_VEC4 } from '../src/flight/gpu-hole-glsl.js';
import { planHole, packHole, AT } from '../src/flight/gpu-hole.js';

const FEED = 'mw1:-1.-1.-1.32';
/** A fed hole of a stage's own: the disk in the plane z = 0, a companion at plane angle ang, and the eye el degrees over the plane (square axes, as render.js gasView). */
function view(ang, el = 20, t = 3, extra = {}) {
  const st = { b: { cls: 'BH', mass: 10 }, activity: 0.9, diskN: [0, 0, 1], diskSpin: 1, diskStyle: 'feeding', menuCompanion: { ang, ...extra } };
  const G = holeGas(st, null), e = (el * Math.PI) / 180, c = [Math.cos(e), 0, Math.sin(e)], ex = [0, 1, 0], ey = v3.cross(c, ex);
  return { G, c, ex, ey, V: makeView(G, c, ex, ey, t) };
}
/** The block as packHole writes it for a view V (float64, to see it before the float32 cast). */
const plan = (V, L = 24, cx = 160, cy = 90) => planHole({ W: 320, H: 180, cx, cy, L, iz: 1e-6, izNear: 2e-6, t: V.t, V, jets: false });
const pack = (V, L, cx, cy) => packHole(plan(V, L, cx, cy), false, new Float64Array(HOLE_FLOATS));

test('the stream starts at the star\'s L1 tip and ends at the disk\'s outer edge', () => {
  for (const [ang, el] of [[0, 20], [2.1, 35], [-1.3, 10]]) {
    const { G, V } = view(ang, el), C = V.cp, P = V.P, th = Math.atan2(C[2], C[1]), a = C[3], Rs = C[4], r1 = C[7];
    assert.equal(G.comp.a, COMP_A);
    // the tip: where the star's surface toward the hole meets the line to the hole (the surface there is Rs (1 + tip)), and the stream's first sample is there
    const tip = Rs * (1 + COMP_TIP);
    assert.ok(Math.abs(starRadius(Rs, COMP_TIP, 1) - tip) < 1e-12 && starRadius(Rs, COMP_TIP, 0) === Rs, 'a teardrop: pulled out toward the hole only');
    assert.ok(starRadius(Rs, COMP_TIP, -1) < starRadius(Rs, COMP_TIP, 1) * 0.75, 'the back is round');
    assert.ok(Math.abs(r1 - (a - tip)) < 1e-9, 'L1 is the tip\'s distance from the hole');
    const s0 = 5 * 4, tipPt = [r1 * Math.cos(th), r1 * Math.sin(th)];
    assert.ok(Math.abs(C[s0] - Math.cos(th)) < 1e-12 && Math.abs(C[s0 + 1] - Math.sin(th)) < 1e-12, 'the stream leaves along the line from the hole through the star');
    assert.ok(Math.hypot(tipPt[0] - a * Math.cos(th), tipPt[1] - a * Math.sin(th)) - tip < 1e-9, 'its first point is the star\'s tip');
    // the end: on the disk's outer edge (0.7 of the gas's reach), where the hot spot is; the stream has come round ahead of the star
    const k = (5 + COMP_NS - 1) * 4, rEnd = C[12], dir = [C[k], C[k + 1]];
    assert.ok(Math.abs(rEnd - STREAM_EDGE * P.rOut) < 1e-9 && rEnd === streamEdge(P));
    assert.ok(Math.abs(Math.hypot(C[16], C[17]) - rEnd) < 1e-9, 'the hot spot is at that radius');
    assert.ok(Math.abs(C[16] / rEnd - dir[0]) < 1e-9 && Math.abs(C[17] / rEnd - dir[1]) < 1e-9, 'and at the end of the stream');
    const ahead = Math.atan2(dir[1], dir[0]) - th, wrapped = Math.atan2(Math.sin(ahead), Math.cos(ahead));
    assert.ok(wrapped > 0.15 && wrapped < 1.2, `the stream curves forward, the way the pair turns: ${wrapped.toFixed(2)} rad`);
    assert.ok(rEnd < P.rOut && rEnd > P.rOut * 0.5 && r1 > P.rOut, 'it runs from outside the disk to its edge');
    // the shape itself: radius falls steadily, the width grows, the length along it grows
    const S = streamShape(a, r1, rEnd);
    for (let i = 1; i < COMP_NS; i++) { assert.ok(S.psi[i] >= S.psi[i - 1] - 1e-9 && S.s[i] > S.s[i - 1] && S.w[i] > 0); }
    assert.ok(S.s[COMP_NS - 1] > 10, `${S.s[COMP_NS - 1].toFixed(1)} rs long`);
  }
});

test('the stream is deterministic over time: a function of the clock alone, the star turning at the disk\'s own rate there, the clumps running in', () => {
  const g = view(0.7, 20, 0), at = (t) => makeView(g.G, g.c, g.ex, g.ey, t);
  for (const t of [0, 1.7, 33.3, 250]) assert.deepEqual([...at(t).cp], [...at(t).cp], 'the same clock, the same numbers');
  // (asking in another order changes nothing: nothing is kept between calls but the cached shape)
  const a = [...at(50).cp]; at(7); at(300); assert.deepEqual([...at(50).cp], a);
  // the star goes round at its own pair's rate (the stage's omega: here 0.0035 rad/s) and the stream with it; the stream's shape in the star's frame is fixed
  const w = g.G.comp.omega = 0.0035, v0 = makeView(g.G, g.c, g.ex, g.ey, 0).cp, v1 = makeView(g.G, g.c, g.ex, g.ey, 100).cp;
  const th = (c) => Math.atan2(c[2], c[1]);
  assert.ok(Math.abs(th(v1) - th(v0) - 100 * w) < 1e-9, 'the star\'s angle runs with the clock');
  for (let i = 0; i < COMP_NS; i++) {
    const k = (5 + i) * 4, rel0 = Math.atan2(v0[k + 1], v0[k]) - th(v0), rel1 = Math.atan2(v1[k + 1], v1[k]) - th(v1);
    assert.ok(Math.abs(Math.atan2(Math.sin(rel1 - rel0), Math.cos(rel1 - rel0))) < 1e-9 && v0[k + 2] === v1[k + 2] && v0[k + 3] === v1[k + 3], `sample ${i}: the same in the star's frame`);
  }
  // the clumps: the phase is t over 2.1 s round a turn, and the light at a point of the stream changes with it (moving in along it)
  const ph = (t) => makeView(g.G, g.c, g.ex, g.ey, t).cp[14];
  assert.ok(Math.abs(ph(1.05) - 0.5) < 1e-12 && ph(0) === 0);
  assert.ok(Math.abs(ph(2.1 + 0.3) - ph(0.3)) < 1e-9, 'periodic');
  // (the light of one ray through the middle of the stream swings as the clumps pass)
  const g2 = view(Math.PI, 90, 0, { omega: 0 }), th2 = Math.atan2(g2.V.cp[2], g2.V.cp[1]), out = [0, 0, 0, 1], lights = [];
  const S = streamShape(g2.V.cp[3], g2.V.cp[7], g2.V.cp[12]), i = 6, r = g2.V.cp[7] + (g2.V.cp[12] - g2.V.cp[7]) * (i / (COMP_NS - 1)), an = th2 + S.psi[i];
  const Pa = r * Math.cos(an), Pb = r * Math.sin(an), X = Pa * g2.V.x1 + Pb * g2.V.x2, Y = Pa * g2.V.y1 + Pb * g2.V.y2, b = Math.hypot(X, Y);
  for (let t = 0; t < 2.1; t += 0.1) { const Vt = makeView(g2.G, g2.c, g2.ex, g2.ey, t); traceRay(Vt, b, X / b, Y / b, out); lights.push(out[0] + out[1] + out[2]); }
  assert.ok(Math.max(...lights) > 1.4 * Math.min(...lights) && Math.min(...lights) > 0, `clumps pass: ${Math.min(...lights).toFixed(3)} to ${Math.max(...lights).toFixed(3)}`);
});

test('the stream is lensed: a point of it behind the hole is seen where the photon paths put it, bent far from where flat space would, and the rays there carry its light', () => {
  const T = bendTable();
  // the star on the far side of the hole from the eye, the eye 12 degrees over the plane
  const pb = planeBasis([0, 0, 1]), cEye = [Math.cos(0.2094), 0, Math.sin(0.2094)], back = Math.atan2(-v3.dot(cEye, pb[1]), -v3.dot(cEye, pb[0]));
  const { V, c, ex, ey } = view(back, 12, 2), C = V.cp, th = Math.atan2(C[2], C[1]), S = streamShape(C[3], C[7], C[12]);
  const dirs = [];
  for (const i of [8, 12, 16, 20]) {
    const r = C[7] + (C[12] - C[7]) * (i / (COMP_NS - 1)), an = th + S.psi[i], pw = [r * Math.cos(an), r * Math.sin(an), 0]; // (the plane is z = 0 and p1, p2 are the plane's own axes: here x and y up to the basis)
    const [p1, p2] = planeBasis(V.n), world = v3.add(v3.mul(p1, pw[0]), v3.mul(p2, pw[1])), cosPsi = v3.dot(world, c) / r, psi = Math.acos(cosPsi);
    assert.ok(cosPsi < -0.5, `behind the hole (psi ${psi.toFixed(2)})`);
    const [b1] = jetImages(r, psi, T), flat = r * Math.sin(psi);
    assert.ok(Number.isFinite(b1) && b1 > B_CRIT, 'the direct image is outside the shadow');
    assert.ok(b1 > flat * 1.25 + 1, `bent outward: seen at b ${b1.toFixed(1)}, flat space has it at ${flat.toFixed(1)}`);
    dirs.push({ r, psi, b1, flat, ux: v3.dot(world, ex) / Math.max(1e-9, r * Math.sin(psi)), uy: v3.dot(world, ey) / Math.max(1e-9, r * Math.sin(psi)) });
  }
  // the traced rays agree: at the lensed place the stream's light is there, and with the companion taken away (the same view without cp) it is not
  const out = [0, 0, 0, 1], Vn = { ...V, cp: null }, outN = [0, 0, 0, 1];
  let hits = 0;
  for (const d of dirs) {
    traceRay(V, d.b1, d.ux, d.uy, out); traceRay(Vn, d.b1, d.ux, d.uy, outN);
    const gain = out[0] + out[1] + out[2] - (outN[0] + outN[1] + outN[2]);
    if (gain > 0.05) hits++;
  }
  assert.ok(hits >= 3, `${hits} of ${dirs.length} lensed images of the stream carry its light`);
  // and the star: its tip's direct image is lensed too, so with the same eye and the star behind the hole, no pixel at the flat-space place of the star's middle shows it
  const rs = C[3], psi = Math.acos(v3.dot(v3.add(v3.mul(planeBasis(V.n)[0], rs * Math.cos(th)), v3.mul(planeBasis(V.n)[1], rs * Math.sin(th))), c) / rs), [bs] = jetImages(rs, psi, T);
  assert.ok(bs > rs * Math.sin(psi) + 2, `the star's own image is bent out: b ${bs.toFixed(1)} against ${(rs * Math.sin(psi)).toFixed(1)}`);
});

/** Fed holes with a companion, from the core's cubes (as accretion.test.mjs finds them). */
function fedIds(n) {
  const ids = [];
  for (let x = 1304; x <= 1308 && ids.length < n; x++) for (let y = -4; y <= 4 && ids.length < n; y++) for (let z = -2; z <= 2 && ids.length < n; z++) for (const s of starsInCube(MW1_SEED, x, y, z, data.space)) if (s.cls === 'BH' && getSystem(MW1_SEED, s.id, data.space).star.companion) ids.push(s.id);
  return ids.slice(0, n);
}
test('in flight the star and its stream are toward the companion\'s real direction, in its real class\'s light, with the disk lying (nearly) in the plane they orbit in', () => {
  const ids = [FEED, ...fedIds(5)];
  assert.ok(ids.length >= 4);
  const seen = new Set();
  for (const id of ids) {
    const sc = systemScene(MW1_SEED, id, data.space, 0), star = sc.star, real = star.b.companion, G = holeGas(star, sc);
    assert.ok(real && G && G.style === 'feeding' && G.comp, `${id}: a fed hole with a companion`);
    seen.add(real.cls);
    assert.equal(G.comp.cls, real.cls);
    assert.deepEqual(G.comp.dir, [Math.cos(real.angle), Math.sin(real.angle), 0], 'its direction is the real one');
    // the colour: the class's own (the sky's point of it), normalised to its brightest channel
    const m = Math.max(...COMP_COLORS[real.cls] || [255]);
    assert.ok(Math.abs(Math.max(...G.comp.color) - 1) < 1e-12 && Math.abs(G.comp.color[0] - COMP_COLORS[real.cls][0] / m) < 1e-12, 'the real class\'s colour');
    // the disk lies within COMP_TILT of the orbital plane
    assert.ok(Math.acos(G.n[2]) >= COMP_TILT[0] - 1e-9 && Math.acos(G.n[2]) <= COMP_TILT[1] + 1e-9, `${id}: disk tilt ${Math.acos(G.n[2]).toFixed(3)}`);
    // any view of it: the star's place in the plane, turned back to the world, is the real direction to within the disk's tilt, and the stream leaves toward it
    for (const [el, az] of [[10, 0.4], [40, 2.2], [75, 4.0]]) {
      const e = (el * Math.PI) / 180, c = v3.norm([Math.cos(e) * Math.cos(az), Math.cos(e) * Math.sin(az), Math.sin(e)]), ex = v3.norm(v3.cross([0, 0, 1], c)), ey = v3.cross(c, ex), V = makeView(G, c, ex, ey, 6);
      const [p1, p2] = planeBasis(G.n), sw = V.sw, th = Math.atan2(V.cp[2], V.cp[1]);
      const u = v3.add(v3.mul(p1, Math.cos(th)), v3.mul(p2, Math.sin(th) * sw)), d = v3.norm(G.comp.dir), ang = Math.acos(Math.max(-1, Math.min(1, v3.dot(u, d))));
      assert.ok(ang <= COMP_TILT[1] + 1e-6, `${id}: the star is ${ang.toFixed(3)} rad from the real direction`);
      const k0 = 5 * 4, first = [V.cp[k0], V.cp[k0 + 1]], uw = v3.add(v3.mul(p1, first[0]), v3.mul(p2, first[1] * sw));
      assert.ok(v3.dot(uw, d) > 0.98, 'the first part of the stream points at it');
      assert.equal(V.cp[3], COMP_A); assert.ok(reachOf(V) > V.P.rOut && reachOf(V) >= COMP_A, 'the grid reaches the star');
    }
  }
  assert.ok(seen.size >= 2, `classes seen ${[...seen]}`);
  // no companion eaten, no star: a lone hole has no gas at all; a quiet real hole's is not 'feeding' (no star); a stage can switch it off
  const lone = { b: { cls: 'BH' }, activity: 0.9 }, sgr = systemScene(MW1_SEED, 'real:sagittarius-a', data.space, 0);
  assert.equal(holeGas({ ...lone, diskStyle: 'feeding' }, null).comp, null);
  assert.equal(holeGas(sgr.star, sgr).comp, null);
  const sc = systemScene(MW1_SEED, FEED, data.space, 0);
  assert.equal(holeGas({ ...sc.star, companion: false }, sc).comp, null);
  assert.equal(holeGas({ ...sc.star, diskStyle: 'soft' }, sc).comp, null);
  assert.equal(companionSpec({ b: { cls: 'BH' } }), null);
  // (and the game's real companion is a dot at hundreds of AU in the sky: it is not drawn twice, see render.js 'eaten')
  assert.ok(sc.sys.star.companion.sepAU > 20 && G0(sc).comp.a === COMP_A, 'the real separation is far outside the stylized one');
});
const G0 = (sc) => holeGas(sc.star, sc);
const COMP_COLORS = { O: [165, 190, 255], B: [185, 205, 255], A: [215, 228, 255], F: [245, 245, 255], G: [255, 240, 210], K: [255, 205, 150], M: [255, 165, 115], D: [225, 235, 255] };

test('the card is handed the stream: the block\'s companion part is the view\'s own numbers, the shader declares them, a hole without a companion hands it zeros', () => {
  const { V } = view(1.0, 25, 4.4), B = pack(V, 24, 252, 128);
  assert.equal(COMP_VEC4, 5 + COMP_NS);
  assert.equal(V.cp.length, COMP_VEC4 * 4);
  for (let i = 0; i < COMP_VEC4 * 4; i++) assert.equal(B[AT.comp * 4 + i], V.cp[i], `float ${i} of the companion part`);
  assert.equal(AT.comp + COMP_VEC4, HOLE_VEC4, 'the block ends with it');
  // the shader's declaration and constants
  assert.match(HOLE_FS, new RegExp(`vec4 uCp\\[${COMP_VEC4}\\];`));
  assert.match(HOLE_FS, new RegExp(`const int NS = ${COMP_NS};`));
  // the pieces the shader reads, where it reads them: [0] on, cos, sin, a; [3].x the edge radius, [4].xy the hot spot, then NS samples
  const v = (k) => [B[(AT.comp + k) * 4], B[(AT.comp + k) * 4 + 1], B[(AT.comp + k) * 4 + 2], B[(AT.comp + k) * 4 + 3]];
  assert.equal(v(0)[0], 1); assert.ok(Math.abs(Math.hypot(v(0)[1], v(0)[2]) - 1) < 1e-12 && v(0)[3] === COMP_A);
  assert.equal(v(3)[0], streamEdge(V.P));
  assert.ok(Math.abs(Math.hypot(v(4)[0], v(4)[1]) - v(3)[0]) < 1e-9);
  for (let i = 0; i < COMP_NS; i++) { const s = v(5 + i); assert.ok(Math.abs(Math.hypot(s[0], s[1]) - 1) < 1e-12 && s[2] > 0.3 && s[3] >= 0, `sample ${i}`); }
  // the gas reaches past the lens's reach to the star: the plan covers it and the head says how far
  const p = plan(V, 24, 252, 128), reach = 24 * 3.2;
  assert.ok(p.greach > reach && Math.abs(p.greach - reachOf(V) * ((24 * 0.42) / B_CRIT)) < 1e-9);
  assert.equal(B[15 * 4 + 2], p.greach, 'the head carries it'); assert.equal(B[1 * 4 + 3], reach, 'the lens\'s own reach is as it was');
  assert.ok(p.draw[0] < p.box[0], 'the pass covers the gas\'s box, past the lens\'s');
  // the float32 the card gets is the number to within a float's rounding
  const F = packHole(p, false, new Float32Array(HOLE_FLOATS));
  for (let i = 0; i < COMP_VEC4 * 4; i++) assert.ok(Math.abs(F[AT.comp * 4 + i] - V.cp[i]) <= 1e-6 * Math.max(1, Math.abs(V.cp[i])), `float32 ${i}`);
  // no companion: zeros (off), and the reach is the lens's
  const lone = (() => { const st = { b: { cls: 'BH', mass: 10 }, activity: 0.9, diskN: [0, 0, 1], diskSpin: 1, diskStyle: 'feeding' }, G = holeGas(st, null); return makeView(G, [0.94, 0, 0.34], [0, 1, 0], v3.cross([0.94, 0, 0.34], [0, 1, 0]), 4); })();
  assert.equal(lone.cp, null);
  const Bn = pack(lone, 24, 160, 90), pn = plan(lone, 24, 160, 90);
  for (let i = 0; i < COMP_VEC4 * 4; i++) assert.equal(Bn[AT.comp * 4 + i], 0);
  assert.equal(Bn[15 * 4 + 2], pn.reach); assert.equal(pn.greach, pn.reach);
});

test('menu scene 18: the star is on the picture, in its class\'s colour, all round its loop; the stream leaves it; the planet is back too; scene 16 does not call its hole Sagittarius A*', () => {
  const st = stageOf(17, data.space), star = st.scene.star, G = holeGas(star, st.scene);
  assert.ok(G.comp && G.comp.cls === 'K' && G.comp.color[0] === 1 && G.comp.color[2] < G.comp.color[1] && G.comp.color[1] < 1, 'an orange giant');
  // (the planet is back, and the shot is the original (de1a8f6) plus the companion: the old framing, tilt, roll, hole size and place)
  assert.deepEqual({ ...FEEDING_SHOT, comp: null }, { L: 34, at: [212, 88], tilt: 14, roll: -13, activity: 0.92, planet: { x: 148, y: 112, ax: 14, ay: 5, period: 90, r: 7 }, comp: null });
  assert.deepEqual(star.menuPlanet, FEEDING_SHOT.planet);
  const L = FEEDING_SHOT.L, [cx, cy] = FEEDING_SHOT.at, rsPx = (L * 0.42) / B_CRIT;
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (let t = 0; t < 720; t += 5) {
    const cam = st.camAt(t), c = v3.norm(v3.sub(cam.p, star.c)), ex = v3.norm(v3.sub(cam.r, v3.mul(c, v3.dot(cam.r, c)))), ey = v3.cross(c, ex), V = makeView(G, c, ex, ey, t), C = V.cp;
    const th = Math.atan2(C[2], C[1]), a = C[3], Rs = C[4], px = a * (Math.cos(th) * V.x1 + Math.sin(th) * V.x2), py = a * (Math.cos(th) * V.y1 + Math.sin(th) * V.y2), r = Rs * 1.1 * rsPx; // (the round body: the tip points to the hole)
    const x = cx + px * rsPx, y = cy - py * rsPx;
    minX = Math.min(minX, x - r); maxX = Math.max(maxX, x + r); minY = Math.min(minY, y - r); maxY = Math.max(maxY, y + r);
    const want = G.comp.ang + G.comp.swing[0] * Math.sin((2 * Math.PI * t) / G.comp.swing[1]); assert.ok(Math.abs(Math.atan2(Math.sin(th - want), Math.cos(th - want))) < 1e-9);
  }
  assert.ok(minX > 107 && maxX < 320 && minY > 0 && maxY < 180, `the star's whole loop in the picture, clear of the menu's words (the left third, x from ${minX.toFixed(0)}): ${[minX, maxX, minY, maxY].map((v) => v.toFixed(0))}`); // (107: the left third stays calm)
  // the star is behind the hole (the far side of the disk's plane from the eye), at the shot's own separation, with L1 outside the gas
  { const cam = st.camAt(0), c = v3.norm(v3.sub(cam.p, star.c)), ex = v3.norm(v3.sub(cam.r, v3.mul(c, v3.dot(cam.r, c)))), ey = v3.cross(c, ex), V0 = makeView(G, c, ex, ey, 0), C0 = V0.cp, th0 = Math.atan2(C0[2], C0[1]);
    assert.equal(C0[3], FEEDING_SHOT.comp.a); assert.notEqual(C0[3], COMP_A); assert.ok(C0[7] > V0.P.rOut, 'its L1 tip is outside the disk');
    assert.ok(Math.abs(C0[4] / C0[3] - FEEDING_SHOT.comp.Rs / FEEDING_SHOT.comp.a) < 1e-9 && FEEDING_SHOT.comp.Rs / FEEDING_SHOT.comp.a < 0.2, 'the lobe scales with the separation');
    assert.ok(Math.cos(th0) * V0.c1 + Math.sin(th0) * V0.c2 < -0.5, 'behind the hole'); }
  // the planet stays in the picture and clear of the star, all round the loop
  for (let t = 0; t < 720; t += 5) {
    const q = planetAt(FEEDING_SHOT.planet, t); assert.ok(q.x - q.r >= 0 && q.x + q.r <= 320 && q.y - q.r >= 0 && q.y + q.r <= 180, `planet at ${t}`);
    assert.ok(q.x + q.r + 20 < minX, 'and the star is clear of it'); // (the star's loop is measured above)
  }
  // the first frames: the star's pixels, over the first minute, are lit (its stream too), not black
  const out = [0, 0, 0, 1], cam = st.camAt(0), c = v3.norm(v3.sub(cam.p, star.c)), ex = v3.norm(v3.sub(cam.r, v3.mul(c, v3.dot(cam.r, c)))), ey = v3.cross(c, ex), V = makeView(G, c, ex, ey, 0), C = V.cp, th = Math.atan2(C[2], C[1]);
  const X = C[3] * (Math.cos(th) * V.x1 + Math.sin(th) * V.x2), Y = C[3] * (Math.cos(th) * V.y1 + Math.sin(th) * V.y2), b = Math.hypot(X, Y);
  traceRay(V, b, X / b, Y / b, out);
  assert.ok(out[0] > 0.5 && out[0] > out[1] && out[1] > out[2] && out[3] < 0.05, `the star's middle is opaque and orange: ${out.map((q) => q.toFixed(2))}`);
  // the stage's own scene 16 in the list
  const s16 = MENU_SCENES[15];
  assert.ok(!/sagittarius|sgr/i.test(`${s16.name} ${s16.label}`), `scene 16 is named ${s16.name} / ${s16.label}`);
  assert.equal(gasParams(0.92, 'feeding').flares, true);
  assert.ok(SWIRL > 0);
});
