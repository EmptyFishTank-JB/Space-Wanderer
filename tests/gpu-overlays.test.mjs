// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The flight frame's overlays on the graphics card, GPU stage 5e (src/flight/gpu-overlays*.js, gpu-fx*.js's new kinds, the creatures in gpu-models*.js, the hooks in render.js and render-post.js), as far as Node can see
// them: the world records the card projects are the processor's own pixels when laid back by toBlend (orbit rings and wells, beams, dust, halos), the streak's and the tint's numbers are the processor's, a creature's
// shape is an instance of the models' pass (fade and all), the gates, the shaders have no picture size in them. The card itself is tried in a browser: node tools/gpu-parity.mjs overlays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { modelShots } from '../dev/gpu-models-shots.js';
import { SpaceRenderer, ringOf } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { BlendList } from '../src/render/gpu/compose-gl.js';
import { FxList, FX, HALO } from '../src/flight/gpu-fx.js';
import { OverlayList, OV, STREAK, TINT, tintOf, tintLayers, overLayers, streakLen } from '../src/flight/gpu-overlays.js';
import { STREAK_VS, STREAK_FS, GLOW_VS, GLOW_FS, TINT_FS } from '../src/flight/gpu-overlays-glsl.js';
import { DISC_VS, DISC_FS, LINE_FS, RING_VS, RING_FS } from '../src/flight/gpu-fx-glsl.js';
import { modelInstance, packInstance, planScene, ModelStore, meshOf, instAt, IT } from '../src/flight/gpu-models.js';
import { faunaMesh, faunaFade, SPECIES } from '../src/flight/fauna.js';
import { v3, orbitOffset } from '../src/flight/world3d.js';
import { W as W0, H as H0 } from '../src/render/gfx.js';
import { FOCAL as F0 } from '../src/render/celestial.js';
import { Raster } from '../src/walk/raster.js';

const SHOTS = Object.fromEntries((await modelShots(data)).map((s) => [s.name, s]));
const dog = SHOTS.dogfight;
const raster = () => new Raster(W0, H0, F0);
/** Draw a drawer of the processor's twice: once recording blends (the 5d way), once recording world particles; the particles laid back as blends by toBlend. */
function both(draw, o) {
  const a = new SpaceRenderer(), A = new BlendList(), b = new SpaceRenderer(), L = new FxList();
  a.R = raster(); a.BL = A; a.flashes = []; draw(a, o);
  b.R = raster(); b.BL = null; b.flashes = []; L.begin(o.cam, W0, H0, F0); b.FX = L; draw(b, o);
  const B = new BlendList(); L.toBlend(B);
  return { A, B, L, a, b };
}
const key = (BL) => { const out = []; for (let i = 0; i < BL.np; i++) out.push([...BL.pts.subarray(i * 8, i * 8 + 8)].map((v) => Math.round(v * 100) / 100).join()); return out.sort(); };
const near = (x, y, tol) => Math.abs(x - y) <= tol * Math.max(1, Math.abs(x), Math.abs(y));

