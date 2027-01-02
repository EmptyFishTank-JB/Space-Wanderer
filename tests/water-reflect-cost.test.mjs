// The water reflections' cost (docs/water-reflect/README.md "Cost", docs/engine/water-reflect-perf.md): what keeps the reflected view near a millisecond. The ground's frame records of the
// reflected view kept apart from the main view's (they undid each other's holds every frame), its seabed left out, the records' texture sent only when they changed; the view drawn at half
// rate where nothing in it moves (the camera's turn taken out by the resolve: reprojected); no view where no water is on the picture, or where it would be empty; the view's memory of its
// models' levels of detail its own. Node checks the pure parts and the wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { staticTris, staticsOf, frameRecords, dryTris, TRIS, DYN_TEXELS, STAT_TEXELS } from '../src/flight/gpu-ground.js';
import { openSeaOf } from '../src/flight/water-reflect-view.js';
import { groundGrids } from '../src/flight/ground.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { bodyTexture } from '../src/render/celestial.js';
import { rotate, relief, v3 } from '../src/flight/world3d.js';
import { groundShots } from '../dev/gpu-ground-shots.js';
import { data } from './helpers.mjs';
import { waterShare, reuseOk, snapOf, localAxes, reflectPlan, REUSE, LEVELS, WATER_GRID } from '../src/flight/water-reflect.js';
import { RESOLVE_FS } from '../src/flight/water-reflect-glsl.js';

const src = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

async function ring() {
  const shot = (await groundShots(data)).find((x) => x.name === 'groundRace'), o = shot.opts(false), R = new SpaceRenderer(), near = R.groundBody(o), body = near.body;
  const eyeB = rotate(v3.sub(o.cam.p, body.c), body.axis, -body.spin), nb = v3.norm(eyeB), alt = Math.max(0.0005, near.alt - relief(body, nb)), tex = bodyTexture(body.b, o.scene.texSeed);
  const grids = groundGrids(body, nb, alt), g = grids[1], pow2 = (v) => 2 ** Math.round(Math.log2(v)), Rm = body.R * 1000, Tmax = pow2(grids.at(-1).g * 4000);
  const origin = { Rm, u0: Math.floor((grids[0].cu * Rm) / Tmax) * Tmax, w0: Math.floor((grids[0].cv * Rm) / Tmax) * Tmax };
  const vxOf = (d) => { const n = g.n, vx = new Float64Array(n * n * 3); for (let i = 0; i < n * n; i++) for (let k = 0; k < 3; k++) vx[i * 3 + k] = (g.pos[i * 3 + k] - eyeB[k]) * 1000 - d[k]; return vx; };
  return { body, g, S: () => staticTris(body, tex, g, near.alt, [120, 100, 90]), tile: pow2(g.g * 4000), origin, vxOf };
}

test('the reflected view\'s ground records are its own: the main view\'s hold survives it, and its records are what a fresh ring gives at its eye and lens', async () => {
  const { body, g, S: make, tile, origin, vxOf } = await ring();
  const S = make(), L = TRIS * DYN_TEXELS * 4, main = new Float32Array(L), refl = new Float32Array(L);
  const vxM = vxOf([0, 0, 0]), vxR = vxOf([0, 0, -24]); // (the mirrored eye 24 m under the real one: 12 m over the water)
  const a = frameRecords(body, g, S, vxM, { focal: 222 }, origin, tile, main, 0), sig = S.recSig;
  main.changed = false;
  const b = frameRecords(body, g, S, vxR, { focal: 111, rec: 'reflect' }, origin, tile, refl, 0);
  assert.equal(S.recSig, sig, 'the main view\'s record of what its rows were made from is left alone');
  assert.ok(S.recBy && S.recBy.reflect && S.recBy.reflect.recSig, 'the reflected view\'s kept under its name');
  assert.equal(frameRecords(body, g, S, vxM, { focal: 222 }, origin, tile, main, 0), a, 'the main view\'s next frame: the same count');
  assert.equal(main.changed, false, 'held: its rows not made again (so not sent to the card again)');
  const fresh = new Float32Array(L), c = frameRecords(body, g, make(), vxR, { focal: 111 }, origin, tile, fresh, 0);
  assert.equal(b, c);
  for (let i = 0; i < L; i++) if (fresh[(i - (i % 12)) + 8]) assert.equal(refl[i], fresh[i], `texel float ${i}`);
  // (and before this round the two views shared one record: the main view's was made again every frame)
  refl.changed = false;
  frameRecords(body, g, S, vxR, { focal: 111, rec: 'reflect' }, origin, tile, refl, 0);
  assert.equal(refl.changed, false, 'the reflected view holds its own too');
});

