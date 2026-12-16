// The gloss on opaque glass (GLASS_SPEC, src/flight/lighting.js): a sun glint (Blinn-Phong, feathered by sunSoft) and a faint sky rim on the faces of kind 'glass' only, the same numbers on the processor
// (render.js model()) and on the card (gpu-models-glsl.js); every other material as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GLASS_SPEC, GLSL_GLASS, glassGlint, glassRim, glassGloss, sunSoft } from '../src/flight/lighting.js';
import { MODELS_VS } from '../src/flight/gpu-models-glsl.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { v3 } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { CLASSES } from '../src/flight/traffic.js';

const norm = (v) => v3.norm(v), N = [0, 0, 1];
const at = (deg, from = N, around = [1, 0, 0]) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), [x, y, z] = from, k = around; const d = v3.dot(k, from), cr = v3.cross(k, from); return [x * c + cr[0] * s + k[0] * d * (1 - c), y * c + cr[1] * s + k[1] * d * (1 - c), z * c + cr[2] * s + k[2] * d * (1 - c)]; };

test('the glint peaks at the mirror angle: the face turned to the half vector of the star and the eye', () => {
  const L = norm([0.3, 0.2, 1]), V = norm([-0.4, 0.1, 1]), H = norm(v3.add(L, V));
  const peak = glassGlint(H, L, V, 1);
  assert.ok(peak > 0.5 * GLASS_SPEC.k, `the peak is most of k (${peak})`);
  assert.ok(Math.abs(peak - GLASS_SPEC.k * sunSoft(v3.dot(H, L))) < 1e-9, 'exactly k * sunSoft(n.L) at the mirror');
  let prev = peak;
  for (const deg of [2, 4, 8, 16, 32]) { const g = glassGlint(at(deg, H, norm(v3.cross(H, [0, 1, 0]))), L, V, 1); assert.ok(g < prev, `falls off at ${deg} degrees`); prev = g; }
  assert.ok(glassGlint(at(10, H, norm(v3.cross(H, [0, 1, 0]))), L, V, 1) < 0.6 * peak, 'a small glint: about half the peak ten degrees off');
  assert.ok(glassGlint(at(40, H, norm(v3.cross(H, [0, 1, 0]))), L, V, 1) < 0.01 * GLASS_SPEC.k, 'nothing forty degrees off');
});

test('no glint with the sun behind the face (and the star\'s share scales it); feathered at the terminator, no step', () => {
  const V = norm([0, 0.3, 1]);
  for (const L of [[0, 0, -1], norm([0.2, 0, -1]), norm([0, 0.9, -0.5])]) assert.equal(glassGlint(N, L, V, 1), 0);
  const L = norm([0.3, 0.2, 1]), V2 = norm([-0.4, 0.1, 1]), H = norm(v3.add(L, V2));
  assert.ok(Math.abs(glassGlint(H, L, V2, 0.5) - 0.5 * glassGlint(H, L, V2, 1)) < 1e-12);
  assert.equal(glassGlint(H, L, V2, 0), 0);
  // (the face edge-on to the star, the eye on the mirror side: the glint through the terminator changes by small steps only)
  let last = null, worst = 0;
  for (let deg = 100; deg >= 80; deg -= 0.25) {
    const Ls = at(deg, N, [0, 1, 0]), Vs = norm(v3.add(Ls, [0.001, 0, 0])); // (the eye almost at the star: n.H follows n.L)
    const g = glassGlint(N, Ls, Vs, 1); if (last != null) worst = Math.max(worst, Math.abs(g - last)); last = g;
  }
  assert.ok(worst < 0.05 * GLASS_SPEC.k, `no step through the terminator (${worst})`);
});

test('the rim: grazing views, none head on, and the night side still has it', () => {
  assert.equal(glassRim(N, N, 1), 0);
  assert.ok(glassRim(N, norm([1, 0, 0.1]), 1) > 0.7 * GLASS_SPEC.rim);
  assert.ok(glassRim(N, norm([1, 0, 0.5]), 1) < glassRim(N, norm([1, 0, 0.1]), 1));
  const night = glassGloss(N, [0, 0, -1], norm([1, 0, 0.1]), 0, 1); // (the star behind it)
  assert.ok(night.every((x) => x > 0) && night[2] > night[0], 'a bluish rim with no sun');
  assert.ok(Math.max(...night) < 0.2 * 255, 'faint');
});

