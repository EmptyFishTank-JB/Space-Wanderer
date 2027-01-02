// Forward scattering (src/render/scatter.js, ringlight.js; render.js, menurender.js, gpu-rings-glsl.js, gpu-giant-glsl.js): the phase
// function is normalized and peaks toward the light; a ring's unlit face passes only what comes through (dense bands dark, thin ones
// faintly bright) while a dusty band seen toward the sun blazes; the lit face at ordinary phase angles is what it was; the card's
// shaders carry scatter.js's constants and steps; the rings shade the ball in bands; and the belt's dust, a giant's thin haze and
// the nebula's layers brighten toward the light only when the eye looks toward it. The card against the processor, pixel for pixel,
// is tools/gpu-parity.mjs (ring, giant): Node has no card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data } from './helpers.mjs';
import { solScene } from '../tools/render-hash.mjs';
import { SpaceRenderer } from '../src/flight/render.js';
import { MenuRenderer } from '../src/flight/menurender.js';
import { MENU_SCENES, stageOf } from '../src/flight/menustages.js';
import { skyFor } from '../src/render/sky.js';
import { ringGeom, ringBandAt } from '../src/render/celestial.js';
import { hg, hgRel, fwdBoost, RING, G, HAZE, ringTau, bandDust, dustOfK, ringLight, ringShadowK } from '../src/render/scatter.js';
import { ringShadowOn, ringDustAt } from '../src/render/ringlight.js';
import { packProfile, MAX_B } from '../src/flight/gpu-rings.js';
import { RING_FS } from '../src/flight/gpu-rings-glsl.js';
import { GIANT_FS } from '../src/flight/gpu-giant-glsl.js';
import { ringOf, rocksNear, rockAt } from '../src/flight/rings.js';
import { setDefaultRingVersion } from '../src/flight/ring-version.js'; setDefaultRingVersion(1); // (these tests pin ring version 1's solid rocks, rocksNear's own cells; version 2's (the field's) are tests/ring-field.test.mjs)
import { v3 } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';

const { scene, sky } = solScene();
const D2R = Math.PI / 180;
/** k radii from a ringed world, phase degrees round from its sunward side, el degrees over its ring plane on the light's side (negative: the unlit side). */
function ringCam(id, k, phase, el, nudge = 0.1) {
  const b = scene.byId[id], ax = b.basis[2], Ld = v3.norm(v3.mul(b.c, -1)), s = Math.sign(v3.dot(Ld, ax)) || 1;
  const Lp = v3.norm(v3.sub(Ld, v3.mul(ax, v3.dot(Ld, ax)))), side = v3.cross(ax, Lp), ph = phase * D2R, e = el * D2R * s;
  const dir = v3.norm(v3.add(v3.mul(v3.add(v3.mul(Lp, Math.cos(ph)), v3.mul(side, Math.sin(ph))), Math.cos(e)), v3.mul(ax, Math.sin(e))));
  const p = v3.add(b.c, v3.mul(dir, b.R * k)), fr = ortho(v3.mul(dir, -1), ax);
  return { p, ...ortho(v3.norm(v3.add(fr.f, v3.mul(fr.r, -nudge))), ax) };
}
const draw = (cam, extra = {}) => { const r = new SpaceRenderer(); r.render(null, { scene, sky, cam, t: 12.5, orbits: false, ...extra }, 1); return r; };
const bytesOf = (r) => Uint8Array.from(r.R.bytes);
/** Run fn with some of scatter.js's constants swapped (put back after). */
function withConst(obj, over, fn) {
  const saved = {};
  for (const k of Object.keys(over)) { saved[k] = obj[k]; obj[k] = over[k]; }
  try { return fn(); } finally { for (const k of Object.keys(saved)) obj[k] = saved[k]; }
}
const band = (id, name) => ringGeom(scene.byId[id].b, scene.texSeed).bands.find((b) => b.name === name);
const sum = (a) => a.reduce((s, v) => s + v, 0);

