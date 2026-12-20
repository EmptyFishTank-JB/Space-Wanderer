// What the card is handed for a Blender-built hull: vertex normals as an octahedral pair in the poly record's last two texels (FLAG.SMOOTH) and an atlas with its smaller
// copies in the shared atlas texture, found by one index (the shader picks the level per pixel).
import test from 'node:test';
import assert from 'node:assert/strict';
import { bakePolys, TexAtlas, recordAt, octEncode, FLAG, PT, ROW } from '../src/flight/gpu-models.js';
import { mipsOf } from '../src/models/hdm.js';

const decode = (e) => {
  let v = [e[0], e[1], 1 - Math.abs(e[0]) - Math.abs(e[1])];
  if (v[2] < 0) { const x = (1 - Math.abs(v[1])) * (v[0] >= 0 ? 1 : -1), y = (1 - Math.abs(v[0])) * (v[1] >= 0 ? 1 : -1); v = [x, y, v[2]]; }
  const l = Math.hypot(...v); return v.map((c) => c / l);
};
const tex = (n) => { const data = new Uint32Array(n * n); for (let i = 0; i < data.length; i++) data[i] = (255 << 24) | ((i % 251) << 16) | ((i % 241) << 8) | (i % 239); return { w: n, h: n, data, wrap: false }; };

test('the octahedral pair round-trips a unit vector on every side', () => {
  for (const n of [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-0.6, 0.3, -0.74], [0.2, -0.9, 0.38], [-0.7, -0.7, -0.14]]) {
    const l = Math.hypot(...n), u = n.map((c) => c / l), d = decode(octEncode(u));
    assert.ok(Math.hypot(d[0] - u[0], d[1] - u[1], d[2] - u[2]) < 1e-6, `${u}`);
  }
});

test('a triangle with vertex normals bakes with FLAG.SMOOTH and its three normals in the last two texels; a polygon without is untouched', () => {
  const vn = [[0, 0, 1], [0.3, 0, 0.954], [0, 0.3, 0.954]].map((v) => { const l = Math.hypot(...v); return v.map((c) => c / l); });
  const smooth = { pts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], n: [0, 0, 1], c: [200, 200, 200], kind: 'ext', vn }, flat = { pts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], n: [0, 0, 1], c: [200, 200, 200], kind: 'ext' };
  const b = bakePolys([smooth, flat], { atlas: new TexAtlas(), stationTex: {} }), r = (i, k) => b.table[recordAt(i) + k];
  assert.ok(r(0, 27) & FLAG.SMOOTH); assert.ok(!(r(1, 27) & FLAG.SMOOTH));
  for (let c = 0; c < 3; c++) { const d = decode([r(0, 36 + c * 2), r(0, 37 + c * 2)]); assert.ok(Math.hypot(d[0] - vn[c][0], d[1] - vn[c][1], d[2] - vn[c][2]) < 1e-5); }
  assert.equal(FLAG.SMOOTH, 8192); assert.ok(PT * 4 > 43 && ROW === 1024);
});

test('a textured face with mips takes the whole chain into the atlas, one index and its levels', () => {
  const t = tex(64); t.mips = mipsOf(t);
  assert.deepEqual(t.mips.map((m) => m.w), [64, 32, 16, 8]);
  const atlas = new TexAtlas(), p = { pts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], n: [0, 0, 1], c: [9, 9, 9], kind: 'ext', tex: t, uv: [[0, 0], [8, 0], [0, 8]] };
  const b = bakePolys([p], { atlas, stationTex: {} });
  assert.equal(b.table[recordAt(0) + 28], 0, 'the first level\'s index'); assert.equal(b.table[recordAt(0) + 29], 4, 'four levels');
  assert.equal(atlas.entries.length, 4); assert.equal(atlas.entries[1].w, 32);
  // (a texture without mips is one entry, as it was)
  const a2 = new TexAtlas(); bakePolys([{ ...p, tex: tex(16) }], { atlas: a2, stationTex: {} }); assert.equal(a2.entries.length, 1);
});

test('the mips are 2 x 2 averages of the level above', () => {
  const t = { w: 2, h: 2, data: new Uint32Array([0xff000000 | 10, 0xff000000 | 20, 0xff000000 | 30, 0xff000000 | 40]), wrap: false };
  const m = mipsOf(t, 1);
  assert.equal(m[1].w, 1); assert.equal(m[1].data[0] & 255, 25);
});
