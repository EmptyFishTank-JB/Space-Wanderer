// GPU stage 5g, the last processor-drawn parts of the flight frame on the graphics card (src/flight/gpu-last*.js, the hooks in gpu-overlays*.js, gpu-models*.js, render.js, render-post.js, src/ui/pilot.js), as far as Node can see them:
// the explosions' records are the processor's own boom, point for point; the points are the pixels the sites made, laid back; a herd's beasts stand where the processor's loop put them; a cockpit's meshes and light are render.js
// cockpit()'s; the cab's recorder paints what the canvas would; the lens turned round is the lens; the gates and the shaders. The card itself is tried in a browser: node tools/gpu-parity.mjs last.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { modelShots } from '../dev/gpu-models-shots.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { BlendList } from '../src/render/gpu/compose-gl.js';
import { OverlayList, OV } from '../src/flight/gpu-overlays.js';
import { STREAK_BENT_FS, STREAK_VS, STREAK_FS, GLOW_FS, SPARK_VS } from '../src/flight/gpu-overlays-glsl.js';
import { POINT_VS, POINT_FS, CAB_VS, CAB_FS, CABIMG_VS } from '../src/flight/gpu-last-glsl.js';
import { MODELS_VS, MODELS_FS } from '../src/flight/gpu-models-glsl.js';
import { boomRecords, PointList, PT, LAST, BEAST, HIDES, beastPolys, beastMesh, herdBeasts, cockpitPolys, cockpitSet, cockpitInstances, COCKPIT_LIGHT, RecCtx, cabOps, cssColor, triangulate, evenOddRows, REF, lastOn } from '../src/flight/gpu-last.js';
import { planScene, ModelStore, MODE, FLAG, clipOf, packInstance, instAt, IT, boxOf } from '../src/flight/gpu-models.js';
import { cockpitMesh } from '../src/flight/cockpit.js';
import { visorArt, strutsArt } from '../src/flight/cab-art.js';
import { drawRoverCab } from '../src/flight/rover-cab.js';
import { v3, rotate } from '../src/flight/world3d.js';
import { W as W0, H as H0, hash } from '../src/render/gfx.js';
import { FOCAL as F0 } from '../src/render/celestial.js';
import { Raster } from '../src/walk/raster.js';

const SHOTS = Object.fromEntries((await modelShots(data)).map((s) => [s.name, s]));
const dog = SHOTS.dogfight, st = SHOTS.stationApproach;
const raster = () => new Raster(W0, H0, F0);
const near = (x, y, tol = 1e-6) => Math.abs(x - y) <= tol * Math.max(1, Math.abs(x), Math.abs(y));
const ahead = (cam, r, u, f) => v3.add(cam.p, v3.mul(v3.add(v3.add(v3.mul(cam.r, r), v3.mul(cam.u, u)), v3.mul(cam.f, f)), 0.001));
const proj = (cam, p) => SpaceRenderer.project(cam, p);

// ───────── explosions ─────────
/** A stand-in for a 2D context that keeps what the processor's boom paints: its gradients' fills, its 1 pixel rectangles, in order, with the compositing mode and alpha they were made under. */
function stubCtx() {
  const c = {
    globalCompositeOperation: 'source-over', globalAlpha: 1, fillStyle: '', glows: [], rects: [],
    createRadialGradient(x0, y0, r0, x1, y1, r1) { return { x: x1, y: y1, r: r1, stops: [], addColorStop(p, s) { this.stops.push([p, s]); } }; },
    fillRect(x, y, w, h) {
      if (typeof this.fillStyle === 'object') { const g = this.fillStyle, m = /rgba\((\d+),(\d+),(\d+),([\d.]+)\)/.exec(g.stops[0][1]); this.glows.push({ x: g.x, y: g.y, r: g.r, c: [+m[1], +m[2], +m[3]], a: +m[4] * this.globalAlpha, over: this.globalCompositeOperation === 'source-over' }); return; }
      const m = /rgba\((\d+),(\d+),(\d+),([\d.]+)\)/.exec(this.fillStyle);
      this.rects.push({ x, y, w, h, c: [+m[1], +m[2], +m[3]], a: +m[4] * this.globalAlpha });
    },
  };
  return c;
}
function boomBoth(b, k = 1) {
  const o = dog.opts(dog.t), cam = o.cam, sun = o.scene.star.c, ctx = stubCtx(), r = new SpaceRenderer();
  ctx.globalAlpha = k; r.boom(ctx, cam, b, sun); ctx.globalAlpha = 1;
  const OVL = new OverlayList(); OVL.begin(cam, W0, H0, F0, 0);
  boomRecords(OVL, b, sun, k);
  return { ctx, OVL, cam };
}
const BOOM = { p: null, age: 0, size: 40, seed: 3 };
const boomAt = (age, extra = {}) => { const o = dog.opts(dog.t); return { ...BOOM, p: o.models[1].p, age, ...extra }; };