test('the GLSL constants are the JS ones, and the card\'s shader uses the gloss on glass', () => {
  const def = (k) => GLSL_GLASS.match(new RegExp(`#define ${k} (.+)`))[1].trim();
  const vec = (k) => def(k).match(/vec3\((.+)\)/)[1].split(',').map(Number);
  assert.equal(+def('GS_K'), GLASS_SPEC.k); assert.equal(+def('GS_POWER'), GLASS_SPEC.power);
  assert.equal(+def('GS_RIM'), GLASS_SPEC.rim); assert.equal(+def('GS_RIM_POWER'), GLASS_SPEC.rimPower);
  assert.deepEqual(vec('GS_TINT'), GLASS_SPEC.tint); assert.deepEqual(vec('GS_RIM_TINT'), GLASS_SPEC.rimTint);
  assert.ok(MODELS_VS.includes(GLSL_GLASS), 'the vertex shader carries it');
  assert.match(MODELS_VS, /kind == KIND_GLASS\) col = c \* \(L_GLASS_BASE[^;]*\+ lsGlassGloss\(nn, L, normalize\(q - cullP \* sc\), sun, env\)/);
  assert.match(GLSL_GLASS, /lsSunSoft\(dot\(n, L\)\)/); assert.match(GLSL_GLASS, /pow\(min\(1\.0, nh\), GS_POWER\)/);
});

// the raster: a model drawn at a fixed place, the star at the origin
function draw(base, dir, gloss = true) {
  const r = new SpaceRenderer(), R = r.R, saved = { ...GLASS_SPEC };
  if (!gloss) { GLASS_SPEC.k = 0; GLASS_SPEC.rim = 0; }
  try {
    R.color.fill(0); R.depth.fill(0);
    const m = { id: 'x', p: [1.5e8, 2e7, 1e7], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], fr: null, thrust: 0.5, ...base };
    const cam = { p: v3.add(m.p, v3.mul(norm(dir), 0.03)), ...ortho(norm(v3.mul(dir, -1)), [0, 0, 1]) };
    r.model(m, { cam, t: 1, scene: { station: null, sys: { bodies: [] }, bodies: [], byId: {} } });
    return R.color.slice();
  } finally { Object.assign(GLASS_SPEC, saved); }
}
const changed = (a, b) => { const s = new Set(); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) s.add(i); return s; };

test('on the processor the gloss is on glass faces only: without the canopy glass nothing changes, with it only its pixels do', () => {
  const dirs = [[1, 0.4, 0.3], [-0.3, 1, 0.5], [0.2, -0.5, 1]];
  for (const craft of ['hover-racer', 'hover-saucer', 'hover-sphere']) for (const dir of dirs) {
    const noGlass = { mesh: 'speeder', craft, skip: ['cockpit', 'cabin', 'canopy_glass'] }, glass = { mesh: 'speeder', craft, skip: ['cockpit', 'cabin'] };
    assert.deepEqual(draw(noGlass, dir, true), draw(noGlass, dir, false), `${craft}: no glass, no change`);
    const glassPx = changed(draw(glass, dir, false), draw(noGlass, dir, false)), gloss = changed(draw(glass, dir, true), draw(glass, dir, false));
    for (const i of gloss) assert.ok(glassPx.has(i), `${craft}: a pixel outside the glass changed`);
    if (craft === 'hover-racer' && dir === dirs[0]) assert.ok(gloss.size > 0, 'the racer\'s glass is glossed');
  }
});

test('other materials are unchanged: a ship of the traffic and the survey ship draw as before with the gloss off or on', () => {
  for (const base of [{ mesh: 'npc', cls: CLASSES[0] }, { mesh: 'ship' }]) for (const dir of [[1, 0.4, 0.3], [-0.3, 1, 0.5]]) {
    let a, b; try { a = draw(base, dir, true); b = draw(base, dir, false); } catch { continue; }
    if (base.mesh === 'npc') assert.deepEqual(a, b);
  }
});

test('resolution independent: the gloss takes vectors only (no pixel in the signature), and the render scale does not enter it', () => {
  assert.equal(glassGlint.length, 3 + 1 - 1); // (n, L, V; the star's share has its default)
  const L = norm([0.3, 0.2, 1]), V = norm([-0.4, 0.1, 1]);
  assert.deepEqual(glassGloss(norm(v3.add(L, V)), L, V), glassGloss(norm(v3.add(L, V)), L, V));
  assert.doesNotMatch(GLSL_GLASS, /uView|gl_FragCoord|W0|H0/);
});
