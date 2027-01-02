// Planetshine (src/flight/planetshine.js): the light a world throws back on what is near it, and its shadow. What Node can check without a card: the physics function (the far
// limit is the Lambert sphere's, the near limit a lit plane's, the phase, the solid angle, nothing from the night side, the colors), the shape on a tilted face (a sphere light's,
// exact at its ends), the eclipse (the star's disk hidden by a world, the lit crescent's light left), the frame's choice of world and its fade into the air, the uniforms, the
// instance's sun cut by the shadow but not planetshine's, and the shader's text. The pictures are tools/planetshine-shots.mjs's (docs/planetshine/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, v3 } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { bodyTexture, TEX_W, TEX_H } from '../src/render/celestial.js';
import { albedoOf, ALBEDO_LOOK, colorGrid, flatGrid, sphereWrap, shineOf, ringShineOf, RING, sunVisible, diskHidden, planetshineFrame, psUniforms, GLSL_PS, PS } from '../src/flight/planetshine.js';
import { MODELS_VS, MODELS_FS } from '../src/flight/gpu-models-glsl.js';
import { modelInstance, packInstance, IT, LIGHT } from '../src/flight/gpu-models.js';
import { GFX, PRESETS, gfx } from '../src/render/graphics.js';
import { GRAPHICS_ROWS } from '../src/flight/panels.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';