// ── 1. the phase function ──
test('Henyey-Greenstein is normalized over the sphere and peaks toward the light', () => {
  for (const g of [0, 0.3, 0.55, 0.7, 0.9]) {
    // the integral over the sphere: 2 pi of p(c) dc, by the midpoint rule over c in [-1, 1]
    const N = 200000;
    let I = 0;
    for (let i = 0; i < N; i++) I += hg(g, -1 + ((i + 0.5) * 2) / N);
    I *= (2 * Math.PI * 2) / N;
    assert.ok(Math.abs(I - 1) < 2e-3, `g ${g}: the integral is ${I}`);
  }
  assert.ok(Math.abs(hg(0, 0.3) - 1 / (4 * Math.PI)) < 1e-12, 'g 0 is isotropic');
  for (const g of [0.3, 0.7, 0.9]) {
    let last = -Infinity;
    for (let c = -1; c <= 1.0001; c += 0.05) { const p = hg(g, c); assert.ok(p > last, `g ${g}: rising toward the light (c ${c.toFixed(2)})`); last = p; }
    assert.ok(hg(g, 1) > hg(g, 0) && hg(g, 0) > hg(g, -1) && (g < 0.7 || hg(g, 1) > 10 * hg(g, 0)), `g ${g}: peaks forward`);
  }
  // for the dust of the rings (g .7): a peak of 1.5 per steradian against an isotropic 0.08, 19 times it
  assert.ok(Math.abs(hg(G.RING_DUST, 1) * 4 * Math.PI - 18.9) < 0.2);
});
test('the relative phase is 1 side on, grows toward the light, and the boost is exactly 1 wherever the eye does not look toward it', () => {
  for (const g of Object.values(G)) {
    assert.ok(Math.abs(hgRel(g, 0) - 1) < 1e-12);
    assert.ok(Math.abs(hgRel(g, 0.8) - hg(g, 0.8) / hg(g, 0)) < 1e-9);
    assert.ok(hgRel(g, 1) > hgRel(g, 0.5) && hgRel(g, 0.5) > 1);
    for (const c of [0, -0.2, -0.7, -1]) assert.equal(fwdBoost(g, 0.3, c), 1, `g ${g}, c ${c}`);
    assert.ok(fwdBoost(g, 0.3, 0.95) > 1.5);
  }
});

// ── 2. each band's dust and tau ──
test('the bands\' dust: Saturn\'s A and B ice, C and Cassini thin, D, G and E dust, the F ring mostly (by hand), Jupiter\'s rings dust; generated rings from their opacity', () => {
  const sat = ringGeom(scene.byId.saturn.b, scene.texSeed), jup = ringGeom(scene.byId.jupiter.b, scene.texSeed);
  const d = Object.fromEntries(sat.bands.map((b) => [b.name, bandDust(b)]));
  assert.ok(d['B ring'] < 0.01 && d['A ring'] < 0.01, JSON.stringify(d));
  assert.ok(d['C ring'] < 0.3 && d['Cassini Division'] < 0.3 && d['C ring'] > 0.05, 'thin: some dust');
  for (const n of ['D ring', 'G ring', 'E ring']) assert.ok(d[n] >= 0.9, n);
  assert.equal(d['F ring'], 0.6, 'the F ring: set by hand in sol.json');
  for (const b of jup.bands) assert.ok(bandDust(b) >= 0.85, `Jupiter's ${b.name}`);
  for (const b of ringGeom(scene.byId.uranus.b, scene.texSeed).bands.filter((x) => !x.dust)) assert.ok(bandDust(b) < 0.05, `Uranus ${b.name}: ice`);
  // a generated ring: the thin parts dusty, the thick ones not
  assert.ok(dustOfK(0.05) > 0.8 && dustOfK(0.5) < 0.4 && dustOfK(1) === 0 && dustOfK(0.2) > dustOfK(0.6));
  // opacity to optical depth: B (1) near 4, a thin band small, nothing negative
  assert.ok(ringTau(1) > 3.5 && ringTau(1) < 4.5 && ringTau(0.1) < 0.12 && ringTau(0) === 0);
  // and the card's profile carries it: the tint texel's fourth number
  const P = packProfile(sat);
  sat.bands.forEach((b, i) => assert.equal(P[(MAX_B + i) * 4 + 3], Math.fround(bandDust(b)), b.name));
  // a ring's dust where it is drawn: the band that holds the radius, else (a generated ring) from the opacity
  const E = sat.bands.find((b) => b.name === 'E ring');
  assert.equal(ringDustAt(sat, (E.inner + E.outer) / 2, 0.01), bandDust(E));
  assert.equal(ringDustAt({ inner: 1, outer: 2 }, 1.5, 0.3), dustOfK(0.3));
});