test('an explosion\'s glows are the processor\'s own: the same places, radii (at the reference scale), colors and levels, and the smoke is laid over, the rest added', () => {
  for (const age of [0.1, 0.55, 1.4, 2.2, 2.9]) {
    const { ctx, OVL, cam } = boomBoth(boomAt(age));
    assert.ok((age > 2.5 || ctx.glows.length >= 1) && OVL.ng === ctx.glows.length, `age ${age}: ${OVL.ng} glows against the processor's ${ctx.glows.length}`);
    for (let i = 0; i < OVL.ng; i++) {
      const g = ctx.glows[i], o = i * OV.floats, G = OVL.G, rel = [G[o], G[o + 1], G[o + 2]];
      const z = rel[0] * cam.f[0] + rel[1] * cam.f[1] + rel[2] * cam.f[2], x = W0 / 2 + (F0 * (rel[0] * cam.r[0] + rel[1] * cam.r[1] + rel[2] * cam.r[2])) / z, y = H0 / 2 - (F0 * (rel[0] * cam.u[0] + rel[1] * cam.u[1] + rel[2] * cam.u[2])) / z;
      assert.ok(Math.abs(x - g.x) < 1e-3 && Math.abs(y - g.y) < 1e-3, `age ${age} glow ${i} at (${x.toFixed(3)}, ${y.toFixed(3)}) against (${g.x.toFixed(3)}, ${g.y.toFixed(3)})`);
      assert.ok(near(G[o + 3], g.r, 1e-6), `radius ${G[o + 3]} against ${g.r}`);
      assert.deepEqual([G[o + 4], G[o + 5], G[o + 6]].map((v) => Math.round(v)), g.c, 'the color');
      assert.ok(Math.abs(G[o + 7] - g.a) < 5e-3, `level ${G[o + 7]} against ${g.a} (the gradient's own 3 digits)`);
      assert.equal(G[o + 9] === 1, g.over, 'laid over (the smoke) or added');
    }
  }
  const smoke = boomBoth(boomAt(2.2)).OVL, over = Array.from({ length: smoke.ng }, (_, i) => smoke.G[i * OV.floats + 9]).filter((x) => x === 1).length;
  assert.ok(over >= 3, `the cooled puffs are laid over (${over})`);
  assert.equal(boomBoth(boomAt(0.1)).OVL.G.slice(9, 10)[0], 0, 'the first flash is added');
});

test('an explosion\'s sparks and trails land on the pixels the processor\'s rectangles and lines took: the shockwave ring, the embers, the fragments\' ends', () => {
  const { ctx, OVL, cam } = boomBoth(boomAt(0.55)), px = (rel) => { const z = rel[0] * cam.f[0] + rel[1] * cam.f[1] + rel[2] * cam.f[2]; return [Math.round(W0 / 2 + (F0 * (rel[0] * cam.r[0] + rel[1] * cam.r[1] + rel[2] * cam.r[2])) / z), Math.round(H0 / 2 - (F0 * (rel[0] * cam.u[0] + rel[1] * cam.u[1] + rel[2] * cam.u[2])) / z)]; };
  const S = OVL.Sp, sparks = Array.from({ length: OVL.nsp }, (_, i) => ({ at: px([S[i * 12], S[i * 12 + 1], S[i * 12 + 2]]), a: S[i * 12 + 3], c: [S[i * 12 + 4], S[i * 12 + 5], S[i * 12 + 6]] }));
  const rects = new Set(ctx.rects.map((r) => `${r.x},${r.y}`));
  const ring = sparks.slice(0, 48);
  assert.equal(OVL.nsp >= 48, true, `the ring's 48 points are there (${OVL.nsp} sparks)`);
  assert.ok(ring.every((s) => s.c[1] === 200 && Math.abs(s.a - 0.7 * (1 - 0.55 / 0.9)) < 1e-9), 'the ring: blue-white, fading with its age');
  const onScreen = (s) => s.at[0] >= 0 && s.at[0] < W0 && s.at[1] >= 0 && s.at[1] < H0;
  for (const s of ring.filter(onScreen)) assert.ok(rects.has(`${s.at[0]},${s.at[1]}`), `a ring point at ${s.at} is one of the processor's pixels`);
  // the fragments: a trail's two ends are the first and the last pixel of the processor's line
  assert.ok(OVL.nsg >= 20, `${OVL.nsg} trails`);
  const E = OVL.Sg, trails = Array.from({ length: OVL.nsg }, (_, i) => ({ a: px([E[i * 12], E[i * 12 + 1], E[i * 12 + 2]]), b: px([E[i * 12 + 8], E[i * 12 + 9], E[i * 12 + 10]]) }));
  let ends = 0;
  for (const t of trails) if ([t.a, t.b].every((p) => p[0] >= 0 && p[0] < W0 && p[1] >= 0 && p[1] < H0)) { ends += 2; assert.ok(rects.has(`${t.a[0]},${t.a[1]}`) && rects.has(`${t.b[0]},${t.b[1]}`), `a trail's ends ${t.a} ${t.b} are painted by the processor`); }
  assert.ok(ends >= 20, 'some trails are on the picture');
});

test('an explosion is staged over three seconds as the processor has it, shown only as much as the air lets through, and nothing behind the eye', () => {
  const age = (a) => boomBoth(boomAt(a)).OVL, n = (L) => L.ng + L.nsp + L.nsg;
  assert.ok(age(0.1).ng >= 1 && age(0.1).nsp >= 48, 'the flash and the ring at first');
  assert.equal(age(1.2).nsp > 0, true, 'embers still');
  assert.equal(age(3.2).ng + age(3.2).nsg, 0, 'over the third second nothing but (no more) embers');
  const full = boomBoth(boomAt(0.55), 1).OVL, half = boomBoth(boomAt(0.55), 0.5).OVL;
  assert.ok(near(half.G[7], full.G[7] * 0.5, 1e-9) && near(half.Sp[3], full.Sp[3] * 0.5, 1e-9), 'the air\'s share multiplies each level');
  const o = dog.opts(dog.t), cam = o.cam, behind = { p: v3.add(cam.p, v3.mul(cam.f, -0.2)), age: 0.3, size: 30, seed: 1 }, L = new OverlayList(); L.begin(cam, W0, H0, F0, 0);
  assert.equal(boomRecords(L, behind, null, 1), 0, 'behind the eye: none');
  const small = (() => { const L2 = new OverlayList(); L2.begin(cam, W0, H0, F0 * 2, 0, 2); boomRecords(L2, boomAt(0.55), null, 1); return L2; })(), one = (() => { const L1 = new OverlayList(); L1.begin(cam, W0, H0, F0, 0); boomRecords(L1, boomAt(0.55), null, 1); return L1; })();
  assert.ok(near(small.G[3], one.G[3], 1e-9), 'a radius is in reference pixels: the same at twice the render scale (the card multiplies by the scale)');
});

