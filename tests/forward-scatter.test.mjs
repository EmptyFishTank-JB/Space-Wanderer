// The air's forward scattering (src/flight/air-scatter.js): the phase, the sun's aureole, the backlit limb, the clouds' silver
// lining, that a normal view stays what it was, and that the processor and the card read the same numbers. The card itself
// is tried in a browser (tools/gpu-parity.mjs: the water worlds' and the worlds' sections, earthBacklit and marsDusty).
import test from 'node:test';
import assert from 'node:assert/strict';
import { solScene, offCenter } from '../tools/render-hash.mjs';
import { SpaceRenderer } from '../src/flight/render.js';
import { v3 } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { FS, FS_PEAK, FS_GLSL, hgPhase, lobe, lightWin, aureoleK, backGlow, silverAt, hazeK, backTint, dustOf } from '../src/flight/air-scatter.js';
import { OCEAN_FS } from '../src/flight/gpu-ocean-glsl.js';
import { WORLDS_FS } from '../src/flight/gpu-worlds-glsl.js';
import { OH, OCEAN_FLOATS, planOcean, packOcean } from '../src/flight/gpu-ocean.js';
import { RUN_FLOATS, packRun } from '../src/flight/gpu-worlds.js';
import { skyLight } from '../src/flight/sea-draw.js';

const { scene, sky } = solScene();
const D2R = Math.PI / 180;
const fresh = () => ({ ...FS, tint: [...FS.tint] });
const OLD = { aureole: 0, back: 0, silver: 0, haze: 0 }; // (what the air was before: none of the forward lobes)
/** Frames with some of the model's amplitudes set (the numbers are read at each pixel), the model's own put back after. */
function withFS(over, fn) {
  const keep = fresh();
  Object.assign(FS, over);
  try { return fn(); } finally { Object.assign(FS, keep); }
}
function frame(cam, t = 12.5) {
  const r = new SpaceRenderer();
  r.render(null, { scene, sky, cam, t, orbits: false }, 1);
  return { bytes: r.R.bytes.slice(), w: r.R.w, h: r.R.h };
}
const lum = (F, x0 = 0, y0 = 0, x1 = F.w, y1 = F.h) => { let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y * F.w + x) * 4; s += F.bytes[o] + F.bytes[o + 1] + F.bytes[o + 2]; n++; } return s / n; };
const sumAbs = (A, B) => { let s = 0, t = 0; for (let k = 0; k < A.bytes.length; k++) if ((k & 3) !== 3) { s += Math.abs(A.bytes[k] - B.bytes[k]); t += A.bytes[k]; } return s / t; };
/** alt km over Earth's sea where the star stands 4 degrees up, looking az degrees round from it, 12 up (the same as dev/gpu-parity.html's lowSun). */
function lowSun(az, pitch = 12, phi = 100) {
  const b = scene.byId.earth, Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(Ld, [0, 0, 1])), e = 4 * D2R, third = v3.cross(Ld, side);
  const dir = v3.add(v3.mul(side, Math.cos(phi * D2R)), v3.mul(third, Math.sin(phi * D2R)));
  const up = v3.norm(v3.add(v3.mul(Ld, Math.sin(e)), v3.mul(dir, Math.cos(e)))), h = v3.norm(v3.sub(Ld, v3.mul(up, v3.dot(Ld, up)))), east = v3.cross(up, h);
  const hz = v3.add(v3.mul(h, Math.cos(az * D2R)), v3.mul(east, Math.sin(az * D2R))), f = v3.norm(v3.add(v3.mul(hz, Math.cos(pitch * D2R)), v3.mul(up, Math.sin(pitch * D2R))));
  return { p: v3.add(b.c, v3.mul(up, b.R + 0.03)), ...ortho(f, up) };
}
const backlitCam = () => offCenter(scene, 'earth', 3.2, 166); // (offCenter looks 0.15 off the middle; the parity page's earthBacklit looks straight at it: the same ring)