// ── 3. the unlit face ──
test('the unlit face passes only what comes through: dense bands dark, thin ones faintly bright, dusty ones by their dust', () => {
  const at = (b, mu) => ringLight(b.k, bandDust(b), 0.5 + 0.5 * mu, mu, false, -0.3).shade;
  for (const mu of [0.2, 0.4, 0.8]) {
    const B = at(band('saturn', 'B ring'), mu), A = at(band('saturn', 'A ring'), mu), C = at(band('saturn', 'C ring'), mu), Cas = at(band('saturn', 'Cassini Division'), mu);
    assert.ok(B < 0.1, `B at mu ${mu}: ${B}`);
    assert.ok(C > 3 * B && Cas > 2 * B && C > 0.1, `C ${C}, Cassini ${Cas} against B ${B}`);
    if (mu <= 0.4) assert.ok(A < C, `A ${A} dimmer than C ${C} (a high sun gets through A better: tau exp(-tau / mu) peaks at tau = mu)`);
  }
  // the shape tau exp(-tau / mu): zero for no ring, a peak where tau is about mu, dying off for dense ones
  const ice = (k, mu) => ringLight(k, 0, 0.75, mu, false, -0.3).shade - RING.TRANS_FLOOR;
  assert.ok(Math.abs(ice(0.0001, 0.5)) < 1e-3);
  const ks = [0.05, 0.2, 0.4, 0.6, 0.8, 0.95, 0.98], vs = ks.map((k) => ice(k, 0.5)), top = vs.indexOf(Math.max(...vs));
  assert.ok(top > 0 && top < ks.length - 1 && vs[ks.length - 1] < vs[top] / 2, `peaks in the middle: ${vs.map((v) => v.toFixed(2))}`);
  // a sun low over the sheet has to get through more of it: darker
  assert.ok(ice(0.4, 0.15) < ice(0.4, 0.9));
  // the lit face doesn't care: it is the sun's height over the sheet as ever
  assert.equal(ringLight(1, 0, 0.8, 0.6, true, 0.2).shade, 0.8);
});

// ── 4. forward scatter ──
test('a dusty band seen toward the sun is brighter than seen away from it; an icy one is not, and neither blazes on the side', () => {
  const dusty = band('jupiter', 'Main ring'), icy = band('saturn', 'B ring');
  const glow = (b, c) => ringLight(b.k, bandDust(b), 0.7, 0.4, false, c).glow;
  assert.ok(glow(dusty, 0.97) > 0.4, `toward the sun ${glow(dusty, 0.97)}`);
  assert.ok(glow(dusty, 0.97) > 20 * glow(dusty, 0.3), 'against 70 degrees round');
  for (const c of [0, -0.5, -1]) assert.equal(glow(dusty, c), 0, `away (c ${c})`);
  assert.ok(glow(icy, 0.97) < 1e-3, 'ice does not forward-scatter');
  for (let c = -0.9; c < 0.99; c += 0.1) assert.ok(glow(dusty, c + 0.1) >= glow(dusty, c), 'brightening as the eye turns to the sun');
  // the lit face scatters forward as well (the eye on the sun's side looking sunward at a grazing angle)
  assert.ok(ringLight(0.15, 0.9, 0.7, 0.2, true, 0.9).glow > 0.1);
  // in a picture: Jupiter's rings seen from beyond the planet looking toward the star, against seen from the star's side looking away
  const lightOf = (cam) => {
    const on = draw(cam), j = scene.byId.jupiter, was = j.rings;
    j.rings = false;
    let off;
    try { off = draw(cam); } finally { j.rings = was; }
    let s = 0, n = 0;
    for (let i = 0; i < on.R.bytes.length; i += 4) { const d = on.R.bytes[i] + on.R.bytes[i + 1] + on.R.bytes[i + 2] - off.R.bytes[i] - off.R.bytes[i + 1] - off.R.bytes[i + 2]; if (d > 0) s += d; if (d !== 0) n++; }
    return { s, n };
  };
  const toward = lightOf(ringCam('jupiter', 3.4, 158, -5)), away = lightOf(ringCam('jupiter', 3.4, 22, -5));
  assert.ok(toward.n > 500 && away.n > 500, `rings drawn: ${toward.n}, ${away.n} pixels`);
  assert.ok(toward.s > 3 * away.s, `the ring's light toward the sun ${toward.s}, away ${away.s}`);
});

