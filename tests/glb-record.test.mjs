// The .glb faces in the card's models pass (src/models/glb/record.js, view.js; src/flight/gpu-models*.js): the record's numbers are the pass's own,
// one record serves a material (F_GLB: the normal and the plane from the vertex), a chunk's placement as an instance projects every point where its
// parent's does, and the reference lens is celestial.js's.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as GM from '../src/flight/gpu-models.js';
import { MODELS_VS } from '../src/flight/gpu-models-glsl.js';
import { FOCAL_REF } from '../src/render/celestial.js';
import { PT, ROW, VERT, KIND, FLAG, PER_ROW, recordAt, writeGlbRecord, octEncode } from '../src/models/glb/record.js';
import { subInstance, sphereSeen, compose, invert, GLB_FOCAL_REF, glbOfModel, glbSetFor } from '../src/models/glb/view.js';

test('the record\'s numbers are the models pass\'s (gpu-models.js), and the shader reads F_GLB from the vertex', () => {
  assert.equal(PT, GM.PT); assert.equal(ROW, GM.ROW); assert.equal(VERT, GM.VERT);
  for (const k of Object.keys(KIND)) assert.equal(KIND[k], GM.KIND[k], k);
  for (const k of Object.keys(FLAG)) assert.equal(FLAG[k], GM.FLAG[k], k);
  assert.equal(recordAt(PER_ROW + 1), GM.recordAt(PER_ROW + 1));
  assert.match(MODELS_VS, /#define F_GLB 32768/);
  assert.match(MODELS_VS, /if \(has\(fl, F_GLB\)\) \{ n = octDecode\(aUV\); ln = n; cullP = n \* aInst; \}/);
  for (const v of [[1, 0, 0], [0, -1, 0], [0.3, -0.4, -0.866], [-0.6, 0.0, 0.8]]) { const l = Math.hypot(...v), u = v.map((x) => x / l); assert.deepEqual(octEncode(...u), GM.octEncode(u)); }
});

test('a .glb record says what bakePolys would say of a face of that color and kind (no texture, no tag), with F_GLB', () => {
  for (const [kind, two] of [['ext', false], ['lamp', false], ['glass', true]]) {
    const out = new Float32Array(PT * 4);
    writeGlbRecord(out, 0, [10, 200, 30], kind, two);
    const ref = GM.bakePolys([{ pts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], n: [0, 0, 1], c: [10, 200, 30], kind, ...(two ? { two: true, noCull: true } : {}) }], { atlas: null, stationTex: {} }).table;
    for (const i of [3, 7, 8, 9, 10, 11, 15, 28, 29, 30, 31, 33]) assert.equal(out[i], ref[i], `${kind} field ${i}`);
    assert.equal(out[27], ref[27] | FLAG.GLB, `${kind} flags`);
  }
});

test('a child instance (a chunk, a kit piece, a moving part) projects every point where its parent would put it', () => {
  const I = { q: [120, -40, 15], sc: 1, rows: [[0.6, 0.8, 0], [0, 0, 1], [0.8, -0.6, 0]], L: [0, 0, 1], U: [0, 0, 1] }, view = { W: 320, H: 180, FOCAL: 221.765 };
  const yaw = (a) => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
  for (const [R, s, t] of [[yaw(0.7), 1, [10, 20, -3]], [yaw(-2), 2.5, [-5, 0, 7]], [[-1, 0, 0, 0, 1, 0, 0, 0, 1], 1, [3, 3, 3]]]) {
    const C = subInstance(I, R, s, t);
    for (const p of [[0, 0, 0], [1, 2, 3], [-4, 0.5, 2]]) {
      const pw = [0, 1, 2].map((k) => t[k] + s * (R[k * 3] * p[0] + R[k * 3 + 1] * p[1] + R[k * 3 + 2] * p[2]));
      const a = GM.clipOf(C, p, view).clip, b = GM.clipOf(I, pw, view).clip;
      for (let k = 0; k < 4; k++) assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${a} ${b}`);
    }
    // the light's direction taken in too: the face's light the same
    const n = [0, 0, 1], nw = [R[2] * s, R[5] * s, R[8] * s].map((x) => x / s);
    assert.ok(Math.abs(C.L[0] * n[0] + C.L[1] * n[1] + C.L[2] * n[2] - (I.L[0] * nw[0] + I.L[1] * nw[1] + I.L[2] * nw[2])) < 1e-12);
  }
  // compose and invert: x . x^-1 is the identity
  const x = { R: yaw(0.3), s: 2, t: [1, 2, 3] }, y = compose(x, invert(x));
  assert.ok(Math.abs(y.s - 1) < 1e-12 && y.t.every((v) => Math.abs(v) < 1e-12) && Math.abs(y.R[0] - 1) < 1e-12);
});

test('culling: behind the eye, off the picture, under a third of a pixel, outside a doorway\'s box', () => {
  const I = { q: [0, 0, 0], sc: 1, rows: [[0, 1, 0], [0, 0, 1], [1, 0, 0]] }, view = { W: 320, H: 180, FOCAL: 221.765 };
  assert.equal(sphereSeen(I, [100, 0, 0], 5, view), true);
  assert.equal(sphereSeen(I, [-100, 0, 0], 5, view), 'behind');
  assert.equal(sphereSeen(I, [100, 500, 0], 5, view), 'off');
  assert.equal(sphereSeen(I, [100000, 0, 0], 0.1, view), 'tiny');
  assert.equal(sphereSeen(I, [100, 0, 0], 5, view, 0.3, [50, 50, 80, 80]), 'off');
  assert.equal(sphereSeen(I, [100, 30, 30], 5, view, 0.3, [50, 50, 80, 80]), true);
  assert.equal(sphereSeen(I, [1, 0, 0], 5, view), true, 'round the eye: drawn');
});

test('the reference lens is celestial.js\'s; the aerostat hook draws nothing new while it is null', () => {
  assert.ok(Math.abs(GLB_FOCAL_REF - FOCAL_REF) < 1e-9);
  const K = { spire: { glb: null }, carrier: { glb: null } };
  assert.equal(glbOfModel({ mesh: 'aerostat', kind: 'spire' }, { AERO_KINDS: K }), null);
  assert.equal(glbOfModel({ mesh: 'courser' }, { AERO_KINDS: K }), null);
  assert.equal(glbSetFor(null), null);
});

test('today\'s aerostat kinds keep their procedural meshes: the glb hook is there and null', async () => {
  const { AERO_KINDS } = await import('../src/flight/aerostat.js');
  for (const k of Object.keys(AERO_KINDS)) { assert.ok('glb' in AERO_KINDS[k], k); assert.equal(AERO_KINDS[k].glb, null); assert.equal(typeof AERO_KINDS[k].mesh, 'function'); }
});