test('a dry view leaves the seabed out (triangles with all three corners in the sea); the main view draws them; dryTris counts what stands out of the sea', async () => {
  const { body, g, S: make, tile, origin, vxOf } = await ring();
  const S = make(), all = dryTris(S);
  assert.ok(all > 0 && all <= TRIS);
  // (half the triangles marked all-sea, as a ring over a seabed: their sea bits, texel 2's w)
  const W = { ...S, T: S.T.slice(), recSig: undefined, recSoft: undefined, rec: undefined, recBy: undefined, dryTris: undefined };
  let marked = 0;
  for (let t = 0; t < TRIS; t += 2) if (!W.skip[t]) { W.T[t * STAT_TEXELS * 4 + 11] = 56; marked++; }
  assert.equal(dryTris(W), all - marked);
  const L = TRIS * DYN_TEXELS * 4, vx = vxOf([0, 0, 0]);
  const wet = new Float32Array(L), dry = new Float32Array(L);
  frameRecords(body, g, W, vx, { focal: 222 }, origin, tile, wet, 0);
  frameRecords(body, g, W, vx, { focal: 222, rec: 'reflect', dry: true }, origin, tile, dry, 0);
  let seaDrawn = 0, seaDry = 0, landSame = true;
  for (let t = 0; t < TRIS; t++) {
    const sea = ((W.T[t * STAT_TEXELS * 4 + 11] | 0) & 56) === 56;
    if (sea) { seaDrawn += wet[t * 12 + 8]; seaDry += dry[t * 12 + 8]; } else if (wet[t * 12 + 8] !== dry[t * 12 + 8]) landSame = false;
  }
  assert.ok(seaDrawn > 0, 'the main view draws the seabed it faces');
  assert.equal(seaDry, 0, 'the dry view none of it');
  assert.ok(landSame, 'and the rest the same');
});

test('open sea: every ring round the real eye has no triangle out of the sea; asked before the reflected view has drawn anything, it reads only the body, the eye and the look', async () => {
  const shots = await groundShots(data), at = (name) => { const o = shots.find((x) => x.name === name).opts(false); return { o, near: new SpaceRenderer().groundBody(o) }; };
  const { o, near } = at('groundCoast'), body = near.body, eyeB = rotate(v3.sub(o.cam.p, body.c), body.axis, -body.spin), nb = v3.norm(eyeB);
  const grids = groundGrids(body, nb, Math.max(0.0005, near.alt - relief(body, nb))), k = { body, tex: bodyTexture(body.b, o.scene.texSeed), nearAlt: near.alt, rockC: [120, 100, 90], crisp: false, seabed: false };
  assert.equal(openSeaOf(near, o.cam.p, { crisp: false }), false, 'the rings\' statics not made yet: the safe answer (the ground is drawn)');
  const S = grids.map((g) => staticsOf(k, g, true));
  assert.equal(openSeaOf(near, o.cam.p, { crisp: false }), S.every((x) => dryTris(x) === 0), 'made: the coast\'s land stands out of the sea');
  assert.equal(openSeaOf(near, o.cam.p, { crisp: false }), false);
  const kept = S.map((x) => x.dryTris);
  for (const x of S) x.dryTris = 0; // (every ring all open water, as far out at sea)
  try {
    assert.equal(openSeaOf(near, o.cam.p, { crisp: false }), true, 'open sea');
    assert.equal(openSeaOf(near, o.cam.p, { crisp: true }), false, 'another look: its statics are not made');
  } finally { S.forEach((x, i) => { x.dryTris = kept[i]; }); }
  const dry = at('groundRace');
  assert.equal(openSeaOf(dry.near, dry.o.cam.p, {}), false, 'a world without a sea');
  assert.equal(openSeaOf(null, o.cam.p, {}), false);
});