// ── 5. the lit face at ordinary phase angles ──
test('the lit face at ordinary phase angles is what it was: 0.5 + 0.5 |cos|, the surge only near zero phase', () => {
  for (const id of ['saturn', 'uranus']) for (const b of ringGeom(scene.byId[id].b, scene.texSeed).bands) {
    for (const mu of [0.15, 0.5, 0.9]) {
      const base = 0.5 + 0.5 * mu;
      // phase angles (the angle off the sun) from 30 to 150 degrees: within a few percent of the old
      for (let a = 30; a <= 150; a += 10) {
        const o = ringLight(b.k, bandDust(b), base, mu, true, -Math.cos(a * D2R));
        assert.ok(Math.abs(o.shade / base - 1) < 0.01, `${id} ${b.name} mu ${mu} at ${a} deg: ${o.shade / base}`);
        if (a <= 90) assert.equal(o.glow, 0, 'no glow looking away from the sun');
      }
    }
  }
  // the opposition surge: up to a third more at zero phase, for ice, and none for dust
  const ice = ringLight(0.9, 0, 0.7, 0.4, true, -1).shade / 0.7, dust = ringLight(0.05, 0.92, 0.7, 0.4, true, -1).shade / 0.7;
  assert.ok(ice > 1.25 && ice <= 1 + RING.OPP_K + 1e-9 && dust < 1.03, `ice ${ice}, dust ${dust}`);
  assert.ok(ringLight(0.9, 0, 0.7, 0.4, true, -Math.cos(15 * D2R)).shade / 0.7 < 1.02, 'gone by 15 degrees');
  // a picture: Saturn from the usual angle (30 degrees round, 22 over the plane), the rings alone against the old lighting (the light off)
  const cam = ringCam('saturn', 3, 30, 22);
  const rings = (r) => { const R = r.R; R.color.fill(0xff101010); R.depth.fill(0); const o = { scene, sky, cam, t: 12.5, orbits: false }; r.use(1); const S = r.sphereSetup(scene.byId.saturn, o, false, null); r.sphereFill({ ...S, ringsOnly: true, halo: false }, o); return Uint8Array.from(R.bytes); };
  const now = rings(new SpaceRenderer()), old = withConst(RING, { OPP_K: 0, GLOW_K: 0, SHADOW_K: 0 }, () => rings(new SpaceRenderer()));
  let drew = 0, worst = 0, tot = 0, tot0 = 0;
  for (let i = 0; i < now.length; i += 4) if (now[i] !== 16 || now[i + 1] !== 16) { drew++; tot += now[i] + now[i + 1] + now[i + 2]; tot0 += old[i] + old[i + 1] + old[i + 2]; worst = Math.max(worst, Math.abs(now[i] - old[i])); }
  assert.ok(drew > 10000, `${drew} ring pixels`);
  assert.ok(Math.abs(tot / tot0 - 1) < 0.01 && worst <= 8, // (the worst pixel: where the camera sees the sun's own glint, a few degrees off zero phase)
     `the ring's light: ${(tot / tot0).toFixed(4)} of the old, worst pixel ${worst}`);
});

