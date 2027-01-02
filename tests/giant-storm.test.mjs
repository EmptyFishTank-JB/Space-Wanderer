// The giants' storms as real storms (src/flight/giant-storm.js, docs/giant-storms/README.md; the owner, 2026-12-31: Mavis 1102's great storm "shows as a spiral...
// like a swirl that was just overlaid on the planet surface"): ovals the bands flow round, each with its kind's colors, a turbulent wake and convective puffs, on the card
// (gpu-giant-glsl.js) and on the system map's face (giant-mapface.js, the float64 twin through giantflow.js unlitAt). The processor's picture keeps what it drew.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt, iceGiantAt } from '../src/space/authored.js';
import { systemScene } from '../src/flight/world3d.js';
import { weatherOf, greatOf } from '../src/flight/atmosphere.js';
import { giantStorms } from '../src/flight/storm-finder.js';
import { giantField, flowFrame, unlitAt } from '../src/flight/giantflow.js';
import { bodyTexture } from '../src/render/celestial.js';
import { KIND, stormKind, stormVecs, stormVec4, stormAxes, stormDeflJs, stormShapeJs, stormTurbJs, stormCard, STORM_GLSL } from '../src/flight/giant-storm.js';
import { GIANT_FS } from '../src/flight/gpu-giant-glsl.js';
import { MAP_FS } from '../src/flight/gpu-cloudmap-glsl.js';
import { STORM_AT, MAX_V, GIANT_VEC4 } from '../src/flight/gpu-giant.js';

const sp = data.space, MAVIS = mavisAt(MW1_SEED, sp), ICE = iceGiantAt(MW1_SEED, sp), GEN = { systemId: 'mw1:0.0.0.14', bodyId: 'p9' }, MT = 958022642;
function giant(at) {
  const sc = systemScene(MW1_SEED, at.systemId, sp, MT), b = sc.byId[at.bodyId], tex = bodyTexture(b.b, sc.texSeed), GF = giantField(b, tex, sc.texSeed);
  const FR = flowFrame(GF, MT + (sc.wlead || 0), MT, 1e5);
  return { sc, b, GF, FR, W: weatherOf(b) };
}
const lum = (q) => 0.3 * q[0] + 0.5 * q[1] + 0.2 * q[2];
/** The unlit color at (lat, lon), pixels kmPx km across; card: the card's storms (stormCard) or the processor's (null). */
function colorAt(G, lat, lon, kmPx, card) {
  const cl = Math.cos(lat), q = [0, 0, 0, 0];
  unlitAt(G.GF, G.FR, cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat), kmPx, kmPx * 2 * G.GF.cr[Math.round((lat / Math.PI + 0.5) * (G.GF.cr.length - 1))], q, card);
  return q;
}
/** A vortex's place now (its index in the field, the frame's center): { q, v, lat, lon }. */
const vortexOf = (G, pick) => { const q = G.GF.vort.findIndex(pick); return { q, v: G.GF.vort[q], lat: G.GF.vort[q].lat, lon: G.FR.vs[q].lonC }; };
/** A point (E, N) of a vortex's widths from its middle (E along the ground). */
const off = (V, E, N) => { const lat = V.lat + N * V.v.w; return [lat, V.lon + (E * V.v.w) / Math.cos(lat)]; };

test('each storm its kind: Mavis 1102\'s and a generated giant\'s great storm a red oval, the ice giant\'s storm a dark spot, a gas giant\'s own storm a white oval or a cyclone by its turn', () => {
  const M = giant(MAVIS), I = giant(ICE), G = giant(GEN);
  assert.equal(stormKind(M.GF.vort.find((v) => v.great), false), KIND.RED);
  assert.equal(stormKind(G.GF.vort.find((v) => v.great), false), KIND.RED);
  assert.equal(stormKind(I.GF.vort.find((v) => v.main), true), KIND.DARK);
  assert.equal(I.GF.ice, true); assert.equal(M.GF.ice, false);
  // (the anticyclonic way: clockwise seen from above in the north, windMS < 0 there)
  const mk = (lat, V) => ({ lat, sgn: V < 0 ? -1 : 1, main: true, lon0: 1 });
  assert.equal(stormKind(mk(0.3, -100), false), KIND.WHITE); assert.equal(stormKind(mk(-0.3, 100), false), KIND.WHITE);
  assert.equal(stormKind(mk(0.3, 100), false), KIND.CYCLONE); assert.equal(stormKind(mk(-0.3, -100), false), KIND.CYCLONE);
  for (const X of [M, I, G]) {
    for (const s of stormVecs(X.GF)) {
      assert.ok(Number.isInteger(s[0]) && s[0] >= 0 && s[0] <= 3, `kind ${s[0]}`);
      const fk = (X.GF.W && X.GF.W.flowK) ?? 1; // (an ice giant's flow slower: its weather's flowK)
      assert.ok(Math.abs(s[1]) >= 0.005 * fk - 1e-12 && Math.abs(s[1]) <= 0.12 * fk + 1e-12, `the wake's speed ${s[1]} km/s`);
      assert.ok(s[2] === 1 || s[2] === -1, 'its side'); assert.ok(s[3] >= 0 && s[3] < 1);
    }
    assert.deepEqual(stormVecs(X.GF), X.GF.vort.map((v) => stormVec4(X.GF, v)), 'deterministic, from the field alone');
  }
  // (the block: one vec4 a vortex after the flashes, within what every card's uniform block holds)
  assert.equal(GIANT_VEC4, STORM_AT + MAX_V); assert.ok(GIANT_VEC4 * 16 <= 16384);
});

