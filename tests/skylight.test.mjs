// Sky light (src/flight/skylight.js, gpu-skylight.js, the models' shader): what Node can check without a card. The spherical harmonics (a uniform sky's irradiance, a half sky's,
// the projection over the cube as the card sums it), the disks' light agreeing with planetshine's (the same world, the same units), planetshine's share left out of the diffuse
// light, the night side dark, a ring lit and shadowed, the air's sky as drawSky has it, deep space dark, the uniforms' layout, the change test, the Fresnel, the GLB record's
// material, the instance's ambient, the setting and the shaders' text. The pictures are tools/skylight-shots.mjs's (docs/skylight/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SKY, shBasis, shProject, shIrradiance, FACES, texelSolid, skyScene, radianceAt, skyUniforms, skyChanged, BODY_V4, RING_V4, fresnel, roughOf, meanAlbedo } from '../src/flight/skylight.js';
import { shineOf, flatGrid, sphereWrap } from '../src/flight/planetshine.js';
import { CUBE_FS, SH_FS, PRE_FS, STAR_VS, preLod } from '../src/flight/gpu-skylight.js';
import { MODELS_VS, MODELS_FS } from '../src/flight/gpu-models-glsl.js';
import { modelInstance, LIGHT } from '../src/flight/gpu-models.js';
import { writeGlbRecord, PT } from '../src/models/glb/record.js';
import { GFX, PRESETS } from '../src/render/graphics.js';
import { GRAPHICS_ROWS } from '../src/flight/panels.js';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (±${tol})`);
const R = 6371, AU = 1.496e8, GRAY = flatGrid([128, 128, 128]);
const world = { id: 'w', c: [AU, 0, 0], R, b: null };
const at = (dR, a) => [AU - dR * R * Math.cos(a), dR * R * Math.sin(a), 0];
const sceneAt = (P, o = {}) => { const S = skyScene({ bodies: [world] }, P, { gridOf: () => GRAY, albedo: () => 0.3, ...o }); S.air = null; S.dim = 0; return S; };
const proj = (S, n = 32) => shProject((w) => { const r = radianceAt(S, w); return [r[0], r[1], r[2], 1 - r[3]]; }, n);

test('the cube\'s texels cover the sphere: their solid angles sum to 4 pi, and the faces are GL\'s', () => {
  for (const n of [4, 8, 32]) {
    let s = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) s += texelSolid(((i + 0.5) / n) * 2 - 1, ((j + 0.5) / n) * 2 - 1, n);
    near(s * 6, 4 * Math.PI, 0.25 * (4 / n) ** 2, `${n} texels (the midpoint rule)`);
  }
  for (const F of FACES) { const c = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; assert.equal(Math.abs(c(F.r, F.u).reduce((x, v, k) => x + v * F.f[k], 0)), 1, 'orthogonal axes'); }
});

test('spherical harmonics: a uniform sky gives every face its radiance; a lit half sky gives a face turned to it all, a face turned away nothing, the horizon half', () => {
  const sh = shProject(() => [0.5, 0.25, 0.1, 1], 16);
  for (const n of [[1, 0, 0], [0, 0, -1], [0.6, 0, 0.8]]) { const e = shIrradiance(sh, n); near(e[0], 0.5, 0.01, 'uniform r'); near(e[2], 0.1, 0.004, 'uniform b'); }
  const half = shProject((w) => (w[2] > 0 ? [1, 1, 1, 1] : [0, 0, 0, 1]), 32);
  near(shIrradiance(half, [0, 0, 1])[0], 1, 0.06, 'turned to it');
  near(shIrradiance(half, [0, 0, -1])[0], 0, 0.06, 'turned away');
  near(shIrradiance(half, [1, 0, 0])[0], 0.5, 0.03, 'the horizon');
  const Y = shBasis(0, 0, 1); near(Y[2], 0.488603, 1e-9, 'Y10'); near(Y[6], 0.630784, 1e-6, 'Y20 at the pole');
});

test('a world\'s disk lights a face as planetshine does: the same irradiance square to its light, at heights from low orbit to ten radii and at any phase', () => {
  for (const [dR, a] of [[1.05, 0.3], [1.3, 0.9], [2, 0.5], [4, 1.2], [10, 0.2]]) {
    const P = at(dR, a), S = sceneAt(P), ps = shineOf(world, P, [-1, 0, 0], 0.3, GRAY), e = shIrradiance(proj(S), ps.D)[0], want = ps.rgb[0] * sphereWrap(1, ps.s2);
    near(e, want, want * 0.08 + 2e-5, `${dR} radii, phase ${a}`);
  }
});

test('planetshine\'s share is left out of the diffuse light (no light counted twice), the reflections still see the world; its fade into the air hands it back', () => {
  const P = at(1.3, 0.3), ps = { lights: [{ id: 'w' }] };
  const all = sceneAt(P), none = sceneAt(P, { ps }), half = sceneAt(P, { ps, psFade: () => 0.5 });
  const d = all.bodies[0].dir, e = (S) => shIrradiance(proj(S), d)[0]; // (a face turned to the world)
  assert.ok(e(all) > 0.05, `the world lights it: ${e(all)}`);
  near(e(none), 0, 1e-4, 'planetshine gives it all');
  near(e(half) / e(all), 0.5, 0.02, 'half the fade');
  const r = radianceAt(none, d); assert.ok(r[0] > 0.05 && r[3] === 1, 'the cube still holds the disk for the reflections, marked as planetshine\'s');
});

test('the night side is dark, the day side the albedo times the star\'s cosine, and the color under a low orbit is the ground\'s there', () => {
  const S = sceneAt(at(1.02, 0)), d = S.bodies[0].dir, r = radianceAt(S, d);
  near(r[1], 0.3, 0.02, 'the subsolar point below');
  const Sn = sceneAt(at(1.02, Math.PI)), rn = radianceAt(Sn, Sn.bodies[0].dir);
  near(rn[0] + rn[1] + rn[2], 0, 1e-9, 'the night side');
  assert.ok(S.bodies[0].nadK > 0.9, 'a world filling the sky takes its color under the eye');
  near(meanAlbedo(GRAY, 0.3)[1], 0.3, 0.02, 'the mean albedo is the world\'s');
});

test('deep space is dark: the sky\'s own light on a hull in shadow is far under the old flat ambient', () => {
  const S = skyScene({ bodies: [] }, [AU, 0, 0], {});
  const sh = shProject((w) => radianceAt(S, w, () => [2e-4, 2e-4, 2.5e-4]));
  const e = shIrradiance(sh, [0, 1, 0])[0];
  assert.ok(e < 0.001, `the dark: ${e}`);
  assert.ok(Math.pow(SKY.amb, 2.2) + e < Math.pow(LIGHT.ambSpace, 2.2) * 0.25, 'darker than the stand-in was');
});

test('a ring: lit on its lit face, a fraction through on the other, dark in its world\'s shadow, hidden behind its world', () => {
  const ax = [0, 0, 1], saturn = { id: 's', c: [AU, 0, 0], R: 60000, rings: true, basis: [[1, 0, 0], [0, 1, 0], ax] };
  const ringOf = () => ({ ring: { inner: 1.2, outer: 2.3 }, kAt: () => 0.8, tint: [1, 1, 1] });
  // the star's light comes in along -x (the star at the origin), tilted so the ring's top face is lit
  const sat = { ...saturn, c: [AU, 0, -AU * 0.3] };
  const mk = (P) => { const S = skyScene({ bodies: [sat] }, P, { gridOf: () => GRAY, albedo: () => 0.34, ringOf }); S.air = null; S.dim = 0; return S; };
  const look = (S, P, target) => { const v = target.map((x, k) => x - P[k]), l = Math.hypot(...v); return radianceAt(S, v.map((x) => x / l)); };
  const top = [sat.c[0], sat.c[1] - 100000, sat.c[2] + 300000], Stop = mk(top), pt = [sat.c[0] - 100000, sat.c[1] - 80000, sat.c[2]];
  assert.ok(Stop.ring && Stop.ring.mu0 > 0, 'its lit face up');
  const lit = look(Stop, top, pt);
  const bot = [sat.c[0], sat.c[1] - 100000, sat.c[2] - 300000], Sbot = mk(bot), under = look(Sbot, bot, pt);
  assert.ok(lit[0] > 0.05, `lit: ${lit[0]}`);
  near(under[0] / lit[0], 0.25 * 0.2, 0.01, 'the unlit face: what comes through');
  const shadow = [sat.c[0] + 150000, sat.c[1], sat.c[2]];
  near(look(Stop, top, shadow)[0], 0, 1e-4, 'in the world\'s shadow (the dark sky\'s own floor through it)');
});

test('the air\'s sky is drawSky\'s: its color by the same sums, darker overhead than at the horizon, brighter toward the star', () => {
  const air = { up: [0, 0, 1], L: [1, 0, 0], c: [80, 130, 220], k: 0.6, fs: 0 };
  const S = skyScene({ bodies: [] }, [AU, 0, 0], { air });
  const lin = (v) => Math.pow(v / 255, 2.2), zen = radianceAt(S, [0, 0, 1]), hor = radianceAt(S, [0, 1, 0]), sun = radianceAt(S, [0.99, 0, 0.141]);
  near(zen[2], lin(9 + 220 * 0.6 * 0.4), 1e-6, 'overhead: 0.4 of k');
  near(hor[2], lin(9 + 220 * 0.6), 1e-6, 'the horizon: all of k');
  assert.ok(sun[0] > zen[0], 'toward the star');
  near(S.dim, 1 - 0.6 * 1.8 < 0 ? 0 : 1 - 0.6 * 1.8, 1e-9, 'the stars dimmed as drawSky dims them');
  assert.match(CUBE_FS, /k \* \(0\.4 \+ 0\.6 \* h \* h\) \+ k \* 0\.8 \* s4 \* s4 \* s4/);
});

test('the uniforms: five vec4s a disk, five for the ring, the air\'s three; the change test redraws on a new disk, a moved eye, a turned star or the air', () => {
  const P = at(1.3, 0.3), S = sceneAt(P), U = skyUniforms(S);
  assert.equal(U.bodies.length, SKY.bodies * BODY_V4 * 4); assert.equal(U.ring.length, RING_V4 * 4); assert.equal(U.nb, 1);
  assert.deepEqual(Array.from(U.bodies.slice(0, 3)).map((v) => +v.toFixed(5)), S.bodies[0].dir.map((v) => +v.toFixed(5)));
  near(U.bodies[3], S.bodies[0].s, 1e-6, 'its size');
  assert.equal(skyChanged(null, S), true);
  assert.equal(skyChanged(S, sceneAt(P)), false, 'the same');
  assert.equal(skyChanged(S, sceneAt(at(1.4, 0.3))), true, 'moved');
  assert.equal(skyChanged(S, { ...S, air: { up: [0, 0, 1], L: [1, 0, 0], k: 0.5 } }), true, 'the air come');
  assert.match(CUBE_FS, new RegExp(`uniform vec4 uB\\[${SKY.bodies * BODY_V4}\\]`));
});

test('the reflection\'s weight: Schlick\'s Fresnel, all at grazing on glass, little square on, capped by roughness on a rough hull; the levels by roughness', () => {
  near(fresnel(0.04, 1, 0.06), 0.04, 1e-9, 'square on');
  near(fresnel(0.04, 0, 0.06), 0.94, 1e-9, 'grazing glass');
  near(fresnel(0.04, 0, SKY.rough.hull), 1 - SKY.rough.hull, 1e-9, 'grazing rough paint: capped');
  assert.equal(roughOf('glass'), SKY.rough.glass); assert.equal(roughOf('ext', { roughness: 0.3 }), 0.3);
  assert.equal(preLod(0, 32), 0); assert.ok(preLod(1, 32) > preLod(0.5, 32));
  assert.equal(SKY.cone.length, SKY.levels);
});

test('a .glb\'s material carries its roughness and metalness to the shader (texel 10: 1 + rough, metal); one that does not say carries none', () => {
  const out = new Float32Array(PT * 4);
  writeGlbRecord(out, 0, [200, 180, 120], 'ext', false, 0.25, 1);
  near(out[42], 1.25, 1e-6, 'rough'); assert.equal(out[43], 1);
  const bare = new Float32Array(PT * 4); writeGlbRecord(bare, 0, [200, 180, 120]); assert.equal(bare[42], 0);
  assert.match(MODELS_VS, /has\(fl, F_GLB\) && p10\.z > 0\.5\) \{ rough = clamp\(p10\.z - 1\.0/);
});

test('the instance: with the sky light the space\'s ambient is SKY.amb (deep space dark on a shadowed side), the old 0.14 without it, the hangar\'s as ever', () => {
  const m = { mesh: 'ship', p: [AU, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  const o = { cam: { p: [AU, 0.05, 0], f: [0, -1, 0], r: [1, 0, 0], u: [0, 0, 1] }, t: 0, scene: {} };
  assert.equal(modelInstance(m, o, { sky: true }).amb, SKY.amb);
  assert.equal(modelInstance(m, o, {}).amb, LIGHT.ambSpace);
});

test('the shaders: the nine read and turned into the scene\'s frame, the reflection by roughness added as linear light, nothing where the sky light is off or in the hangar, the cockpit, a drum', () => {
  assert.match(MODELS_VS, /uniform sampler2D uSkySH;/); assert.match(MODELS_VS, /uniform samplerCube uSkyCube;/);
  assert.match(MODELS_VS, /bool skyHere = uSkyOn > 0 && i11\.w > -0\.5 && \(airBits & 8\) == 0 && !\(mode == MODE_STATION && inside\);/);
  assert.match(MODELS_VS, /textureLod\(uSkyCube, Rw, rough \* uSkyLod\)/);
  assert.match(MODELS_FS, /pow\(pow\(c \/ 255\.0, vec3\(2\.2\)\) \+ sk, vec3\(1\.0 \/ 2\.2\)\)/);
  assert.match(MODELS_FS, /if \(sk\.r \+ sk\.g \+ sk\.b > 1e-6\)/, 'off: the color exactly as it was');
  // (FXC-friendly: loops with a constant bound and a break, none big enough to unroll into thousands of samples)
  assert.match(SH_FS, /for \(int k = 0; k < 4096; k\+\+\) \{\n    if \(k >= n\) break;/);
  assert.match(PRE_FS, /for \(int k = 0; k < 24; k\+\+\)/);
  for (const src of [CUBE_FS, SH_FS, PRE_FS, STAR_VS]) for (const bad of [/\b320(\.0)?\b/, /\b180(\.0)?\b/]) assert.ok(!bad.test(src), 'no picture size');
});

test('the SKY LIGHT row: OFF, LOW, HIGH; LOW and MEDIUM take the diffuse light, HIGH and ULTRA the reflections too; a row of the graphics screen', () => {
  const row = GFX.find((r) => r.id === 'skyLight');
  assert.deepEqual(row.values, [0, 1, 2]); assert.deepEqual(row.names, ['OFF', 'LOW', 'HIGH']);
  assert.deepEqual(['LOW', 'MEDIUM', 'HIGH', 'ULTRA'].map((p) => PRESETS[p].skyLight), [1, 1, 2, 2]);
  assert.ok(GRAPHICS_ROWS.includes('skyLight'));
});