// ── 6. the card ──
test('the card\'s shaders carry scatter.js\'s numbers and steps', () => {
  const consts = (src) => Object.fromEntries([...src.matchAll(/\b([A-Z][A-Z_]+) = (-?[0-9][0-9.e-]*)\b/g)].map((m) => [m[1], +m[2]]));
  const rc = consts(RING_FS), gc = consts(GIANT_FS);
  for (const k of ['TAU_MAX_K', 'MU_MIN', 'OPP_K', 'OPP_W', 'TRANS_K', 'TRANS_FLOOR', 'DUST_DIM', 'GLOW_K', 'DUST_GEN', 'SHADOW_K']) assert.equal(rc[k], RING[k], `the rings' ${k}`);
  assert.equal(rc.G_RING_DUST, G.RING_DUST);
  assert.equal(gc.G_GIANT_HAZE, G.GIANT_HAZE);
  assert.equal(gc.GIANT_HAZE_K, HAZE.GIANT_K);
  assert.equal(gc.GIANT_LIMB_K, HAZE.GIANT_LIMB_K);
  // the steps, in the shader's words
  for (const text of ['pow(a / (a - 2.0 * g * c), 1.5)', 'a = 1.0 + g * g', '-log(1.0 - min(max(k, 0.0), TAU_MAX_K))', 'DUST_GEN * pow(1.0 - clamp01(k), 1.5)', 'ringTau(kE) * (1.0 - df)', 'exp(-tau / max(abs(aL), MU_MIN))',
    'lt.w * (1.0 + OPP_K * (1.0 - df) * exp(-q * q))', 'acos(clamp(-cT, -1.0, 1.0)) / OPP_W', '(1.0 - df) * (TRANS_FLOOR + TRANS_K * tau * thru) + df * DUST_DIM * lt.w', 'df * kE * GLOW_K * max(0.0, hgRel(G_RING_DUST, cT) - 1.0) * thru',
    'ax.w * aL >= 0.0', 'rc * gl', 'SHADOW_K * (1.0 - exp(-ringTau(k) * (1.0 - df) / max(mu, MU_MIN)))', 'abs(nl - 1.0) < 0.003', 'dot(n, Ld) <= 0.0', 'pp / max(0.1, mu)', 'vec4(own, 0.0)']) assert.ok(RING_FS.includes(text), `ring shader: ${text}`);
  for (const text of ['pow(ga / (ga - 2.0 * G_GIANT_HAZE * cT), 1.5)', 'GIANT_HAZE_K * max(0.0,', 'GIANT_LIMB_K * max(0.0,', 'uG[H_RIM].xyz *']) assert.ok(GIANT_FS.includes(text), `giant shader: ${text}`);
  // and the processor's in render.js says the same (the constants come from the one file; these are the steps)
  const REN = readFileSync(new URL('../src/flight/render.js', import.meta.url), 'utf8'), SC = readFileSync(new URL('../src/render/scatter.js', import.meta.url), 'utf8');
  for (const text of ['ringLight(kE, df, lit, Math.abs(aL), same, cT, RL)' /* (df and same worked out first, for the shadow's floor too) */, 'rc[0] * gl', 'ringShadowSoft(ring, nx, ny, nz, d0 * iva, d1 * iva, d2 * iva, Ld, ringA, r, u, t / (FOCAL * rad), sunTan)' /* (the soft shadow, ringlight.js; was ringShadowOn(ring, nx, ny, nz, Ld, ringA, t / (FOCAL * rad))) */, 'Math.abs(nl - 1) < 0.003', 'hgRel(GSCAT.GIANT_HAZE, cT) - 1', 'fwdBoost(GSCAT.GIANT_HAZE, HAZE.GIANT_K']) assert.ok(REN.includes(text), `render.js: ${text}`);
  for (const text of ['RING.OPP_K * (1 - df) * Math.exp(-((alpha / RING.OPP_W) ** 2))', 'df * RING.DUST_DIM * base', 'RING.TRANS_FLOOR + RING.TRANS_K * tau * thru', 'df * k * RING.GLOW_K * Math.max(0, hgRel(G.RING_DUST, cosT) - 1) * thru', 'ringTau(k) * (1 - df)']) assert.ok(SC.includes(text), `scatter.js: ${text}`);
  // the block's slots: the sun's signed height in the kind vec4, the dust in the tint texel
  assert.ok(readFileSync(new URL('../src/flight/gpu-rings.js', import.meta.url), 'utf8').includes('put(HEAD.KIND, G.ringlets || 0, G.bands ? 1 : 0, dot(S.Ld, S.ringA))'));
  // the parity cases for it
  const PAGE = readFileSync(new URL('../dev/gpu-parity.html', import.meta.url), 'utf8'), TOOL = readFileSync(new URL('../tools/gpu-parity.mjs', import.meta.url), 'utf8');
  for (const name of ['saturnBehind', 'jupiterBehind', 'giantBacklit']) assert.ok(PAGE.includes(`name: '${name}'`), name);
  assert.ok(TOOL.includes("jupiterBehind: 'jupiter-ring-backlit'") && TOOL.includes("saturnBehind: 'saturn-forward-scatter'"));
});

