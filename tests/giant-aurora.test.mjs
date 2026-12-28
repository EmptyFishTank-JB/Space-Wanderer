// A gas giant's polar auroras (src/flight/aurora.js), drawn by the card only: the giant's face (gpu-giant-glsl.js: the night
// side and over the limb) and the air's over pass (gpu-air-glsl.js: the sky from inside the upper air). What they're made of
// and that both shaders and the processor's function agree on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, advance } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { auroraOf, auroraField, auroraVec4s, auroraClock, AURORA_GLSL } from '../src/flight/aurora.js';
import { GIANT_FS } from '../src/flight/gpu-giant-glsl.js';
import { OVER_FS } from '../src/flight/gpu-air-glsl.js';
import { HEAD, VORT_AT } from '../src/flight/gpu-giant.js';
import { UI } from '../src/flight/gpu-air.js';
import { packMapBlock } from '../src/flight/gpu-cloudmap.js';

const s0 = fresh('aurora-a'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const mav = systemScene(seed, at.systemId, data.space, 0).byId[at.bodyId];
const gs = systemScene(MW1_SEED, 'mw1:0.0.0.14', data.space, 0); advance(gs, 0);
const gen = gs.byId.p9;
const D = Math.PI / 180;
/** The direction at magnetic colatitude th (rad) and magnetic longitude ph round a pole m. */
function atMag(m, th, ph) {
  const ref = Math.abs(m[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let e1 = [m[1] * ref[2] - m[2] * ref[1], m[2] * ref[0] - m[0] * ref[2], m[0] * ref[1] - m[1] * ref[0]];
  const l = Math.hypot(...e1); e1 = e1.map((x) => x / l);
  const e2 = [m[1] * e1[2] - m[2] * e1[1], m[2] * e1[0] - m[0] * e1[2], m[0] * e1[1] - m[1] * e1[0]];
  return [0, 1, 2].map((i) => m[i] * Math.cos(th) + Math.sin(th) * (e1[i] * Math.cos(ph) + e2[i] * Math.sin(ph)));
}

test('every giant has them, the same every time; a rocky world none; Mavis 1102\'s and the real ones\' magnetic tilt as theirs', () => {
  const A = auroraOf(mav), B = auroraOf(gen);
  assert.ok(A && B);
  assert.deepEqual(auroraOf(mav), A);
  assert.equal(auroraOf({ id: 'x', type: 'rocky', b: { type: 'rocky' } }), null);
  assert.ok(Math.abs(Math.acos(A.pole[2]) / D - 7.5) < 1e-6, 'Mavis 1102\'s pole 7.5 degrees off its axis');
  assert.ok(Math.abs(Math.hypot(...B.pole) - 1) < 1e-9);
  // a hydrogen air's colors: the foot pink-red, the top violet, never green
  for (const X of [A, B]) { assert.ok(X.color[1] < X.color[0] && X.color[1] < X.color[2]); assert.ok(X.top[2] > X.top[1]); }
});
test('the curtains hang on an oval round each magnetic pole: bright on it, a faint glow over the cap, nothing at low latitudes', () => {
  for (const b of [mav, gen]) {
    const A = auroraOf(b);
    let onOval = 0, far = 0, capMax = 0;
    for (let k = 0; k < 90; k++) {
      const ph = (k / 90) * Math.PI * 2;
      for (const s of [1, -1]) {
        const m = A.pole.map((x) => x * s);
        // (the oval wanders a few of its widths either way: the brightest along each magnetic meridian)
        let best = 0;
        for (let th = A.colat - 6 * A.width; th <= A.colat + 6 * A.width; th += A.width / 4) best = Math.max(best, auroraField(A, atMag(m, th, ph), 100));
        onOval += best / 180;
        far = Math.max(far, auroraField(A, atMag(m, A.colat + 30 * D, ph), 100));
        capMax = Math.max(capMax, auroraField(A, atMag(m, 0.02, ph), 100));
      }
    }
    assert.ok(onOval > 0.12 * A.strength, `${b.id}: ${onOval} on the oval`);
    assert.equal(far, 0, 'none at low latitudes');
    assert.ok(capMax > 0 && capMax < 0.05, `the cap faint: ${capMax}`);
  }
});
test('they move: the curtains drift and flicker with time; the clock is folded for float32', () => {
  const A = auroraOf(gen), m = A.pole;
  let diff = 0;
  for (let k = 0; k < 60; k++) { const d = atMag(m, A.colat, k * 0.1); diff += Math.abs(auroraField(A, d, 100, 1) - auroraField(A, d, 160, 1)); }
  assert.ok(diff > 0.1, `${diff}`);
  assert.ok(auroraClock(1e9) >= 0 && auroraClock(1e9) < 20000 && auroraClock(-5) > 0);
});
test('card only, and handed over: the face\'s block (not the cloud map\'s), the air\'s frame block, the same function in both shaders', () => {
  assert.ok(HEAD.N <= VORT_AT);
  for (const k of ['AUR0', 'AUR1', 'AUR2', 'AUR3']) { assert.ok(HEAD[k] < VORT_AT); assert.ok(UI[k] < UI.N); }
  assert.ok(GIANT_FS.includes(AURORA_GLSL.trim()) && OVER_FS.includes(AURORA_GLSL.trim()), 'the one GLSL function in both');
  assert.ok(/auroraAt\(bv, uG\[H_AUR0\], uG\[H_AUR1\], 0\.0\)/.test(GIANT_FS) && /auroraAt\(pn, U_AUR0, U_AUR1, 1\.0\)/.test(OVER_FS));
  // the JS function and the GLSL carry the same numbers
  for (const n of ['* 5.0 + t * 0.004', '* 13.0 - t * 0.011', '* 90.0 + t * 0.03', 'x * 4.2', '* 23.0 - t * 0.02', '* 7.0 - t * 0.006', '* 40.0 + t * 0.05', '* 400.0 + t * 0.3', '* 2400.0 + t * 0.8', '0.015 *']) assert.ok(AURORA_GLSL.includes(n), n);
  const v = auroraVec4s(auroraOf(mav), 12.5);
  assert.equal(v.length, 4); assert.equal(v[0][3], auroraOf(mav).strength); assert.equal(v[1][2], 12.5);
  assert.equal(auroraVec4s(null, 1)[0][3], 0, 'none: strength 0, the shaders skip it');
  // the cloud map (the deck's colors for the air) has no world, so no aurora in it
  const flow = { GF: { vort: [], chains: [], look: { streakK: 1, billK: 1, exposure: 1, zonalK: 1, rim: [0, 0, 0], stormPaint: 'field' }, edge: [0, 0, 0], trough: [0, 0, 0], kh: 1, k: 1, seed: 1, chi0: 0, iSpan: 1, sPol0: 0.9, sPol1: 0.95 }, FR: { ph: [{ a: 0, w: 1, ox: 0, oy: 0, oz: 0 }, { a: 0, w: 0, ox: 0, oy: 0, oz: 0 }], vs: [], kh: [], relX: 1, nrm: 1, mer: 0, polN: 0, polS: 0, khT: 0, mt: 5 }, tex: null };
  const blk = packMapBlock(flow, 70000);
  assert.equal(blk[HEAD.AUR0 * 4 + 3], 0);
});