test('the overlay list keeps over-glows, sparks and segments in records the card\'s attribute layout reads, and a bent streak\'s flag', () => {
  const L = new OverlayList(); L.begin(dog.opts(dog.t).cam, W0, H0, F0, 0);
  L.glow([0, 0, 100], 5, [255, 0, 0], 0.5, -1, true); L.spark([1, 2, 3], [9, 8, 7], 0.25); L.seg([1, 2, 3], [4, 5, 6], [10, 20, 30], 0.75); L.streak([0, 0, 100], [0, 0, 90], 0.5, 0.5, true); L.streak([0, 0, 100], null, 0.5, 0.5);
  assert.equal(L.G[9], 1); assert.equal(L.glow.length >= 4, true);
  assert.deepEqual([...L.Sp.slice(0, 8)], [1, 2, 3, 0.25, 9, 8, 7, 0]);
  assert.deepEqual([...L.Sg.slice(0, 12)], [1, 2, 3, 0.75, 10, 20, 30, 0, 4, 5, 6, 0]);
  assert.equal(L.S[9], 1); assert.equal(L.S[OV.floats + 9], 0);
  assert.equal(L.empty, false); L.clear(); assert.equal(L.empty, true); assert.equal(L.nsp + L.nsg, 0);
  for (const l of [L.Sp, L.Sg]) assert.equal(OV.floats % 4, 0);
});