const GRAY = flatGrid([128, 128, 128]);
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (±${tol})`);
/** A world of radius R at 1 AU on +x (the star at the origin), and a point d radii from its middle at phase angle alpha (0: the point between it and the star). */
const R = 6371, AU = 1.496e8, earth = { c: [AU, 0, 0], R };
const at = (dR, alpha) => [AU - dR * R * Math.cos(alpha), dR * R * Math.sin(alpha), 0];
const LS = [-1, 0, 0];
const lambert = (a) => (Math.sin(a) + (Math.PI - a) * Math.cos(a)) / Math.PI;

test('far off, a world lights a point as a Lambert sphere does: (2/3) A Phi(alpha) (R/d)^2; and the solid angle: four times the light at half the distance', () => {
  for (const deg of [0, 45, 90, 120]) {
    const a = (deg * Math.PI) / 180, S = shineOf(earth, at(100, a), LS, 0.3, GRAY), want = ((2 / 3) * 0.3 * lambert(a)) / 1e4;
    near(S.rgb[0], want, want * 0.06 + 1e-8, `phase ${deg}`);
    assert.ok(S.s2 > 0.25e-4 && S.s2 < 1.05e-4, `its size: no bigger than the disk's (sin^2 of its angular radius 1e-4), the lit part's: ${S.s2}`);
  }
  const a = shineOf(earth, at(50, 0.3), LS, 0.3, GRAY).rgb[1], b = shineOf(earth, at(100, 0.3), LS, 0.3, GRAY).rgb[1];
  near(a / b, 4, 0.1, 'the inverse square of the distance');
});

test('low over the day side it is a lit plane\'s: A cos(the star\'s zenith angle) on a face turned down to it, half a sky across', () => {
  for (const deg of [0, 30, 60]) {
    const a = (deg * Math.PI) / 180, S = shineOf(earth, at(1.0005, a), LS, 0.3, GRAY);
    near(S.rgb[0], 0.3 * Math.cos(a), 0.012, `the star ${deg} degrees from overhead`);
    assert.ok(S.s2 > 0.95, 'a light as big as half the sky');
    near(S.D[0] * Math.cos(a) - S.D[1] * Math.sin(a), 1, 0.02, 'from straight below');
  }
  // the light grows with the albedo, in proportion
  near(shineOf(earth, at(1.2, 0.5), LS, 0.6, GRAY).rgb[2] / shineOf(earth, at(1.2, 0.5), LS, 0.3, GRAY).rgb[2], 2, 1e-6, 'twice the albedo, twice the light');
});

test('the phase: less of the lit disk seen, less light, none at all from over the night side; the light comes from the lit part', () => {
  let last = Infinity;
  for (let deg = 0; deg <= 170; deg += 10) {
    const S = shineOf(earth, at(3, (deg * Math.PI) / 180), LS, 0.3, GRAY), e = S ? S.rgb[0] : 0;
    assert.ok(e <= last + 1e-12, `falls with the phase angle (${deg})`); last = e;
  }
  assert.equal(shineOf(earth, at(3, Math.PI), LS, 0.3, GRAY), null, 'from straight over the night side: nothing lit is seen');
  assert.equal(shineOf(earth, at(1.05, 0.75 * Math.PI), LS, 0.3, GRAY), null, 'low over the night side: none');
  // a crescent: the light's middle leans toward the lit limb, and it is a narrower light than the full disk
  const full = shineOf(earth, at(3, 0), LS, 0.3, GRAY), cres = shineOf(earth, at(3, 2.2), LS, 0.3, GRAY);
  const toC = v3.norm(v3.sub(earth.c, at(3, 2.2)));
  assert.ok(v3.dot(cres.D, LS.map((v) => -v)) < v3.dot(toC, LS.map((v) => -v)), 'toward the star\'s side of the disk');
  assert.ok(cres.s2 < full.s2, 'narrower than the full disk');
  assert.ok(cres.lit < 0.5 && full.lit > 0.99, 'its lit share');
});

test('the colors: a world\'s own, from its map (Neptune blue, Mars ochre), the map\'s mean scaled to the albedo', () => {
  const sys = getSystem(MW1_SEED, 'real:sol', data.space), sc = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt); advance(sc, sys.startMt);
  const col = (id) => {
    const b = sc.byId[id], G = colorGrid(bodyTexture(b.b, sc.texSeed), TEX_W, TEX_H), lc = v3.len(b.c), Ls = v3.mul(b.c, -1 / lc);
    const P = v3.add(b.c, v3.mul(Ls, b.R * 1.05)), S = shineOf(b, P, Ls, albedoOf(b.b), G);
    return S.rgb;
  };
  const nep = col('neptune'), mars = col('mars'), moon = col('luna');
  assert.ok(nep[2] > 1.6 * nep[0] && nep[2] > nep[1], `Neptune's is blue: ${nep}`);
  assert.ok(mars[0] > 1.4 * mars[2], `Mars's is ochre: ${mars}`);
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  near(lum(moon), ALBEDO_LOOK.moon * 0.95, 0.03, 'the Moon\'s about its albedo (0.11) on a face square to it, low over the full disk');
  assert.ok(Math.max(...moon) / Math.min(...moon) < 1.5, `the Moon's gray: ${moon}`);
  // a flat grid's albedo is the albedo, whatever its color's brightness
  const G = flatGrid([40, 40, 40]), S = shineOf(earth, at(1.0005, 0), LS, 0.3, G);
  near(lum(S.rgb), 0.3, 0.01, 'scaled to A');
});

test('a world\'s rings: their lit face bright, the face away dim (what comes through), dark where the world\'s shadow lies on them; a light of their own in the frame', () => {
  // (the ring's axis tilted so the star stands 30 degrees over the sheet)
  const ax = [Math.sin(Math.PI / 6), 0, Math.cos(Math.PI / 6)], e1 = [0, 1, 0], e2 = [ax[1] * e1[2] - ax[2] * e1[1], ax[2] * e1[0] - ax[0] * e1[2], ax[0] * e1[1] - ax[1] * e1[0]];
  const sat = { id: 'sat', kind: 'planet', type: 'gas_giant', rings: true, b: { look: 'saturn' }, c: [AU * 9, 0, 0], R: 58232, basis: [e1, e2, ax] };
  const Ls = [-1, 0, 0], ring = { inner: 1.2, outer: 2.3 }, kAt = () => 0.6, lit = Math.sign(ax[0] * Ls[0]);
  const P = (h) => v3.add(sat.c, v3.mul(ax, h * sat.R));
  const up = ringShineOf(sat, P(lit * 2), Ls, ring, kAt), down = ringShineOf(sat, P(-lit * 2), Ls, ring, kAt);
  assert.ok(up.rgb[0] > 0.01, `over the lit face: ${up.rgb}`);
  near(down.rgb[0] / up.rgb[0], RING.through * 0.4, 0.03, 'under it: the share that comes through');
  assert.ok(v3.dot(up.D, ax) * lit < 0, 'from the sheet below');
  assert.equal(ringShineOf(sat, P(2), [-ax[2], 0, ax[0]], ring, kAt), null, 'the star in the sheet\'s plane: edge on, unlit');
  const none = ringShineOf(sat, P(lit * 2), Ls, ring, () => 0);
  assert.equal(none, null, 'no particles, no light');
  const F = planetshineFrame({ star: { kind: 'star', R: 696000 }, bodies: [sat] }, P(lit * 2), { ringOf: () => ({ ring, kAt, tint: [1, 1, 1] }) });
  assert.ok(F.lights.some((x) => x.id === 'sat:rings'), 'the rings, a light');
});