test('an orbit ring is the processor\'s line: the points centre + A cos a + B sin a are orbitOffset\'s (a Kepler ellipse included), and laid back as blends they are the pixels orbits() laid', () => {
  const o = dog.opts(dog.t), far = { ...o, cam: { p: v3.add(o.scene.star.c, [1.4e8, 5.5e8, 4.5e8]), ...ringCam(o) }, orbits: true, target: 'earth' };
  for (const b of o.scene.bodies) {
    if (!b.orbit) continue;
    const par = b.b && b.b.parent && o.scene.byId[b.b.parent] && b.b.parent !== 'star' ? o.scene.byId[b.b.parent] : o.scene.star, kep = b.orbit.kepler ? b : null;
    const off = v3.sub(b.c, par.c), g = { c: par.c, rad: kep ? kep.orbit.kepler.a * 499.004784 : b.orbit ? v3.len(off) : 0, e1: b.orbit.e1, e2: b.orbit.e2, kep, z: 0 };
    if (!kep && !g.e1) continue;
    const [C, A, B] = ringOf(g);
    for (const a of [0, 1, 2.2, 4.1, 5.9]) {
      const want = kep ? v3.add(par.c, orbitOffset(kep, 0, a)) : v3.add(par.c, v3.add(v3.mul(g.e1, g.rad * Math.cos(a)), v3.mul(g.e2, g.rad * Math.sin(a)))), got = v3.add(C, v3.add(v3.mul(A, Math.cos(a)), v3.mul(B, Math.sin(a))));
      assert.ok(v3.len(v3.sub(want, got)) < 1e-6 * Math.max(1, v3.len(want)), `${b.id} at ${a}`);
    }
  }
  const { A, B, L } = both((r, oo) => { r.orbits(oo); r.wells(oo); }, far);
  assert.ok(L.nr >= 8, `rings recorded (${L.nr})`);
  assert.ok(A.np > 300, `the processor laid its pixels (${A.np})`);
  assert.ok(near(B.np, A.np, 0.02), `the same pixels: ${B.np} against ${A.np}`);
  const ka = new Set(key(A)); let miss = 0; for (const k of key(B)) if (!ka.has(k)) miss++;
  assert.ok(miss <= 0.02 * B.np + 3, `${miss} of ${B.np} differ`);
});
function ringCam(o) { const d = v3.norm(v3.sub(o.scene.star.c, v3.add(o.scene.star.c, [1.4e8, 5.5e8, 4.5e8]))), r = v3.norm(v3.cross(d, [0, 0, 1])), u = v3.cross(r, d); return { f: d, r: v3.mul(r, -1), u: v3.mul(u, -1) }; }

test('beams and tracers: the card\'s mixed lines are orbitSeg\'s pixels, a pair of parallel lines either side of a bright core', () => {
  const o = dog.opts(dog.t), c = o.cam, P = (r, u, f) => v3.add(c.p, v3.mul(v3.add(v3.add(v3.mul(c.r, r), v3.mul(c.u, u)), v3.mul(c.f, f)), 0.001));
  const oo = { ...o, beams: [{ from: P(-8, -4, 12), to: P(22, -4, 120), c: [255, 70, 50], hit: false }, { from: P(10, -5, 10), to: P(-30, 6, 150), c: [90, 200, 255], hit: false }] };
  const { A, B, L } = both((r, x) => r.beams(x), oo);
  assert.equal(L.nl >= 6 + o.rounds.length, true, `three lines a beam, a tracer or two a round (${L.nl})`);
  assert.ok(A.np > 80);
  assert.ok(near(B.np, A.np, 0.03), `${B.np} against ${A.np}`);
  assert.ok(Array.from({ length: L.nl }, (_, i) => L.L[i * FX.floats + 3]).every((v) => v === 2), 'each a mixed line');
});

test('dust and the gravity drive tube: the particle list holds the processor\'s lines (added, fading toward the tail)', () => {
  const o = dog.opts(dog.t), oo = { ...o, craft: { mode: 'gravity', sc: 1e5, f: o.cam.f, air: null }, t: 3 };
  const { A, B, L } = both((r, x) => r.dust(x), oo);
  assert.ok(L.nl >= 100, `${L.nl} lines`);
  assert.ok(A.np > 100 && near(B.np, A.np, 0.05), `${B.np} against ${A.np}`);
});

test('a lamp\'s halo is a disc kind of the list (cap < 0: its ceiling in render-scale pixels), and laid back it is halos()\' pixels, its falloff (1 - q)^2 / (1 + 3 q)', () => {
  const o = dog.opts(dog.t), c = o.cam, lamp = (r, f) => ({ p: v3.add(c.p, v3.mul(v3.add(v3.add(v3.mul(c.r, r), v3.mul(c.u, 1)), v3.mul(c.f, f)), 0.001)), c: [255, 240, 205], k: 1 });
  const oo = { ...o, models: [], spots: [lamp(3, 40), lamp(-6, 120), lamp(10, 500)] };
  const { A, B, L } = both((r, x) => r.halos(x), oo);
  assert.equal(L.nd, 3);
  assert.ok(L.D[9] < 0 && L.D[10] === HALO.floor && L.D[8] === HALO.near, 'a halo record');
  assert.ok(A.np > 60, `${A.np}`);
  assert.ok(near(B.np, A.np, 0.02), `${B.np} against ${A.np}`);
  assert.equal(B.nd, 0, 'pixel by pixel: its own falloff');
});

