// The per-liquid record (src/flight/liquid.js, groundwork for Nyxar's methane): water is exactly what the sea had, and a methane lake is a methane lake: no swell, a flat mirror below the
// wind threshold, small slow waves above it, a shallow profile, its own colors in the card's block. And the whitecaps held at their 28 m/s value.
import test from 'node:test';
import assert from 'node:assert/strict';
import { solScene } from '../tools/render-hash.mjs';
import { seaState, whitecapCover, bedAt, WHITECAP_U, hsOf, makeTrains, windSea } from '../src/flight/sea.js';
import { LIQUIDS, liquidOf } from '../src/flight/liquid.js';
import { OH, OCEAN_FLOATS, putLiquid } from '../src/flight/gpu-ocean.js';
import { v3 } from '../src/flight/world3d.js';

const { scene } = solScene(), earth = scene.byId.earth;
const methaneWorld = () => ({ ...earth, id: 'methane-test', b: { ...earth.b, liquid: 'methane' }, g: 1.77 });
const at = (lat, lon) => { const [e1, e2, ax] = earth.basis; const c = Math.cos(lat); return v3.norm(v3.add(v3.add(v3.mul(e1, c * Math.cos(lon)), v3.mul(e2, c * Math.sin(lon))), v3.mul(ax, Math.sin(lat)))); };
const D = Math.PI / 180;

test('a world with no liquid named is water, and water\'s numbers are the sea\'s old ones', () => {
  const W = liquidOf(earth);
  assert.equal(W.id, 'water'); assert.equal(W.rho, 1025); assert.equal(W.n, 1.33); assert.deepEqual(W.Kd, [0.35, 0.07, 0.03]); assert.deepEqual(W.deep, [7, 30, 84]); assert.deepEqual(W.crest, [14, 125, 105]);
  assert.equal(liquidOf(methaneWorld()).id, 'methane');
});

test('a methane lake: no swell from distant weather; a flat mirror below the wind threshold', () => {
  const m = methaneWorld(), st = seaState(m, at(20 * D, -140 * D));
  assert.equal(st.swell.Hs, 0, 'no ocean swell for a lake');
  assert.ok(st.U <= LIQUIDS.methane.windMax + 1e-9, `the wind held: ${st.U}`);
  const w = seaState(earth, at(20 * D, -140 * D));
  assert.ok(w.swell.Hs > 0.5, 'water\'s swell is there');
  // above the threshold: small waves, 0.2 to 0.4 m on Nyxar's gravity at its winds (the plan's)
  const hs = windSea(1.7, 3000, 1.77).Hs;
  assert.ok(hs > 0.1 && hs < 0.45, `${hs}`);
  // below it: nothing raised
  const calm = seaState({ ...m, b: { ...m.b, liquid: 'methane' } }, at(0, -140 * D));
  if (calm.U < LIQUIDS.methane.windMin) { assert.equal(calm.wind.Hs, 0); assert.equal(calm.whitecap, 0); assert.equal(calm.sig2, LIQUIDS.methane.sigMin); }
  assert.equal(hsOf(makeTrains({ ...st, wind: { Hs: 0, Tp: 1 } }, 1.77, 1, ['swell'])), 0);
});

test('a lake\'s beach profile stops at its liquid\'s deepest', () => {
  const m = methaneWorld(), n = at(0, -140 * D);
  assert.ok(-bedAt(earth, n) > 1000, 'the ocean is deep');
  assert.ok(-bedAt(m, n) <= LIQUIDS.methane.maxDepth);
});

test('the card\'s block carries the liquid\'s colors and index; water\'s are the shader\'s old constants', () => {
  const out = new Float64Array(OCEAN_FLOATS), put = (j, ...v) => v.forEach((x, k) => { out[j * 4 + k] = x; });
  putLiquid(put, earth);
  assert.deepEqual([...out.subarray(OH.LIQA * 4, OH.LIQA * 4 + 4)], [7, 30, 84, 1.33]);
  assert.deepEqual([...out.subarray(OH.LIQB * 4, OH.LIQB * 4 + 4)], [0.35, 0.07, 0.03, 0.0201]);
  assert.deepEqual([...out.subarray(OH.LIQC * 4, OH.LIQC * 4 + 4)], [14, 125, 105, 0.55]);
});

test('whitecaps are held at their 28 m/s cover; Blackwater\'s unchanged', () => {
  assert.equal(whitecapCover(28), 3.84e-6 * 28 ** 3.41);
  assert.ok(Math.abs(whitecapCover(28) - 0.33) < 0.02, `${whitecapCover(28)}`);
  for (const U of [30, 40, 50, 80]) assert.equal(whitecapCover(U), whitecapCover(WHITECAP_U));
  assert.equal(whitecapCover(10), 3.84e-6 * 10 ** 3.41);
});