test('albedos: the measured ones for the Sun\'s worlds, by type for the rest; an air thick with cloud is bright', () => {
  assert.equal(albedoOf({ look: 'earth' }), 0.306);
  assert.equal(albedoOf({ look: 'moon' }), 0.11);
  assert.equal(albedoOf({ look: 'neptune' }), 0.29);
  assert.equal(albedoOf({ type: 'gas_giant' }), 0.45);
  assert.equal(albedoOf({ type: 'rocky' }), 0.12);
  assert.ok(albedoOf({ type: 'rocky', atmosphere: 'crushing' }) >= 0.7);
  assert.ok(albedoOf({ type: 'metal_rich', atmosphere: 'thick' }) >= 0.3);
});

test('a sphere light on a tilted face: all of it over the horizon, the cosine; all under, nothing; half a sky, (1 + x) / 2; smooth between', () => {
  for (const s2 of [0.01, 0.2, 0.7]) {
    near(sphereWrap(1, s2), 1, 1e-9, 'square to it');
    assert.equal(sphereWrap(-1, s2), 0, 'turned away');
    const s = Math.sqrt(s2);
    near(sphereWrap(s + 1e-6, s2), sphereWrap(s - 1e-6, s2), 1e-4, `continuous where the disk meets the horizon (s2 ${s2})`);
    near(sphereWrap(-s + 1e-6, s2), 0, 1e-4, 'and where it is all under');
    let last = -1;
    for (let x = -1; x <= 1; x += 0.01) { const w = sphereWrap(x, s2); assert.ok(w >= last - 1e-12, 'monotone'); last = w; }
    assert.ok(sphereWrap(0, s2) > 0, 'a face on edge to it still gets the half over its horizon');
  }
  for (const x of [-0.8, -0.3, 0, 0.4, 0.9]) near(sphereWrap(x, 0.99999), (1 + x) / 2, 0.01, `half a sky at ${x}`);
  // the shader's twin has the same steps
  for (const k of ['acos(y)', 'atan(sty / cx)', 'sqrt(1.0 / s2 - 1.0)', '0.9999']) assert.ok(GLSL_PS.includes(k), k);
});

