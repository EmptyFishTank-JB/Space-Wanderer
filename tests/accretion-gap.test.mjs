// The accretion disk's 'gap' style (src/flight/accretion.js) and menu scene 17: scene 16's haze and warmth with the gas's
// inner edge out past the innermost stable orbit, so a dark gap lies between the shadow's rim and the first lensed light.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { makeView, traceRay, holeGas, gasParams, photonRing, reachB, B_CRIT, RS_ISCO } from '../src/flight/accretion.js';
import { MENU_SCENES, stageOf } from '../src/flight/menustages.js';

const viewAt = (el, style, activity = 0.95, t = 5) => {
  const e = (el * Math.PI) / 180, c = [Math.cos(e), 0, Math.sin(e)];
  return makeView({ activity, n: [0, 0, 1], spin: 1, seed: 5, style }, c, [0, 1, 0], [-Math.sin(e), 0, Math.cos(e)], t);
};
const lum = (V, b, ux, uy) => { const o = [0, 0, 0, 1]; traceRay(V, b, ux, uy, o); return o[0] + o[1] + o[2]; };

test('gap keeps soft\'s ring, exposure and heat; only the inner edge, thickness and strength differ', () => {
  const g = gasParams(0.95, 'gap'), f = gasParams(0.95, 'soft');
  assert.equal(f.rIn, RS_ISCO);
  assert.ok(g.rIn > 5 && g.rIn <= 12, `inner edge ${g.rIn} rs`);
  for (const k of ['ring', 'ringW', 'expo', 'kappa', 'T0']) assert.equal(g[k], f[k], k);
  assert.equal(photonRing(g, B_CRIT * 1.03, 0, 0), photonRing(f, B_CRIT * 1.03, 0, 0), 'the ring at its true place');
  assert.ok(reachB(0.95, 'gap') > reachB(0.95, 'soft'), 'the grid reaches the wider disk');
});

test('gap: dark between the shadow\'s rim and the first lensed light, which is well out; soft\'s hugs the rim', () => {
  // the first light going up from the shadow's edge, in shadow radii (a view 9 degrees off edge-on, as the menu's)
  const first = (style) => { const V = viewAt(9, style); for (let k = 1.1; k < 4; k += 0.02) if (lum(V, B_CRIT * k, 0, 1) > 0.1) return k; return Infinity; };
  assert.ok(first('soft') < 1.5, `soft: ${first('soft')}`);
  assert.ok(first('gap') > 2.0 && first('gap') < 3, `gap: ${first('gap')}`);
  assert.equal(lum(viewAt(9, 'gap'), 1, 0, 1), 0, 'the shadow is black');
});

test.skip('menu scene 17 is the gap style, scene 16\'s shot', () => { // (skipped: scene 17 is now the observed Sgr A*, tests/blackhole-looks.test.mjs; the gap style stays, tested above)
  const ids = MENU_SCENES.map((s) => s.id);
  assert.equal(ids.length, 17); assert.equal(ids[16], 'sgratruegap'); assert.equal(MENU_SCENES[16].name, 'Sagittarius A* (true disk, v3)');
  const b = stageOf(15, data.space), c = stageOf(16, data.space);
  assert.equal(holeGas(c.scene.star, c.scene).style, 'gap'); assert.deepEqual(c.camAt(0), b.camAt(0));
});