test('the bands flow round a storm: outside its oval a point reads the far-field streamline Y (1 - 1/rho^2), at its edge the storm\'s own latitude, nothing past six of its radii', () => {
  const v = { w: 0.1, great: null, lat: 0.4 }, [ax, ay] = stormAxes(KIND.WHITE, false);
  // (at its north and south edges and inside: the storm's own latitude)
  for (const N of [ay, -ay, 0.3 * ay]) assert.ok(Math.abs(N * v.w + stormDeflJs(v, KIND.WHITE, 0, N)) < 1e-12, `N ${N}`);
  // (north of it: the streamlines crowd past its flank (the far-field offset grows faster than the distance there) and never cross: monotonic)
  let last = -Infinity;
  for (let N = ay; N < 6 * ay; N += 0.01) { const far = N * v.w + stormDeflJs(v, KIND.WHITE, 0, N); assert.ok(far >= last - 1e-12, `crossed at ${N}`); last = far; }
  const near = (1.2 * ay * v.w + stormDeflJs(v, KIND.WHITE, 0, 1.2 * ay)) / (1.2 * ay * v.w);
  assert.ok(near > 0.25 && near < 0.4, `just past its flank the bands squeezed: ${near.toFixed(2)} of the way`);
  // (east and west along its latitude: on its axis, no offset; gone by six of its radii)
  assert.equal(stormDeflJs(v, KIND.WHITE, 3 * ax, 0), -0);
  assert.equal(stormDeflJs(v, KIND.WHITE, 0, 6.01 * ay), 0); assert.equal(stormDeflJs(v, KIND.WHITE, 7 * ax, 0.5), 0);
  // (in the map's face: the label just north of Mavis 1102's great storm is the storm's band's, not the latitude's own)
  const M = giant(MAVIS), V = vortexOf(M, (x) => x.great);
  assert.ok(Math.abs(stormDeflJs(V.v, KIND.RED, 0, 1.05) + (1.05 * V.v.w) / 1.05 ** 2) < 1e-9);
});

test('no spiral: round Mavis 1102\'s great storm\'s middle the card\'s color hardly changes with the angle (the processor\'s arms wind in), and its core is redder than its band', () => {
  const M = giant(MAVIS), V = vortexOf(M, (x) => x.great), [ax, ay] = stormAxes(KIND.RED, true), kmPx = V.v.w * M.GF.R * 0.02;
  const spread = (card, rho) => {
    const L = [];
    for (let k = 0; k < 48; k++) { const a = (k / 48) * Math.PI * 2, [lat, lon] = off(V, rho * ax * Math.cos(a), rho * ay * Math.sin(a)); L.push(lum(colorAt(M, lat, lon, kmPx, card))); }
    const m = L.reduce((s, x) => s + x, 0) / L.length;
    return Math.sqrt(L.reduce((s, x) => s + (x - m) ** 2, 0) / L.length);
  };
  // (the processor's ring at the same place, in its own radius: its spiral bands cross it)
  const proc = spread(null, 0.6), card = spread(stormCard, 0.45);
  assert.ok(card < proc * 0.5, `the card's ring ${card.toFixed(1)} against the processor's spiral ${proc.toFixed(1)}`);
  const core = colorAt(M, V.lat, V.lon, kmPx, stormCard), [la, lo] = off(V, 0, 2.2), band = colorAt(M, la, lo, kmPx, stormCard);
  assert.ok(core[0] / (core[1] + 1) > band[0] / (band[1] + 1), `red: core ${core.map(Math.round)} against ${band.map(Math.round)}`);
});