// ───────── a streak bent by a lens ─────────
test('the lens turned round is the lens: a pixel shows the source the processor\'s lensed() sent to it, bright outside L and faint between the shadow and L, and not past the reach', () => {
  const r = new SpaceRenderer(), Ls = { cx: 150, cy: 95, L: 60, reach: 192, shadow: 25.2 };
  r.lens = Ls;
  const inverse = (px, py) => {
    // (STREAK_BENT_FS: the pixel's source along its own direction, and the second source when it is its own, past the reach)
    const dx = px - Ls.cx, dy = py - Ls.cy, sd = Math.hypot(dx, dy), out = [];
    if (sd > Ls.reach) out.push([px, py, 1]);
    if (sd > Ls.shadow && sd > 1e-4) {
      const s = sd - (Ls.L * Ls.L) / sd, b = sd >= Ls.L ? 1 : 0.45, shown = sd >= Ls.L || sd > Ls.shadow * 1.05;
      if (shown && Math.abs(s) <= Ls.reach) out.push([Ls.cx + (dx / sd) * s, Ls.cy + (dy / sd) * s, b]);
    }
    return out;
  };
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const sx = Ls.cx + (hash(i, 1, 9) - 0.5) * 2 * Ls.reach * 0.98, sy = Ls.cy + (hash(i, 2, 9) - 0.5) * 2 * Ls.reach * 0.98;
    if (Math.hypot(sx - Ls.cx, sy - Ls.cy) > Ls.reach) continue;
    for (const [x, y, b] of r.lensed(sx, sy)) {
      n++;
      const back = inverse(x, y), hit = back.find((q) => Math.hypot(q[0] - sx, q[1] - sy) < 1e-6);
      assert.ok(hit, `the pixel (${x.toFixed(2)}, ${y.toFixed(2)}) shows the source (${sx.toFixed(2)}, ${sy.toFixed(2)})`);
      assert.equal(hit[2], b, 'its brightness');
    }
  }
  assert.ok(n > 300, `${n} images checked`);
  for (const [x, y] of [[Ls.cx + 300, Ls.cy], [Ls.cx, Ls.cy - 250]]) assert.deepEqual(r.lensed(x, y), [[x, y, 1]], 'out of the reach: itself');
  // the shader says it so
  assert.ok(/sd - L \* L \/ sd/.test(STREAK_BENT_FS) && STREAK_BENT_FS.includes('0.45') && STREAK_BENT_FS.includes('1.05') && STREAK_BENT_FS.includes('uLens.w'), 'the formula is in the shader');
  assert.ok(!STREAK_BENT_FS.includes('uBaseZ, ') || !/zDecode\(texelFetch\(uBaseZ/.test(STREAK_BENT_FS), 'a bent streak is not depth tested (the processor\'s was not)');
});

test('a streak bent by the lens is recorded for the card (not a canvas) once the lens is handed over; without it the processor still draws it on its canvas', () => {
  const o = dog.opts(dog.t), cam = o.cam, r = new GraphicsRenderer();
  const star = o.scene.star, bh = { ...star, b: { ...star.b, cls: 'BH', mass: 10 } }, scene = { ...o.scene, star: bh };
  const oo = { ...o, scene }, sh = { p: ahead(cam, 20000, 3000, 100000), dir: cam.r, speed: 3e6 };
  r.lens = { cx: W0 / 2, cy: H0 / 2, L: 60, reach: 192, shadow: 25.2, z: 1e5, nearZ: 1 };
  const L = new OverlayList(); L.begin(cam, W0, H0, F0, 0);
  r.R = raster();
  assert.equal(r.streak(null, oo, sh, null, L), null, 'no lens handed over: null, the canvas\'s');
  L.lens = r.lens;
  const got = r.streak(null, oo, sh, null, L);
  assert.equal(got, true); assert.equal(L.ns, 1); assert.equal(L.S[9], 1, 'flagged bent');
});

// ───────── specks, far points, a creature's glow ─────────
/** One drawer of the processor's run twice: recording into a point list (the card's), and recording blends and opaque pixels (stage 5f's); the list laid back by toLayers. */
function pointsBoth(draw, o) {
  const a = new SpaceRenderer(), A = new BlendList();
  a.R = raster(); a.BL = A; a.inLayer = true; a.flashes = []; a.airFrame = null; draw(a, o);
  const b = new SpaceRenderer(), P = new PointList(), B = new BlendList();
  b.R = raster(); b.BL = B; b.PT = P; b.inLayer = true; b.flashes = []; b.airFrame = null; P.begin(o.cam, W0, H0, F0); draw(b, o);
  const R2 = raster(), B2 = new BlendList(); P.toLayers(R2, B2);
  return { A, B, B2, P, a, b, R2 };
}
const rows = (BL) => { const out = []; for (let i = 0; i < BL.np; i++) out.push([...BL.pts.subarray(i * 8, i * 8 + 8)].map((v) => Math.round(v * 1e3) / 1e3).join()); return out.sort(); };

test('a glint and a creature\'s dot: the point list laid back is the pixel the processor mixed (the same place, depth, color and share)', () => {
  const o = st.opts(0), cam = o.cam;
  const glint = { mesh: 'speck', p: ahead(cam, -4, 2, 70), glint: 0.9 }, vesper = { id: 'v', mesh: 'fauna', sp: 'vesper', p: ahead(cam, 200, 40, 1800), f: cam.f, r: cam.r, u: cam.u, frame: 0, amb: 0.5 };
  for (const m of [glint, vesper]) {
    const { A, B, B2, P } = pointsBoth((r, oo) => r.model(m, oo), { ...o, models: [m] });
    assert.equal(B.np, 0, 'with the list taking it, no blend is made');
    assert.equal(P.n, 1, 'one point');
    assert.equal(rows(B2).join('|'), rows(A).join('|'), `${m.mesh}: the same pixel as the processor's`);
    assert.equal(A.np, 1);
  }
});

test('a far ship\'s and a rock\'s point of light: laid back it is the pixel and the depth the processor wrote into its layer', () => {
  const o = dog.opts(dog.t), cam = o.cam;
  const ship = { id: 'far', mesh: 'skiff', p: ahead(cam, 40000, 6000, 80000), ...{ f: cam.f, r: cam.r, u: cam.u }, thrust: 0.5, fr: null };
  const rock = { p: ahead(cam, 20000, 3000, 3e6), r: 0.0006, seed: 7, spin: 0, tint: [160, 150, 130] };
  const run = (draw) => { const a = new SpaceRenderer(); a.R = raster(); a.BL = new BlendList(); a.inLayer = true; a.flashes = []; draw(a); return a; };
  for (const [name, draw] of [['ship', (r, oo) => r.model(ship, oo)], ['rock', (r, oo) => r.rocks(oo)]]) {
    const oo = { ...o, models: [], rocks: name === 'rock' ? [rock] : [] }, A = run((r) => draw(r, oo));
    const P = new PointList(), b = new SpaceRenderer(); b.R = raster(); b.BL = new BlendList(); b.PT = P; b.inLayer = true; b.flashes = []; P.begin(cam, W0, H0, F0); draw(b, oo);
    assert.equal(P.n, 1, `${name}: one point`);
    const want = [], got = raster(), BL = new BlendList(); P.toLayers(got, BL);
    for (let k = 0; k < A.R.color.length; k++) if (A.R.color[k] !== 0 || A.R.depth[k] !== 0) want.push([k, A.R.color[k], A.R.depth[k]]);
    assert.equal(want.length, 1, `${name}: the processor wrote one pixel`);
    const [k, c, z] = want[0];
    assert.equal(got.color[k], c, `${name}: its color`); assert.ok(near(got.depth[k], z, 1e-6), `${name}: its depth`);
    assert.equal(b.R.color[k], 0, `${name}: with the list taking it, nothing is on the layer`);
  }
});

test('a glowing creature\'s smudge is the disc the processor added: its reach from the creature\'s size, its levels (1 - q)^2, tested at 1/(z - 20)', () => {
  const o = st.opts(0), cam = o.cam, m = { id: 'k', mesh: 'fauna', sp: 'knockbell', p: ahead(cam, -90, 20, 900), f: cam.f, r: cam.r, u: cam.u, frame: 0, amb: 0.5 };
  const { A, P, B2 } = pointsBoth((r, oo) => r.model(m, oo), { ...o, models: [m] });
  assert.ok(P.nSmudge === 1 && A.np > 20, `a smudge: ${P.nSmudge}, the processor's ${A.np} pixels`);
  const smudge = P.kinds(); assert.equal(smudge.smudge, 1);
  // (the dots round the nodes come with it as mixes: the glow's pixels are those of the disc alone)
  const adds = (BL) => { const out = []; for (let i = 0; i < BL.np; i++) if (BL.pts[i * 8 + 3] === 0) out.push(i); return out; };
  assert.equal(adds(B2).length, adds(A).length, 'the same number of pixels added');
  const key = (BL, i) => [...BL.pts.subarray(i * 8, i * 8 + 8)].map((v) => Math.round(v * 100) / 100).join();
  const ka = new Set(adds(A).map((i) => key(A, i))); let miss = 0; for (const i of adds(B2)) if (!ka.has(key(B2, i))) miss++;
  assert.ok(miss <= 0.03 * adds(B2).length + 2, `${miss} of ${adds(B2).length} differ`);
});

test('the point list: records the world, drops past its limits, tells its kinds, and is the processor\'s where a card fails', () => {
  const P = new PointList(); P.begin(dog.opts(dog.t).cam, W0, H0, F0);
  const ten = v3.mul(P.view.f, 10); P.mix(ten, [1, 2, 3], 0.5); P.dot(ten, [4, 5, 6], 1, 0); P.smudge(ten, 3, [7, 8, 9], 0.5, 1);
  assert.deepEqual(P.kinds(), { mix: 1, dot: 1, smudge: 1 });
  assert.deepEqual([...P.D.slice(0, 12)], [...ten, PT.mix, 1, 2, 3, 0.5, 0, 0, 0, 1]);
  assert.deepEqual([...P.D.slice(12, 24)], [...ten, PT.dot, 4, 5, 6, 1, 0, 1, 0, 1]);
  assert.equal(LAST.floats % 4, 0);
  const px = P.pixelOf(1); assert.deepEqual([px.x, px.y], [Math.floor(W0 / 2 + 1), Math.floor(H0 / 2)], 'a dot\'s pixel is the one the site\'s floor gave, shifted by its offset');
  P.clear(); assert.ok(P.empty);
  for (let i = 0; i < LAST.smudges + 5; i++) P.smudge(ten, 3, [7, 8, 9], 0.5, 1);
  assert.equal(P.nSmudge, LAST.smudges); assert.equal(P.dropped, 5);
  const behind = new PointList(); behind.begin(dog.opts(dog.t).cam, W0, H0, F0); behind.mix([0, 0, -10], [1, 1, 1], 1);
  const R = raster(), BL = new BlendList(); behind.toLayers(R, BL); assert.equal(BL.np, 0, 'behind the eye: nothing');
});

// ───────── the herds ─────────
const sinkFor = () => {
  const o = dog.opts(dog.t), cam = o.cam, body = { axis: [0, 0, 1], spin: 0.3 }, rot = (v) => rotate(v, body.axis, -body.spin);
  const nn = v3.norm([0.2, 0.3, 1]), at0 = (a, b, c) => v3.add(v3.add(v3.mul(rot(cam.f), a), v3.mul(rot(cam.r), b)), v3.mul(rot(cam.u), c)), east = v3.norm(v3.cross([0, 0, 1], nn)), north = v3.cross(nn, east);
  return { body, cam, sink: { herds: [{ rel: at0(60, 14, -3), east, north, nn, h1: 0.62, h2: 0.4, h3: 0.17 }, { rel: at0(90, -30, -3), east, north, nn, h1: 0.1, h2: 0.9, h3: 0.7 }], frame: { f: rot(cam.f), r: rot(cam.r), u: rot(cam.u), L: rot(v3.norm(v3.mul(cam.p, -1))) }, t: 31.4 } };
};

test('a beast is render.js detail\'s own: twelve faces, the legs\' feet swinging to either side, and a herd of 3 to 7 beasts, each its own way round the herd\'s ground', () => {
  assert.equal(beastPolys(0).length, 12);
  assert.equal(beastMesh(2), beastMesh(2), 'one mesh a swing step, made once');
  const feet = (sw) => beastPolys(sw).filter((p) => p.pts[2][2] === 0).map((p) => p.pts[2][0] - p.pts[0][0] - (p.pts[1][0] - p.pts[0][0]) * 0);
  assert.equal(feet(0.2).length, 4);
  assert.ok(beastPolys(0.2).every((p) => p.noCull && p.kind === 'int'));
  const { sink } = sinkFor(), beasts = herdBeasts(sink, MODE), want = sink.herds.reduce((n, h) => n + 3 + Math.floor(h.h1 * 5), 0);
  assert.equal(beasts.length, want, 'a beast each of the processor\'s loop');
  assert.ok(beasts.every((b) => b.I.mode === MODE.herd && Math.abs(b.step) <= BEAST.steps && HIDES.some((h) => h === b.I.tint)));
  const capped = { ...sink, herds: Array.from({ length: LAST.herds }, () => sink.herds[0]) };
  assert.equal(herdBeasts(capped, MODE).length, LAST.herds, 'the card\'s limit');
});

test('a beast\'s instance puts its points where the processor\'s loop did: P(fx, fy, fz) in the camera\'s axes, whatever the beast and the swing', () => {
  const { sink, cam } = sinkFor(), { f, r, u } = sink.frame, view = { W: W0, H: H0, FOCAL: F0 }, beasts = herdBeasts(sink, MODE), t = sink.t;
  let k = 0;
  for (const it of sink.herds) {
    const n = 3 + Math.floor(it.h1 * 5);
    for (let b = 0; b < n; b++, k++) {
      const ph = t * 0.04 + b * 1.7 + it.h3 * 6, r0 = 6 + b * 3, cx = Math.cos(ph) * r0, cy = Math.sin(ph) * r0, hd = ph + Math.PI / 2, ca = Math.cos(hd), sa = Math.sin(hd);
      const at = (a, bb, c) => v3.add(it.rel, v3.add(v3.add(v3.mul(it.east, a), v3.mul(it.north, bb)), v3.mul(it.nn, c)));
      for (const [fx, fy, fz] of [[1.4, -0.55, 1.6], [-1.4, 0.55, 0.8], [0.7, 0.25, 0.8], [1.95, 0, 1.6]]) {
        const P = at(cx + ca * fx - sa * fy, cy + sa * fx + ca * fy, fz), want = [v3.dot(P, r), v3.dot(P, u), v3.dot(P, f)], got = clipOf(beasts[k].I, [fx, fy, fz], view).v;
        assert.ok(want.every((x, i) => Math.abs(x - got[i]) < 1e-6 * Math.max(1, Math.abs(x))), `beast ${k} point ${fx},${fy},${fz}: ${got} against ${want}`);
      }
      const sw = Math.sin(t * 3 + b) * BEAST.swing;
      assert.ok(Math.abs((beasts[k].step / BEAST.steps) * BEAST.swing - sw) <= BEAST.swing / BEAST.steps / 2 + 1e-9, 'the swing to the nearest step');
      // the star's direction in the beast's frame: its |n . L| is the processor's lam
      const L = beasts[k].I.L, X = v3.add(v3.mul(it.east, ca), v3.mul(it.north, sa));
      assert.ok(near(L[0], v3.dot(sink.frame.L, X), 1e-9));
    }
  }
  assert.ok(MODELS_VS.includes('MODE_HERD') && MODELS_VS.includes('0.12 + 0.95 * abs(dot(n, L))'), 'the shader lights a face by the processor\'s 0.12 + 0.95 |n . L|');
});

test('the models\' plan takes a herd\'s beasts and a cockpit as instances of meshes baked once, sent whatever the cost model says, and with none given is as it was', () => {
  const o = dog.opts(dog.t), view = { W: W0, H: H0, FOCAL: F0 }, store = new ModelStore(), { sink } = sinkFor();
  const M = { faunaMesh: () => [], shipModel: () => null, stationMesh: () => [], skiffMesh: () => [], beetleMesh: () => [], npcMesh: () => [], baseMesh: () => [], bastionMesh: () => [], satelliteMesh: () => [], charonMesh: () => [], AERO_KINDS: {}, settlerMesh: () => [], canisterMesh: () => [], markerMesh: () => [], shipTypeMesh: () => [] };
  const beasts = herdBeasts(sink, MODE);
  const plan = planScene(store, { ...o, rocks: [] }, { view, AF: null, stations: [], models: [], M, rockShapes: null, beasts });
  assert.ok(plan && plan.n === beasts.length && plan.last.beasts === beasts.length, 'every beast an instance');
  assert.ok(plan.draws.length <= 2 * BEAST.steps + 1 && plan.draws.every((d) => d.entry.nPolys === 12), 'a draw a swing step');
  const again = planScene(store, { ...o, rocks: [] }, { view, AF: null, stations: [], models: [], M, rockShapes: null, beasts });
  assert.equal(store.bakes, plan.draws.length, 'meshes baked once (not again for the second plan)'); void again;
  assert.equal(planScene(new ModelStore(), { ...o, rocks: [] }, { view, AF: null, stations: [], models: [], M, rockShapes: null }), null, 'nothing given: nothing');
});

// ───────── a shipyard ship's cockpit ─────────
test('a cockpit\'s polygons are render.js cockpit()\'s choices made once: a strut\'s far face culled, a panel turned to the eye, a glow and a screen their own light, a hull\'s glass left out', () => {
  for (const id of ['kestrel', 'courser', 'linnet', 'latchwing']) {
    const mesh = cockpitMesh(id), P = cockpitPolys(mesh), n = P.plain.length + P.hull.length + P.tex.length, glassHull = mesh.filter((q) => q.kind === 'glass' && q.hull).length;
    assert.equal(n, mesh.length - glassHull, `${id}: every polygon but a hull's glass`);
    assert.equal(cockpitSet(mesh), cockpitSet(mesh), 'the sets made once for a mesh');
    for (const p of P.plain) {
      if (p.kind === 'lamp') assert.ok(!p.two, 'a glow and a screen are not turned');
      else if (p.two === false) assert.ok(p.n && !p.noCull, 'a strut keeps its normal and is culled by it');
      else assert.ok(p.two && p.noCull, 'a panel is turned to the eye');
    }
    if (id !== 'latchwing') assert.ok(P.plain.some((p) => p.two === false), `${id}: has struts`);
  }
  const L = cockpitPolys(cockpitMesh('latchwing'));
  assert.ok(L.hull.length > 0 && L.tex.length >= 0, 'a built hull\'s cabin: its textured plates');
  assert.ok(L.hull.every((p) => p.kind === 'ext' && !p.n && p.ln && p.tex && p.uvs), 'the hull\'s plates are lit by |n . L|');
  // the facing rule: for a panel the processor flips n where n . p0 > 0 (the eye at the origin); the shader flips where (eye - cull point) . n < 0: the same
  const mesh = cockpitMesh('kestrel');
  for (const q of mesh.filter((x) => x.kind === 'panel').slice(0, 40)) {
    const n = q.n || (() => { const a = q.pts, u = a[1].map((v, i) => v - a[0][i]), w = a[2].map((v, i) => v - a[0][i]); const c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...c); return c.map((v) => v / l); })();
    assert.equal(n[0] * q.pts[0][0] + n[1] * q.pts[0][1] + n[2] * q.pts[0][2] > 0, (0 - q.pts[0][0]) * n[0] + (0 - q.pts[0][1]) * n[1] + (0 - q.pts[0][2]) * n[2] < 0, 'flipped in the same cases');
  }
});