test('the phase: Henyey-Greenstein, normalized over the sphere, peaking forward', () => {
  // (the integral of p(c) over the sphere: 2π ∫ p dc, c from -1 to 1, by the midpoint rule on a fine grid: the peak is narrow)
  const N = 400000;
  let I = 0;
  for (let i = 0; i < N; i++) I += hgPhase(-1 + ((i + 0.5) * 2) / N);
  I *= (4 * Math.PI) / N; // (dc = 2 / N, times 2π)
  assert.ok(Math.abs(I - 1) < 2e-3, `integrates to ${I}`);
  assert.ok(Math.abs(FS.g - 0.8) < 1e-12 || (FS.g >= 0.75 && FS.g <= 0.85), 'a Mie-like g, 0.75 to 0.85');
  let prev = 0;
  for (let c = -1; c <= 1.0000001; c += 0.01) { const p = hgPhase(c); assert.ok(p > prev, `rising to the star at ${c}`); prev = p; }
  assert.ok(Math.abs(4 * Math.PI * hgPhase(1) - FS_PEAK) < 1e-9, 'the peak, (1 + g) / (1 - g)^2');
  assert.ok(hgPhase(1) > 10 * hgPhase(0.5) && hgPhase(0.5) > hgPhase(0) && hgPhase(0) > hgPhase(-1), 'forward over sideways over back');
  assert.ok(Math.abs(lobe(1) - 1) < 1e-12, 'the lobe is 1 looking at the star');
  assert.ok(lobe(0) < 0.01 && lobe(-1) < 0.01, 'under 1% at right angles and away');
  assert.ok(lobe(Math.cos(10 * D2R)) < 0.6 && lobe(Math.cos(10 * D2R)) > 0.4, 'about half at 10 degrees');
  assert.ok(lobe(Math.cos(60 * D2R)) < 0.015, 'and under 1.5% at 60');
  assert.equal(lobe(1.0000001), lobe(1), 'a cosine a hair over 1 (rounding) is still the peak');
});

test('the dust: Mars\'s air carries the most, a sea air the least, and a world without a look has one by its type', () => {
  const earth = scene.byId.earth.b, mars = scene.byId.mars.b;
  assert.ok(dustOf(mars) >= 2 && dustOf(mars) > 3 * dustOf(earth), `Mars ${dustOf(mars)}, Earth ${dustOf(earth)}`);
  assert.ok(dustOf(scene.byId.venus.b) > dustOf(earth), 'a hazy world over a clean one');
  assert.equal(dustOf({ type: 'rocky', atmosphere: 'thin' }), 1);
  assert.equal(dustOf({ type: 'rocky', atmosphere: 'thick' }), 0.7);
  assert.equal(dustOf({ type: 'earth_like', atmosphere: 'thick' }), 0.45);
});

test('toward the star is brighter than away from it: the sky near the ground, the aureole', () => {
  const toward = frame(lowSun(0)), away = frame(lowSun(180));
  const top = (F) => lum(F, 0, 0, F.w, Math.floor(F.h / 3)); // (the sky's top third)
  assert.ok(top(toward) > top(away) * 1.05, `toward ${top(toward).toFixed(1)}, away ${top(away).toFixed(1)}`);
  // and the aureole is the lobe's: with it off, the sky toward the star is dimmer
  const off = withFS({ aureole: 0 }, () => frame(lowSun(0)));
  assert.ok(top(toward) > top(off), `the lobe adds light toward the star: ${top(toward).toFixed(1)} against ${top(off).toFixed(1)}`);
  // the formula's own: the same air's sky 10 degrees from the star is brighter than 90 degrees from it, more where there is more dust
  const L = (dust, deg) => { const o = [0, 0, 0]; skyLight([130, 178, 236], 0.8, 0.3, Math.cos(deg * D2R), o, dust); return o[0] + o[1] + o[2]; };
  assert.ok(L(0.45, 10) > L(0.45, 90) * 1.3, 'near the star');
  assert.ok(L(2, 10) - L(0, 10) > 3 * (L(0.45, 10) - L(0, 10)), 'dustier air glows more');
  assert.equal(L(0, 10), (() => { const o = [0, 0, 0]; skyLight([130, 178, 236], 0.8, 0.3, Math.cos(10 * D2R), o); return o[0] + o[1] + o[2]; })(), 'no dust: the sky as it was');
});