test('the particle list at twice the render scale: a halo\'s floor and ceiling scale with it, a ring\'s points do not care', () => {
  const L = new FxList(), cam = { p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] };
  const at = (s) => { L.clear(); L.begin(cam, W0 * s, H0 * s, F0 * s); L.halo([0.0001, 0, 0.1], 0.3, [255, 255, 255], 1); const B = new BlendList(); L.toBlend(B); let xs = [], ys = []; for (let i = 0; i < B.np; i++) { xs.push(B.pts[i * 8]); ys.push(B.pts[i * 8 + 1]); } return { w: Math.max(...xs) - Math.min(...xs), n: B.np }; };
  const a = at(1), b = at(2);
  assert.ok(Math.abs(b.w - 2 * a.w) <= 2.5, `${a.w} -> ${b.w}`);
  assert.ok(b.n > 3 * a.n);
});

test('a streak\'s numbers: the card\'s head pixel and tail are the processor\'s (render.js streak), a ship behind a world or off the screen is none, one bent by a lens stays a canvas', () => {
  const o = dog.opts(dog.t), c = o.cam, r = new GraphicsRenderer();
  r.R = raster();
  const ship = (d, side) => ({ p: v3.add(c.p, v3.add(v3.mul(c.f, d), v3.mul(c.r, side))), dir: c.f, speed: 3e6 });
  const L = new OverlayList(); L.begin(c, W0, H0, F0, 1);
  assert.equal(r.streak(null, o, ship(3000, 500), null, L), true);
  assert.equal(L.ns, 1);
  const s = L.streakAt(0), q = SpaceRenderer.project(c, ship(3000, 500).p);
  assert.ok(Math.abs(s.head.x - q.x) < 1e-6 && Math.abs(s.head.y - q.y) < 1e-6, 'the head where project() puts it');
  assert.equal(s.len, streakLen(s.fast, s.near), 'the length in render-scale pixels');
  assert.ok(s.len >= STREAK.len0 && s.len <= STREAK.len0 + STREAK.lenFast + STREAK.lenNear);
  assert.ok(Math.abs(Math.hypot(...s.t) - 1) < 1e-9);
  assert.equal(r.streak(null, o, ship(20, 1), null, L), false, 'under 40 km: none');
  assert.equal(r.streak(null, o, ship(3000, 5e6), null, L), false, 'off the screen');
  assert.equal(L.ns, 1);
  // twice the scale: the same streak twice as long on the screen, from the same record
  const L2 = new OverlayList(); L2.begin(c, W0 * 2, H0 * 2, F0 * 2, 1); L2.S.set(L.S); L2.ns = 1;
  assert.ok(Math.abs(L2.streakAt(0).len - 2 * s.len) < 1e-9);
  const lensed = new GraphicsRenderer(); lensed.R = raster(); lensed.lensBends = () => true;
  assert.equal(lensed.streak(null, o, ship(3000, 500), null, new OverlayList()), null, 'bent: null, the caller draws it on a canvas');
});

test('the tints are the processor\'s fills: the skim\'s flood and edge bands, gravity drive\'s, the jump flash, laid source-over in the order the canvas had them', () => {
  // the processor's own: render.js overlays() on a one-column canvas of fills, worked here with the same rectangles and source-over
  const H = 60, col = (c, k) => { const base = [30, 60, 90]; let p = base.slice(); const fill = (cc, a, y0, y1) => { if (y >= y0 && y < y1) p = p.map((v, i) => v + (cc[i] - v) * a); }; let y = k; // eslint-disable-line no-unused-vars
    const k1 = Math.min(1, c.scoop), hot = Math.min(1, c.heat || 0);
    fill([255, 150 - 60 * hot, 60], 0.06 + 0.16 * k1 + 0.12 * hot, 0, H);
    for (let i = 0; i < 10; i++) { fill([255, 140, 60], 0.02 * k1, 0, i); fill([255, 140, 60], 0.02 * k1, H - i, H); }
    if (c.mode === 'gravity') { fill([40, 80, 170], 0.1, 0, H); for (let i = 0; i < 14; i++) { fill([60, 110, 220], 0.012, 0, i); fill([60, 110, 220], 0.012, H - i, H); } }
    if (c.flash > 0) fill([220, 235, 255], Math.min(0.85, c.flash * 1.5), 0, H);
    return p; };
  const craft = { mode: 'gravity', scoop: 0.5, heat: 0.4, flash: 0.2, charge: 0 }, T = tintOf(craft);
  assert.ok(T.skim && T.sup && T.flash > 0);
  for (const y of [0, 1, 5, 9, 12, 13, 14, 30, 45, 46, 50, 58, 59]) {
    const d = Math.min(y, H - 1 - y), got = overLayers([30, 60, 90], tintLayers(T, d)), want = col(craft, y);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(got[i] - want[i]) < 1e-9, `row ${y} channel ${i}: ${got[i]} against ${want[i]}`);
  }
  assert.equal(tintOf({ mode: 'normal', scoop: 0, flash: 0 }), null);
  assert.equal(tintOf({ mode: 'normal', scoop: 0.8, heat: 0, air: { skim: 0.8 } }, true), null, 'skimming a giant\'s air: its fuel is taken in the dark');
  assert.equal(tintOf({ mode: 'charging', charge: 2 }).charge, 0.5);
});