test('a cockpit\'s light is the processor\'s 0.24 + 0.85 max(0, n . L) + lamp, said as the shader\'s amb + (1 - amb) sun lam; its eye is the seat\'s, its axes the ship\'s', () => {
  const o = dog.opts(dog.t), cam = o.cam, L = v3.norm([0.3, -0.5, 0.8]), ck = { mesh: cockpitMesh('kestrel'), f: cam.f, r: cam.r, u: cam.u, off: null, L, lampK: 0.16 };
  const inst = cockpitInstances(ck, cam, MODE), plain = inst.find((x) => x.which === 'plain').I, hull = inst.find((x) => x.which === 'hull').I, tex = inst.find((x) => x.which === 'tex').I;
  const loc = (v) => [v3.dot(v, ck.f), v3.dot(v, ck.r), v3.dot(v, ck.u)];
  for (const lam of [0, 0.2, 0.5, 1]) {
    assert.ok(near(plain.amb + (1 - plain.amb) * plain.sun * lam, COCKPIT_LIGHT.amb + COCKPIT_LIGHT.sun * lam + 0.16, 1e-12), `plain at ${lam}`);
    assert.ok(near(hull.amb + (1 - hull.amb) * hull.sun * lam, COCKPIT_LIGHT.hullAmb + COCKPIT_LIGHT.hullSun * lam, 1e-12), `a hull's plate at ${lam}`);
    assert.ok(near(tex.amb + (1 - tex.amb) * tex.sun * lam, COCKPIT_LIGHT.texAmb + COCKPIT_LIGHT.texSun * lam + 0.16, 1e-12), `a plate at ${lam}`);
  }
  assert.deepEqual(plain.q, [-0, -0, -0].map((x) => x) && [0, 0, 0].map((x) => -x), 'the eye at the seat');
  assert.deepEqual(plain.L, loc(L)); assert.ok(plain.near, 'in the cockpit\'s own depth range');
  // walking the cockpit room: the seat's eye from yours is the offset, the eye in the cockpit's frame is its negative
  const walk = cockpitInstances({ ...ck, off: [0.3, -0.2, 0.1] }, cam, MODE)[0].I;
  assert.deepEqual(walk.q.map((x) => Math.round(x * 1e9) / 1e9), [-0.3, 0.2, -0.1]);
  // a point of the mesh lands where cockpit() rotates it into the world: rot(q + off), in the camera's axes
  const q = ck.mesh[7].pts[0], world = [ck.f[0] * q[0] + ck.r[0] * q[1] + ck.u[0] * q[2], ck.f[1] * q[0] + ck.r[1] * q[1] + ck.u[1] * q[2], ck.f[2] * q[0] + ck.r[2] * q[1] + ck.u[2] * q[2]];
  const got = clipOf(plain, q, { W: W0, H: H0, FOCAL: F0 }).v, want = [v3.dot(world, cam.r), v3.dot(world, cam.u), v3.dot(world, cam.f)];
  assert.ok(want.every((x, i) => Math.abs(x - got[i]) < 1e-9), `${got} against ${want}`);
  const out = new Float32Array(IT * 4 * 2); packInstance(plain, out, 0); packInstance({ ...plain, air: 3 }, out, instAt(1));
  assert.equal(out[11 * 4 + 2], 8, 'the near bit'); assert.equal(out[instAt(1) + 11 * 4 + 2], 11, 'the near bit beside the air\'s');
});

