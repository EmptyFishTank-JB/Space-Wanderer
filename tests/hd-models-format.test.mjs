// The Blender -> game pipeline's output: the format of what tools/blender/hdlib.py writes (assets/models/hd/<id>/<id>.hdm.json + .hdm.bin) and of the module
// the game imports (src/models/hd/<id>.js, made by node tools/model-build.mjs): sections in bounds and aligned, indices valid, every triangle wound outward
// (a positive signed volume), materials and parts known, LODs getting lighter, the atlas a palette and indices, the committed module being exactly the pack
// of the committed build.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { moduleText } from '../tools/model-build.mjs';
import { decodeModel, polysOf, costOf } from '../src/models/hdm.js';

const ROOT = new URL('../', import.meta.url).pathname;
const IDS = ['courser', 'control-tower'];
const dirOf = (id) => `${ROOT}assets/models/hd/${id}`;
const manifestOf = (id) => JSON.parse(fs.readFileSync(`${dirOf(id)}/${id}.hdm.json`, 'utf8'));
const binOf = (id) => new Uint8Array(fs.readFileSync(`${dirOf(id)}/${id}.hdm.bin`));

for (const id of IDS) {
  test(`${id}: the manifest's shape`, () => {
    const m = manifestOf(id);
    assert.equal(m.schema, 1); assert.equal(m.assetType, 'hd-model'); assert.equal(m.id, id); assert.equal(m.units, 'meters');
    assert.deepEqual(m.axes, { x: 'fore', y: 'starboard', z: 'up' });
    assert.equal(m.lods.length, 3); assert.equal(m.lodPx.length, 3);
    assert.ok(m.lodPx[0] > m.lodPx[1] && m.lodPx[1] > m.lodPx[2] && m.lodPx[2] === 0, 'LOD sizes fall to zero');
    assert.ok(m.materials.length >= 6); assert.ok(m.parts.length >= 1);
    for (const mat of m.materials) { assert.ok(['ext', 'glass', 'lamp'].includes(mat.kind)); assert.equal(mat.color.length, 3); assert.equal(typeof mat.tex, 'boolean'); }
    assert.ok(m.bounds[0].every((v, i) => v < m.bounds[1][i]), 'bounds are a box');
  });

  test(`${id}: sections lie inside the binary, aligned, and sized by their counts`, () => {
    const m = manifestOf(id), bin = binOf(id);
    for (const L of m.lods) {
      assert.ok(L.bytes[0] + L.bytes[1] <= bin.length);
      const S = L.sections, sz = { pos: L.verts * 12, nrm: L.verts * 4, uv: L.verts * 4, idx: L.tris * 6, mat: L.tris, part: L.tris, color: L.tris * 3, palette: 768, atlas: L.atlas * L.atlas };
      for (const [k, [off, len]] of Object.entries(S)) {
        assert.equal(off % 4, 0, `${k} is 4-aligned`);
        assert.equal(len, sz[k], `${k} has its count's size`);
        assert.ok(off >= L.bytes[0] && off + len <= L.bytes[0] + L.bytes[1], `${k} inside its LOD block`);
      }
    }
  });

  test(`${id}: indices valid, triangles wound outward, LODs lighter, materials and parts known`, () => {
    const m = manifestOf(id), model = decodeModel(m, binOf(id));
    let prev = Infinity;
    for (const [i, L] of model.lods.entries()) {
      assert.ok(L.tris < prev, `LOD ${i} has fewer triangles than the one before`); prev = L.tris;
      for (let k = 0; k < L.tris * 3; k++) assert.ok(L.idx[k] < L.verts);
      for (let t = 0; t < L.tris; t++) { assert.ok(L.mat[t] < m.materials.length); assert.ok(L.part[t] < m.parts.length); }
      // the signed volume of the closed pieces: outward Newell normals (the game's convention) make it positive
      let vol = 0;
      for (let t = 0; t < L.tris; t++) {
        const p = [0, 1, 2].map((j) => { const a = L.idx[t * 3 + j]; return [L.pos[a * 3], L.pos[a * 3 + 1], L.pos[a * 3 + 2]]; }), [a, b, c] = p;
        vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      }
      if (id === 'courser') assert.ok(vol > 0, `LOD ${i}: signed volume ${vol.toFixed(1)} is positive (faces wound outward)`);
      else {
        // (the tower is stacked open shells, whose volume means nothing: its walls' normals must face away from its axis, x 9, y 0)
        let out = 0, tot = 0;
        for (let t = 0; t < L.tris; t++) {
          const p = [0, 1, 2].map((j) => { const a = L.idx[t * 3 + j]; return [L.pos[a * 3], L.pos[a * 3 + 1], L.pos[a * 3 + 2]]; }), cx = (p[0][0] + p[1][0] + p[2][0]) / 3 - 9, cy = (p[0][1] + p[1][1] + p[2][1]) / 3, cz = (p[0][2] + p[1][2] + p[2][2]) / 3;
          const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], w = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
          const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2]], l = Math.hypot(...n);
          if (!['conc', 'conc2', 'glass'].includes(m.materials[L.mat[t]].name) || l < 1e-6 || Math.hypot(cx, cy) > 13 || cz < 5 || cz > 80) continue; // (the shaft's, the gallery's and the cab's walls: a horizontal normal; ribs and boxes have inner faces)
          const h = Math.hypot(n[0], n[1]) / Math.hypot(n[0], n[1], u[0] * w[1] - u[1] * w[0]);
          if (h < 0.9) continue;
          tot++; if (n[0] * cx + n[1] * cy > 0) out++;
        }
        assert.ok(tot > 20 || i === 2, `LOD ${i}: walls found`);
        assert.ok(tot === 0 || out / tot > 0.97, `LOD ${i}: ${out} of ${tot} wall triangles face outward`);
      }
      // vertex normals are unit-ish
      for (let v = 0; v < Math.min(L.verts, 200); v++) assert.ok(Math.abs(Math.hypot(L.nrm[v * 4], L.nrm[v * 4 + 1], L.nrm[v * 4 + 2]) - 127) < 3);
    }
  });

  test(`${id}: the atlas: a palette and indices, every textured triangle's texels inside it`, () => {
    const model = decodeModel(manifestOf(id), binOf(id));
    for (const L of model.lods) {
      assert.equal(L.atlas.data.length, L.atlas.w * L.atlas.h);
      assert.ok(L.atlas.data.every((x) => x >>> 24 === 255), 'opaque');
      const colors = new Set(L.atlas.data); assert.ok(colors.size <= 256 && colors.size > 20, `${colors.size} colors`);
    }
    const P = polysOf(model, 0);
    for (const f of P) if (f.tex) for (const [u, v] of f.uv) { assert.ok(u >= -1 && u <= f.tex.w + 1 && v >= -1 && v <= f.tex.h + 1, `texel ${u},${v}`); }
    assert.ok(P.some((f) => f.tex) && P.some((f) => !f.tex), 'textured and plain polygons both');
  });

  test(`${id}: the game module is exactly the pack of the committed build`, () => {
    assert.equal(fs.readFileSync(`${ROOT}src/models/hd/${id}.js`, 'utf8'), moduleText(id, dirOf(id)));
  });

  test(`${id}: the build's other outputs are there (a GLB with its atlases, PNGs)`, () => {
    for (const f of [`${id}.glb`, 'atlas0.png', 'atlas1.png', 'atlas2.png']) assert.ok(fs.statSync(`${dirOf(id)}/${f}`).size > 1000, f);
    assert.equal(fs.readFileSync(`${dirOf(id)}/${id}.glb`).subarray(0, 4).toString(), 'glTF');
  });

  test(`${id}: the counts the docs quote`, () => {
    const c = costOf(decodeModel(manifestOf(id), binOf(id)));
    assert.equal(c.length, 3); assert.ok(c[0].tris >= 2000 && c[0].tris <= 26000, // (the high-detail Courser is racer-level: 15k-25k triangles at LOD 0)
     `${c[0].tris} triangles at full detail`); assert.ok(c[2].tris < c[0].tris / 3);
  });
}

test('the Blender scripts are listed by the build tool and have a source in the repo', async () => {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, [`${ROOT}tools/model-build.mjs`, '--list'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  for (const id of IDS) assert.ok(r.stdout.split('\n').includes(id), id);
  assert.ok(fs.existsSync(`${ROOT}tools/blender/hdlib.py`));
});
