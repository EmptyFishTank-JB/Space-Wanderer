// The flight renderer's worlds in parts (src/flight/render.js), so another renderer can draw some of them: each world
// set up first (sphereSetup: nothing, a speck or a disc, from where it is and nothing drawn), then drawn (speckDraw;
// sphereFill and sphereAfter), the worlds' loop a list of steps (worlds, drawSteps). Set up ahead and drawn after, the
// picture, its depth and the star's glare are the same as ever, on the render-hash tool's views (tools/render-hash.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { solScene, views } from '../tools/render-hash.mjs';
import { SpaceRenderer, inClouds } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { hex } from '../src/render/gfx.js';

const { scene, sky } = solScene();
const VIEWS = Object.fromEntries(views(scene).map((v) => [v.name, v]));
const optsOf = (v) => ({ scene, sky, cam: v.cam, t: 12.5, orbits: false });
const fnv = (u8) => { let h = 2166136261; for (let i = 0; i < u8.length; i++) h = Math.imul(h ^ u8[i], 16777619); return h >>> 0; };

/** Every world set up before any is drawn (but the near one and a giant you're in: those as ever), then drawn in two goes. */
class Ahead extends SpaceRenderer {
  worlds(o, air, list, near) {
    const steps = list.map(({ b }) => ((near && near.body === b) || inClouds(b, o.cam) ? { b, cpu: true } : { b, S: this.sphereSetup(b, o, false, air) }));
    this.set = steps.filter((s) => s.S).length;
    const half = steps.length >> 1;
    this.drawSteps(steps, 0, half, o, air, near);
    this.drawSteps(steps, half, steps.length, o, air, near);
  }
}
/** A renderer that keeps each setup it makes, by world. */
class Spy extends SpaceRenderer {
  sphereSetup(b, ...a) { const S = super.sphereSetup(b, ...a); (this.setups ||= new Map()).set(b.id, S); return S; }
}
const drawn = (K, v, s) => { const r = new K(); r.render(null, optsOf(v), s); return r; };

test("the worlds' parts are there, with the arguments they take", () => {
  const P = SpaceRenderer.prototype;
  for (const [m, n] of [['worlds', 4], ['drawSteps', 6], ['sphere', 4], ['sphereSetup', 4], ['sphereFill', 2], ['sphereAfter', 2], ['starMark', 2], ['speckDraw', 1], ['speck', 6]]) {
    assert.equal(typeof P[m], 'function', m);
    assert.equal(P[m].length, n, `${m} takes ${n}`);
  }
  assert.equal(typeof inClouds, 'function');
  assert.ok(Object.getPrototypeOf(GraphicsRenderer.prototype) === P, 'the graphics settings\' renderer has them too');
});

test('set up ahead and drawn after: the same picture, depth and glare on every view, at 1x and 2x', () => {
  let set = 0;
  for (const v of Object.values(VIEWS)) {
    for (const s of [1, 2]) {
      const a = drawn(SpaceRenderer, v, s), b = drawn(Ahead, v, s);
      assert.equal(fnv(b.R.bytes), fnv(a.R.bytes), `${v.name} ${s}x: the picture`);
      assert.equal(fnv(new Uint8Array(b.R.depth.buffer)), fnv(new Uint8Array(a.R.depth.buffer)), `${v.name} ${s}x: the depth`);
      assert.deepEqual(b.starAt, a.starAt, `${v.name} ${s}x: the glare`);
      set += b.set;
    }
  }
  assert.ok(set > 100, `worlds set up ahead: ${set}`);
});

test("a disc's record: what its pixels need, and its air's glow only round a world whose air you're not in", () => {
  // (sunTan: the star's angular radius, the soft edge of the rings' shadow)
  const KEYS = ['kind', 'b', 'meshed', 'ringsOnly', 'star', 'ox', 'oy', 'oz', 'rad', 'dist', 'hgt', 'ring', 'sunTan', 'atmo', 'aD', 'ocf', 'ocr', 'ocu', 'cz', 'x0', 'y0', 'x1', 'y1', 'prad', 'sx', 'sy', 'centered', 'Ld', 'T0', 'T1', 'T2', 'tex', 'cloudOff', 'CC', 'rimC', 'limbW', 'flow', 'storms', 'edgeC', 'dK', 'hot', 'limbC', 'tt', 'c2', 'oo', 'detail', 'seedD', 'ringA', 'ocA', 'fA', 'rA', 'uA', 'seaS', 'halo', 'fs', 'rimB']; // (fs, rimB: the air's forward scattering, scatter.js)
  const earth = drawn(Spy, VIEWS.earthFar, 1).setups.get('earth');
  assert.deepEqual(Object.keys(earth).sort(), [...KEYS].sort());
  assert.equal(earth.kind, 'disc');
  assert.ok(earth.atmo > 0 && earth.halo === true, 'Earth from 13,600 km: its air glows round it');
  assert.ok(earth.detail && !earth.flow && !earth.ring && !earth.star && earth.centered);
  assert.ok(earth.x0 >= 0 && earth.x1 < 320 && earth.y0 >= 0 && earth.y1 < 180 && earth.x0 <= earth.x1);
  assert.ok(Math.abs(earth.c2 - earth.hgt * (2 * earth.rad + earth.hgt)) < 1e-6 * earth.c2);
  // 150 m up, in Earth's own air: no glow round the world you're in (the sky is its air)
  const ground = drawn(Spy, VIEWS.earthGround, 1).setups.get('earth');
  assert.ok(ground && ground.kind === 'disc' && ground.meshed && ground.atmo > 0 && ground.halo === false);
  // down in Saturn's air: its rings alone, no glow
  const sat = drawn(Spy, VIEWS.saturnInAir, 1).setups.get('saturn');
  assert.ok(sat && sat.ringsOnly && sat.ring && sat.flow && sat.halo === false);
  // the star, a disc from Mercury
  const star = drawn(Spy, VIEWS.starMercury, 1).setups.get('star');
  assert.ok(star.kind === 'disc' && star.star && star.hot && star.limbC && !star.tex && star.halo === false);
});