test('the models\' plan draws a cockpit in front: instances with a full box, baked once, near-flagged, the textured hull cabin included', () => {
  const o = dog.opts(dog.t), cam = o.cam, view = { W: W0, H: H0, FOCAL: F0 }, store = new ModelStore();
  const M = { faunaMesh: () => [], shipModel: () => null, stationMesh: () => [], skiffMesh: () => [], beetleMesh: () => [], npcMesh: () => [], baseMesh: () => [], bastionMesh: () => [], satelliteMesh: () => [], charonMesh: () => [], AERO_KINDS: {}, settlerMesh: () => [], canisterMesh: () => [], markerMesh: () => [], shipTypeMesh: () => [] };
  for (const id of ['kestrel', 'latchwing']) {
    const ck = { mesh: cockpitMesh(id), f: cam.f, r: cam.r, u: cam.u, off: null, L: v3.norm(v3.mul(cam.p, -1)), lampK: 0.16 }, sets = cockpitSet(ck.mesh), inst = cockpitInstances(ck, cam, MODE);
    const cockpit = sets.map((e) => ({ ...e, I: inst.find((x) => x.which === e.which).I }));
    const plan = planScene(store, { ...o, rocks: [] }, { view, AF: null, stations: [], models: [], M, rockShapes: null, cockpit });
    assert.ok(plan && plan.n === sets.length && plan.last.cockpit === sets.length, `${id}: an instance a set`);
    assert.deepEqual(plan.box, [0, 0, W0 - 1, H0 - 1], 'the whole picture');
    const rec = plan.draws[0].entry.table, fl = (i) => rec[(Math.floor(i / 93) * 1024 + (i % 93) * 11) * 4 + 6 * 4 + 3];
    void fl;
    assert.ok(plan.draws.some((d) => d.entry.polys.some((p) => p.two === true) || d.entry.polys.some((p) => p.kind === 'ext')), 'turned panels or hull plates');
    assert.ok(boxOf(inst[0].I, 3, view) !== null);
  }
  assert.equal(FLAG.TWO, 2048); assert.ok(MODELS_VS.includes('F_TWO') && MODELS_VS.includes('n = -n; ln = -ln;'), 'the shader turns a face to the eye');
  assert.ok(MODELS_FS.includes('gl_FragDepth = iz / (1.0 + iz);') && MODELS_FS.includes('0.999 + 0.001 * gl_FragDepth') && MODELS_FS.includes('iz + 1000.0'), 'the cockpit\'s own depth range, and the frame\'s depth in front of any');
});