// ───────── the water on the picture ─────────
const R = 6371, Rm = R * 1000;
const sea = { id: 'sea', c: [0, 0, 0], R, seas: [{}], axis: [0, 0, 1], spin: 0, kind: 'planet' };
const look = (h, pitch, yaw = 0) => {
  const up = [0, 0, 1], e = [Math.cos(yaw), Math.sin(yaw), 0], side = v3.cross(up, e);
  const f = v3.norm(v3.add(v3.mul(e, Math.cos(pitch)), v3.mul(up, Math.sin(pitch)))), r = v3.norm(v3.cross(f, up)), u = v3.cross(r, f);
  void side;
  return { p: [0, 0, R + h / 1000], f, r, u };
};
const view = { W: 320, H: 180, focal: 160 / Math.tan(1.2 / 2) };

test('the water\'s share of the picture: looking down, most of it; level, the lower half; up at the sky, none (then no reflection is drawn)', () => {
  const share = (h, pitch) => { const a = reflectPlan({ bodies: [sea] }, look(h, pitch), LEVELS.high); return waterShare(a.local, a.h, a.Rw, view); };
  assert.ok(share(10, -1.2) > 0.9, `down: ${share(10, -1.2)}`);
  const level = share(10, 0);
  assert.ok(level > 0.35 && level < 0.6, `level: ${level}`);
  assert.equal(share(10, 1.2), 0, 'up at the sky');
  const sliver = share(10, 0.35); // (the picture's lower edge 0.37 rad under its middle: a sliver of sea along it)
  assert.ok(sliver > 0 && sliver < 0.1, `the sea along the bottom edge (a sliver): found by the edge rays (${sliver})`);
  assert.equal(WATER_GRID[0] * WATER_GRID[1] > 300, true);
  // (the resolve's own limit: past FADE_M[1] nothing is reflected, so a high eye looking level has little share: the horizon is farther than that)
  assert.ok(share(20000, -0.02) < level, 'from 20 km up, level: only the near water counts');
});

// ───────── half rate ─────────
test('the last frame\'s view stands for this one only where nothing in it moves by a pixel', () => {
  const cam = look(6, -0.1), ship = { p: v3.add(cam.p, [0.04, 0.01, -0.002]), mesh: 'courser' }, snap = snapOf(cam, [ship]);
  assert.equal(reuseOk(snap, cam, [ship]), true, 'nothing moved');
  const moved = (m) => ({ ...cam, p: v3.add(cam.p, [m / 1000, 0, 0]) });
  assert.equal(reuseOk(snap, moved(REUSE.move * 0.5), [{ ...ship, p: v3.add(ship.p, [REUSE.move * 0.5 / 1000, 0, 0]) }]), true, 'the eye and the ship moved together a little');
  assert.equal(reuseOk(snap, moved(REUSE.move * 2), [ship]), false, 'the eye moved too far');
  assert.equal(reuseOk(snap, cam, [{ ...ship, p: v3.add(ship.p, [0.002, 0, 0]) }]), false, 'the ship 2 m on (a pixel and more at 40 m)');
  assert.equal(reuseOk(snap, cam, [ship, ship]), false, 'another model');
  assert.equal(reuseOk(snap, cam, [{ ...ship, mesh: 'skiff' }]), false, 'another mesh');
  const turned = (k) => look(6, -0.1 + k);
  assert.equal(reuseOk(snap, turned(REUSE.turn * 0.5), [ship]), true, 'a small turn: the resolve takes it out');
  assert.equal(reuseOk(snap, turned(REUSE.turn * 2), [ship]), false, 'a big one');
  assert.equal(reuseOk(null, cam, [ship]), false);
  assert.equal(reuseOk(snap, cam, [ship], { ...REUSE, on: false }), false, 'off');
  assert.equal(REUSE.max, 1, 'never two frames in a row: the view is at most a frame old');
});