test('the glare, flashes and the charging glow are glows in the world: the star is a direction at the screen place the processor gave it, a flash a point, the glare tested by the card', () => {
  const o = SHOTS.stationApproach.opts(SHOTS.stationApproach.t), c = o.cam, L = new OverlayList(); L.begin(c, W0, H0, F0, 0);
  const P = L.dirAt(100, 60), z = P[0] * c.f[0] + P[1] * c.f[1] + P[2] * c.f[2];
  const px = W0 / 2 + (F0 * (P[0] * c.r[0] + P[1] * c.r[1] + P[2] * c.r[2])) / z, py = H0 / 2 - (F0 * (P[0] * c.u[0] + P[1] * c.u[1] + P[2] * c.u[2])) / z;
  assert.ok(Math.abs(px - 100) < 1e-6 && Math.abs(py - 60) < 1e-6);
  const r = new GraphicsRenderer(); r.R = raster(); r.flashes = [{ p: v3.add(c.p, v3.mul(c.f, 0.05)), k: 0.5 }]; r.starAt = { x: 100, y: 60, r: 10, c: [200, 220, 255], k: 100, iz: 1e-6 };
  r.OV = L;
  r.overlays(null, null, null, { ...o, craft: { mode: 'charging', charge: 2, scoop: 0, flash: 0 }, booms: [] }, true);
  assert.equal(L.ng, 5, 'two for the glare, two for the flash, one for the charge');
  assert.ok(L.G[8] > 0 && L.G[OV.floats + 8] > 0 && L.G[2 * OV.floats + 8] < 0, 'the glare tested at its depth, the flash not');
  assert.deepEqual(r.ovUsed, { lite: false, tint: false, glare: false }, 'no canvas for any of them');
});

test('a creature\'s shape is an instance of the models\' pass: as the processor works it (a dot under four pixels and nothing past its reach stay the processor\'s), fading out of the haze as the card\'s alpha', () => {
  const o = SHOTS.stationApproach.opts(0), cam = o.cam, view = { W: W0, H: H0, FOCAL: F0 }, g = { AF: null, view, fauna: true };
  const at = (f, extra = {}) => ({ id: `v${f}`, mesh: 'fauna', sp: 'vesper', p: v3.add(cam.p, v3.mul(cam.f, f * 0.001)), f: cam.f, r: cam.r, u: cam.u, frame: 0, amb: 0.5, ...extra });
  assert.equal(modelInstance(at(40), o, { AF: null }), null, 'with the card not taking creatures (no g.fauna): the processor\'s');
  const I = modelInstance(at(40), o, g);
  assert.ok(I && I.fade === 0 && I.amb === 0.5, 'near: opaque, lit as any model');
  assert.equal(modelInstance(at(40000), o, g), null, 'past its reach: nothing');
  assert.equal(modelInstance(at(9 * F0 / 3), o, g), null, 'under four pixels: a dot (the processor\'s blend)');
  const reach = SPECIES.vesper.drawKm * 1000, edge = at(reach * 0.9), J = modelInstance(edge, o, g);
  assert.ok(J && J.fade > 0 && J.fade < 1 && Math.abs(J.fade - faunaFade('vesper', 0.9 * SPECIES.vesper.drawKm)) < 1e-9 || J === null, 'out of the haze: its share'); // (null where that far it is under four pixels)
  const out = new Float32Array(13 * 4); // (13 texels since the gravity drive's, gc-fx.js)
  packInstance({ ...I, fade: 0.37 }, out, 0);
  assert.ok(Math.abs(out[9 * 4 + 2] - 0.37) < 1e-6, 'the share is the instance\'s ninth texel\'s z');
  packInstance(I, out, 0); assert.equal(out[9 * 4 + 2], 0, 'an ordinary one packs 0');
  assert.equal(IT, 13); // (13 since the gravity drive's texel, gc-fx.js)
});

