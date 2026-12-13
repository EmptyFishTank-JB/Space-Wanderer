// The rings' shadows, soft (src/render/ringlight.js ringShadowSoft, planetShadow; scatter.js ringShadeLit; render.js sphereFill and
// gpu-rings-glsl.js take the same steps): the rings' shadow on the ball is found over the pixel and the star's disc (eight taps), not
// one ray, so its edge is a ramp and not a stair, and it eases out with the ball's own light toward the terminator instead of ending
// at the line; the planet's shadow on the sheet has a soft edge as wide as the star's disc seen from there and a pixel; and on the
// unlit face the sheet in the planet's shadow is never lighter than where the sun comes through it (the old flat 0.12 made the shadowed
// arc the brightest part of the unlit face). The benchmark's ringed world has its eye on the sun's side of the sheet. The card against the
// processor is tools/gpu-parity.mjs (frame, ring): Node has no card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { solScene } from '../tools/render-hash.mjs';
import { ringGeom } from '../src/render/celestial.js';
import { RING, ringLight, ringShadeLit, bandDust } from '../src/render/scatter.js';
import { ringShadowOn, ringShadowRay, ringShadowSoft, planetShadow, SHADOW_TAPS } from '../src/render/ringlight.js';
import { RING_FS } from '../src/flight/gpu-rings-glsl.js';
import { v3 } from '../src/flight/world3d.js';

const { scene } = solScene();
const sat = scene.byId.saturn, G = ringGeom(sat.b, scene.texSeed);
const D2R = Math.PI / 180, A = [0, 0, 1];
/** A ring of one even dense band from 1.2 to 3 radii (no gaps): its shadow has the same level wherever the sun's ray crosses it, so what varies along a walk is the softening alone. */
const U = { inner: 1.2, outer: 3, ringlets: 0, bands: [{ name: 'U', inner: 1.2, outer: 3, k: 1, tint: [200, 200, 200], tau: 4 }], gaps: [], tint: [200, 200, 200] };
const SR = [0, 1, 0], SU = [0, 0, 1]; // (the view's right and up, with the eye looking along +x)

test('the taps: eight, no two in a row or a column of the pixel, all inside it; the star\'s disc spread over its face', () => {
  assert.equal(SHADOW_TAPS.length, 8);
  const rows = new Set(SHADOW_TAPS.map((t) => Math.round((t.px + 0.5) * 8 - 0.5))), cols = new Set(SHADOW_TAPS.map((t) => Math.round((t.py + 0.5) * 8 - 0.5)));
  assert.equal(rows.size, 8); assert.equal(cols.size, 8);
  for (const t of SHADOW_TAPS) { assert.ok(Math.abs(t.px) < 0.5 && Math.abs(t.py) < 0.5); assert.ok(Math.hypot(t.sx, t.sy) < 1); }
  const mx = SHADOW_TAPS.reduce((s, t) => s + t.px, 0) / 8, my = SHADOW_TAPS.reduce((s, t) => s + t.py, 0) / 8;
  assert.ok(Math.abs(mx) < 1e-9 && Math.abs(my) < 1e-9, 'centered on the pixel');
  // (the shader's table is made from these)
  assert.ok(RING_FS.includes('const vec2 TAP_PX[8]') && RING_FS.includes('const vec2 TAP_SUN[8]') && RING_FS.includes('const int SOFT_N = 8;'));
});

// A ball point whose sun ray crosses the sheet at radius rr: the sun e degrees over the sheet (on the +x side, the ball point south of the plane, in the xz plane)
const sunAt = (e) => [Math.cos(e * D2R), 0, Math.sin(e * D2R)];
/** The point on the unit sphere (meridian in the xz plane) at latitude lat, its view ray along -x toward +x (the eye on the +x side looking back). */
const pointAt = (lat) => [Math.cos(lat), 0, Math.sin(lat)];
const soft = (n, Ld, pp, sunTan = 0, R = G) => ringShadowSoft(R, n[0], n[1], n[2], -1, 0, 0, Ld, A, SR, SU, pp, sunTan);