test('the backlit limb: brighter than the same limb without the backlight, by the lobe, and only round the limb', () => {
  const cam = backlitCam();
  const on = frame(cam), off = withFS({ back: 0 }, () => frame(cam));
  assert.ok(lum(on) > lum(off), 'brighter');
  // where it differs: a thin ring round the world's limb, and the difference is sunward (the lit side of the ring)
  let n = 0, maxD = 0, ringRows = 0;
  for (let y = 0; y < on.h; y++) {
    let row = 0;
    for (let x = 0; x < on.w; x++) { const o = (y * on.w + x) * 4, d = Math.max(Math.abs(on.bytes[o] - off.bytes[o]), Math.abs(on.bytes[o + 1] - off.bytes[o + 1]), Math.abs(on.bytes[o + 2] - off.bytes[o + 2])); if (d > 0) { n++; row++; } if (d > maxD) maxD = d; }
    if (row) ringRows++;
  }
  assert.ok(maxD >= 40, `the ring is clearly brighter where it is brightest (${maxD} levels)`);
  assert.ok(n > 30 && n < on.w * on.h * 0.05, `only a ring of ${n} pixels changes`);
  assert.ok(ringRows > 20, 'it runs a good way round the limb');
  // the unit pieces: stronger with the star behind the limb (lobe), none where the air is in the planet's shadow (window), none without dust
  assert.ok(backGlow(0.45, 0.99, 1, 0.1) > 5 * backGlow(0.45, 0.5, 1, 0.1), 'near the star over far from it');
  assert.equal(backGlow(0.45, 0.99, 1, -1), 0, 'in the planet\'s shadow: dark');
  assert.equal(backGlow(0, 0.99, 1, 0.1), 0, 'no air to light: none');
  assert.ok(lightWin(0, FS.backWin) === 1 && lightWin(-FS.backWin, FS.backWin) === 0 && lightWin(-FS.backWin / 2, FS.backWin) === 0.5, 'the window');
  const t = backTint([120, 170, 255]);
  assert.ok(t[0] > 120 && t[2] < 255, 'the ring is warmer than the sky\'s own rim');
});

test('the silver lining: a cloud lit from behind gets a little more light, a cloud lit from the front none', () => {
  assert.ok(silverAt(0.99, 0.05) > 0.3 && silverAt(0.99, 0.05) <= FS.silver, 'toward the star at the terminator');
  assert.equal(silverAt(0.99, -1), 0, 'none where the cloud is in the night');
  assert.ok(silverAt(0.2, 0.5) < 0.01 * 4, 'a cloud seen from the side: a few thousandths');
  assert.ok(silverAt(-0.9, 0.9) < 0.003, 'lit from the front: none to speak of');
  const cam = backlitCam();
  const on = frame(cam), off = withFS({ silver: 0 }, () => frame(cam));
  assert.ok(lum(on) >= lum(off), 'never darker');
});

test('a normal view stays what it was: typical phase angles within a few percent of the air without the forward lobes', () => {
  const views = [['earth far, 65 degrees round from the star', offCenter(scene, 'earth', 3.2, 65)], ['earth close', offCenter(scene, 'earth', 1.6, 50)], ['earth, the terminator', offCenter(scene, 'earth', 2, -100)], ['mars far', offCenter(scene, 'mars', 3, 40)]];
  for (const [name, cam] of views) {
    const a = frame(cam), b = withFS(OLD, () => frame(cam));
    const d = sumAbs(a, b);
    assert.ok(d < 0.02, `${name}: the frame differs from the old by ${(100 * d).toFixed(3)}% of its light`);
  }
  // and the lobe's own size: a few percent of the rim's color at 60 and 90 degrees from the star, at the brightest the air is
  for (const deg of [60, 90, 120]) assert.ok(FS.back * 0.5 * lobe(Math.cos(deg * D2R)) < 0.05, `${deg} degrees: the limb's glow under 5% of its color`);
  assert.ok(FS.aureole * 2 * lobe(Math.cos(60 * D2R)) < 0.05, 'the sky 60 degrees from the star over the dustiest air: under 5% more');
  // the sky near the ground, 90 degrees from the star: the same as before to a few thousandths
  const a = frame(lowSun(90)), b = withFS(OLD, () => frame(lowSun(90)));
  assert.ok(sumAbs(a, b) < 0.01, `the sky at right angles to the star: ${(100 * sumAbs(a, b)).toFixed(3)}%`);
});