test('the scene plan puts faded creatures in groups of their own after the rest (drawn mixed in), and the mesh is faunaMesh\'s, kept by identity', () => {
  const o = SHOTS.stationApproach.opts(0), cam = o.cam, view = { W: W0, H: H0, FOCAL: F0 }, store = new ModelStore();
  const mk = (f, extra = {}) => ({ id: `v${f}`, mesh: 'fauna', sp: 'vesper', p: v3.add(cam.p, v3.mul(cam.f, f * 0.001)), f: cam.f, r: cam.r, u: cam.u, frame: 0, amb: 0.5, ...extra });
  const M = { faunaMesh, shipModel: () => null, stationMesh: () => [], skiffMesh: () => [], beetleMesh: () => [], npcMesh: () => [], baseMesh: () => [], bastionMesh: () => [], satelliteMesh: () => [], charonMesh: () => [], AERO_KINDS: {}, settlerMesh: () => [], canisterMesh: () => [], markerMesh: () => [], shipTypeMesh: () => [] };
  const reach = SPECIES.vesper.drawKm * 1000, models = [mk(30), mk(45), mk(reach * 0.7), mk(60, { frame: 2 })];
  const plan = planScene(store, { ...o, rocks: [] }, { view, AF: null, stations: [], models, M, rockShapes: null, fauna: true });
  assert.ok(plan, 'a plan');
  assert.equal(plan.on.length + plan.cpu.length, models.length);
  const faded = plan.draws.filter((d) => d.faded), solid = plan.draws.filter((d) => !d.faded);
  assert.ok(solid.length >= 1);
  if (faded.length) assert.ok(plan.draws.indexOf(faded[0]) > plan.draws.indexOf(solid[solid.length - 1]), 'faded last');
  assert.equal(meshOf(models[0], M).src, faunaMesh('vesper', 0), 'the same mesh array each time: baked once');
  const off = planScene(new ModelStore(), { ...o, rocks: [] }, { view, AF: null, stations: [], models, M, rockShapes: null });
  assert.equal(off, null, 'with the card not taking creatures: no instance, the processor\'s');
});

test('the gate: the overlays are the one GPU frame\'s (o.post.overlays not false, a drawer built); the overlays are off without a frame or a card', () => {
  const r = new GraphicsRenderer();
  assert.equal(r.ovOn({ post: { gpu: true } }), false, 'no frame');
  assert.equal(r.fxOr({ post: { gpu: true, overlays: true } }), false);
  r.F = {}; r.G = { X: {} };
  assert.equal(r.ovOn({ post: { gpu: true, overlays: false } }), false, 'turned off');
});

test('the shaders have no picture size in them (the views are uniforms) and carry the numbers of the processor\'s own', () => {
  for (const [n, s] of Object.entries({ STREAK_VS, STREAK_FS, GLOW_VS, GLOW_FS, TINT_FS, DISC_VS, DISC_FS, LINE_FS, RING_VS, RING_FS })) {
    assert.ok(!/(^|[^0-9.])(320|180)([^0-9]|$)/.test(s), `${n}: no 320 or 180`);
    assert.ok(s.includes('#version 300 es') || n === 'TINT_VS');
  }
  assert.ok(STREAK_FS.includes(`${STREAK.fleckP}`) && STREAK_VS.includes(`${STREAK.lenFast}.0`));
  assert.ok(TINT_FS.includes(`${TINT.super.a}`) && TINT_FS.includes(`${TINT.skim.base}`));
  assert.ok(DISC_VS.includes(`${HALO.reach}`) && DISC_VS.includes(`${HALO.iz}`));
  assert.equal(OV.floats * 8 % 4, 0);
  assert.equal(FX.ringFloats % 4, 0, 'four vec4 a ring');
});