// ── 7. the rings' shadow on the ball ──
test('the rings shade their world in bands of their opacity: dark under B, lighter under C, clear under the Cassini Division, none on the night side or past the rings', () => {
  const G0 = ringGeom(scene.byId.saturn.b, scene.texSeed), A = [0, 0, 1], e = 25 * D2R, Ld = [Math.cos(e), 0, Math.sin(e)];
  // the sun 25 degrees over the sheet, on the +x side: a ball point on the meridian in the xz plane at latitude lat (south of the plane: z < 0), its ray to the sun crossing the sheet
  const cross = (lat) => { const n = [Math.cos(lat), 0, Math.sin(lat)], s = -n[2] / Ld[2]; return { n, rr: Math.hypot(n[0] + Ld[0] * s, n[1], n[2] + Ld[2] * s) }; };
  const shadowAt = (lat) => ringShadowOn(G0, ...cross(lat).n, Ld, A, 1e-4);
  let bMax = 0, cMax = 0, casMin = 1, lit = 0, n = 0;
  const B = G0.bands.find((b) => b.name === 'B ring'), C = G0.bands.find((b) => b.name === 'C ring'), Cas = G0.bands.find((b) => b.name === 'Cassini Division');
  for (let lat = -1.4; lat < 0; lat += 0.0005) {
    const { rr } = cross(lat), sh = shadowAt(lat);
    if (rr > B.inner + 0.02 && rr < B.outer - 0.02) bMax = Math.max(bMax, sh);
    if (rr > C.inner + 0.02 && rr < C.outer - 0.02) cMax = Math.max(cMax, sh);
    if (rr > Cas.inner + 0.01 && rr < Cas.outer - 0.01) casMin = Math.min(casMin, sh);
    if (rr > G0.outer + 0.05 || rr < G0.inner - 0.05) { lit += sh; n++; }
  }
  assert.ok(bMax > 0.7 && bMax <= RING.SHADOW_K + 1e-9, `under B: ${bMax}`);
  assert.ok(cMax > 0.05 && cMax < bMax - 0.1, `under C: ${cMax}`);
  assert.ok(casMin < cMax + 0.05, `the Cassini Division: ${casMin}`);
  assert.equal(lit, 0, `${n} points whose ray misses the rings`);
  // north of the sheet the sun's ray goes up and away from it; and the night side is the planet's own shadow
  for (const lat of [0.1, 0.5, 1.0]) assert.equal(shadowAt(lat), 0, `north ${lat}`);
  assert.equal(ringShadowOn(G0, -0.9, 0, -0.43, Ld, A, 1e-4), 0, 'the night side');
  // the sun edge-on: no sheet to cross
  assert.equal(ringShadowOn(G0, 0.8, 0, -0.6, [1, 0, 0], A, 1e-4), 0);
  // a dusty band lets the light by; a generated ring's thin parts too
  assert.ok(ringShadowK(0.9, 0.92, 0.4) < 0.5 * ringShadowK(0.9, 0, 0.4));
  assert.ok(ringShadowK(1, 0, 0.4) > ringShadowK(0.35, 0.1, 0.4) && ringShadowK(0, 0, 0.4) === 0);
  // in a picture: the ball is darker under the rings' shadow and never lighter; the processor's rings-only pass over a ball drawn already (the card's, or its ring pass absent) does the same
  const cam = ringCam('saturn', 2.6, 100, 38), o = { scene, sky, cam, t: 12.5, orbits: false };
  const frame = (k) => withConst(RING, { SHADOW_K: k }, () => bytesOf(draw(cam)));
  const lit0 = frame(0), shaded = frame(RING.SHADOW_K);
  let darker = 0, lighter = 0;
  for (let i = 0; i < lit0.length; i++) { if (shaded[i] < lit0[i]) darker++; else if (shaded[i] > lit0[i]) lighter++; }
  assert.ok(darker > 500 && lighter === 0, `${darker} darker, ${lighter} lighter`);
  const split = new SpaceRenderer();
  split.use(1);
  const S = split.sphereSetup(scene.byId.saturn, o, false, null);
  split.R.beginBasis([0, 0, 0], cam.f, cam.r, cam.u);
  split.sphereFill({ ...S, ring: null, ringsOnly: false, halo: false }, o);
  split.sphereFill({ ...S, ringsOnly: true, halo: false }, o);
  const whole = new SpaceRenderer();
  whole.use(1);
  whole.R.beginBasis([0, 0, 0], cam.f, cam.r, cam.u);
  whole.sphereFill({ ...S, halo: false }, o);
  let off = 0, big = 0;
  for (let i = 0; i < whole.R.bytes.length; i++) { const d = Math.abs(whole.R.bytes[i] - split.R.bytes[i]); if (d > 1) off++; if (d > 12) big++; }
  assert.ok(big === 0 && off < whole.R.bytes.length * 0.002, `ball drawn first then the rings alone: ${off} bytes off by more than 1, ${big} by more than 12`);
});