test("a speck's record, and null for a world not drawn at all", () => {
  const r = drawn(Spy, VIEWS.marsPhobos, 1), all = [...r.setups.values()];
  const specks = all.filter((S) => S && S.kind === 'speck');
  assert.ok(specks.length >= 3, `${specks.length} specks`);
  for (const S of specks) {
    assert.deepEqual(Object.keys(S).sort(), ['a', 'b', 'c', 'iz', 'kind', 'pr', 'star', 'sx', 'sy', 'x', 'y'].sort());
    assert.ok(S.x >= 0 && S.x < 320 && S.y >= 0 && S.y < 180 && S.x === Math.floor(S.sx) && S.y === Math.floor(S.sy));
    assert.ok(S.iz > 0 && S.pr < 1.2 && S.a > 0 && S.a <= 1 && S.c.length === 3);
  }
  const sun = r.setups.get('star');
  assert.ok(sun.kind === 'speck' && sun.star === true && sun.a === 0.7, 'the star from Phobos: a speck in its glow');
  assert.ok(all.some((S) => S === null), 'worlds behind you, or off the screen: nothing');
});

test('a setup reads nothing drawn: the same record over a raster full of anything', () => {
  const r = new SpaceRenderer(), o = optsOf(VIEWS.earthFar);
  r.use(2);
  const air = r.skyFill(o), earth = scene.byId.earth;
  r.R.color.fill(0); r.R.depth.fill(0);
  const A = r.sphereSetup(earth, o, false, air);
  r.R.color.fill(0xff00ff00); r.R.depth.fill(5);
  const B = r.sphereSetup(earth, o, false, air);
  assert.deepEqual(B, A);
  assert.equal(r.R.depth[0], 5, 'and draws nothing');
});

test("starMark: the star's place for the glare, a disc's as big as it's drawn, a speck's its own size", () => {
  const disc = drawn(Spy, VIEWS.starMercury, 1), S = disc.setups.get('star'), W = disc.R.w;
  const k = Math.floor(S.sy) * W + Math.floor(S.sx);
  assert.deepEqual(disc.starAt, { x: S.sx, y: S.sy, r: S.prad, c: hex(scene.byId.star.b.color || '#ffffff'), k, iz: disc.starAt.iz });
  assert.ok(disc.starAt.iz > 0, 'the depth at its middle, the star drawn there');
  const speck = drawn(Spy, VIEWS.marsPhobos, 1), P = speck.setups.get('star');
  assert.deepEqual(speck.starAt, { x: P.sx, y: P.sy, r: P.pr, c: P.c, k: P.y * speck.R.w + P.x, iz: P.iz });
  // off the screen: no pixel, and the depth given
  assert.equal(disc.starMark({ ...S, sx: -40, sy: 20 }, 0).k, -1);
});

test('drawSteps: a null setup draws nothing; a run of steps split anywhere draws as one', () => {
  const r = new SpaceRenderer(), o = optsOf(VIEWS.marsPhobos);
  r.use(1); r.R.color.fill(0xff000000); r.R.depth.fill(0);
  r.drawSteps([{ b: scene.byId.mars, S: null }], 0, 1, o, null, null);
  assert.ok(r.R.color.every((c) => c === 0xff000000) && r.R.depth.every((d) => d === 0));
  // the worlds of the Phobos view, set up, drawn at once and in three goes
  const list = scene.bodies.map((b) => ({ b, d: Math.hypot(b.c[0] - o.cam.p[0], b.c[1] - o.cam.p[1], b.c[2] - o.cam.p[2]) })).sort((a, b) => b.d - a.d);
  const run = (cuts) => {
    const q = new SpaceRenderer();
    q.use(1); q.R.color.fill(0xff000000); q.R.depth.fill(0);
    const steps = list.map(({ b }) => ({ b, S: q.sphereSetup(b, o, false, null) }));
    const at = [0, ...cuts, steps.length];
    for (let i = 0; i + 1 < at.length; i++) q.drawSteps(steps, at[i], at[i + 1], o, null, null);
    return [fnv(q.R.bytes), fnv(new Uint8Array(q.R.depth.buffer)), JSON.stringify(q.starAt)];
  };
  assert.deepEqual(run([5, 11]), run([]));
});
