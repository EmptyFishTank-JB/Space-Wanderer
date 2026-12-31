// Water reflections (src/flight/water-reflect.js, water-reflect-glsl.js, water-reflect-view.js; src/render/gpu/clip-plane.js; docs/water-reflect/README.md). What Node can check without
// a card: the plan (which water, the eye's height over it, the mirrored camera and that its picture lines up with the main view's, the clips under the water), the setting and its presets,
// the clip's uniform sent once per change, and the shaders as built (the water's one read, the sea's samplers under Direct3D's 16, the clip's varying in every pass that reads it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { reflectPlan, levelOf, waterOf, viewSize, clipHeight, LEVELS, PLANAR_H, PLANAR_FADE, CLIP_EPS } from '../src/flight/water-reflect.js';
import { REFLECT_GLSL, RESOLVE_FS, REFLECT_UNIT } from '../src/flight/water-reflect-glsl.js';
import { CLIP, setClip, clearClip, applyClip } from '../src/render/gpu/clip-plane.js';
import { GFX, PRESETS, gfx } from '../src/render/graphics.js';
import { GRAPHICS_ROWS } from '../src/flight/panels.js';
import { noUnroll } from '../src/render/gpu/frame.js';

const R = 6000; // km
const sea = { id: 'w', kind: 'planet', type: 'water_world', R, c: [0, 0, 0], axis: [0, 0, 1], spin: 0.7, seas: true, b: { type: 'water_world' } };
const dry = { id: 'd', kind: 'planet', type: 'rocky', R: 3000, c: [50000, 0, 0], axis: [0, 0, 1], spin: 0, b: { type: 'rocky' } };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
/** A camera h m over the water at the +x point of the sea world, looking along +y and pitched down by `pitch` rad. */
const camAt = (h, pitch = 0.1) => {
  const up = [1, 0, 0], f = [-Math.sin(pitch), Math.cos(pitch), 0], u = [Math.cos(pitch), Math.sin(pitch), 0];
  return { p: mul(up, R + h / 1000), f, r: [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]], u };
};
/** A world point (km) on a camera's picture: x right, y up (tangent units), and the forward distance. */
const onPic = (cam, P) => { const d = sub(P, cam.p), z = dot(d, cam.f); return [dot(d, cam.r) / z, dot(d, cam.u) / z, z]; };

test('the level: the address over the setting, high by default; off draws nothing', () => {
  assert.equal(levelOf('low', ''), LEVELS.low);
  assert.equal(levelOf('off', ''), null);
  assert.equal(levelOf(undefined, ''), LEVELS.high);
  assert.equal(levelOf('low', '?x=1&reflect=high'), LEVELS.high);
  assert.equal(levelOf('high', '?reflect=off'), null);
  assert.ok(LEVELS.high.scale > LEVELS.low.scale && LEVELS.high.ssr && !LEVELS.low.ssr);
});

test('the water a world has: a sea, Nyxar\'s and Kelvaris\'s lakes; none on a dry world or a star', () => {
  assert.deepEqual(waterOf(sea), { level: 0, lake: false });
  assert.equal(waterOf(dry), null);
  assert.equal(waterOf({ kind: 'star', seas: true }), null);
  assert.deepEqual(waterOf({ kind: 'planet', b: { authored: 'nyxar', liquid: { kind: 'methane' } } }), { level: 0, lake: true });
});

test('the plan: the eye\'s height over the water, the mirrored eye under it, the planar view\'s share by the height', () => {
  const cam = camAt(50), a = reflectPlan({ bodies: [dry, sea] }, cam, LEVELS.high);
  assert.ok(a && a.body === sea);
  assert.ok(Math.abs(a.h - 50) < 1e-6, `h ${a.h}`);
  assert.ok(Math.abs((Math.hypot(...a.mirror.p) - R) * 1000 + 50) < 1e-6, 'the mirrored eye as far under the water as the eye is over it');
  assert.equal(a.planar, 1);
  // (the mirrored axes: the up component of each turned over)
  for (const k of ['f', 'r', 'u']) assert.ok(Math.abs(dot(a.mirror[k], a.upW) + dot(cam[k], a.upW)) < 1e-12, k);
  const mid = reflectPlan({ bodies: [sea] }, camAt((PLANAR_FADE + PLANAR_H) / 2), LEVELS.high);
  assert.ok(Math.abs(mid.planar - 0.5) < 1e-9);
  const high = reflectPlan({ bodies: [sea] }, camAt(PLANAR_H + 100), LEVELS.high);
  assert.equal(high.planar, 0, 'over the planar view\'s height: the march alone');
  assert.equal(reflectPlan({ bodies: [sea] }, camAt(PLANAR_H + 100), LEVELS.low), null, 'and on LOW none');
  assert.equal(reflectPlan({ bodies: [sea] }, camAt(-2), LEVELS.high), null, 'under the water');
  assert.equal(reflectPlan({ bodies: [dry] }, camAt(50), LEVELS.high), null, 'no water');
  assert.equal(reflectPlan({ bodies: [sea] }, camAt(50), null), null, 'the setting off');
});