// ── 8. elsewhere ──
test('a ring site\'s dust glows toward the star and is as it was looking away; thicker rocks, more glow', () => {
  const ring = ringOf(scene, scene.byId.saturn), rr = scene.byId.saturn.R * 1.7, local = [Math.cos(1.1) * rr, Math.sin(1.1) * rr, 0.4], eye = rockAt(ring, local);
  const site = { ring, intensity: 'Hazardous', local: [local[0], local[1], 0] };
  const mk = (sites) => { const rocks = rocksNear(ring, eye, 5.5, sites); for (const k of rocks) { k.p = rockAt(ring, k.l); k.tint = ring.tint; } return rocks; };
  const rocks = mk([site]), quiet = mk([]);
  assert.ok(rocks.length > quiet.length * 2 && quiet.length > 50);
  const toStar = v3.norm(v3.sub(scene.star.c, eye)), up = ring.axis, view = (d) => ({ p: eye, ...ortho(v3.norm(v3.add(d, v3.mul(up, 0.12))), up) });
  const mean = (r) => sum(Array.from(r.R.bytes).filter((_, i) => i % 4 < 3)) / (r.R.bytes.length * 0.75);
  const at = (cam, rks, k) => withConst(HAZE, { BELT_K: k }, () => mean(draw(cam, { rocks: rks })));
  const sun = view(toStar), away = view(v3.mul(toStar, -1));
  assert.ok(at(sun, rocks, HAZE.BELT_K) > at(sun, rocks, 0) + 4, 'toward the star: a glow');
  assert.equal(at(away, rocks, HAZE.BELT_K), at(away, rocks, 0), 'away from it: as it was');
  const gain = (rks) => at(sun, rks, HAZE.BELT_K) - at(sun, rks, 0);
  assert.ok(gain(rocks) > gain(quiet), `the hazardous site's dust glows more (${gain(rocks).toFixed(2)} against ${gain(quiet).toFixed(2)})`);
});
test('a giant\'s thin haze brightens toward the star behind it, only there; a planet\'s air is untouched', () => {
  const diff = (cam, over, id = 'jupiter') => {
    const a = withConst(HAZE, over, () => bytesOf(draw(cam))), b = bytesOf(draw(cam));
    let more = 0, less = 0, max = 0;
    for (let i = 0; i < a.length; i++) { if (b[i] > a[i]) more++; else if (b[i] < a[i]) less++; max = Math.max(max, Math.abs(b[i] - a[i])); }
    return { more, less, max };
  };
  const off = { GIANT_K: 0, GIANT_LIMB_K: 0 };
  const behind = diff(ringCam('jupiter', 2.2, 172, 0), off), front = diff(ringCam('jupiter', 2.2, 30, 0), off);
  assert.ok(behind.more > 500 && behind.less === 0 && behind.max > 3, `behind: ${JSON.stringify(behind)}`);
  assert.deepEqual(front, { more: 0, less: 0, max: 0 }, 'the star in front: as it was');
  // a planet with an air (Earth, the star behind it): unchanged, whatever the giant's constants
  const earth = ringCam('earth', 2.5, 170, 0);
  assert.deepEqual(diff(earth, off), { more: 0, less: 0, max: 0 }, 'Earth\'s air is not the giant\'s haze');
});
test('the nebula\'s haze lit from behind: the layers glow more near the stars behind them', () => {
  const i = MENU_SCENES.findIndex((s) => s.id === 'nebula'), st = stageOf(i, data.space), sk = st.skyOf(skyFor(st.seed, st.scene.sys, data.space));
  const render = () => {
    const r = new MenuRenderer(), cam = st.camAt ? st.camAt(7) : null;
    r.render(null, { scene: st.scene, sky: sk, cam: cam || st.base, t: 7, wt: 7, craft: null, models: [], lamps: [], spots: [], rocks: [], beams: [], cockpit: null, orbits: false, figures: false, frameToWorld: (d) => d, post: { fog: false, shafts: false, shadows: false, detail: true, dof: 0, gpu: false } }, 1);
    return Uint8Array.from(r.R.bytes);
  };
  const a = withConst(HAZE, { NEBULA_K: 0 }, render), b = render();
  let more = 0, less = 0;
  for (let k = 0; k < a.length; k++) { if (b[k] > a[k]) more++; else if (b[k] < a[k]) less++; }
  assert.ok(more > 5000, `${more} bytes brighter`);
  assert.ok(less < more * 0.02, `${less} darker (a layer's glow over a star's own light rounds either way)`);
});