test('the resolve looks the view up where the axes it was drawn with send the ray: the same pixel with this frame\'s, the turned camera\'s pixel after a turn', () => {
  assert.ok(/uniform vec4 uQF;/.test(RESOLVE_FS) && /uniform vec4 uQR;/.test(RESOLVE_FS) && /uniform vec4 uQU;/.test(RESOLVE_FS));
  assert.ok(/pi = clamp\(ivec2\(floor\(qs\)\)/.test(RESOLVE_FS), 'the planar view read at the reprojected texel');
  assert.ok(!/ivec2 pi = ivec2\(gl_FragCoord\.xy\), top/.test(RESOLVE_FS), 'the streaks read there too');
  // the shader's sums in JS: a pixel's ray (this frame's axes), then the pixel the axes Q put it at
  const W = 320, H = 180, f = 190, w = 160, h = 90;
  const ray = (L, x, y) => { const P = [(x / w) * W, (y / h) * H], dx = (P[0] - W / 2) / f, dy = -(P[1] - H / 2) / f; return [0, 1, 2].map((k) => L.f[k] + L.r[k] * dx + L.u[k] * dy); };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const pixel = (v, Q) => { const qz = dot(v, Q.f); return [((W / 2 + (f * dot(v, Q.r)) / qz) / W) * w, ((H / 2 - (f * dot(v, Q.u)) / qz) / H) * h]; };
  const up = [0, 0, 1], now = localAxes(look(6, -0.1), up), was = localAxes(look(6, -0.1 + 0.02, 0.01), up);
  for (const [x, y] of [[0.5, 0.5], [80.5, 60.5], [159.5, 89.5]]) {
    const p = pixel(ray(now, x, y), now);
    assert.ok(Math.abs(p[0] - x) < 1e-6 && Math.abs(p[1] - y) < 1e-6, 'the same axes: the same pixel');
    // (a direction the old camera saw at pixel q is found at q from the new camera's pixel that sees it)
    const q = pixel(ray(now, x, y), was), back = pixel(ray(was, q[0], q[1]), now);
    assert.ok(Math.abs(back[0] - x) < 1e-6 && Math.abs(back[1] - y) < 1e-6, 'reprojected: the old view\'s pixel holds this ray');
  }
});

// ───────── the wiring ─────────
test('the wiring: the reflected view\'s own records and texture, the upload only on a change, reuse and the skips, the models\' levels remembered apart, shared sky light and planetshine', () => {
  const draw = src('src/flight/gpu-ground-draw.js'), view = src('src/flight/water-reflect-view.js'), models = src('src/flight/gpu-models.js'), post = src('src/flight/render-post.js');
  assert.ok(/rec: 'reflect', dry: true/.test(draw) && /this\.dynR \|\|= this\.dynTex\(\)/.test(draw), 'its own records and texture');
  assert.ok(/if \(dynBuf\.changed \|\| dynBuf\.sentRows !== rows\)/.test(draw), 'sent only when changed');
  assert.ok(/if \(o\.post\.reflectView\) run\.reflect = true;/.test(post));
  assert.ok(/reuseOk\(L\.snap, o\.cam, o\.models\)/.test(view) && /L\.tick === S\.tick - 1/.test(view), 'half rate, the frame right after only');
  assert.ok(/waterShare\(/.test(view) && /S\.empty = true/.test(view), 'no water on the picture, or nothing to draw: no view');
  assert.ok(/openSea\(near, o\)/.test(view) && /dryTris\(S\) > 0/.test(view) && !/groundNumbers/.test(view), 'open water: no ground (asked without the renderer\'s frame)');
  assert.ok(/skylightOf\(o\)/.test(view) && /this\.psFrom/.test(view) && /ringRockPoolReady\(0\) \? super\.ringRocksPlan/.test(view));
  assert.ok(/tag: env\.lodTag/.test(models) && /\+ \(env\.lodTag \|\| ''\)/.test(models) && /lodTag: this\.lodTag/.test(post) && /lodTag = '~reflect'/.test(view), 'the models\' levels remembered apart');
  assert.equal((src('src/models/index.js').match(/\+ \(v\.tag \|\| ''\)/g) || []).length, 2, 'the built ships\' and the tower\'s plans take the tag');
  assert.ok(/if \(!run\.reflect && \(c\.overG/.test(src('src/flight/gpu-flora.js')), 'the far trees\' list gathered by the main view alone');
});