test('an edge of the shadow is a ramp over about a pixel, not a step: the soft shadow takes in-between values where one ray is 0 or full, and agrees with it away from the edges', () => {
  const Ld = sunAt(-25 * 0 + 25); // (the sun 25 degrees over the sheet: points south of the plane are shaded)
  const pp = 0.01; // (a pixel is a hundredth of the radius)
  // walk the latitude across the B ring's inner edge and look at one ray against the eight
  let between = 0, steps = 0, maxJump = 0, last = null;
  for (let lat = -1.2; lat < -0.05; lat += 0.0004) {
    const n = pointAt(lat), s1 = ringShadowOn(G, ...n, Ld, A, pp), s8 = soft(n, Ld, pp);
    if (last != null) maxJump = Math.max(maxJump, Math.abs(s8 - last));
    last = s8; steps++;
    if (s8 > 0.02 && s8 < 0.98 * RING.SHADOW_K && (s1 === 0 || s1 > 0.8 * RING.SHADOW_K) && Math.abs(s1 - s8) > 0.05) between++;
  }
  assert.ok(between > 10, `${between} points where the eight taps are between the single ray's none and full`);
  // (a single ray jumps by the band's whole opacity in one step along this walk; the taps' average by a fraction of it)
  let jump1 = 0, l1 = null;
  for (let lat = -1.2; lat < -0.05; lat += 0.0004) { const s1 = ringShadowOn(G, ...pointAt(lat), Ld, A, pp); if (l1 != null) jump1 = Math.max(jump1, Math.abs(s1 - l1)); l1 = s1; }
  assert.ok(maxJump < jump1 * 0.6, `largest step ${maxJump.toFixed(3)} against the single ray's ${jump1.toFixed(3)}`);
  assert.ok(steps > 2000);
});