test('the processor and the card read the same numbers: the shaders are made from the model\'s own', () => {
  const num = (src, name) => { const m = src.match(new RegExp(`const float ${name} = ([0-9.eE+-]+);`)); assert.ok(m, `${name} in the shader`); return Number(m[1]); };
  for (const [what, src] of [['the water worlds\' shader', OCEAN_FS], ['the worlds\' shader', WORLDS_FS]]) {
    assert.ok(src.includes(FS_GLSL), `${what} takes the model's GLSL whole`);
    assert.equal(num(src, 'FS_G'), FS.g, `${what}: g`);
    assert.equal(num(src, 'FS_PEAK'), FS_PEAK, `${what}: the peak`);
    assert.equal(num(src, 'FS_AUREOLE'), FS.aureole);
    assert.equal(num(src, 'FS_BACK'), FS.back);
    assert.equal(num(src, 'FS_BACKWIN'), FS.backWin);
    assert.equal(num(src, 'FS_TINTK'), FS.tintK);
    assert.equal(num(src, 'FS_SILVER'), FS.silver);
    assert.equal(num(src, 'FS_SILVERWIN'), FS.silverWin);
    assert.equal(num(src, 'FS_HAZE'), FS.haze);
    const tint = src.match(/const vec3 FS_TINT = vec3\(([^)]*)\);/)[1].split(',').map(Number);
    assert.deepEqual(tint, FS.tint, `${what}: the tint`);
    // the shader's lobe is the same formula: g, peak, no other constant in it
    assert.ok(src.includes('float d = 1.0 + FS_G * FS_G - 2.0 * FS_G * min(c, 1.0);') && src.includes('return ((1.0 - FS_G * FS_G) / (d * sqrt(d))) / FS_PEAK;'), `${what}: the lobe`);
    assert.ok(src.includes('dust * FS_BACK * fsLobe(c) * edge * fsWin(q, FS_BACKWIN)'), `${what}: the ring's formula`);
  }
  assert.ok(OCEAN_FS.includes('k * FS_AUREOLE * dust * fsLobe(s)'), 'the sky\'s aureole in the card\'s skyLight, as aureoleK');
  // (the GLSL's lobe evaluated from its own constants, against the module's)
  for (const c of [1, 0.99, 0.9, 0.5, 0, -0.5, -1]) { const d = 1 + FS.g * FS.g - 2 * FS.g * c; assert.ok(Math.abs((1 - FS.g * FS.g) / (d * Math.sqrt(d)) / FS_PEAK - lobe(c)) < 1e-12); }
  assert.ok(Math.abs(aureoleK(1, 1) - FS.aureole) < 1e-12 && Math.abs(hazeK(1, 1) - (1 + FS.haze)) < 1e-12);
});

test('the dust goes to the card: the water worlds\' block slot and the worlds\' entry', () => {
  const cam = offCenter(scene, 'earth', 3.2, 65), r = new SpaceRenderer();
  r.use(1);
  const o = { scene, sky, cam, t: 12.5, orbits: false }, view = { W: r.R.w, H: r.R.h, FOCAL: r.R.focal, cam, scale: 1 };
  const S = r.sphereSetup(scene.byId.earth, o, false, null);
  assert.equal(S.fs, dustOf(scene.byId.earth.b), 'the setup has the world\'s dust');
  const run = planOcean({ b: S.b, S }, 0, view), blk = packOcean(run, view, new Float64Array(OCEAN_FLOATS));
  assert.equal(blk[OH.GLOWC * 4 + 3], S.fs, 'in the water worlds\' block, the glow\'s fourth number');
  const M = r.sphereSetup(scene.byId.mars, { ...o, cam: offCenter(scene, 'mars', 3, 40) }, false, null);
  assert.equal(M.fs, dustOf(scene.byId.mars.b));
  const out = packRun({ entries: [{ kind: 2, S: M, box: [0, 0, 10, 10] }] }, { W: 320, H: 180, FOCAL: 300, cam: { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] } }, [0], new Float64Array(RUN_FLOATS));
  assert.equal(out[4 + 10 * 4 + 3], M.fs, 'in the worlds\' run, the limb color\'s fourth number');
  // a gas giant\'s air is the other builder\'s: no forward lobes from here
  const J = r.sphereSetup(scene.byId.jupiter, { ...o, cam: offCenter(scene, 'jupiter', 3, 40) }, false, null);
  assert.ok(!J || J.fs === 0, 'a giant: none');
});