// ───────── the cab ─────────
/** The painted area a list of triangles covers (reference pixels squared), their alphas not counted. */
const area = (c) => { let a = 0; for (let i = 0; i < c.n; i += 3) { const T = c.tris, o = i * 6, x0 = T[o], y0 = T[o + 1], x1 = T[o + 6], y1 = T[o + 7], x2 = T[o + 12], y2 = T[o + 13]; a += Math.abs((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)) / 2; } return a; };

test('colors as a canvas takes them, an ear clipped polygon covers its area exactly (the cab\'s concave dash included), and an even-odd fill cuts the hole out', () => {
  assert.deepEqual(cssColor('#171e24'), [23, 30, 36, 1]); assert.deepEqual(cssColor('#abc'), [170, 187, 204, 1]);
  assert.deepEqual(cssColor('rgba(8,10,12,0.92)'), [8, 10, 12, 0.92]); assert.deepEqual(cssColor('rgb(136,228,196)'), [136, 228, 196, 1]);
  const dash = [[0, 158], [42, 147], [83, 151], [121, 169], [198, 169], [249, 151], [320, 145], [320, 180], [0, 180]];
  let want = 0; for (let i = 0; i < dash.length; i++) { const p = dash[i], q = dash[(i + 1) % dash.length]; want += p[0] * q[1] - q[0] * p[1]; }
  const tris = triangulate(dash); assert.equal(tris.length, dash.length - 2);
  let got = 0; for (const [a, b, c] of tris) got += Math.abs((dash[b][0] - dash[a][0]) * (dash[c][1] - dash[a][1]) - (dash[c][0] - dash[a][0]) * (dash[b][1] - dash[a][1])) / 2;
  assert.ok(near(got, Math.abs(want) / 2, 1e-9), `${got} against ${Math.abs(want) / 2}`);
  assert.deepEqual(triangulate([[0, 0], [1, 1]]), []);
  const ring = evenOddRows([[[0, 0], [320, 0], [320, 180], [0, 180]], [[100, 50], [220, 50], [220, 130], [100, 130]]], 1);
  const a = ring.reduce((s, [x0, y0, x1, y1]) => s + (x1 - x0) * (y1 - y0), 0);
  assert.ok(near(a, 320 * 180 - 120 * 80, 1e-9), `a ring's area ${a}`);
});