test('the reflected view lines up with the main view: a point over the water is where its reflection is seen', () => {
  const cam = camAt(30, 0.15), a = reflectPlan({ bodies: [sea] }, cam, LEVELS.high), up = a.upW, M = a.mirror;
  // a ship's mast top 40 m over the water, 600 m ahead and 80 m to the side (the sphere's curve neglected here: the plane is the tangent one, as the view's)
  const base = mul(up, R), P = add(add(add(base, mul(cam.f, 0)), mul([0, 1, 0], 0.6)), add(mul([0, 0, 1], 0.08), mul(up, 0.04)));
  const Pm = sub(P, mul(up, 2 * dot(sub(P, base), up))); // (its mirror image under the plane)
  // the water point where the eye sees the reflection: the line from the eye to the mirror image crosses the plane there
  const e = cam.p, he = dot(sub(e, base), up), hm = dot(sub(Pm, base), up), W = add(e, mul(sub(Pm, e), he / (he - hm)));
  assert.ok(Math.abs(dot(sub(W, base), up)) < 1e-9, 'on the plane');
  const seen = onPic(cam, W), drawn = onPic(M, P);
  assert.ok(Math.abs(seen[0] - drawn[0]) < 1e-9 && Math.abs(seen[1] - drawn[1]) < 1e-9, `${seen} vs ${drawn}`);
});