test('the shadow eases out into the night side with the ball\'s light: no cut at the terminator', () => {
  // an even ring, the sun 25 degrees over the sheet: walk a point south of the plane round in longitude from the lit side across the terminator (lam = n . Ld through zero)
  const Ld = sunAt(25), pp = 0.002, lat = -0.5;
  const at = (lon) => [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  let prev = null, maxStep = 0, stepAt = null, atTerm = null, plateau = 0, lastLit = null, farNight = null;
  for (let lon = 0; lon < 1.7; lon += 0.002) {
    const n = at(lon), lam = n[0] * Ld[0] + n[1] * Ld[1] + n[2] * Ld[2];
    const sh = ringShadowSoft(U, n[0], n[1], n[2], -n[0], -n[1], -n[2], Ld, A, SR, SU, pp, 0);
    if (prev != null && Math.abs(sh - prev) > maxStep) { maxStep = Math.abs(sh - prev); stepAt = [lon, lam]; }
    if (lam > RING.SHADOW_TERM_HI) plateau = Math.max(plateau, sh);
    if (atTerm == null && lam < 0) atTerm = sh;
    if (lam < RING.SHADOW_TERM_LO - 0.02) farNight = sh;
    prev = sh;
  }
  // (across the terminator itself the shadow is still there, part of its strength, and it falls to nothing smoothly: no step of the old cut's size, the whole plateau)
  assert.ok(plateau > 0.7, `the plateau ${plateau}`);
  assert.ok(atTerm > 0.1 * plateau && atTerm < 0.5 * plateau, `at the terminator ${atTerm} of ${plateau}`);
  assert.ok(maxStep < 0.05 * plateau, `largest step along the walk ${maxStep} at ${stepAt} (the old cut: ${plateau})`);
  assert.equal(farNight, 0, 'none well into the night');
  const n = at(1.6);
  assert.equal(ringShadowOn(U, n[0], n[1], n[2], Ld, A, pp), 0, 'the single ray still has none on the night side');
  assert.equal(ringShadowOn(U, ...at(1.2), Ld, A, pp) > 0.7 * plateau, true, 'and a full shadow just before it');
});

test('a wider star gives a softer edge: the penumbra grows with the star\'s angular radius and is nothing for a point', () => {
  const Ld = sunAt(25), pp = 1e-6;
  const width = (sunTan) => {
    let top = 0;
    const walk = (f) => { for (let lat = -0.95; lat < -0.05; lat += 0.00002) f(soft(pointAt(lat), Ld, pp, sunTan, U)); };
    walk((sh) => { top = Math.max(top, sh); });
    // the walk's length where the shadow is between 10% and 90% of its plateau: the edge's width in latitude
    let n = 0;
    walk((sh) => { if (sh > 0.1 * top && sh < 0.9 * top) n++; });
    return n * 0.00002;
  };
  const w0 = width(0), w1 = width(0.004), w2 = width(0.02);
  assert.ok(w0 < 0.0005, `a point star: ${w0}`);
  assert.ok(w1 > w0 && w2 > w1 * 1.5, `edge widths ${w0.toFixed(5)}, ${w1.toFixed(5)}, ${w2.toFixed(5)}`);
});

test('the planet\'s shadow on the sheet: 1 inside the cylinder behind it, 0 outside and on the sun\'s side, a smooth edge as wide as the star and the pixel make it', () => {
  const Ld = [1, 0, 0];
  assert.equal(planetShadow(2, 0, 0, Ld, 0.01, 0.001), 0, 'the sun\'s side');
  assert.equal(planetShadow(-3, 0, 0, Ld, 0, 0), 1, 'in the cylinder');
  assert.equal(planetShadow(-3, 1.01, 0, Ld, 0, 0), 0, 'a point star and an exact pixel: a step');
  assert.equal(planetShadow(-3, 0.99, 0, Ld, 0, 0), 1);
  // across the edge: monotone, 1 to 0, passing through 1/2 at the cylinder's wall, with the width of the star's disc (sunTan * distance) plus the pixel
  let prev = 1, w = 0;
  for (let d = 0.9; d < 1.1; d += 0.0005) { const c = planetShadow(-4, d, 0, Ld, 0.01, 0.002); assert.ok(c <= prev + 1e-12); if (c > 0.001 && c < 0.999) w += 0.0005; prev = c; }
  assert.ok(Math.abs(planetShadow(-4, 1, 0, Ld, 0.01, 0.002) - 0.5) < 1e-9);
  assert.ok(Math.abs(w - 2 * (0.002 * 4 + 0.005)) < 0.002, `edge ${w}`);
  // farther along the shadow the star's disc blurs it more
  const edge = (x) => { let n = 0; for (let d = 0.8; d < 1.2; d += 0.0005) { const c = planetShadow(-x, d, 0, Ld, 0, 0.004); if (c > 0.001 && c < 0.999) n++; } return n; };
  assert.ok(edge(8) > edge(2) * 1.5);
});

test('the sheet in the planet\'s shadow is never lighter than the same place with the sun on it, on either face', () => {
  const dust = [0, 0.1, 0.5, 0.92];
  for (const same of [true, false]) for (const df of dust) for (let k = 0.02; k <= 0.98; k += 0.04) for (const mu of [0.04, 0.15, 0.5, 1]) {
    const base = 0.5 + 0.5 * mu, o = ringLight(k, df, base, mu, same, 0.2);
    assert.ok(ringShadeLit(df, same) <= o.shade + 1e-12, `${same ? 'lit' : 'unlit'} face, dust ${df}, k ${k}, mu ${mu}: shadow ${ringShadeLit(df, same)} over ${o.shade}`);
  }
  // (the lit face's floor is the old 0.12, as it was)
  assert.equal(ringShadeLit(0, true), 0.12);
  assert.ok(ringShadeLit(0, false) < 0.05);
  // Saturn's rings from the dark side: the dense B ring (nothing through) was dimmer than the shadow's old flat 0.12; the shadow is now no brighter than it
  const B = G.bands.find((b) => b.name === 'B ring'), oB = ringLight(B.k * 0.9, bandDust(B), 0.575, 0.15, false, 0);
  assert.ok(ringShadeLit(bandDust(B), false) <= oB.shade + 1e-9 + 0.03, 'B ring: the shadow is about as dark as it is');
});

test('the benchmark\'s ringed world: the eye is on the sun\'s side of the ring plane, the sun is not edge-on, and the star has an angular size', async () => {
  const src = readFileSync(new URL('../dev/benchmark-scenes.js', import.meta.url), 'utf8');
  const m = /far\(S\.scene\.byId, 'saturn', ([\d.]+), ([\d.]+), ([-\d.]+), ([-\d.]+)\)/.exec(src);
  assert.ok(m, 'the ringed case\'s camera');
  const [k, phase, nudge, lift] = m.slice(1).map(Number), b = sat, ax = b.basis[2];
  const Ld = v3.norm(v3.mul(b.c, -1)), side = v3.norm(v3.cross(Ld, [0, 0, 1]));
  const dir = v3.norm(v3.add(v3.add(v3.mul(Ld, Math.cos(phase * D2R)), v3.mul(side, Math.sin(phase * D2R))), v3.mul([0, 0, 1], lift)));
  const sun = v3.dot(ax, Ld), eye = v3.dot(ax, dir);
  assert.ok(sun * eye > 0, `the sun (${sun.toFixed(2)}) and the eye (${eye.toFixed(2)}) on one side of the sheet`);
  assert.ok(Math.abs(sun) > 0.08, 'the sun well off the sheet');
  assert.ok(Math.abs(eye) > 0.15 && nudge !== 0 && k > 2.5);
  const tan = scene.star.R / v3.len(v3.sub(b.c, scene.star.c));
  assert.ok(tan > 3e-4 && tan < 8e-4, `Sol from Saturn: ${tan}`);
});

test('the processor and the shader take the same steps for the soft shadow', () => {
  const REN = readFileSync(new URL('../src/flight/render.js', import.meta.url), 'utf8'), GP = readFileSync(new URL('../src/flight/gpu-rings.js', import.meta.url), 'utf8');
  for (const text of ['ringShadowSoft(ring, nx, ny, nz,', 'planetShadow(px / rad, py / rad, pz / rad, Ld, pp, sunTan)', 'ringShadeLit(df, same)', 'lit = RL.shade + (ringShadeLit(df, same) - RL.shade) * sc; gl = RL.glow * (1 - sc)']) assert.ok(REN.includes(text), `render.js: ${text}`);
  for (const text of ['float ringShadowSoft(', 'float planetShadow(', 'lit += (floorLit - lit) * sc; gl *= 1.0 - sc;', 'float floorLit = same ? SHADOW_LIT : (1.0 - df) * TRANS_FLOOR + df * DUST_DIM * SHADOW_LIT',
    'smth(TERM_LO, TERM_HI, dot(m, L))', 'ringShadowRay(m, L, A, pp * 0.5,', 'sum / float(SOFT_N)', 'uR[H_TINT].w']) assert.ok(RING_FS.includes(text), `shader: ${text}`);
  assert.ok(GP.includes('put(HEAD.TINT, ...G.tint, S.sunTan || 0)'), 'the star\'s angular radius rides in the tint\'s fourth number');
  // the shader's numbers are the processor's
  for (const [name, v] of [['TERM_LO', RING.SHADOW_TERM_LO], ['TERM_HI', RING.SHADOW_TERM_HI], ['SHADOW_MUV', RING.SHADOW_MUV], ['SHADOW_LIT', RING.SHADOW_LIT]]) assert.ok(RING_FS.includes(`${name} = ${Number.isInteger(v) ? v.toFixed(1) : v}`), name);
  // ringShadowRay is ringShadowOn without the night side's cut
  const Ld = sunAt(25), n = pointAt(-0.5);
  assert.equal(ringShadowOn(G, ...n, Ld, A, 0.01), ringShadowRay(G, ...n, Ld, A, 0.01));
});