test('the ice giant\'s storm a dark spot with bright companions on its equatorward edge; a wake on its flank, downstream, where the shear is strongest', () => {
  const I = giant(ICE), V = vortexOf(I, (x) => x.main), [, ay] = stormAxes(KIND.DARK, false), kmPx = V.v.w * I.GF.R * 0.01;
  const core = lum(colorAt(I, V.lat, V.lon, kmPx, stormCard));
  let row = 0;
  for (let k = 0; k < 64; k++) row += lum(colorAt(I, V.lat, V.lon + (k / 64) * Math.PI * 2, kmPx, stormCard)) / 64;
  assert.ok(core < row * 0.8, `dark: ${core.toFixed(0)} against its row's ${row.toFixed(0)}`);
  // (the companions: the brightest of its equatorward edge brighter than the brightest of its poleward)
  const edge = (sgn) => { let mx = 0; for (let E = -1.2; E <= 1.2; E += 0.02) for (let n = 0.95; n <= 1.25; n += 0.05) { const [lat, lon] = off(V, E, sgn * n * ay); mx = Math.max(mx, lum(colorAt(I, lat, lon, kmPx, stormCard))); } return mx; };
  const eq = V.lat < 0 ? 1 : -1;
  assert.ok(edge(eq) > edge(-eq) + 5, `companions: ${edge(eq).toFixed(0)} equatorward against ${edge(-eq).toFixed(0)}`);
  // (the wake: the turbulence's weight downstream on its flank, none upstream)
  const sv = stormVecs(I.GF)[V.q], dir = sv[1] < 0 ? -1 : 1, at = (X, Y) => { const S = stormShapeJs(I.GF, V.v, sv, X * 1.25, Y * ay); return stormTurbJs(I.GF, I.FR, V.v, sv, X * 1.25, Y * ay, S, 1).tw; };
  assert.ok(at(3 * dir, sv[2] * 0.6) > 0.3 && at(-3 * dir, sv[2] * 0.6) < 0.01, 'the wake downstream');
});

test('LOD-safe: every octave of the storms\' noise goes as its cells fall under three pixels (the ripple fix: nothing to shimmer), and the card\'s shader has no spiral left', () => {
  const M = giant(MAVIS), V = vortexOf(M, (x) => x.great), sv = stormVecs(M.GF)[V.q];
  const S = stormShapeJs(M.GF, V.v, sv, 2.5 * sv[1] / Math.abs(sv[1]), sv[2] * 0.6), E = 2.5 * Math.sign(sv[1]), N = sv[2] * 0.6;
  const fine = stormTurbJs(M.GF, M.FR, V.v, sv, E, N, S, 10), coarse = stormTurbJs(M.GF, M.FR, V.v, sv, E, N, S, 1e5);
  assert.ok(fine.T !== 0, 'close in: turbulent');
  assert.equal(coarse.T, 0); assert.equal(coarse.pf, 0); assert.equal(coarse.it, 0);
  for (const s of ['clamp01(l / cut - 1.0)', 'clamp01(lp / cut - 1.0)', 'clamp01(La / cut - 1.0)']) assert.ok(STORM_GLSL.includes(s), s);
  assert.ok(GIANT_FS.includes(STORM_GLSL.trim()), 'the module\'s GLSL itself');
  assert.ok(!/log\(r \+ 0\.0[58]\)/.test(GIANT_FS) && !GIANT_FS.includes('greatFace('), 'no spiral arms on the card');
  assert.ok(GIANT_FS.includes('stormColor(rgb, c.near') && GIANT_FS.includes('chi += chiAt(lat + dLat) - chiAt(lat)'));
  // (the cloud map, which the air reads: compose with the streaks' footprint, as the face's pass has it; it didn't compile without)
  assert.ok(/compose\(c, bv, fw, abs\(gxs?\) \+ abs\(gys?\), texel, rgb, glow, ridge\)/.test(MAP_FS));
  assert.ok(MAP_FS.includes('c.pf * 10.0'), 'the puffs towering in the air\'s decks');
});

test('the storms sit where the weather has them (the lightning and the storm finder\'s rings): the oval\'s middle is the vortex\'s, and the map\'s face is the twin', () => {
  for (const at of [MAVIS, ICE]) {
    const G = giant(at);
    for (const s of giantStorms(G.b, MT).filter((x) => !x.life)) { // (the weather's storm and the great storm: the lifecycle's have no field vortex, storm-life.js; 2027-01-02)
      const V = vortexOf(G, (x) => (s.which === 'great' ? !!x.great : x.main));
      assert.ok(Math.abs(V.lat - s.lat) < 1e-9, `${s.id} latitude`);
      assert.ok(Math.abs(Math.atan2(Math.sin(V.lon - s.lon), Math.cos(V.lon - s.lon))) < 1e-6, `${s.id} longitude`);
      const S = stormShapeJs(G.GF, V.v, stormVecs(G.GF)[V.q], 0, 0);
      assert.equal(S.sr, 0); assert.equal(S.dome, 1);
    }
  }
  // (deterministic: the same color twice, and the processor's own colors untouched by the card's having run)
  const M = giant(MAVIS), V = vortexOf(M, (x) => x.great), [lat, lon] = off(V, 1.6, 0.3);
  const p0 = colorAt(M, lat, lon, 50, null), c0 = colorAt(M, lat, lon, 50, stormCard), c1 = colorAt(M, lat, lon, 50, stormCard), p1 = colorAt(M, lat, lon, 50, null);
  assert.deepEqual(c0, c1); assert.deepEqual(p0, p1); assert.notDeepEqual(c0, p0);
  assert.ok(greatOf(M.W), 'Mavis 1102 has its great storm');
});