test('the clips: over the water kept, under it dropped; the ground\'s follows the sphere, the models\' the eye\'s axes', () => {
  const cam = camAt(20), a = reflectPlan({ bodies: [sea] }, cam, LEVELS.high);
  const Rm = R * 1000, eyeB = mul(a.nb, Rm - 20); // (the mirrored eye in the body frame, m)
  const at = (d, hgt) => { // (a body-frame point d m along the surface from under the eye, hgt m over the water, from the mirrored eye)
    const tan = Math.abs(a.nb[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], ex = sub(tan, mul(a.nb, dot(tan, a.nb))), el = Math.hypot(...ex), e1 = mul(ex, 1 / el), th = d / Rm;
    const n = add(mul(a.nb, Math.cos(th)), mul(e1, Math.sin(th)));
    return sub(mul(n, Rm + hgt), eyeB);
  };
  for (const d of [0, 300, 3000, 20000]) {
    assert.ok(clipHeight(a.clipGround, at(d, 5)) > 4.8, `5 m over the water ${d} m off: ${clipHeight(a.clipGround, at(d, 5))}`);
    assert.ok(clipHeight(a.clipGround, at(d, -1)) < 0, `1 m under it ${d} m off`);
    assert.ok(Math.abs(clipHeight(a.clipGround, at(d, 0)) + CLIP_EPS) < 0.05 + d * d * 1e-12, `at the water ${d} m off: ${clipHeight(a.clipGround, at(d, 0))}`);
  }
  // the models': a point in the mirrored eye's axes (x right, y up, z ahead), m
  const v = (P) => { const d = sub(P, a.mirror.p).map((x) => x * 1000); return [dot(d, a.mirror.r), dot(d, a.mirror.u), dot(d, a.mirror.f)]; };
  const m = a.clipModels, hOf = (P) => { const q = v(P); return m[0] * q[0] + m[1] * q[1] + m[2] * q[2] + m[3]; };
  const over = add(mul(a.upW, R + 0.012), [0, 0.05, 0]), under = add(mul(a.upW, R - 0.003), [0, 0.05, 0]);
  assert.ok(Math.abs(hOf(over) - 12) < 0.05, `a hull 12 m up: ${hOf(over)}`);
  assert.ok(hOf(under) < 0, 'a keel under the water');
});

test('the view\'s size: a share of the picture, never under 32 x 18', () => {
  assert.deepEqual(viewSize(320, 180, LEVELS.high), { w: 160, h: 90 });
  assert.deepEqual(viewSize(640, 360, LEVELS.low), { w: 160, h: 90 });
  assert.deepEqual(viewSize(100, 56, LEVELS.low), { w: 32, h: 18 });
});

test('the clip\'s uniform goes to a program once per change, zeros to one that had a clip, nothing to one without', () => {
  const sent = [];
  const gl = { getUniformLocation: (p, n) => (p.has ? `${p.id}:${n}` : null), uniform4fv: (loc, v) => sent.push([loc, [...v]]) };
  const P = { id: 'g', has: true }, Q = { id: 'm', has: true }, N = { id: 'n', has: false };
  applyClip(gl, P); applyClip(gl, N);
  assert.equal(sent.length, 0, 'nothing set yet: a new program holds zeros');
  setClip([0, 0, 1, -20, 1e-7, 0, 0, 0], [0, 1, 0, -20]);
  applyClip(gl, P); applyClip(gl, P); applyClip(gl, Q, 'models'); applyClip(gl, N);
  assert.deepEqual(sent.map((s) => s[0]), ['g:uClipP', 'm:uClipM']);
  assert.ok(Math.abs(sent[0][1][3] + 20) < 1e-6 && sent[1][1].length === 4);
  clearClip();
  applyClip(gl, P); applyClip(gl, Q, 'models');
  assert.deepEqual(sent.slice(2).map((s) => s[1].every((x) => x === 0)), [true, true]);
  assert.equal(CLIP.on, false);
  clearClip(); applyClip(gl, P);
  assert.equal(sent.length, 4, 'cleared twice: nothing more sent');
});

test('the setting: a row of the GRAPHICS screen with OFF, set by the presets (LOW off, MEDIUM low, HIGH and ULTRA high), high to start', () => {
  const row = GFX.find((r) => r.id === 'waterReflect');
  assert.ok(row && row.values.includes('off') && row.values.length === 3);
  assert.deepEqual(['LOW', 'MEDIUM', 'HIGH', 'ULTRA'].map((n) => PRESETS[n].waterReflect), ['off', 'low', 'high', 'high']);
  assert.equal(gfx('waterReflect'), 'high');
  assert.equal(GRAPHICS_ROWS.filter((id) => id === 'waterReflect').length, 1);
});

test('the shaders: the water reads the reflection once; the sea\'s programs as built stay under 16 samplers; the resolve\'s loops are hidden from Direct3D\'s compiler', async () => {
  assert.equal((REFLECT_GLSL.match(/uniform\s+highp\s+sampler2D\s+uRefl/g) || []).length, 1);
  assert.equal((REFLECT_GLSL.match(/textureLod\(uRefl/g) || []).length, 2, 'one read in each of the two calls (the near water and the far)');
  const { seaSources, SEA_SAMPLERS } = await import('../src/flight/gpu-sea-draw.js');
  assert.equal(SEA_SAMPLERS.uRefl, REFLECT_UNIT);
  const [, meshFs, , farFs] = seaSources(['mesh', 'far']);
  for (const [n, s] of [['mesh', meshFs], ['far', farFs]]) {
    assert.ok(s.includes('uRefl') && (n === 'far' || s.includes('reflSky(')), `${n} reads the reflection`);
    const samplers = (s.match(/uniform\s+(?:highp\s+)?sampler\w+\s+\w+/g) || []).length;
    assert.ok(samplers <= 16, `${n}: ${samplers} samplers`);
  }
  const { LAKES_FS } = await import('../src/flight/gpu-lakes-glsl.js');
  assert.equal((LAKES_FS.match(/reflLake\(mirror/g) || []).length, 2, 'Nyxar\'s liquid and Kelvaris\'s leads');
  const built = noUnroll(RESOLVE_FS);
  assert.ok(!/for \(int \w+ = 0; \w+ < \d+;/.test(built), 'no loop with a count the compiler can see');
});

test('the clip\'s varying: written by the ground\'s projection and the models\' vertex shader, read and dropped under 0 by their fragment shaders', async () => {
  const G = await import('../src/flight/gpu-ground-glsl.js'), P = await import('../src/flight/gpu-rock-pool-glsl.js'), M = await import('../src/flight/gpu-models-glsl.js');
  assert.ok(/out float vClipD;/.test(G.PROJECT) && /vClipD = /.test(G.PROJECT));
  for (const [vs, fs] of [[G.GROUND_VS, G.GROUND_FS], [G.ROCK_VS, G.ROCK_FS], [G.PLANT_VS, G.FLAT_FS], [P.POOL_VS, P.POOL_FS], [M.MODELS_VS, M.MODELS_FS]]) {
    assert.ok(/out float vClipD;/.test(vs), 'the vertex shader writes it');
    assert.ok(/in float vClipD;/.test(fs) && /if \(vClipD < 0\.0\) discard;/.test(fs), 'the fragment shader drops what is under the water');
  }
});