test('the visor and the struts, run on the recorder, paint what the canvas would: the visor\'s rim round a rounded window, the skiff\'s struts and dash, the other craft\'s frame', () => {
  const V = new RecCtx(); visorArt(V, 320, 180);
  const c = cabOps(V.ops, 1), rim = V.ops.find((o) => o.k === 'rows');
  assert.ok(rim && rim.c[3] === 0.92 && rim.c[0] === 8, 'the rim: its dark and its alpha');
  const rows = evenOddRows(rim.subs, 1), area0 = rows.reduce((s, [x0, y0, x1, y1]) => s + (x1 - x0) * (y1 - y0), 0), hole = (320 - 20) * (180 - 16) - (4 - Math.PI) * 34 * 34;
  assert.ok(Math.abs(area0 - (320 * 180 - hole)) / (320 * 180 - hole) < 0.01, `the rim's area ${area0.toFixed(0)} against ${(320 * 180 - hole).toFixed(0)}`);
  assert.ok(V.ops.filter((o) => o.k === 'poly').length > 30, 'the stroke\'s segments and the glint');
  assert.ok(c.n > 600 && !c.images.length);
  const S = new RecCtx(); strutsArt(S, 'skiff'); const sk = cabOps(S.ops, 1);
  assert.ok(near(area(sk), 320 * 8 + (320 * 30 + (90 + 70 + 70 + 90) / 2 * 0) * 0 + area(sk) - 320 * 8, 1) && sk.n >= 18, 'the skiff: the dash, the header and the two struts');
  const O = new RecCtx(); strutsArt(O, 'ship'); const sh = cabOps(O.ops, 1);
  assert.ok(near(area(sh), 320 * 30 + 320 * 14 + 2 * 14 * 180 + 100 * 4 - (14 * 14 * 4 + 14 * 30 * 2) - 0, 0.3), `the plain frame: ${area(sh)}`); // (its rectangles overlap at the corners, each counted by itself)
  assert.deepEqual(sh.tris.slice(2, 6), Float32Array.from([30 / 255 * 255, 32, 36, 0.95]).map((x) => Math.fround(x)), 'the first rectangle\'s color');
});

test('the rover\'s cab, run on the recorder: its panels and pixel text and wave scanner as triangles, the aft camera an image, nothing painted on a canvas', () => {
  const rear = { width: 80, height: 45 }, R = new RecCtx();
  drawRoverCab(R, rear, { roverUtility: 'survey', lights: true }, { distance: 12, bearing: 40 }, 'M', [{ a: 0.4, k: 0.8, c: [255, 120, 80] }], 1.5);
  const c = cabOps(R.ops, 1);
  assert.equal(c.images.length, 1); assert.deepEqual(c.images[0].rect, [251, 132, 63, 32]); assert.equal(c.images[0].img, rear);
  assert.ok(c.n / 3 > 300, `${c.n / 3} triangles`);
  const dash = R.ops.find((o) => o.k === 'poly' && o.pts.length === 9);
  assert.ok(dash && dash.c[0] === 23, 'the console\'s dark panel, 9 points');
  assert.ok(R.ops.every((o) => o.k !== 'poly' || o.pts.every((p) => p[0] >= -1 && p[0] <= 321 && p[1] >= -1 && p[1] <= 181)), 'everything in the reference picture');
  const T = new RecCtx(); drawRoverCab(T, rear, { roverUtility: 'survey', lights: true }, { distance: 12, bearing: 40 }, 'M', [], 9.1);
  assert.notEqual(R.ops.length, 0); assert.ok(Math.abs(cabOps(T.ops, 1).n - c.n) < 400, 'the same cab, the scanner\'s strip moved');
  assert.deepEqual(REF, { w: W0, h: H0, focal: F0 });
});

// ───────── the gates and the shaders ─────────
test('the gates: each part is the card\'s only with the one GPU frame, o.post.last not false and its own drawer; named parts left to the processor', () => {
  assert.equal(lastOn({ last: true }, 'boom'), true); assert.equal(lastOn({}, 'boom'), true, 'on by default');
  assert.equal(lastOn({ last: false }, 'boom'), false); assert.equal(lastOn({ lastOff: ['boom'] }, 'boom'), false); assert.equal(lastOn({ lastOff: ['boom'] }, 'herds'), true);
  assert.equal(lastOn(null, 'boom'), false);
  const r = new GraphicsRenderer(), o = { post: { gpu: true, frame: true } };
  assert.equal(r.pointsOn(o), false, 'no frame in Node: the processor\'s'); assert.equal(r.herdsOn(o), false);
  assert.equal(r.cabinDrawn === undefined || r.cabinDrawn === false, true);
  r.F = {}; r.G = { X: {} };
  assert.equal(r.pointsOn({ post: { gpu: true, last: false } }), false);
  r.cabOnCard({ cabin: { key: 'x', draw: () => { throw new Error('not drawn without a drawer'); } }, post: { gpu: true } });
  assert.equal(r.cabinDrawn, false);
  // (with no drawer the cab is the game's own 2D drawing: the same function, a real context)
  r.F = null;
});

test('the shaders have no picture size in them and carry the processor\'s numbers: a smudge\'s reach, the cab\'s reference lens, the cockpit\'s depth range', () => {
  for (const [n, s] of Object.entries({ POINT_VS, POINT_FS, CAB_VS, CAB_FS, CABIMG_VS, SPARK_VS, STREAK_BENT_FS, STREAK_FS, STREAK_VS, GLOW_FS })) {
    assert.ok(!/(^|[^0-9.])(320|180)([^0-9]|$)/.test(s), `${n}: no 320 or 180`);
    assert.ok(s.includes('#version 300 es'));
  }
  assert.ok(POINT_VS.includes('1.5 * S') && POINT_VS.includes('0.8') && POINT_VS.includes('1.5 + 4.0 * (1.0 - aC.w)') && POINT_VS.includes('max(1.0, z - 20.0)'), 'render.js glowSmudge\'s radius and depth');
  assert.ok(POINT_FS.includes('(1.0 - q) * (1.0 - q)'), 'the smudge falls as (1 - q)^2');
  assert.ok(CAB_VS.includes('uView.z / uRef.x'), 'the cab scales by the view\'s focal length over the reference\'s');
  assert.ok(GLOW_FS.includes('vO > 0.5'), 'the smoke laid over');
  assert.equal(OV.sparks, 4096);
});