test('the eclipse: the star\'s disk hidden by a world: none in its shadow, all out of it, a share in the penumbra; a lit world still shines on a point in another\'s shadow', () => {
  const star = { kind: 'star', c: [0, 0, 0], R: 696000 }, bodies = [star, { id: 'e', c: [AU, 0, 0], R }];
  assert.equal(sunVisible([AU + 7000, 0, 0], bodies, star.R), 0, 'behind it: its umbra');
  assert.equal(sunVisible([AU + 7000, 8000, 0], bodies, star.R), 1, 'beside it');
  assert.equal(sunVisible([AU - 7000, 0, 0], bodies, star.R), 1, 'on the star\'s side');
  const pen = sunVisible([AU + 7000, R, 0], bodies, star.R);
  assert.ok(pen > 0.05 && pen < 0.95, `the penumbra: ${pen}`);
  let last = 0;
  for (let y = R - 60; y <= R + 60; y += 5) { const v = sunVisible([AU + 7000, y, 0], bodies, star.R); assert.ok(v >= last - 1e-9, 'out of the shadow, more of the star'); last = v; }
  near(diskHidden(1, 2, 0), 1, 0, 'all'); near(diskHidden(1, 0.5, 0), 0.25, 1e-12, 'a quarter'); near(diskHidden(1, 1, 1), 0.391, 0.001, 'two equal disks a radius apart');
  // a moon's shadow on a point low over its world's day side: the star cut, the world's light all there
  const moon = { id: 'm', kind: 'moon', type: 'rocky', b: { look: 'moon' }, c: [AU - 300000, 0, 0], R: 1737 }; // (nearer than the real Moon: its umbra just reaches Earth)
  const scene = { star, bodies: [star, { id: 'earth', kind: 'planet', type: 'earth_like', b: { look: 'earth' }, c: [AU, 0, 0], R, basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, moon] };
  const F = planetshineFrame(scene, [AU - R - 500, 0, 0], {});
  assert.equal(F.ecl, 0, 'in the moon\'s umbra');
  assert.equal(F.lights[0].id, 'earth');
  assert.ok(F.lights[0].rgb[1] > 0.2, `the day side's light left: ${F.lights[0].rgb}`);
});

test('the frame: the world that gives the most light first, faded in above its air, none from a world left out (the giant you are in)', () => {
  const star = { kind: 'star', c: [0, 0, 0], R: 696000 }, B = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const E = { id: 'earth', kind: 'planet', type: 'earth_like', b: { look: 'earth' }, c: [AU, 0, 0], R, basis: B }, M = { id: 'moon', kind: 'moon', type: 'rocky', b: { look: 'moon' }, c: [AU, 384400, 0], R: 1737, basis: B };
  const scene = { star, bodies: [star, E, M] }, P = [AU - R - 420, 0, 0];
  const F = planetshineFrame(scene, P, {});
  assert.equal(F.lights[0].id, 'earth', 'in low Earth orbit, Earth');
  assert.equal(F.ecl, 1);
  const L = planetshineFrame(scene, [AU - 1000, 384400 - 1737 - 100, 0], {});
  assert.equal(L.lights[0].id, 'moon', 'in low lunar orbit, the Moon');
  // the air: none within it, all at twice its height
  const top = () => 200;
  assert.equal(planetshineFrame(scene, [AU - R - 150, 0, 0], { airTop: top }).lights.filter((x) => x.id === 'earth').length, 0, 'in the air: the air\'s own light has it');
  const hi = planetshineFrame(scene, [AU - R - 420, 0, 0], { airTop: top }).lights[0];
  near(hi.rgb[1], F.lights[0].rgb[1], 1e-9, 'over twice its height: all of it');
  assert.equal(planetshineFrame(scene, P, { skip: E }).lights.some((x) => x.id === 'earth'), false, 'a world left out');
  // the uniforms: the light's direction in the eye's axes, its size, its color, on
  const cam = { r: [0, 1, 0], u: [0, 0, 1], f: [-1, 0, 0] }, U = psUniforms(F, cam);
  near(U[2], F.lights[0].D[0] * -1, 1e-6, 'along cam.f'); near(U[3], F.lights[0].s2, 1e-6, 's2');
  assert.equal(U[7], 1, 'on'); near(U[5], F.lights[0].rgb[1], 1e-6, 'its color');
  assert.ok(psUniforms(null, cam).every((v) => v === 0), 'none: all 0');
  assert.ok(PS.gain === 1, 'as physics has it');
});

test('a world\'s shadow cuts the star\'s light on a model, not planetshine\'s (sun0); in the hangar no planetshine; the record did not grow', () => {
  const cam = { p: [AU - R - 420, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  const m = { mesh: 'courser', p: v3.add(cam.p, [0.05, 0, 0]), f: cam.f, r: cam.r, u: cam.u, fit: {} }, o = { cam, scene: { bodies: [] }, t: 1 };
  const lit = modelInstance(m, o, {}), shade = modelInstance(m, o, { ps: { ecl: 0.25 } });
  assert.equal(shade.sun, lit.sun * 0.25, 'the star cut');
  assert.equal(shade.sun0, lit.sun, 'planetshine\'s own sun is the star\'s before the shadow');
  assert.equal(modelInstance(m, o, { ps: { ecl: 0.25 }, AF: null }).sun, lit.sun * 0.25);
  assert.equal(lit.noPs, 0, 'out of the hangar: planetshine');
  const out = new Float32Array(IT * 4); packInstance({ ...lit, noPs: 1 }, out, 0);
  assert.equal(out[11 * 4 + 3], -1, 'a ship in the hangar (noPs): said by -1 where the sun before the air sits');
  packInstance(lit, out, 0); assert.equal(out[11 * 4 + 3], Math.fround(lit.sun0));
  assert.equal(IT, 13, 'the instance record is as it was'); // (13 since the gravity drive's texel, gc-fx.js; planetshine still added none)
  assert.ok(LIGHT.ambSpace > 0, 'a face with the ambient alone has light to scale');
});

test('the shader: two lights as uniforms turned into each instance\'s frame by its rows, a sphere light each, added as linear light; exactly 1 with none', () => {
  assert.ok(MODELS_VS.includes('uniform vec4 uPs[4];'));
  assert.ok(MODELS_VS.includes('float psWrap(float x, float s2)'));
  assert.ok(MODELS_VS.includes('a.x * rowR + a.y * rowU + a.z * rowF'), 'the eye\'s axes into the model\'s frame');
  assert.ok(/pow\(vec3\(pow\(l, 2\.2\)\) \+ add \* psK( \+ skA)?, vec3\(1\.0 \/ 2\.2\)\) \/ l/.test(MODELS_VS), 'added to the face\'s light as linear light'); // (( + skA)?: the sky light's irradiance is added there too, skylight.js)
  assert.ok(MODELS_VS.includes('!(airLit && airB != 0)'), 'not where a giant\'s air lights the face per pixel');
  assert.ok(MODELS_FS.includes('uniform float uPsOn;') && MODELS_FS.includes(': vec3(1.0); // (planetshine'), 'off: the factor is 1, exactly');
  assert.ok(MODELS_FS.includes('(sh * grain) / 256.0 * ps)') && MODELS_FS.includes('vCol.rgb) * ps * vBk.a'), 'on the textured and the plain faces');
  for (const bad of [/\b320(\.0)?\b/, /\b180(\.0)?\b/]) assert.ok(!bad.test(GLSL_PS), 'no picture size');
});

test('the PLANETSHINE row: on by default and in every preset, a row of the graphics screen', () => {
  const row = GFX.find((r) => r.id === 'planetshine');
  assert.deepEqual(row.values, [false, true]);
  assert.equal(gfx('planetshine'), true);
  for (const [n, p] of Object.entries(PRESETS)) assert.equal(p.planetshine, true, n);
  assert.equal(GRAPHICS_ROWS.filter((id) => id === 'planetshine').length, 1);
});

test('the renderer works it out once a frame where the frame asks for it (the game\'s view and the menus, by the row), and not where it does not say (the parity pages: the card still matches the processor)', () => {
  const sys = getSystem(MW1_SEED, 'real:sol', data.space), sc = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt); advance(sc, sys.startMt);
  const e = sc.byId.earth, Ls = v3.norm(v3.mul(e.c, -1)), p = v3.add(e.c, v3.mul(Ls, e.R + 420)), cam = { p, f: v3.mul(Ls, -1), r: [0, 0, 1], u: v3.norm(v3.cross([0, 0, 1], v3.mul(Ls, -1))) };
  const r = new GraphicsRenderer();
  assert.equal(r.planetshineOf({ scene: sc, cam, post: {} }), null, 'not asked: none');
  assert.equal(r.planetshineOf({ scene: sc, cam, post: { planetshine: false } }), null, 'the row off: none');
  const on = r.planetshineOf({ scene: sc, cam, post: { planetshine: true } });
  assert.equal(on.F.lights[0].id, 'earth');
  assert.equal(on.ecl, 1);
  assert.ok(on.U[7] === 1 && on.U[2] > 0.9, 'the light from straight ahead of this eye (it looks down at Earth)');
  assert.deepEqual(r.stats.planetshine.lights.map((x) => x.id), ['earth']);
});
